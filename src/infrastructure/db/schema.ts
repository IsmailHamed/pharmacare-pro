import {
  sqliteTable,
  text,
  integer,
  real,
  index,
} from "drizzle-orm/sqlite-core";

// ==========================================
// 1. جدول الأدوية (Products Table)
// ==========================================
export const productsTable = sqliteTable("products", {
  id: text("id").primaryKey(), // UUID v4
  barcode: text("barcode").notNull().unique(),
  catalogSourceId: integer("catalog_source_id"),
  name: text("name").notNull(),
  secondaryName: text("secondary_name"),
  scientificName: text("scientific_name").notNull(),
  category: text("category").notNull().default("عام"),
  packPrice: real("pack_price").notNull(),
  weightedCostPrice: real("weighted_cost_price").notNull(),
  stripsPerPack: integer("strips_per_pack").notNull().default(1),
  stockPacks: integer("stock_packs").notNull().default(0),
  stockLooseStrips: integer("stock_loose_strips").notNull().default(0),
  minLimit: integer("min_limit").notNull().default(5),
  isControlled: integer("is_controlled", { mode: "boolean" })
    .notNull()
    .default(false),
  isColdChain: integer("is_cold_chain", { mode: "boolean" })
    .notNull()
    .default(false),
  defaultDosage: text("default_dosage"),

  // حقول التوسع المستقبلي الصامتة (Multi-Tenancy)
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
  updatedAt: text("updated_at").notNull(),
});

