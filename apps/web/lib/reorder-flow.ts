import type { PurchaseOrderResponse, StockAlertResponse } from '@jogylink/shared';
import type { SupplierCallResult } from '../components/m3';
import { callApi } from './client-api';

/**
 * What happens when the owner logs the result of a supplier call on the reorder screen (V2 §7:
 * decide → CALL → record). Three API calls, in this order:
 *
 *   1. create the purchase order (a draft), pointing at one open reorder alert of the group
 *   2. log the call on it: `agreed` / `partly_available` confirm it, `cannot_supply` cancels it
 *   3. mark the group's OTHER reorder alerts as answered by this order (a PO carries one alert id;
 *      the API actions that one itself when the call confirms the order)
 *
 * If step 2 fails the draft already exists. The error carries it, so a retry resumes with the
 * same order instead of raising a second one.
 */

export class CallFlowError extends Error {
  constructor(
    message: string,
    /** The draft order created before the failure, when there is one. */
    readonly purchaseOrder: PurchaseOrderResponse | null,
  ) {
    super(message);
  }
}

export interface CallFlowResult {
  purchaseOrder: PurchaseOrderResponse;
  /** Reorder alerts now answered by this order (0 when the supplier could not supply). */
  alertsActioned: number;
  /** Alerts the order was placed for, but that could not be marked; they stay open. */
  alertsNotMarked: number;
}

export async function placeOrderFromCall(
  result: SupplierCallResult,
  openReorderAlerts: readonly StockAlertResponse[],
  resume?: PurchaseOrderResponse | null,
): Promise<CallFlowResult> {
  const alertByProduct = new Map(
    openReorderAlerts
      .filter((a) => a.type === 'reorder' && a.status === 'open')
      .map((a) => [a.productId, a] as const),
  );
  const primary = result.lines.map((l) => alertByProduct.get(l.productId)).find(Boolean) ?? null;

  let po = resume ?? null;
  if (!po) {
    po = await callApi<PurchaseOrderResponse>('POST', '/purchase-orders', {
      supplierId: result.supplierId,
      alertId: primary?.id ?? null,
      lines: result.lines.map((l) => ({
        productId: l.productId,
        orderedQty: l.orderedQty,
        agreedUnitPrice: l.agreedUnitPrice,
      })),
    });
  }

  let logged: PurchaseOrderResponse;
  try {
    logged = await callApi<PurchaseOrderResponse>('PATCH', `/purchase-orders/${po.id}/call-log`, {
      outcome: result.outcome,
      notes: result.notes,
      expectedDate: result.outcome === 'cannot_supply' ? null : result.expectedDate,
      lines:
        result.outcome === 'cannot_supply'
          ? undefined
          : result.lines.map((l) => ({
              poLineId: lineIdFor(po!, l.productId),
              orderedQty: l.orderedQty,
              agreedUnitPrice: l.agreedUnitPrice ?? 0,
            })),
    });
  } catch (err) {
    throw new CallFlowError(
      `Purchase order ${po.poNumber} was created, but the call could not be saved. ` +
        (err instanceof Error && err.message ? err.message : 'Try again.'),
      po,
    );
  }

  if (logged.status === 'cancelled') {
    return { purchaseOrder: logged, alertsActioned: 0, alertsNotMarked: 0 };
  }

  // The API actioned the primary alert when it confirmed the order; answer the rest.
  let actioned = primary ? 1 : 0;
  let notMarked = 0;
  for (const line of result.lines) {
    const alert = alertByProduct.get(line.productId);
    if (!alert || alert.id === primary?.id) continue;
    try {
      await callApi('POST', `/stock-alerts/${alert.id}/outcome`, {
        outcome: 'po_created',
        poId: logged.id,
      });
      actioned += 1;
    } catch {
      notMarked += 1;
    }
  }
  return { purchaseOrder: logged, alertsActioned: actioned, alertsNotMarked: notMarked };
}

function lineIdFor(po: PurchaseOrderResponse, productId: string): string {
  const line = po.lines.find((l) => l.productId === productId);
  if (!line) throw new CallFlowError('The purchase order is missing an item.', po);
  return line.id;
}
