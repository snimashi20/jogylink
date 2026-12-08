'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import type { Product, ProductSupplierResponse } from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import { ApiError, callApi } from '../../../../lib/client-api';
import {
  validateProductSupplierForm,
  type ProductSupplierFormErrors,
  type ProductSupplierFormValues,
} from '../../../../lib/supplier-form';

interface ProductSupplierFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplierId: string;
  defaultLeadTimeDays: number;
  products: Product[];
  existingLinks: ProductSupplierResponse[];
  editingLink?: ProductSupplierResponse;
  onSaved: (link: ProductSupplierResponse) => void;
}

function initialValues(
  editingLink: ProductSupplierResponse | undefined,
  availableProducts: Product[],
  defaultLeadTimeDays: number,
): ProductSupplierFormValues {
  if (editingLink) {
    return {
      productId: editingLink.productId,
      agreedPrice: editingLink.agreedPrice.toFixed(2),
      leadTimeDays: String(editingLink.leadTimeDays),
      moq: editingLink.moq === null ? '' : String(editingLink.moq),
      isPreferred: editingLink.isPreferred,
    };
  }
  return {
    productId: availableProducts[0]?.id ?? '',
    agreedPrice: '',
    leadTimeDays: String(defaultLeadTimeDays),
    moq: '',
    isPreferred: false,
  };
}

export function ProductSupplierForm({
  open,
  onOpenChange,
  supplierId,
  defaultLeadTimeDays,
  products,
  existingLinks,
  editingLink,
  onSaved,
}: ProductSupplierFormProps) {
  const linkedIds = new Set(existingLinks.map((link) => link.productId));
  const availableProducts = products.filter((p) => p.active && !linkedIds.has(p.id));

  const [values, setValues] = useState<ProductSupplierFormValues>(() =>
    initialValues(editingLink, availableProducts, defaultLeadTimeDays),
  );
  const [errors, setErrors] = useState<ProductSupplierFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const productSelectId = useId();
  const preferredId = useId();

  useEffect(() => {
    if (open) {
      const freshAvailable = products.filter(
        (p) => p.active && !existingLinks.some((link) => link.productId === p.id),
      );
      setValues(initialValues(editingLink, freshAvailable, defaultLeadTimeDays));
      setErrors({});
      setFormError(null);
      setPending(false);
    }
  }, [open, editingLink, products, existingLinks, defaultLeadTimeDays]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateProductSupplierForm(values, {
      supplierId,
      isEdit: Boolean(editingLink),
    });
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }

    setErrors({});
    setFormError(null);
    setPending(true);

    try {
      const saved = editingLink
        ? await callApi<ProductSupplierResponse>(
            'PATCH',
            `/product-suppliers/${editingLink.id}`,
            checked.updateValue,
          )
        : await callApi<ProductSupplierResponse>('POST', '/product-suppliers', checked.createValue);
      onSaved(saved);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) {
        setFormError(error.message);
      } else if (error instanceof ApiError && error.message) {
        setFormError(error.message);
      } else {
        setFormError('Could not save agreed terms. Check the fields and try again.');
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingLink ? `Edit terms: ${editingLink.productName}` : 'Link product terms'}
      description="Set the agreed purchase price, lead time, minimum order quantity, and preferred status."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
        {editingLink ? (
          <div className="rounded-control border border-sand bg-cream px-3 py-2 text-body">
            <span className="font-semibold text-charcoal">{editingLink.productName}</span>
            <span className="ml-2 font-mono text-caption text-stone">{editingLink.sku}</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <label htmlFor={productSelectId} className="text-body font-semibold text-charcoal">
              Product
              <span className="ml-2 text-caption font-normal text-stone">
                <span aria-hidden="true">*</span> required
              </span>
            </label>
            <select
              id={productSelectId}
              value={values.productId}
              onChange={(e) => {
                setValues((prev) => ({ ...prev, productId: e.target.value }));
                setErrors((prev) => ({ ...prev, productId: undefined }));
              }}
              aria-invalid={errors.productId ? true : undefined}
              className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
            >
              {availableProducts.length === 0 ? (
                <option value="">All active products are already linked</option>
              ) : (
                availableProducts.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} ({product.sku})
                  </option>
                ))
              )}
            </select>
            {errors.productId ? (
              <p className="text-caption text-alarm">{errors.productId}</p>
            ) : null}
          </div>
        )}

        <FormField
          label="Agreed purchase price (Rs)"
          required
          inputMode="decimal"
          placeholder="240.00"
          value={values.agreedPrice}
          onChange={(e) => {
            setValues((prev) => ({ ...prev, agreedPrice: e.target.value }));
            setErrors((prev) => ({ ...prev, agreedPrice: undefined }));
          }}
          error={errors.agreedPrice}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Lead time (days)"
            required={Boolean(editingLink)}
            inputMode="numeric"
            helperText={
              editingLink ? undefined : `Defaults to ${defaultLeadTimeDays} days if blank`
            }
            value={values.leadTimeDays}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, leadTimeDays: e.target.value }));
              setErrors((prev) => ({ ...prev, leadTimeDays: undefined }));
            }}
            error={errors.leadTimeDays}
          />
          <FormField
            label="Minimum order qty (MOQ)"
            inputMode="numeric"
            placeholder="Optional"
            value={values.moq}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, moq: e.target.value }));
              setErrors((prev) => ({ ...prev, moq: undefined }));
            }}
            error={errors.moq}
          />
        </div>

        <label
          htmlFor={preferredId}
          className="mt-1 flex items-start gap-2 text-body text-charcoal"
        >
          <input
            id={preferredId}
            type="checkbox"
            checked={values.isPreferred}
            onChange={(e) => setValues((prev) => ({ ...prev, isPreferred: e.target.checked }))}
            className="mt-1 size-4"
          />
          <span>
            Preferred supplier for this product
            <span className="block text-caption text-stone">
              Replaces any other preferred supplier currently set for this product.
            </span>
          </span>
        </label>

        {formError ? (
          <p role="alert" className="text-body text-alarm">
            {formError}
          </p>
        ) : null}

        <div className="mt-2 flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {!editingLink && availableProducts.length === 0 ? (
            <Button
              type="submit"
              disabled
              disabledReason="All active products are already linked to this supplier."
            >
              Link product
            </Button>
          ) : (
            <Button type="submit" loading={pending} loadingLabel="Saving…">
              {editingLink ? 'Save terms' : 'Link product'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
