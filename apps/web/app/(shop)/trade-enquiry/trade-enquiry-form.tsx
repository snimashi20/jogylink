'use client';

import { useId, useState, type FormEvent } from 'react';
import { Check, Copy, Mail, MessageCircle } from 'lucide-react';
import { Button, FormField, StatusChip } from '@jogylink/ui';
import { mailtoHref, whatsappHref, type ContactNumber } from '../../../lib/shop-contact';
import {
  TRADE_ENQUIRY_LABELS,
  TRADE_ENQUIRY_TYPES,
  formatEnquirySummaryText,
  validateTradeEnquiryForm,
  type TradeEnquiryFormErrors,
  type TradeEnquiryFormValues,
  type TradeEnquirySubmission,
  type TradeEnquiryType,
} from '../../../lib/trade-enquiry-form';

const INITIAL_VALUES: TradeEnquiryFormValues = {
  businessName: '',
  contactPerson: '',
  enquiryType: 'retail_shop',
  phone: '',
  email: '',
  town: '',
  estimatedPacks: '',
  message: '',
};

function generateEnquiryReference(): string {
  const random = Math.floor(1000 + Math.random() * 9000);
  return `ENQ-${random}`;
}

export interface TradeEnquiryFormProps {
  whatsapp?: ContactNumber | null;
  email?: string | null;
}

