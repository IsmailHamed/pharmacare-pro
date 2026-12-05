import {
  BarcodeLabelPresetId,
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  DosageLabelPresetId,
  DosageLabelSize,
  PharmacySettingsEntity,
  UnifiedPrintSettings,
} from "../../domain/entities";
import { isTauriDesktop, sqliteRaw } from "../db/connection";
import { SoundFeedbackService } from "../audio/SoundFeedbackService";

const SETTINGS_STORAGE_KEY = "pharmacare_pro_settings_v1";
const POS_LAYOUT_STORAGE_KEY = "pharmacare_pos_layout_mode";

export const DEFAULT_PHARMACY_SETTINGS: PharmacySettingsEntity = {
  pharmacyName: "صيدلية فارماكير برو",
  phone: "011-0000000",
  address: "الشارع العام - المركز الطبي",
  taxNumber: "300000000000003",
  receiptFooter: "نتمنى لكم دوام الصحة والعافية - الأدوية المبردة لا تُستبدل",
  thermalPrinterName: "POS-80-Series",
  cloudSyncUrl: "http://localhost:4000",
  scannerMaxIntervalMs: 45,
  currencySymbol: "",
  onboardingCompleted: false,
  autoLockMinutes: 0,
  defaultPosLayoutMode: "split",
  soundFeedbackEnabled: true,
  autoBackupEnabled: true,
  autoBackupOnShiftClose: true,
  autoBackupIntervalHours: 24,
  autoBackupRetentionCount: 10,
  autoBackupDir: "",
  printTemplates: DEFAULT_UNIFIED_PRINT_SETTINGS,
  autoOpenDosageLabelModal: false,
  showSecondaryNameInPos: true,
};

const clampNum = (
  val: unknown,
  min: number,
  max: number,
  fallback: number,
  step = 0.1,
): number => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  return Math.round(clamped / step) * step;
};

const VALID_DOSAGE_PRESETS: DosageLabelPresetId[] = [
  "50x30",
  "50x25",
  "40x25",
  "60x40",
  "custom",
];

const VALID_BARCODE_PRESETS: BarcodeLabelPresetId[] = [
  "38x25",
  "40x25",
  "50x25",
  "50x30",
  "60x40",
  "custom",
];

