import type { StockLocation } from '@jogylink/shared';

/**
 * The fixed parts of the demo data: routes, suppliers, names, and the named SCENARIOS that the
 * team writes tests and demos against. Everything here is fictional sample data — no real shop,
 * supplier or customer.
 *
 * Changing anything in this file changes the shared demo data. Agree it with the team first
 * (see the README): other modules' tests look these rows up by code and SKU.
 */

/** The fixed random seed. Same seed + same SEED_TODAY → identical data on every machine. */
export const DEMO_SEED = 3901;

export interface DemoScale {
  /** Shops, spread evenly over the six routes. */
  shops: number;
  /** Days of van sales history before SEED_TODAY. */
  days: number;
  /** Days of website orders before SEED_TODAY (the website is newer than the vans). */
  webDays: number;
}

export const FULL_SCALE: DemoScale = { shops: 300, days: 400, webDays: 180 };

/**
 * Two lorries, each with three day-routes. Every shop is visited once per 14-day route cycle:
 * lorry A works cycle days 0–2, lorry B cycle days 7–9.
 */
export const DEMO_ROUTES = [
  { code: 'A-D1', name: 'Lorry A · Day 1 — Horana', cycleDay: 0, towns: ['Horana', 'Ingiriya'] },
  {
    code: 'A-D2',
    name: 'Lorry A · Day 2 — Panadura',
    cycleDay: 1,
    towns: ['Panadura', 'Bandaragama'],
  },
  {
    code: 'A-D3',
    name: 'Lorry A · Day 3 — Kalutara',
    cycleDay: 2,
    towns: ['Kalutara', 'Matugama'],
  },
  {
    code: 'B-D1',
    name: 'Lorry B · Day 1 — Avissawella',
    cycleDay: 7,
    towns: ['Avissawella', 'Kosgama'],
  },
  { code: 'B-D2', name: 'Lorry B · Day 2 — Homagama', cycleDay: 8, towns: ['Homagama', 'Padukka'] },
  {
    code: 'B-D3',
    name: 'Lorry B · Day 3 — Kaduwela',
    cycleDay: 9,
    towns: ['Kaduwela', 'Hanwella'],
  },
] as const;

export const DEMO_SUPPLIERS = [
  {
    code: 'SUP-RUHUNU',
    name: 'Ruhunu Sweets (Matara)',
    leadTimeDays: 5,
    quality: 4,
    delivery: 'doorstep',
    active: true,
  },
  {
    code: 'SUP-KANDY',
    name: 'Kandy Hill Confectioners',
    leadTimeDays: 7,
    quality: 5,
    delivery: 'courier',
    active: true,
  },
  {
    code: 'SUP-GALLE',
    name: 'Galle Fort Treats',
    leadTimeDays: 4,
    quality: 3,
    delivery: 'doorstep',
    active: true,
  },
  {
    code: 'SUP-KITHUL',
    name: 'Sabaragamuwa Kithul Producers',
    leadTimeDays: 8,
    quality: 4,
    delivery: 'courier',
    active: true,
  },
  {
    code: 'SUP-HORANA',
    name: 'Horana Home Kitchens',
    leadTimeDays: 2,
    quality: 3,
    delivery: 'doorstep',
    active: true,
  },
  // Kept for history only: older batches came from here, new orders must not go to it.
  {
    code: 'SUP-OLDMILL',
    name: 'Old Mill Sweets',
    leadTimeDays: 6,
    quality: 2,
    delivery: 'doorstep',
    active: false,
  },
] as const satisfies ReadonlyArray<{
  code: string;
  name: string;
  leadTimeDays: number;
  quality: number;
  delivery: 'doorstep' | 'courier';
  active: boolean;
}>;