// ==========================================
// 2. جدول الدفعات والصلاحيات (Batches Table - FIFO)
// ==========================================
export const batchesTable = sqliteTable("batches", {
  id: text("id").primaryKey(), // UUID v4
  productId: text("product_id")
    .notNull()
    .references(() => productsTable.id, { onDelete: "cascade" }), // ربط بالدواء
  batchNumber: text("batch_number").notNull(),
  expiryDate: text("expiry_date").notNull(), // صيغة YYYY-MM-DD
  qtyPacks: integer("qty_packs").notNull(),

  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 3. جدول فواتير المبيعات والمرتجعات (Invoices Table)
// ==========================================
export const invoicesTable = sqliteTable("invoices", {
  id: text("id").primaryKey(), // UUID v4
  type: text("type").notNull(), // SALE | RETURN
  paymentMode: text("payment_mode").notNull(), // CASH | CREDIT | SPLIT
  customerName: text("customer_name").notNull(),
  subtotal: real("subtotal").notNull(),
  discountPercent: real("discount_percent").notNull().default(0),
  totalAmount: real("total_amount").notNull(),
  totalCostAmount: real("total_cost_amount").notNull().default(0),
  netProfit: real("net_profit").notNull().default(0),
  itemsJson: text("items_json").notNull(),
  createdAt: text("created_at").notNull(),
  shiftId: text("shift_id"),
  performedByUserId: text("performed_by_user_id"),
  performedByName: text("performed_by_name"),
  returnSourceInvoiceId: text("return_source_invoice_id"),
  cashPaidAmount: real("cash_paid_amount"),
  creditAmount: real("credit_amount"),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 4. جدول فواتير المشتريات والبونص (Purchase Invoices Table)
// ==========================================
export const purchaseInvoicesTable = sqliteTable("purchase_invoices", {
  id: text("id").primaryKey(), // UUID v4
  supplierName: text("supplier_name").notNull(),
  supplierInvoiceNumber: text("supplier_invoice_number").notNull(),
  paymentMode: text("payment_mode").notNull(), // CASH | CREDIT
  totalAmount: real("total_amount").notNull(),
  totalBonusValue: real("total_bonus_value").notNull().default(0),
  itemsJson: text("items_json").notNull(),
  purchaseOrderId: text("purchase_order_id"),
  createdAt: text("created_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 5. جدول دفتر الأدوية المراقبة والنفسية (Controlled Drug Logs)
// ==========================================
export const controlledDrugLogsTable = sqliteTable("controlled_drug_logs", {
  id: text("id").primaryKey(), // UUID v4
  invoiceId: text("invoice_id").notNull(),
  productId: text("product_id").notNull(),
  productName: text("product_name").notNull(),
  scientificName: text("scientific_name").notNull(),
  barcode: text("barcode").notNull(),
  unit: text("unit").notNull(),
  qty: integer("qty").notNull(),
  batchNumber: text("batch_number").notNull(),
  patientName: text("patient_name").notNull(),
  nationalId: text("national_id").notNull(),
  doctorName: text("doctor_name").notNull(),
  prescriptionId: text("prescription_id").notNull(),
  dispensedAt: text("dispensed_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 6. جدول المصاريف النثرية (Petty Cash Expenses Table)
// ==========================================
export const cashExpensesTable = sqliteTable("cash_expenses", {
  id: text("id").primaryKey(), // UUID v4
  title: text("title").notNull(),
  category: text("category").notNull(),
  amount: real("amount").notNull(),
  notes: text("notes"),
  shiftId: text("shift_id").notNull(),
  performedByUserId: text("performed_by_user_id"),
  performedByName: text("performed_by_name"),
  createdAt: text("created_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 7. جدول الورديات والصندوق (Shifts Table)
// ==========================================
export const shiftsTable = sqliteTable("shifts", {
  id: text("id").primaryKey(),
  pharmacistName: text("pharmacist_name").notNull(),
  openedByUserId: text("opened_by_user_id"),
  openedAt: text("opened_at").notNull(),
  closedAt: text("closed_at"),
  closedByUserId: text("closed_by_user_id"),
  closedByName: text("closed_by_name"),
  status: text("status").notNull(), // OPEN | CLOSED
  openingBalance: real("opening_balance").notNull(),
  cashSalesTotal: real("cash_sales_total").notNull().default(0),
  creditSalesTotal: real("credit_sales_total").notNull().default(0),
  returnsTotal: real("returns_total").notNull().default(0),
  creditReturnsTotal: real("credit_returns_total").notNull().default(0),
  debtCollectionsTotal: real("debt_collections_total").notNull().default(0),
  supplierPaymentsTotal: real("supplier_payments_total").notNull().default(0),
  supplierRefundsTotal: real("supplier_refunds_total").notNull().default(0),
  cashPurchasesTotal: real("cash_purchases_total").notNull().default(0),
  pettyCashTotal: real("petty_cash_total").notNull().default(0),
  expectedDrawerCash: real("expected_drawer_cash").notNull().default(0),
  actualDrawerCash: real("actual_drawer_cash"),
  variance: real("variance"),
  safeDropAmount: real("safe_drop_amount").default(0),
  nextShiftFloat: real("next_shift_float").default(0),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 8. جدول طابور المزامنة السحابية (Offline Sync Queue Table)
// ==========================================
export const syncQueueTable = sqliteTable("sync_queue", {
  id: text("id").primaryKey(), // UUID v4
  entityType: text("entity_type").notNull(),
  operation: text("operation").notNull(), // INSERT | UPDATE | DELETE
  recordId: text("record_id").notNull(),
  payload: text("payload").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
  status: text("status").notNull().default("PENDING"), // PENDING | SYNCED | FAILED
  createdAt: text("created_at").notNull(),
  syncedAt: text("synced_at"),
});

// ==========================================
// 9. جدول سندات القبض والصرف لدفتر الديون (Ledger Payments Table)
// ==========================================
export const ledgerPaymentsTable = sqliteTable("ledger_payments", {
  id: text("id").primaryKey(),
  partyType: text("party_type").notNull(), // CUSTOMER | SUPPLIER
  partyName: text("party_name").notNull(),
  amount: real("amount").notNull(),
  notes: text("notes"),
  shiftId: text("shift_id"),
  performedByUserId: text("performed_by_user_id"),
  performedByName: text("performed_by_name"),
  createdAt: text("created_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 10. جدول إعدادات الصيدلية والطابعة (Pharmacy Settings Table)
// ==========================================
export const pharmacySettingsTable = sqliteTable("pharmacy_settings", {
  id: text("id").primaryKey(),
  payload: text("payload").notNull(),
  updatedAt: text("updated_at").notNull(),
});

// ==========================================
// 11. جدول المستخدمين والصلاحيات (Users / RBAC Table)
// ==========================================
export const usersTable = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role").notNull(), // "ADMIN" | "PHARMACIST" | "CASHIER"
  pinCode: text("pin_code").notNull().unique(),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  permissionsJson: text("permissions_json").notNull(),
  createdAt: text("created_at").notNull(),
});

// ==========================================
// 12. جدول المستودعات والموردين (Suppliers / Warehouses Table)
// ==========================================
export const suppliersTable = sqliteTable("suppliers", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  phone: text("phone"),
  salesRepName: text("sales_rep_name"),
  notes: text("notes"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 13. جدول أوامر الشراء (Purchase Orders Table)
// ==========================================
export const purchaseOrdersTable = sqliteTable("purchase_orders", {
  id: text("id").primaryKey(),
  supplierId: text("supplier_id"),
  supplierName: text("supplier_name").notNull(),
  supplierPhone: text("supplier_phone"),
  salesRepName: text("sales_rep_name"),
  status: text("status").notNull(), // DRAFT | SENT | PARTIAL | RECEIVED | CANCELLED
  itemsJson: text("items_json").notNull(),
  totalOrderedPacks: integer("total_ordered_packs").notNull().default(0),
  totalReceivedPacks: integer("total_received_packs").notNull().default(0),
  estimatedTotalAmount: real("estimated_total_amount").notNull().default(0),
  notes: text("notes"),
  dispatchChannel: text("dispatch_channel"),
  sentAt: text("sent_at"),
  completedAt: text("completed_at"),
  cancelledAt: text("cancelled_at"),
  linkedPurchaseInvoiceIdsJson: text("linked_purchase_invoice_ids_json")
    .notNull()
    .default("[]"),
  createdByUserId: text("created_by_user_id"),
  createdByName: text("created_by_name"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 14. جدول مرتجعات المشتريات للمستودعات (Purchase Returns Table)
// ==========================================
export const purchaseReturnsTable = sqliteTable("purchase_returns", {
  id: text("id").primaryKey(),
  supplierId: text("supplier_id"),
  supplierName: text("supplier_name").notNull(),
  sourcePurchaseInvoiceId: text("source_purchase_invoice_id"),
  settlementMode: text("settlement_mode").notNull(), // CREDIT_NOTE | CASH_REFUND
  totalAmount: real("total_amount").notNull(),
  itemsJson: text("items_json").notNull(),
  notes: text("notes"),
  shiftId: text("shift_id"),
  performedByUserId: text("performed_by_user_id"),
  performedByName: text("performed_by_name"),
  createdAt: text("created_at").notNull(),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 15. جدول جلسات الجرد الفعلي المنظّم (Cycle Stocktake Sessions Table)
// ==========================================
export const stocktakeSessionsTable = sqliteTable("stocktake_sessions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  scopeType: text("scope_type").notNull(), // ALL | CATEGORY | LOW_STOCK | NEAR_EXPIRY | CUSTOM
  scopeCategory: text("scope_category"),
  status: text("status").notNull(), // IN_PROGRESS | COMPLETED | CANCELLED
  itemsJson: text("items_json").notNull(),
  totalItemsCount: integer("total_items_count").notNull().default(0),
  countedItemsCount: integer("counted_items_count").notNull().default(0),
  discrepancyItemsCount: integer("discrepancy_items_count")
    .notNull()
    .default(0),
  totalShortageValue: real("total_shortage_value").notNull().default(0),
  totalSurplusValue: real("total_surplus_value").notNull().default(0),
  netVarianceValue: real("net_variance_value").notNull().default(0),
  recordLossInFinance: integer("record_loss_in_finance", { mode: "boolean" })
    .notNull()
    .default(true),
  notes: text("notes"),
  createdByUserId: text("created_by_user_id"),
  createdByName: text("created_by_name"),
  completedByUserId: text("completed_by_user_id"),
  completedByName: text("completed_by_name"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at"),
  cancelledAt: text("cancelled_at"),
  branchId: text("branch_id").notNull().default("MAIN_BRANCH"),
});

// ==========================================
// 16. جدول الكتالوج المرجعي للسوق (Market Catalog - لا يُحمّل في Zustand)
// ==========================================
export const marketCatalogTable = sqliteTable(
  "market_catalog",
  {
    sourceId: integer("source_id").primaryKey(), // مطابق لـ rowid لربط FTS5
    primaryBarcode: text("primary_barcode"),
    secondaryBarcode: text("secondary_barcode"),
    tradeName: text("trade_name").notNull(),
    arabicName: text("arabic_name").notNull().default(""),
    displayName: text("display_name").notNull(),
    scientificName: text("scientific_name").notNull().default(""),
    dosageForm: text("dosage_form").notNull().default(""),
    strength: text("strength").notNull().default(""),
    packSizeLabel: text("pack_size_label").notNull().default(""),
    unitsPerPack: integer("units_per_pack"),
    manufacturerName: text("manufacturer_name").notNull().default(""),
    category: text("category").notNull().default("أدوية"),
    refCostPrice: real("ref_cost_price").notNull().default(0),
    refSalePrice: real("ref_sale_price").notNull().default(0),
    isControlled: integer("is_controlled", { mode: "boolean" })
      .notNull()
      .default(false),
    isColdChain: integer("is_cold_chain", { mode: "boolean" })
      .notNull()
      .default(false),
    needsReview: integer("needs_review", { mode: "boolean" })
      .notNull()
      .default(false),
    searchText: text("search_text").notNull(), // نص مطبّع لتغذية FTS5
    updatedAt: text("updated_at").notNull(),
  },
  (table) => ({
    primaryBarcodeIdx: index("idx_market_catalog_primary_bc").on(
      table.primaryBarcode,
    ),
    categoryIdx: index("idx_market_catalog_category").on(table.category),
  }),
);

// ==========================================
// 17. جدول الباركودات المتعددة للكتالوج (يدعم bc و bc2 معاً)
// ==========================================
export const marketCatalogBarcodesTable = sqliteTable(
  "market_catalog_barcodes",
  {
    barcode: text("barcode").notNull(),
    catalogSourceId: integer("catalog_source_id")
      .notNull()
      .references(() => marketCatalogTable.sourceId, { onDelete: "cascade" }),
    isPrimary: integer("is_primary", { mode: "boolean" })
      .notNull()
      .default(true),
  },
  (table) => ({
    barcodeIdx: index("idx_catalog_barcodes_code").on(table.barcode),
    sourceIdx: index("idx_catalog_barcodes_source").on(table.catalogSourceId),
  }),
);
