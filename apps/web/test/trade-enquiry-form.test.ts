import { describe, expect, it } from 'vitest';
import { formatEnquirySummaryText, validateTradeEnquiryForm } from '../lib/trade-enquiry-form';

describe('validateTradeEnquiryForm (W12)', () => {
  it('validates a complete trade enquiry using SriLankaMobileSchema', () => {
    const res = validateTradeEnquiryForm(
      {
        businessName: '  Rathna Stores ',
        contactPerson: ' Nimal Perera ',
        enquiryType: 'retail_shop',
        phone: '0771234567',
        email: 'shop@example.com',
        town: 'Colombo',
        estimatedPacks: '40',
        message: 'Interested in stocking Kalu Dodol and Kokis.',
      },
      'ENQ-1234',
    );

    expect(res).toEqual({
      ok: true,
      value: {
        reference: 'ENQ-1234',
        businessName: 'Rathna Stores',
        contactPerson: 'Nimal Perera',
        enquiryType: 'retail_shop',
        phone: '0771234567',
        email: 'shop@example.com',
        town: 'Colombo',
        estimatedPacks: 40,
        message: 'Interested in stocking Kalu Dodol and Kokis.',
      },
    });

    if (res.ok) {
      const summary = formatEnquirySummaryText(res.value);
      expect(summary).toContain('ENQ-1234');
      expect(summary).toContain('Rathna Stores');
      expect(summary).toContain('Estimated packs: 40');
    }
  });

  it('rejects missing required fields, bad phone numbers, bad email, and non-positive packs', () => {
    const res = validateTradeEnquiryForm({
      businessName: ' ',
      contactPerson: '',
      enquiryType: 'corporate_gift',
      phone: '12345',
      email: 'bad-email',
      town: '',
      estimatedPacks: '0',
      message: '',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.businessName).toBeTruthy();
      expect(res.errors.contactPerson).toBeTruthy();
      expect(res.errors.phone).toMatch(/Sri Lankan mobile/i);
      expect(res.errors.email).toBeTruthy();
      expect(res.errors.town).toBeTruthy();
      expect(res.errors.estimatedPacks).toBeTruthy();
      expect(res.errors.message).toBeTruthy();
    }
  });
});
