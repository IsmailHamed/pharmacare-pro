import { StateCreator } from "zustand";
import {
  ProductEntity,
  CartItemEntity,
  HeldInvoiceEntity,
  ControlledDrugMeta,
  DrugInteractionAlert,
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderDispatchChannel,
  ControlledDrugLogEntity,
  CashExpenseEntity,
  ShiftSummaryEntity,
  SyncQueueItemEntity,
  LedgerPaymentEntity,
  PharmacySettingsEntity,
  UserEntity,
  SupplierEntity,
  PurchaseReturnEntity,
  PurchaseReturnSettlementMode,
  StocktakeSessionEntity,
  StocktakeScopeType,
} from "../../domain/entities";

import {
  InvoiceEntity,
  InvoicePaymentMode,
} from "../../domain/entities/Invoice";
import { PurchaseReturnLineInput } from "../use-cases/CreatePurchaseReturnUseCase";
import { PurchaseLineInput } from "../use-cases/AddPurchaseWithBonus";
import { AutoBackupTrigger } from "../../infrastructure/backup/AutoBackupService";
import { SQLiteProductRepository } from "../../infrastructure/persistence/SQLiteProductRepository";
import { SQLiteBatchRepository } from "../../infrastructure/persistence/SQLiteBatchRepository";
import { SQLiteInvoiceRepository } from "../../infrastructure/persistence/SQLiteInvoiceRepository";
import { SQLiteUserRepository } from "../../infrastructure/persistence/SQLiteUserRepository";
import { SQLiteSupplierRepository } from "../../infrastructure/persistence/SQLiteSupplierRepository";
import { SQLitePurchaseOrderRepository } from "../../infrastructure/persistence/SQLitePurchaseOrderRepository";
import { SQLiteStocktakeRepository } from "../../infrastructure/persistence/SQLiteStocktakeRepository";

export const productRepo = new SQLiteProductRepository();
export const batchRepo = new SQLiteBatchRepository();
export const invoiceRepo = new SQLiteInvoiceRepository();
export const userRepo = new SQLiteUserRepository();
export const supplierRepo = new SQLiteSupplierRepository();
export const purchaseOrderRepo = new SQLitePurchaseOrderRepository();
export const stocktakeRepo = new SQLiteStocktakeRepository();

/**
 * بيانات بند واحد عند إنشاء أمر شراء جديد من دفتر النواقص
 */
export interface PurchaseOrderLineDraftInput {
  product: ProductEntity;
  orderedPacks: number;
}

/**
 * بيانات إنشاء أمر شراء جديد لمستودع محدد
 */
export interface CreatePurchaseOrderInput {
  supplierId?: string;
  supplierName: string;
  supplierPhone?: string;
  salesRepName?: string;
  notes?: string;
  items: PurchaseOrderLineDraftInput[];
}

/**
 * بيانات فتح جلسة جرد فعلي جديدة (Cycle Stocktake)
 */
export interface CreateStocktakeSessionInput {
  title: string;
  scopeType: StocktakeScopeType;
  scopeCategory?: string;
  productIds?: string[];
  recordLossInFinance?: boolean;
  notes?: string;
}

export interface PosState {
  // البيانات المتزامنة مع SQLite المحلي
  products: ProductEntity[];
  invoices: InvoiceEntity[];
  purchaseInvoices: PurchaseInvoiceEntity[];
  purchaseReturns: PurchaseReturnEntity[];
  purchaseOrders: PurchaseOrderEntity[];
  stocktakeSessions: StocktakeSessionEntity[];
  controlledLogs: ControlledDrugLogEntity[];
  expenses: CashExpenseEntity[];
  shifts: ShiftSummaryEntity[];
  syncQueue: SyncQueueItemEntity[];
  ledgerPayments: LedgerPaymentEntity[];
  suppliers: SupplierEntity[];
  settings: PharmacySettingsEntity;

  // أمر الشراء المحدّد حالياً للتحويل إلى شاشة إدخال فاتورة الشراء (استلام بنقرة واحدة)
  pendingOrderForInvoice: PurchaseOrderEntity | null;