const normalizePrintTemplates = (
  raw?: Partial<UnifiedPrintSettings>,
  fallbackReceiptPrinter?: string,
  fallbackAutoOpenDosage?: boolean,
): UnifiedPrintSettings => {
  const r = {
    ...DEFAULT_UNIFIED_PRINT_SETTINGS.receipt,
    ...(raw?.receipt ?? {}),
  };
  const d = {
    ...DEFAULT_UNIFIED_PRINT_SETTINGS.dosage,
    ...(raw?.dosage ?? {}),
  };
  const b = {
    ...DEFAULT_UNIFIED_PRINT_SETTINGS.barcode,
    ...(raw?.barcode ?? {}),
  };

  const dosagePreset: DosageLabelPresetId = VALID_DOSAGE_PRESETS.includes(
    d.preset,
  )
    ? d.preset
    : "50x30";

  const barcodePreset: BarcodeLabelPresetId = VALID_BARCODE_PRESETS.includes(
    b.preset,
  )
    ? b.preset
    : "38x25";

  return {
    receipt: {
      printerName:
        (r.printerName || fallbackReceiptPrinter || "").trim() ||
        "POS-80-Series",
      autoPreviewBeforePrint: r.autoPreviewBeforePrint ?? true,
      paperWidthMm: r.paperWidthMm === 58 ? 58 : 80,
      marginMm: clampNum(r.marginMm, 1, 6, 2.5, 0.5),
      fontScale: clampNum(r.fontScale, 0.85, 1.25, 1, 0.05),
      showPharmacyHeader: r.showPharmacyHeader ?? true,
      showPhone: r.showPhone ?? true,
      showCashierName: r.showCashierName ?? true,
      showItemDiscount: r.showItemDiscount ?? true,
      showBarcodeOnItems: r.showBarcodeOnItems ?? false,
    },
    dosage: {
      printerName: (d.printerName ?? "").trim(),
      autoOpenAfterSale: Boolean(
        d.autoOpenAfterSale ?? fallbackAutoOpenDosage ?? false,
      ),
      preset: dosagePreset,
      widthMm: clampNum(d.widthMm, 20, 100, 50, 1),
      heightMm: clampNum(d.heightMm, 15, 80, 30, 1),
      marginMm: clampNum(d.marginMm, 0.8, 4, 1.8, 0.2),
      fontScale: clampNum(d.fontScale, 0.85, 1.25, 1, 0.05),
      offsetXMm: clampNum(d.offsetXMm, -10, 10, 0, 0.5),
      offsetYMm: clampNum(d.offsetYMm, -10, 10, 0, 0.5),
      showPharmacyName: d.showPharmacyName ?? true,
      showPharmacyPhone: d.showPharmacyPhone ?? true,
      showDispensedDate: d.showDispensedDate ?? true,
      showSecondaryTitle: d.showSecondaryTitle ?? true,
      showScientificName: d.showScientificName ?? false,
      showExpiryDate: d.showExpiryDate ?? true,
      showColdChainBanner: d.showColdChainBanner ?? true,
    },
    barcode: {
      printerName: (b.printerName || "").trim(),
      preset: barcodePreset,
      widthMm: clampNum(b.widthMm, 20, 100, 38, 1),
      heightMm: clampNum(b.heightMm, 15, 80, 25, 1),
      marginMm: clampNum(b.marginMm, 0.8, 4, 1.4, 0.2),
      fontScale: clampNum(b.fontScale, 0.85, 1.25, 1, 0.05),
      offsetXMm: clampNum(b.offsetXMm, -10, 10, 0, 0.5),
      offsetYMm: clampNum(b.offsetYMm, -10, 10, 0, 0.5),
      showPharmacyName: b.showPharmacyName ?? true,
      showPrice: b.showPrice ?? true,
      showExpiry: b.showExpiry ?? true,
      showBarcodeNumber: b.showBarcodeNumber ?? true,
      showDosageLine: b.showDosageLine ?? false,
    },
  };
};

const normalizeSettings = (
  settings: Partial<PharmacySettingsEntity>,
): PharmacySettingsEntity => {
  const merged = {
    ...DEFAULT_PHARMACY_SETTINGS,
    ...settings,
  };

  const printTemplates = normalizePrintTemplates(
    merged.printTemplates,
    merged.thermalPrinterName,
    merged.autoOpenDosageLabelModal,
  );

  const mirroredDosageSize: DosageLabelSize =
    printTemplates.dosage.preset === "50x25" ||
    printTemplates.dosage.preset === "40x25" ||
    printTemplates.dosage.preset === "60x40"
      ? printTemplates.dosage.preset
      : "50x30";

  return {
    pharmacyName:
      (merged.pharmacyName || "").trim() ||
      DEFAULT_PHARMACY_SETTINGS.pharmacyName,
    phone: (merged.phone || "").trim(),
    address: (merged.address || "").trim(),
    taxNumber: (merged.taxNumber || "").trim(),
    receiptFooter: (merged.receiptFooter || "").trim(),
    thermalPrinterName: printTemplates.receipt.printerName,
    cloudSyncUrl:
      (merged.cloudSyncUrl || "").trim().replace(/\/+$/, "") ||
      "http://localhost:4000",
    scannerMaxIntervalMs: Math.max(
      20,
      Math.min(120, Number(merged.scannerMaxIntervalMs) || 45),
    ),
    currencySymbol: (merged.currencySymbol || "").trim().slice(0, 10),
    onboardingCompleted: Boolean(merged.onboardingCompleted),
    autoLockMinutes: Math.max(
      0,
      Math.min(120, Math.round(Number(merged.autoLockMinutes) || 0)),
    ),
    defaultPosLayoutMode:
      merged.defaultPosLayoutMode === "dropdown" ? "dropdown" : "split",
    soundFeedbackEnabled: merged.soundFeedbackEnabled ?? true,
    autoBackupEnabled: merged.autoBackupEnabled ?? true,
    autoBackupOnShiftClose: merged.autoBackupOnShiftClose ?? true,
    autoBackupIntervalHours: Math.max(
      1,
      Math.min(168, Math.round(Number(merged.autoBackupIntervalHours) || 24)),
    ),
    autoBackupRetentionCount: Math.max(
      3,
      Math.min(30, Math.round(Number(merged.autoBackupRetentionCount) || 10)),
    ),
    autoBackupDir: (merged.autoBackupDir || "").trim(),
    lastManualBackupAt: merged.lastManualBackupAt || undefined,
    lastAutoBackupAt: merged.lastAutoBackupAt || undefined,
    printTemplates,
    autoOpenDosageLabelModal: printTemplates.dosage.autoOpenAfterSale,
    showSecondaryNameInPos: merged.showSecondaryNameInPos ?? true,
  };
};

