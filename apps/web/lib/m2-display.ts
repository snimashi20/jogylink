import type { SupplierDeliveryMethod, UnitType } from '@jogylink/shared';
import type { StatusChipTone } from '@jogylink/ui';

export function deliveryMethodMeta(method: SupplierDeliveryMethod): {
  label: string;
  tone: StatusChipTone;
} {
  return method === 'doorstep'
    ? { label: 'Doorstep', tone: 'info' }
    : { label: 'Courier', tone: 'neutral' };
}

export function qualityRatingMeta(rating: number | null): {
  label: string;
  tone: StatusChipTone;
} {
  if (rating === null) return { label: 'Unrated', tone: 'neutral' };
  if (rating >= 4) return { label: `${rating} / 5`, tone: 'safe' };
  if (rating === 3) return { label: `${rating} / 5`, tone: 'watch' };
  return { label: `${rating} / 5`, tone: 'alarm' };
}

export function formatBatchQty(qty: number, unitType: UnitType): string {
  if (unitType === 'weight') return `${qty} kg`;
  return `${qty} ${qty === 1 ? 'pack' : 'packs'}`;
}

export function formatColomboDateTime(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Colombo',
  });
}