  // حالة نقطة البيع (POS State)
  cart: CartItemEntity[];
  heldInvoices: HeldInvoiceEntity[];
  interactionAlerts: DrugInteractionAlert[];
  invoiceMode: "SALE" | "RETURN";
  returnSourceInvoiceId: string | null;
  paymentMode: InvoicePaymentMode;
  splitCashAmount: number;
  discountPercent: number;
  customerName: string;
  selectedProductForAlternatives: ProductEntity | null;
  pendingControlledItem: {
    product: ProductEntity;
    unit: "pack" | "strip";
  } | null;
  lastPrintedInvoice: InvoiceEntity | null;
  notification: {
    type: "success" | "error" | "warning" | "info";
    message: string;
  } | null;

  users: UserEntity[];
  currentUser: UserEntity | null;
  isStartupPinUnlocked: boolean;
  activeRole: "CASHIER" | "ADMIN"; // قيمة مستنتجة ديناميكياً للتوافق مع الكود السابق

  // الإجراءات الأساسية (Actions)
  loadInitialData: () => Promise<void>;
  updatePharmacySettings: (newSettings: PharmacySettingsEntity) => void;
  setNotification: (
    notification: {
      type: "success" | "error" | "warning" | "info";
      message: string;
    } | null,
  ) => void;
  setInvoiceMode: (mode: "SALE" | "RETURN") => void;
  toggleReturnMode: () => void;
  setPaymentMode: (mode: InvoicePaymentMode) => void;
  setSplitCashAmount: (amount: number) => void;
  setDiscountPercent: (percent: number) => void;
  setCustomerName: (name: string) => void;
  setSelectedProductForAlternatives: (product: ProductEntity | null) => void;
  setPendingControlledItem: (
    pending: { product: ProductEntity; unit: "pack" | "strip" } | null,
  ) => void;
  setLastPrintedInvoice: (invoice: InvoiceEntity | null) => void;

  // إجراءات السلة والبيع والباركود والمرتجع
  requestAddToCart: (product: ProductEntity, unit: "pack" | "strip") => void;
  addToCart: (
    product: ProductEntity,
    unit: "pack" | "strip",
    meta?: ControlledDrugMeta,
  ) => void;
  updateCartQty: (cartKey: string, delta: number) => void;
  toggleCartItemUnit: (cartKey: string) => void;
  removeFromCart: (cartKey: string) => void;
  clearCart: () => void;
  holdCurrentInvoice: (customerName?: string) => void;
  resumeInvoice: (invoiceId: string) => void;
  completeCheckout: () => Promise<InvoiceEntity | null>;
  handleBarcodeScan: (rawBarcode: string) => boolean;
  loadInvoiceForReturn: (invoiceQuery: string) => boolean;

  // إجراءات المشتريات والبونص
  createPurchaseWithBonus: (
    supplierName: string,
    supplierInvoiceNumber: string,
    paymentMode: "CASH" | "CREDIT",
    lines: PurchaseLineInput[],
    purchaseOrderId?: string,
  ) => Promise<PurchaseInvoiceEntity>;

  createPurchaseReturn: (params: {
    supplierId?: string;
    supplierName: string;
    sourcePurchaseInvoiceId?: string;
    settlementMode: PurchaseReturnSettlementMode;
    lines: PurchaseReturnLineInput[];
    notes?: string;
  }) => Promise<PurchaseReturnEntity | null>;

  // إجراءات دورة أوامر الشراء (Purchase Orders Lifecycle)
  setPendingOrderForInvoice: (order: PurchaseOrderEntity | null) => void;
  loadPurchaseOrders: () => Promise<void>;
  createPurchaseOrdersBatch: (
    ordersInput: CreatePurchaseOrderInput[],
  ) => Promise<PurchaseOrderEntity[]>;
  updatePurchaseOrderItems: (
    orderId: string,
    updatedItems: { itemId: string; orderedPacks: number }[],
    notes?: string,
    addedItems?: PurchaseOrderLineDraftInput[],
  ) => Promise<void>;
  markPurchaseOrderSent: (
    orderId: string,
    channel?: PurchaseOrderDispatchChannel,
  ) => Promise<void>;
  cancelPurchaseOrder: (orderId: string) => Promise<void>;
  deleteDraftPurchaseOrder: (orderId: string) => Promise<void>;

