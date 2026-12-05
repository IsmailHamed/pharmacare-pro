import { DosageLabelPresetId } from "./DosageLabel";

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

export type ReceiptPaperWidthMm = 58 | 80;
export type BarcodeLabelPresetId =
  | "38x25"
  | "40x25"
  | "50x25"
  | "50x30"
  | "60x40"
  | "custom";

export interface UnifiedReceiptTemplateSettings {
  printerName: string;
  autoPreviewBeforePrint: boolean;
  paperWidthMm: ReceiptPaperWidthMm;
  marginMm: number;
  fontScale: number;
  showPharmacyHeader: boolean;
  showPhone: boolean;
  showCashierName: boolean;
  showItemDiscount: boolean;
  showBarcodeOnItems: boolean;
}

export interface UnifiedDosageTemplateSettings {
  printerName: string;
  autoOpenAfterSale: boolean;
  preset: DosageLabelPresetId;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  fontScale: number;
  offsetXMm: number;
  offsetYMm: number;
  showPharmacyName: boolean;
  showPharmacyPhone: boolean;
  showDispensedDate: boolean;
  showSecondaryTitle: boolean;
  showScientificName: boolean;
  showExpiryDate: boolean;
  showColdChainBanner: boolean;
}

export interface UnifiedBarcodeTemplateSettings {
  printerName: string;
  preset: BarcodeLabelPresetId;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  fontScale: number;
  offsetXMm: number;
  offsetYMm: number;
  showPharmacyName: boolean;
  showPrice: boolean;
  showExpiry: boolean;
  showBarcodeNumber: boolean;
  showDosageLine: boolean;
}

export interface UnifiedPrintSettings {
  receipt: UnifiedReceiptTemplateSettings;
  dosage: UnifiedDosageTemplateSettings;
  barcode: UnifiedBarcodeTemplateSettings;
}

export const DEFAULT_UNIFIED_PRINT_SETTINGS: UnifiedPrintSettings = {
  receipt: {
    printerName: "POS-80-Series",
    autoPreviewBeforePrint: true,
    paperWidthMm: 80,
    marginMm: 2.5,
    fontScale: 1,
    showPharmacyHeader: true,
    showPhone: true,
    showCashierName: true,
    showItemDiscount: true,
    showBarcodeOnItems: false,
  },
  dosage: {
    printerName: "",
    autoOpenAfterSale: false,
    preset: "50x30",
    widthMm: 50,
    heightMm: 30,
    marginMm: 1.8,
    fontScale: 1,
    offsetXMm: 0,
    offsetYMm: 0,
    showPharmacyName: true,
    showPharmacyPhone: true,
    showDispensedDate: true,
    showSecondaryTitle: true,
    showScientificName: false,
    showExpiryDate: true,
    showColdChainBanner: true,
  },
  barcode: {
    printerName: "",
    preset: "38x25",
    widthMm: 38,
    heightMm: 25,
    marginMm: 1.4,
    fontScale: 1,
    offsetXMm: 0,
    offsetYMm: 0,
    showPharmacyName: true,
    showPrice: true,
    showExpiry: true,
    showBarcodeNumber: true,
    showDosageLine: false,
  },
};

export interface PharmacySettingsEntity {
  pharmacyName: string;
  phone: string;
  address: string;
  taxNumber: string;
  receiptFooter: string;
  thermalPrinterName: string;
  cloudSyncUrl: string;
  scannerMaxIntervalMs: number;

  currencySymbol?: string;
  onboardingCompleted?: boolean;
  autoLockMinutes?: number;
  defaultPosLayoutMode?: "split" | "dropdown";
  soundFeedbackEnabled?: boolean;

  autoBackupEnabled?: boolean;
  autoBackupOnShiftClose?: boolean;
  autoBackupIntervalHours?: number;
  autoBackupRetentionCount?: number;
  autoBackupDir?: string;
  lastManualBackupAt?: string;
  lastAutoBackupAt?: string;

  // مصدر الحقيقة الموحّد لقوالب الطباعة الثلاثة (يُحفظ في SQLite pharmacy_settings.payload)
  printTemplates?: UnifiedPrintSettings;

  autoOpenDosageLabelModal?: boolean;
  showSecondaryNameInPos?: boolean;
}
