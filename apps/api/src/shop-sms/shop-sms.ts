import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { shops } from '@jogylink/db';
import { fromCents, type Cents } from '@jogylink/shared';
import { CreditService } from '../credit/credit.service';
import { DB, type Db } from '../db/db.module';
import { SMS_SENDER, type SmsSender } from '../sms/sms-sender';

const rs = (cents: number) =>
  `Rs ${fromCents(Math.abs(cents)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/** "Amount due: Rs 5,500.00", or the shop's credit when it has paid ahead. */
export function balanceLine(balanceCents: number): string {
  return balanceCents >= 0 ? `Amount due: ${rs(balanceCents)}.` : `In credit: ${rs(balanceCents)}.`;
}

export function saleSmsText(shop: string, receiptNo: string, amountCents: Cents, balance: Cents) {
  return `Jogy Products: bill ${receiptNo} for ${rs(amountCents)} recorded for ${shop}. ${balanceLine(balance)} Thank you.`;
}

export function paymentSmsText(shop: string, amountCents: Cents, balance: Cents) {
  return `Jogy Products: payment of ${rs(amountCents)} received from ${shop}. ${balanceLine(balance)} Thank you.`;
}

export function returnSmsText(shop: string, creditCents: Cents, balance: Cents) {
  return `Jogy Products: return credit of ${rs(creditCents)} given to ${shop}. ${balanceLine(balance)}`;
}

export function reminderSmsText(shop: string, balance: Cents) {
  return `Jogy Products: ${shop}, ${balanceLine(balance)} Please pay our driver on the next visit. Thank you.`;
}

export type ReminderResult =
  { sent: true; to: string; message: string } | { sent: false; reason: string };

/**
 * M8 — SMS to retail shops (work-division: "sale confirmations, credit reminders"; the worker
 * manual: "Balance SMS updates to shops are handled by M8's SMS service").
 *
 * The balance in every message is read from M6's ledger AFTER the event is posted, so it is the
 * same figure the owner sees on the shop's statement.
 *
 * The three notify methods are called once the event is stored and only when it was NEW, so a
 * van that uploads the same event twice never texts the shop twice. They never throw: an SMS
 * that fails is logged, and the sale, payment or return it was about is already safe.
 */
@Injectable()
export class ShopSms {
  private readonly log = new Logger('ShopSms');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SMS_SENDER) private readonly sender: SmsSender,
    @Inject(CreditService) private readonly credit: CreditService,
  ) {}

  saleRecorded(shopId: string, receiptNo: string, amountCents: Cents): Promise<void> {
    return this.notify(shopId, (name, balance) =>
      saleSmsText(name, receiptNo, amountCents, balance),
    );
  }

  paymentReceived(shopId: string, amountCents: Cents): Promise<void> {
    return this.notify(shopId, (name, balance) => paymentSmsText(name, amountCents, balance));
  }

  returnCredited(shopId: string, creditCents: Cents): Promise<void> {
    return this.notify(shopId, (name, balance) => returnSmsText(name, creditCents, balance));
  }

  /** The owner asks for a reminder to be sent now (A9). Says why when nothing was sent. */
  async balanceReminder(shopId: string): Promise<ReminderResult> {
    const shop = await this.shop(shopId);
    if (!shop) return { sent: false, reason: 'Shop not found.' };
    if (!shop.phone) return { sent: false, reason: 'This shop has no phone number on its record.' };
    const balance = await this.credit.balanceCents(shopId);
    if (balance <= 0) return { sent: false, reason: 'This shop owes nothing, so no reminder.' };

    const message = reminderSmsText(shop.name, balance);
    const result = await this.sender.send(shop.phone, message);
    return result.ok
      ? { sent: true, to: shop.phone, message }
      : { sent: false, reason: 'The SMS could not be sent. Try again later.' };
  }

  private async notify(
    shopId: string,
    text: (shopName: string, balanceCents: Cents) => string,
  ): Promise<void> {
    try {
      const shop = await this.shop(shopId);
      if (!shop?.phone) return; // no number on the shop record: nothing to send
      const balance = await this.credit.balanceCents(shopId);
      const result = await this.sender.send(shop.phone, text(shop.name, balance));
      if (!result.ok) this.log.warn(`SMS to shop ${shopId} failed: ${result.error}`);
    } catch (error) {
      this.log.warn(`SMS to shop ${shopId} not sent: ${(error as Error).message}`);
    }
  }

  private async shop(shopId: string) {
    const [row] = await this.db
      .select({ name: shops.name, phone: shops.phone })
      .from(shops)
      .where(eq(shops.id, shopId))
      .limit(1);
    return row ?? null;
  }
}