export const SHOP_OWNER_NAMES = [
  'Sanda',
  'Lakmal',
  'Nimal',
  'Sampath',
  'Gayan',
  'Ruwan',
  'Sisira',
  'Chathura',
  'Dilshan',
  'Kamal',
  'Priyantha',
  'Saman',
  'Upul',
  'Asanka',
  'Mahesh',
  'Nuwan',
  'Thilak',
  'Ajith',
] as const;
export const SHOP_KINDS = [
  'Stores',
  'Grocery',
  'Trade Centre',
  'Mini Mart',
  'Bakery & Stores',
  'Enterprises',
  'Traders',
] as const;
export const CREDIT_LIMITS = ['10000.00', '15000.00', '25000.00', '50000.00'] as const;

export const CUSTOMER_FIRST_NAMES = [
  'Nimali',
  'Kasun',
  'Tharushi',
  'Dinesh',
  'Ishara',
  'Ruwani',
  'Chamara',
  'Sachini',
  'Pradeep',
  'Malsha',
  'Hasini',
  'Supun',
] as const;
export const CUSTOMER_LAST_NAMES = [
  'Perera',
  'Fernando',
  'Silva',
  'Jayasinghe',
  'Bandara',
  'Wijesinghe',
  'Rathnayake',
  'Gunawardena',
] as const;
export const WEB_CITIES = [
  'Colombo',
  'Kandy',
  'Galle',
  'Negombo',
  'Kurunegala',
  'Matara',
  'Gampaha',
  'Jaffna',
] as const;
export const COURIERS = ['Island Express', 'Lanka Parcel Line'] as const;

// ---------------------------------------------------------------------------------------------
// Named scenarios (relative to SEED_TODAY)
// ---------------------------------------------------------------------------------------------

/**
 * One batch at every expiry boundary of the default thresholds (safe ≥ 46 days, watch ≥ 22,
 * act now ≥ 8, blocked ≤ 7), plus a FEFO tie and a held batch. Batch codes end in `-S`, `-TA`
 * and `-TB` so tests can find them. `stock` is where the units sit (loaded through the M4
 * adapter), which also puts stock in all five locations.
 */
export const EXPIRY_SCENARIOS: ReadonlyArray<{
  key: string;
  sku: string;
  daysToExpiry: number;
  held?: boolean;
  label: string;
  stock: Partial<Record<StockLocation, number>>;
}> = [
  {
    key: 'S',
    sku: 'KD-250',
    daysToExpiry: 120,
    label: 'safe, far from expiry',
    stock: { STORE: 80 },
  },
  { key: 'S', sku: 'KD-500', daysToExpiry: 46, label: 'last safe day', stock: { STORE: 30 } },
  { key: 'S', sku: 'AL-12', daysToExpiry: 45, label: 'first watch day', stock: { STORE: 24 } },
  {
    key: 'S',
    sku: 'TG-100',
    daysToExpiry: 22,
    label: 'last watch day',
    stock: { STORE: 40, LORRY: 10 },
  },
  { key: 'S', sku: 'KK-200', daysToExpiry: 21, label: 'first act-now day', stock: { STORE: 18 } },
  { key: 'S', sku: 'KV-10', daysToExpiry: 8, label: 'last act-now day', stock: { LORRY: 12 } },
  {
    key: 'S',
    sku: 'KN-6',
    daysToExpiry: 7,
    label: 'first blocked day',
    stock: { STORE: 10, 'LORRY-QUARANTINE': 2 },
  },
  {
    key: 'S',
    sku: 'MK-8',
    daysToExpiry: 1,
    label: 'expires tomorrow',
    stock: { STORE: 6, LORRY: 4 },
  },
  { key: 'S', sku: 'AS-10', daysToExpiry: 0, label: 'expires today', stock: { STORE: 5 } },
  {
    key: 'S',
    sku: 'AT-10',
    daysToExpiry: -1,
    label: 'expired yesterday',
    stock: { QUARANTINE: 9 },
  },
  {
    key: 'S',
    sku: 'PW-250',
    daysToExpiry: -5,
    label: 'expired five days ago',
    stock: { DISPOSED: 7 },
  },
  // FEFO tie: same product, same expiry — the lower batch id goes first.
  { key: 'TA', sku: 'WT-200', daysToExpiry: 30, label: 'FEFO tie, batch A', stock: { STORE: 15 } },
  { key: 'TB', sku: 'WT-200', daysToExpiry: 30, label: 'FEFO tie, batch B', stock: { STORE: 15 } },
  {
    key: 'S',
    sku: 'BB-300',
    daysToExpiry: 60,
    held: true,
    label: 'held: recall check',
    stock: { STORE: 20 },
  },
];

