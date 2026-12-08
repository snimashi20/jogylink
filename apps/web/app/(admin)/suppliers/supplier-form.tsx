'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  SUPPLIER_DELIVERY_METHODS,
  type SupplierDeliveryMethod,
  type SupplierResponse,
} from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../lib/client-api';
import {
  validateSupplierForm,
  type SupplierFormErrors,
  type SupplierFormValues,
} from '../../../lib/supplier-form';

interface SupplierFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplier?: SupplierResponse;
  onSaved: (supplier: SupplierResponse) => void;
}

const EMPTY_VALUES: SupplierFormValues = {
  code: '',
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  address: '',
  deliveryMethod: 'doorstep',
  returnTerms: '',
  leadTimeDays: '3',
  qualityRating: '',
  qualityNotes: '',
};

function fromSupplier(supplier?: SupplierResponse): SupplierFormValues {
  if (!supplier) return EMPTY_VALUES;
  return {
    code: supplier.code,
    name: supplier.name,
    contactPerson: supplier.contactPerson ?? '',
    phone: supplier.phone ?? '',
    email: supplier.email ?? '',
    address: supplier.address ?? '',
    deliveryMethod: supplier.deliveryMethod,
    returnTerms: supplier.returnTerms ?? '',
    leadTimeDays: String(supplier.leadTimeDays),
    qualityRating: supplier.qualityRating === null ? '' : String(supplier.qualityRating),
    qualityNotes: supplier.qualityNotes ?? '',
  };
}

export function SupplierForm({ open, onOpenChange, supplier, onSaved }: SupplierFormProps) {
  const [values, setValues] = useState<SupplierFormValues>(fromSupplier(supplier));
  const [errors, setErrors] = useState<SupplierFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const methodId = useId();
  const returnTermsId = useId();

  useEffect(() => {
    if (open) {
      setValues(fromSupplier(supplier));
      setErrors({});
      setFormError(null);
      setPending(false);
    }
  }, [open, supplier]);

  function setField<K extends keyof SupplierFormValues>(field: K, value: SupplierFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateSupplierForm(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }

    setErrors({});
    setFormError(null);
    setPending(true);

    try {
      const saved = supplier
        ? await callApi<SupplierResponse>('PATCH', `/suppliers/${supplier.id}`, checked.value)
        : await callApi<SupplierResponse>('POST', '/suppliers', checked.value);
      onSaved(saved);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setErrors({
          code: error.message || 'That supplier code is already in use. Choose another.',
        });
      } else if (error instanceof ApiError && error.status === 0) {
        setFormError(error.message);
      } else if (error instanceof ApiError && error.message) {
        setFormError(error.message);
      } else {
        setFormError('Could not save supplier. Check the fields and try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={supplier ? 'Edit supplier' : 'Add supplier'}
      description="Keep supplier contact, delivery method, and return terms up to date."
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex max-h-[75vh] flex-col gap-3 overflow-y-auto pr-1"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Supplier code"
            required
            placeholder="SUP-001"
            value={values.code}
            onChange={(e) => setField('code', e.target.value)}
            error={errors.code}
          />
          <FormField
            label="Supplier name"
            required
            placeholder="Ruhunu Sweet Producers"
            value={values.name}
            onChange={(e) => setField('name', e.target.value)}
            error={errors.name}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={methodId} className="text-body font-semibold text-charcoal">
              Delivery method
              <span className="ml-2 text-caption font-normal text-stone">
                <span aria-hidden="true">*</span> required
              </span>
            </label>
            <select
              id={methodId}
              value={values.deliveryMethod}
              onChange={(e) => setField('deliveryMethod', e.target.value as SupplierDeliveryMethod)}
              className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
            >
              {SUPPLIER_DELIVERY_METHODS.map((method) => (
                <option key={method} value={method}>
                  {method === 'doorstep' ? 'Doorstep delivery' : 'Courier'}
                </option>
              ))}
            </select>
            {errors.deliveryMethod ? (
              <p className="text-caption text-alarm">{errors.deliveryMethod}</p>
            ) : null}
          </div>

          <FormField
            label="Default lead time (days)"
            inputMode="numeric"
            value={values.leadTimeDays}
            onChange={(e) => setField('leadTimeDays', e.target.value)}
            error={errors.leadTimeDays}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Contact person"
            placeholder="Kamal Perera"
            value={values.contactPerson}
            onChange={(e) => setField('contactPerson', e.target.value)}
            error={errors.contactPerson}
          />
          <FormField
            label="Phone"
            placeholder="0771234567"
            value={values.phone}
            onChange={(e) => setField('phone', e.target.value)}
            error={errors.phone}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Email"
            type="email"
            placeholder="orders@supplier.lk"
            value={values.email}
            onChange={(e) => setField('email', e.target.value)}
            error={errors.email}
          />
          <FormField
            label="Initial quality rating (1–5)"
            inputMode="numeric"
            placeholder="Optional"
            value={values.qualityRating}
            onChange={(e) => setField('qualityRating', e.target.value)}
            error={errors.qualityRating}
          />
        </div>

        <FormField
          label="Address"
          placeholder="Galle Road, Matara"
          value={values.address}
          onChange={(e) => setField('address', e.target.value)}
          error={errors.address}
        />

        <div className="flex flex-col gap-1">
          <label htmlFor={returnTermsId} className="text-body font-semibold text-charcoal">
            Return terms
          </label>
          <textarea
            id={returnTermsId}
            rows={2}
            placeholder="Damaged or near-expiry stock accepted within 7 days"
            value={values.returnTerms}
            onChange={(e) => setField('returnTerms', e.target.value)}
            className="rounded-control border border-sand bg-white px-3 py-2 text-body text-charcoal placeholder:text-stone focus:outline-2 focus:outline-brand"
          />
          {errors.returnTerms ? (
            <p className="text-caption text-alarm">{errors.returnTerms}</p>
          ) : null}
        </div>

        {formError ? (
          <p role="alert" className="text-body text-alarm">
            {formError}
          </p>
        ) : null}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" loading={pending} loadingLabel="Saving…">
            {supplier ? 'Save changes' : 'Add supplier'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