export function TradeEnquiryForm({ whatsapp = null, email = null }: TradeEnquiryFormProps) {
  const [values, setValues] = useState<TradeEnquiryFormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<TradeEnquiryFormErrors>({});
  const [submitted, setSubmitted] = useState<TradeEnquirySubmission | null>(null);
  const [copied, setCopied] = useState(false);

  const typeSelectId = useId();
  const messageId = useId();
  const messageErrorId = `${messageId}-error`;

  function setField<K extends keyof TradeEnquiryFormValues>(
    field: K,
    value: TradeEnquiryFormValues[K],
  ) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = validateTradeEnquiryForm(values, generateEnquiryReference());
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setCopied(false);
    setSubmitted(checked.value);
  }

  async function handleCopy() {
    if (!submitted || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(formatEnquirySummaryText(submitted));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (submitted) {
    const summaryText = formatEnquirySummaryText(submitted);
    const emailSubject = `Trade enquiry ${submitted.reference} — ${submitted.businessName}`;

    return (
      <section
        role="status"
        aria-live="polite"
        className="mt-6 rounded-card border border-sand bg-white p-6 shadow-level-1"
      >
        <StatusChip tone="safe" label="Enquiry summary ready" size="md" />
        <h2 className="mt-3 text-h2 font-semibold text-charcoal">
          Trade enquiry prepared ({submitted.reference})
        </h2>
        <p className="mt-2 text-body text-stone">
          Your enquiry details are validated and formatted below. Send this summary straight to Jogy
          Products on WhatsApp or by email, or copy it to share over a call.
        </p>

        <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-sand pt-4 text-body sm:grid-cols-2">
          <div>
            <dt className="text-caption font-semibold text-stone">Business / Shop</dt>
            <dd className="mt-0.5 font-semibold text-charcoal">{submitted.businessName}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Contact person</dt>
            <dd className="mt-0.5 text-charcoal">{submitted.contactPerson}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Enquiry type</dt>
            <dd className="mt-0.5 text-charcoal">{TRADE_ENQUIRY_LABELS[submitted.enquiryType]}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Phone</dt>
            <dd className="mt-0.5 tabular-nums text-charcoal">{submitted.phone}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Town / District</dt>
            <dd className="mt-0.5 text-charcoal">{submitted.town}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Email</dt>
            <dd className="mt-0.5 text-charcoal">{submitted.email ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-caption font-semibold text-stone">Estimated packs</dt>
            <dd className="mt-0.5 tabular-nums text-charcoal">
              {submitted.estimatedPacks ?? 'Not specified'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-caption font-semibold text-stone">Enquiry details</dt>
            <dd className="mt-0.5 whitespace-pre-wrap text-charcoal">{submitted.message}</dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          {whatsapp ? (
            <a
              href={whatsappHref(whatsapp, summaryText)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-control bg-brand px-5 text-body font-semibold text-white transition-colors hover:bg-brand-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
              Send on WhatsApp
              <span className="sr-only"> (opens WhatsApp)</span>
            </a>
          ) : null}

          {email ? (
            <a
              href={mailtoHref(email, emailSubject, summaryText)}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-control border border-charcoal bg-white px-5 text-body font-semibold text-charcoal transition-colors hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Mail aria-hidden="true" className="h-4 w-4" />
              Send by email
            </a>
          ) : null}

          <Button
            type="button"
            variant={whatsapp ? 'secondary' : 'primary'}
            size="web"
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <>
                <Check aria-hidden="true" className="h-4 w-4" />
                Copied summary
              </>
            ) : (
              <>
                <Copy aria-hidden="true" className="h-4 w-4" />
                Copy summary
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="web"
            onClick={() => {
              setSubmitted(null);
              setValues(INITIAL_VALUES);
              setErrors({});
            }}
          >
            Start another enquiry
          </Button>
        </div>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="mt-6 flex flex-col gap-4 rounded-card border border-sand bg-white p-6 shadow-level-1"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label="Business or shop name"
          required
          placeholder="Rathna Stores"
          value={values.businessName}
          onChange={(e) => setField('businessName', e.target.value)}
          error={errors.businessName}
        />
        <FormField
          label="Contact person"
          required
          placeholder="Nimal Perera"
          value={values.contactPerson}
          onChange={(e) => setField('contactPerson', e.target.value)}
          error={errors.contactPerson}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={typeSelectId} className="text-body font-semibold text-charcoal">
            Enquiry type
            <span className="ml-2 text-caption font-normal text-stone">
              <span aria-hidden="true">*</span> required
            </span>
          </label>
          <select
            id={typeSelectId}
            value={values.enquiryType}
            onChange={(e) => setField('enquiryType', e.target.value as TradeEnquiryType)}
            className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
          >
            {TRADE_ENQUIRY_TYPES.map((type) => (
              <option key={type} value={type}>
                {TRADE_ENQUIRY_LABELS[type]}
              </option>
            ))}
          </select>
          {errors.enquiryType ? (
            <p role="alert" className="text-caption text-alarm">
              {errors.enquiryType}
            </p>
          ) : null}
        </div>

        <FormField
          label="Mobile phone"
          required
          type="tel"
          placeholder="0771234567"
          helperText="Sri Lankan mobile number starting with 07 or +947"
          value={values.phone}
          onChange={(e) => setField('phone', e.target.value)}
          error={errors.phone}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField
          label="Email"
          type="email"
          placeholder="Optional"
          value={values.email}
          onChange={(e) => setField('email', e.target.value)}
          error={errors.email}
        />
        <FormField
          label="Town or district"
          required
          placeholder="Colombo"
          value={values.town}
          onChange={(e) => setField('town', e.target.value)}
          error={errors.town}
        />
        <FormField
          label="Estimated packs"
          inputMode="numeric"
          placeholder="Optional"
          value={values.estimatedPacks}
          onChange={(e) => setField('estimatedPacks', e.target.value)}
          error={errors.estimatedPacks}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={messageId} className="text-body font-semibold text-charcoal">
          Sweets &amp; delivery details
          <span className="ml-2 text-caption font-normal text-stone">
            <span aria-hidden="true">*</span> required
          </span>
        </label>
        <textarea
          id={messageId}
          rows={4}
          aria-required="true"
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={errors.message ? messageErrorId : undefined}
          placeholder="Tell us which traditional sweets or custom festival gift packs you need and your preferred delivery window."
          value={values.message}
          onChange={(e) => setField('message', e.target.value)}
          className={[
            'rounded-control border bg-white px-3 py-2 text-body text-charcoal placeholder:text-stone focus:outline-2 focus:outline-brand',
            errors.message ? 'border-alarm' : 'border-sand',
          ].join(' ')}
        />
        {errors.message ? (
          <p id={messageErrorId} role="alert" className="text-caption text-alarm">
            {errors.message}
          </p>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="text-caption text-stone">
          Trade and wholesale prices are shared individually — never published online.
        </p>
        <Button type="submit" size="web">
          Prepare trade enquiry
        </Button>
      </div>
    </form>
  );
}
