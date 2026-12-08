import { Logger } from '@nestjs/common';

export type SmsResult = { ok: true; providerRef?: string } | { ok: false; error: string };

/** Anything that can send one SMS. The rest of the API only ever uses this. */
export interface SmsSender {
  send(to: string, message: string): Promise<SmsResult>;
}
export const SMS_SENDER = 'SMS_SENDER';

/** 0771234567 or +94771234567 -> 94771234567 (the format Sri Lankan gateways expect). */
export function toInternationalNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('94')) return digits;
  if (digits.startsWith('0')) return `94${digits.slice(1)}`;
  return digits;
}

/**
 * Nothing is sent. Development and tests: the message is logged and kept in memory. Also the
 * fallback in production when SMS_API_KEY is missing (SmsModule warns about it): there it keeps
 * and logs nothing secret.
 */
export class LogSmsSender implements SmsSender {
  private readonly logger = new Logger('SMS');
  /** The last 50 messages, for tests. Empty when showMessage is off. */
  readonly sent: { to: string; message: string }[] = [];

  /**
   * @param showMessage log the phone number and text, and keep them in `sent` (development and
   * tests). Off in production: the text holds the tracking link, the order's only secret.
   */
  constructor(private readonly showMessage = true) {}

  async send(to: string, message: string): Promise<SmsResult> {
    if (this.showMessage) {
      this.sent.push({ to, message });
      if (this.sent.length > 50) this.sent.shift();
    }
    this.logger.log(
      this.showMessage
        ? `(not sent, no SMS_API_KEY) to ${to}: ${message}`
        : `(not sent, no SMS_API_KEY) to ...${to.slice(-3)}`,
    );
    return { ok: true };
  }
}

/**
 * Text.lk (V2 section 13: chosen gateway, Notify.lk / Send.lk as alternatives).
 * POST https://app.text.lk/api/v3/sms/send with a Bearer token and a JSON body.
 */
export class TextLkSmsSender implements SmsSender {
  constructor(
    private readonly apiKey: string,
    private readonly senderId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(to: string, message: string): Promise<SmsResult> {
    try {
      const res = await this.fetchImpl('https://app.text.lk/api/v3/sms/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          recipient: toInternationalNumber(to),
          sender_id: this.senderId,
          type: 'plain',
          message,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as {
        status?: string;
        message?: string;
        data?: { uid?: string };
      };
      if (!res.ok || body.status === 'error') {
        return { ok: false, error: body.message ?? `Text.lk answered ${res.status}` };
      }
      return { ok: true, providerRef: body.data?.uid };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }
}
