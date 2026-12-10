'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import type { BatchResponse, Product, SupplierResponse } from '@jogylink/shared';
import { Button, FormField, Modal } from '@jogylink/ui';
import {
  validateBatchForm,
  type BatchFormErrors,
  type BatchFormValues,
} from '../../../lib/batch-form';
import { ApiError, callApi } from '../../../lib/client-api';

interface BatchFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  suppliers: SupplierResponse[];
  onSaved: (batch: BatchResponse) => void;
}

function emptyValues(
  activeProducts: Product[],
  activeSuppliers: SupplierResponse[],
): BatchFormValues {
  return {
    batchCode: '',
    productId: activeProducts[0]?.id ?? '',
    supplierId: activeSuppliers[0]?.id ?? '',
    qtyReceived: '',
    purchasePrice: '',
    productionDate: '',
    expiryDate: '',
    held: false,
    notes: '',
  };
}

export function BatchForm({ open, onOpenChange, products, suppliers, onSaved }: BatchFormProps) {
  const activeProducts = products.filter((p) => p.active);
  const activeSuppliers = suppliers.filter((s) => s.isActive);

  const [values, setValues] = useState<BatchFormValues>(() =>
    emptyValues(activeProducts, activeSuppliers),
  );
  const [errors, setErrors] = useState<BatchFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const productSelectId = useId();
  const supplierSelectId = useId();
  const heldId = useId();
  const notesId = useId();

  useEffect(() => {
    if (open) {
      setValues(
        emptyValues(
          products.filter((p) => p.active),
          suppliers.filter((s) => s.isActive),
        ),
      );
      setErrors({});
      setFormError(null);
      setPending(false);
    }
  }, [open, products, suppliers]);

  const selectedProduct = activeProducts.find((p) => p.id === values.productId);
  const unitWord = selectedProduct?.unitType === 'weight' ? 'kg' : 'packs';

  function setField<K extends keyof BatchFormValues>(field: K, value: BatchFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (field in errors) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const checked = validateBatchForm(values);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }

    setErrors({});
    setFormError(null);
    setPending(true);

    try {
      const saved = await callApi<BatchResponse>('POST', '/batches', checked.value);
      onSaved(saved);
      onOpenChange(false);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409 && /batch code/i.test(error.message)) {
        setErrors({ batchCode: error.message });
      } else if (error instanceof ApiError && error.status === 0) {
        setFormError(error.message);
      } else if (error instanceof ApiError && error.message) {
        setFormError(error.message);
      } else {
        setFormError('Could not record goods received. Check the fields and try again.');
      }
    } finally {
      setPending(false);
    }
  }

  const missingDependencies = activeProducts.length === 0 || activeSuppliers.length === 0;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Record goods received"
      description="Log a delivered batch with quantity, purchase cost, production date, and expiry date."
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex max-h-[75vh] flex-col gap-3 overflow-y-auto pr-1"
      >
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
            onChange={(e) => setField('productId', e.target.value)}
            aria-invalid={errors.productId ? true : undefined}
            className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
          >
            {activeProducts.length === 0 ? (
              <option value="">No active products available</option>
            ) : (
              activeProducts.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} ({product.sku} · {product.unitType === 'weight' ? 'kg' : 'packs'})
                </option>
              ))
            )}
          </select>
          {errors.productId ? <p className="text-caption text-alarm">{errors.productId}</p> : null}
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={supplierSelectId} className="text-body font-semibold text-charcoal">
            Supplier
            <span className="ml-2 text-caption font-normal text-stone">
              <span aria-hidden="true">*</span> required
            </span>
          </label>
          <select
            id={supplierSelectId}
            value={values.supplierId}
            onChange={(e) => setField('supplierId', e.target.value)}
            aria-invalid={errors.supplierId ? true : undefined}
            className="h-11 rounded-control border border-sand bg-white px-3 text-body text-charcoal focus:outline-2 focus:outline-brand"
          >
            {activeSuppliers.length === 0 ? (
              <option value="">No active suppliers available</option>
            ) : (
              activeSuppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name} ({supplier.code})
                </option>
              ))
            )}
          </select>
          {errors.supplierId ? (
            <p className="text-caption text-alarm">{errors.supplierId}</p>
          ) : null}
        </div>

        <FormField
          label="Batch code"
          placeholder="Optional — auto-generated if left blank"
          helperText="Uppercase letters, digits, and hyphens only (for example B-20261207-001)"
          value={values.batchCode}
          onChange={(e) => setField('batchCode', e.target.value)}
          error={errors.batchCode}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label={`Quantity received (${unitWord})`}
            required
            inputMode="numeric"
            placeholder="50"
            value={values.qtyReceived}
            onChange={(e) => setField('qtyReceived', e.target.value)}
            error={errors.qtyReceived}
          />
          <FormField
            label={`Purchase price per ${selectedProduct?.unitType === 'weight' ? 'kg' : 'pack'} (Rs)`}
            required
            inputMode="decimal"
            placeholder="240.00"
            value={values.purchasePrice}
            onChange={(e) => setField('purchasePrice', e.target.value)}
            error={errors.purchasePrice}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="Production date"
            required
            type="date"
            value={values.productionDate}
            onChange={(e) => setField('productionDate', e.target.value)}
            error={errors.productionDate}
          />
          <FormField
            label="Expiry date"
            required
            type="date"
            value={values.expiryDate}
            onChange={(e) => setField('expiryDate', e.target.value)}
            error={errors.expiryDate}
          />
        </div>

        <label htmlFor={heldId} className="mt-1 flex items-start gap-2 text-body text-charcoal">
          <input
            id={heldId}
            type="checkbox"
            checked={values.held}
            onChange={(e) => setField('held', e.target.checked)}
            className="mt-1 size-4"
          />
          <span>
            Place batch on hold
            <span className="block text-caption text-stone">
              Held batches are excluded from sale until released on the batch detail screen.
            </span>
          </span>
        </label>

        <div className="flex flex-col gap-1">
          <label htmlFor={notesId} className="text-body font-semibold text-charcoal">
            Intake notes
          </label>
          <textarea
            id={notesId}
            rows={2}
            placeholder="Condition on arrival, invoice reference, or storage note"
            value={values.notes}
            onChange={(e) => setField('notes', e.target.value)}
            className="rounded-control border border-sand bg-white px-3 py-2 text-body text-charcoal placeholder:text-stone focus:outline-2 focus:outline-brand"
          />
          {errors.notes ? <p className="text-caption text-alarm">{errors.notes}</p> : null}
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
          {missingDependencies ? (
            <Button
              type="submit"
              disabled
              disabledReason="Need at least one active product and active supplier."
            >
              Record batch
            </Button>
          ) : (
            <Button type="submit" loading={pending} loadingLabel="Saving…">
              Record batch
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
