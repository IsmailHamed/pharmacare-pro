export type DosageLabelSize = "50x30" | "50x25" | "40x25" | "60x40";
export type DosageLabelPresetId = DosageLabelSize | "custom";

export type DosageTimingCode =
  | "AFTER_MEAL"
  | "BEFORE_MEAL"
  | "WITH_MEAL"
  | "EMPTY_STOMACH"
  | "BEDTIME"
  | "AS_NEEDED"
  | "ANYTIME";

/**
 * كيان مسودة ملصق الجرعة الحراري (Thermal Dosage Label Draft)
 */
export interface DosageLabelDraft {
  id: string;
  productId: string;
  primaryTitle: string;
  secondaryTitle?: string;
  scientificName?: string;
  patientName?: string;
  dosageText: string;
  timingNote?: string;
  durationText?: string;
  extraInstructions?: string;
  isColdChain: boolean;
  isControlled?: boolean;
  copies: number;
  dispensedDate: string; // YYYY-MM-DD
  expiryDate?: string; // YYYY-MM أو YYYY-MM-DD
}

export interface DosageLabelPrintOptions {
  size?: DosageLabelPresetId;
  widthMm?: number;
  heightMm?: number;
  marginMm?: number;
  fontScale?: number;
  offsetXMm?: number;
  offsetYMm?: number;
  showPharmacyName?: boolean;
  showPharmacyPhone?: boolean;
  showDispensedDate?: boolean;
  showSecondaryTitle?: boolean;
  showScientificName?: boolean;
  showExpiryDate?: boolean;
  showColdChainBanner?: boolean;
  pharmacyName?: string;
  pharmacyPhone?: string;
  calibrationBorder?: boolean;
}

export interface DosageLabelPrintResult {
  ok: boolean;
  printedLabelsCount: number;
  mode:
    | "THERMAL_HTML_PRINT"
    | "DESKTOP_SILENT_IMAGE"
    | "DESKTOP_SILENT_TEXT"
    | "BROWSER_SIMULATED"
    | "ERROR";
  message: string;
}