/**
 * Per-product policy (`product_stock_policy`): the reorder cases, and one product with its own
 * shorter expiry thresholds.
 */
export const POLICY_SCENARIOS: ReadonlyArray<{
  sku: string;
  reorderLevel?: number;
  safetyStock?: number;
  expiry?: { green: number; yellow: number; orange: number };
}> = [
  { sku: 'KD-250', safetyStock: 40 },
  { sku: 'AL-12', safetyStock: 25 },
  // Below its own reorder level, no order placed: the plain reorder case.
  { sku: 'CF-250', reorderLevel: 200, safetyStock: 20 },
  { sku: 'TG-100', reorderLevel: 150, safetyStock: 20 },
  // Short shelf life: its own thresholds.
  { sku: 'PT-100', expiry: { green: 30, yellow: 15, orange: 5 } },
];

/**
 * Purchase orders in every status. `supplier` is the product's main supplier unless given.
 * Days are relative to SEED_TODAY (negative = in the past).
 */
export const PO_SCENARIOS: ReadonlyArray<{
  label: string;
  sku: string;
  qty: number;
  createdDay: number;
  call?: {
    day: number;
    outcome: 'agreed' | 'partly_available' | 'cannot_supply';
    expectedDay?: number;
    notes?: string;
  };
  /** Deliveries: day and quantity (each becomes a batch). */
  receipts?: ReadonlyArray<{ day: number; qty: number }>;
  closedDay?: number;
  cancelled?: { day: number; reason: string };
}> = [
  { label: 'draft: call not made yet', sku: 'KK-200', qty: 150, createdDay: -1 },
  {
    label: 'reorder case: below the reorder point but covered by a confirmed PO',
    sku: 'KD-250',
    qty: 400,
    createdDay: -3,
    call: { day: -3, outcome: 'agreed', expectedDay: 2, notes: 'Usual price, delivery Thursday' },
  },
  {
    label: 'confirmed and overdue',
    sku: 'MP-250',
    qty: 120,
    createdDay: -12,
    call: { day: -12, outcome: 'agreed', expectedDay: -2 },
  },
  {
    label: 'partly received',
    sku: 'AL-12',
    qty: 300,
    createdDay: -20,
    call: {
      day: -20,
      outcome: 'partly_available',
      expectedDay: -13,
      notes: 'Only 180 ready now, rest later',
    },
    receipts: [{ day: -13, qty: 180 }],
  },
  {
    label: 'received in full, with 5 over-received, not yet closed',
    sku: 'LD-10',
    qty: 120,
    createdDay: -9,
    call: { day: -9, outcome: 'agreed', expectedDay: -4 },
    receipts: [{ day: -4, qty: 125 }],
  },
  {
    label: 'closed after full delivery',
    sku: 'CR-150',
    qty: 200,
    createdDay: -40,
    call: { day: -40, outcome: 'agreed', expectedDay: -34 },
    receipts: [{ day: -33, qty: 200 }],
    closedDay: -32,
  },
  {
    label: 'short-closed after a partial delivery',
    sku: 'RA-250',
    qty: 200,
    createdDay: -30,
    call: { day: -30, outcome: 'agreed', expectedDay: -25 },
    receipts: [{ day: -24, qty: 150 }],
    closedDay: -20,
  },
  {
    label: 'cancelled by the owner before the call',
    sku: 'PB-200',
    qty: 90,
    createdDay: -15,
    cancelled: { day: -14, reason: 'Ordered from the wrong supplier' },
  },
  {
    label: 'reorder case: the supplier answered CANNOT_SUPPLY',
    sku: 'NG-150',
    qty: 160,
    createdDay: -2,
    call: { day: -2, outcome: 'cannot_supply', notes: 'Out of stock until next month' },
  },
];
