/**
 * كيان عنصر طابور المزامنة السحابية (Offline-First Sync Queue Record)
 */
export interface SyncQueueItemEntity {
  id: string; // UUID v4
  entityType:
    | "PRODUCT"
    | "BATCH"
    | "INVOICE"
    | "PURCHASE"
    | "PURCHASE_ORDER"
    | "CONTROLLED_LOG"
    | "EXPENSE"
    | "SHIFT"
    | "BULK_PRICING"
    | "LEDGER_PAYMENT"
    | "USER"
    | "SUPPLIER"
    | "PURCHASE_RETURN"
    | "STOCKTAKE";
  operation: "INSERT" | "UPDATE" | "DELETE";
  recordId: string;
  payload: string; // JSON serialized
  branchId: string;
  status: "PENDING" | "SYNCED" | "FAILED";
  createdAt: string;
  syncedAt?: string;
}

/**
 * خيارات تقريب المبالغ المالية في الفواتير والتقارير
 */
export type CurrencyRoundingMode =
  | "EXACT_2_DECIMALS"
  | "NEAREST_0_25"
  | "NEAREST_0_50"
  | "NEAREST_1"
  | "NEAREST_5"
  | "NEAREST_10"
  | "NEAREST_50"
  | "NEAREST_100"
  | "NEAREST_500";

export interface PharmacySettingsEntity {
  pharmacyName: string;
  phone: string;
  address: string;
  taxNumber: string;
  receiptFooter: string;
  thermalPrinterName: string;
  cloudSyncUrl: string;
  scannerMaxIntervalMs: number;

  // إعدادات العملة والتقريب المالي للفواتير والإيصالات
  currencySymbol?: string;
  currencyRoundingMode?: CurrencyRoundingMode;

  // إعدادات التشغيل الأولي (First-Run Onboarding)
  onboardingCompleted?: boolean;

  // إعدادات النسخ الاحتياطي التلقائي المحلي (Auto-Backup)
  autoBackupEnabled?: boolean;
  autoBackupOnShiftClose?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupRetentionCount?: number;
  autoBackupDir?: string;
  lastManualBackupAt?: string;
  lastAutoBackupAt?: string;
}
