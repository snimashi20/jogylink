// One file per table. Each module owner adds only their own tables here.
// M1
export * from './user';
export * from './product';
export * from './setting';
// M4
export * from './route';
export * from './shop';
// M8
export * from './web-order';
// M2: supplier, batch
// M3: purchase_order
// M4: stock, shop, route
// M5: sale, sale_line
export * from './sale';
// M6: credit_entry
// M7: return