export class SettingsService {
  static getSettings(): PharmacySettingsEntity {
    if (typeof window === "undefined") {
      return DEFAULT_PHARMACY_SETTINGS;
    }
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return DEFAULT_PHARMACY_SETTINGS;
      const parsed = JSON.parse(raw) as Partial<PharmacySettingsEntity>;
      return normalizeSettings(parsed);
    } catch {
      return DEFAULT_PHARMACY_SETTINGS;
    }
  }

  /**
   * استرجاع الإعدادات من ملف SQLite الفعلي (pharmacare.db) عند إقلاع سطح المكتب
   */
  static async syncFromSQLite(): Promise<PharmacySettingsEntity> {
    if (isTauriDesktop() && sqliteRaw) {
      try {
        const rows = await sqliteRaw.select<Record<string, unknown>[]>(
          "SELECT payload FROM pharmacy_settings WHERE id = 'MAIN_SETTINGS' LIMIT 1;",
        );
        if (rows.length > 0 && rows[0].payload) {
          const parsed = JSON.parse(
            String(rows[0].payload),
          ) as Partial<PharmacySettingsEntity>;
          const merged = normalizeSettings(parsed);
          if (typeof window !== "undefined") {
            window.localStorage.setItem(
              SETTINGS_STORAGE_KEY,
              JSON.stringify(merged),
            );
            if (!window.localStorage.getItem(POS_LAYOUT_STORAGE_KEY)) {
              window.localStorage.setItem(
                POS_LAYOUT_STORAGE_KEY,
                merged.defaultPosLayoutMode ?? "split",
              );
            }
          }
          SoundFeedbackService.setEnabled(
            merged.soundFeedbackEnabled ?? true,
            true,
          );
          return merged;
        }
      } catch {
        // fallback to localStorage
      }
    }
    return this.getSettings();
  }

  static saveSettings(
    settings: PharmacySettingsEntity,
  ): PharmacySettingsEntity {
    const clean = normalizeSettings(settings);

    if (typeof window !== "undefined") {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(clean));
      window.localStorage.setItem(
        POS_LAYOUT_STORAGE_KEY,
        clean.defaultPosLayoutMode ?? "split",
      );
    }
    SoundFeedbackService.setEnabled(clean.soundFeedbackEnabled ?? true, true);

    if (isTauriDesktop() && sqliteRaw) {
      void sqliteRaw.execute(
        `INSERT OR REPLACE INTO pharmacy_settings (id, payload, updated_at) VALUES ('MAIN_SETTINGS', $1, $2);`,
        [JSON.stringify(clean), new Date().toISOString()],
      );
    }

    return clean;
  }

  static patchSettings(
    patch: Partial<PharmacySettingsEntity>,
  ): PharmacySettingsEntity {
    const current = this.getSettings();
    return this.saveSettings({
      ...current,
      ...patch,
    });
  }
}
