// M3 — expiry, reorder and purchase-order components (spec §12). Screens import from here.
export { StageChip, STAGE_STYLE, LOW_STOCK_STYLE, daysLeftText } from './stage-chip';
export {
  MetricCard,
  comparisonTone,
  type MetricCardProps,
  type MetricComparison,
  type MetricDirection,
} from './metric-card';
export {
  AlertPanel,
  ALERT_ACTION_LABEL,
  alertRowFromStockAlert,
  sortAlertRows,
  type AlertPanelAction,
  type AlertPanelProps,
  type AlertPanelRow,
} from './alert-panel';
export {
  SupplierCallCard,
  telHref,
  type SupplierCallCardProps,
  type SupplierCallDetails,
  type SupplierCallResult,
} from './supplier-call-card';