  // إجراءات المخزون والتسعير الجماعي وتسوية الجرد
  addNewProduct: (product: Omit<ProductEntity, "id">) => Promise<void>;
  updateProductDetails: (
    productId: string,
    patch: Partial<
      Pick<
        ProductEntity,
        | "barcode"
        | "name"
        | "secondaryName"
        | "scientificName"
        | "category"
        | "packPrice"
        | "weightedCostPrice"
        | "stripsPerPack"
        | "minLimit"
        | "isControlled"
        | "isColdChain"
        | "defaultDosage"
      >
    >,
  ) => Promise<void>;
  importProductsBatch: (products: ProductEntity[]) => Promise<number>;
  applyBulkPricing: (
    percentChange: number,
    categoryFilter?: string,
  ) => Promise<void>;
  adjustProductStock: (params: {
    productId: string;
    actualPacks: number;
    actualLooseStrips: number;
    targetBatchId: string;
    reason: "STOCKTAKING" | "DAMAGED" | "EXPIRED" | "SHORTAGE";
    notes: string;
    recordLossInFinance: boolean;
  }) => Promise<void>;

  // إجراءات جلسات الجرد الفعلي المنظّم (Cycle Stocktake)
  loadStocktakeSessions: () => Promise<void>;
  createStocktakeSession: (
    input: CreateStocktakeSessionInput,
  ) => Promise<StocktakeSessionEntity | null>;
  updateStocktakeItemCount: (params: {
    sessionId: string;
    productId: string;
    countedPacks: number;
    countedLooseStrips: number;
    notes?: string;
  }) => Promise<void>;
  addProductToStocktakeSession: (
    sessionId: string,
    productId: string,
    initialCountedPacks?: number,
  ) => Promise<boolean>;
  completeStocktakeSession: (
    sessionId: string,
    options?: { recordLossInFinance?: boolean; notes?: string },
  ) => Promise<StocktakeSessionEntity | null>;
  cancelStocktakeSession: (sessionId: string) => Promise<void>;
  deleteStocktakeSession: (sessionId: string) => Promise<void>;

  // إجراءات الصندوق والوردية (Cash Drawer & Shift)
  addCashExpense: (
    title: string,
    category: CashExpenseEntity["category"],
    amount: number,
    notes?: string,
  ) => Promise<void>;
  closeCurrentShift: (
    actualDrawerCash: number,
    safeDropAmount?: number,
  ) => Promise<void>;
  openNewShift: (
    pharmacistName: string,
    openingBalance: number,
  ) => Promise<void>;

  // إجراءات المزامنة السحابية والنسخ الاحتياطي المحلي والتلقائي
  syncPendingBatchToCloud: () => Promise<{
    syncedCount: number;
    batchId: string;
  }>;
  exportDatabaseBackup: () => void;
  restoreDatabaseBackup: (file: File) => Promise<void>;
  createAutoBackupSnapshot: (
    trigger?: AutoBackupTrigger,
    silent?: boolean,
  ) => Promise<boolean>;
  restoreAutoBackupSnapshot: (fileName: string) => Promise<void>;
  checkAndRunScheduledAutoBackup: () => Promise<void>;
  resetDemoDatabase: () => Promise<void>;

  recordLedgerPayment: (
    partyType: "CUSTOMER" | "SUPPLIER",
    partyName: string,
    amount: number,
    notes?: string,
  ) => Promise<void>;

  // إجراءات إدارة المستخدمين والصلاحيات (RBAC)
  loadUsers: () => Promise<void>;
  addOrUpdateUser: (user: UserEntity) => Promise<void>;
  toggleUserStatus: (userId: string) => Promise<void>;
  loginWithPinOrBarcode: (credential: string) => Promise<boolean>;
  lockScreen: () => void;
  // إجراءات إدارة دليل المستودعات والموردين
  loadSuppliers: () => Promise<void>;
  addOrUpdateSupplier: (supplier: SupplierEntity) => Promise<boolean>;
  toggleSupplierStatus: (supplierId: string) => Promise<void>;
}

export type PosSlice<T> = StateCreator<PosState, [], [], T>;
