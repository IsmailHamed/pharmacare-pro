import { PharmacySettingsEntity } from "../../domain/entities";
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
  dosageLabelSize: "50x30",
  dosageLabelPrinterName: "",
  autoOpenDosageLabelModal: false,
  showSecondaryNameInPos: true,
};

const normalizeSettings = (
  settings: Partial<PharmacySettingsEntity>,
): PharmacySettingsEntity => {
  const merged = {
    ...DEFAULT_PHARMACY_SETTINGS,
    ...settings,
  };

  return {
    pharmacyName:
      (merged.pharmacyName || "").trim() ||
      DEFAULT_PHARMACY_SETTINGS.pharmacyName,
    phone: (merged.phone || "").trim(),
    address: (merged.address || "").trim(),
    taxNumber: (merged.taxNumber || "").trim(),
    receiptFooter: (merged.receiptFooter || "").trim(),
    thermalPrinterName:
      (merged.thermalPrinterName || "").trim() || "POS-80-Series",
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
    dosageLabelSize:
      merged.dosageLabelSize === "40x25" || merged.dosageLabelSize === "60x40"
        ? merged.dosageLabelSize
        : "50x30",
    dosageLabelPrinterName: (merged.dosageLabelPrinterName || "").trim(),
    autoOpenDosageLabelModal: Boolean(merged.autoOpenDosageLabelModal),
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
    // حفظ نسخة دائمة داخل ملف pharmacare.db في ويندوز
    if (isTauriDesktop() && sqliteRaw) {
      void sqliteRaw.execute(
        `INSERT OR REPLACE INTO pharmacy_settings (id, payload, updated_at) VALUES ('MAIN_SETTINGS', $1, $2);`,
        [JSON.stringify(clean), new Date().toISOString()],
      );
    }

    return clean;
  }

  /**
   * تحديث جزئي لبعض حقول الإعدادات (مثل توقيت آخر نسخة احتياطية أو حالة الإعداد الأولي)
   */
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
