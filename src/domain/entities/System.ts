/**
 * كيان عنصر طابور المزامنة السحابية (Offline-First Sync Queue Record)
 */
import { DosageLabelSize } from "./DosageLabel";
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

export interface PharmacySettingsEntity {
  pharmacyName: string;
  phone: string;
  address: string;
  taxNumber: string;
  receiptFooter: string;
  thermalPrinterName: string;
  cloudSyncUrl: string;
  scannerMaxIntervalMs: number;

  // إعدادات العملة للفواتير والإيصالات
  currencySymbol?: string;

  // إعدادات التشغيل الأولي (First-Run Onboarding)
  onboardingCompleted?: boolean;

  // إعدادات أمان الجلسة: القفل التلقائي برمز PIN بعد فترة الخمول بالدقائق (0 = معطّل)
  autoLockMinutes?: number;

  defaultPosLayoutMode?: "split" | "dropdown";
  soundFeedbackEnabled?: boolean;

  // إعدادات النسخ الاحتياطي التلقائي المحلي (Auto-Backup)
  autoBackupEnabled?: boolean;
  autoBackupOnShiftClose?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupRetentionCount?: number;
  autoBackupDir?: string;
  lastManualBackupAt?: string;
  lastAutoBackupAt?: string;
  // إعدادات ملصقات الجرعات الحرارية والعرض ثنائي اللغة
  dosageLabelSize?: DosageLabelSize;
  dosageLabelPrinterName?: string;
  autoOpenDosageLabelModal?: boolean;
  showSecondaryNameInPos?: boolean;
}
