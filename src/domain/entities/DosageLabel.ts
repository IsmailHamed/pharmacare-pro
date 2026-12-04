export type DosageLabelSize = "50x30" | "40x25" | "60x40";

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
 * يمثل ملصقاً واحداً يُطبع ويُلصق على عبوة الدواء عند الصرف.
 */
export interface DosageLabelDraft {
  id: string;
  productId: string;
  primaryTitle: string;
  secondaryTitle?: string;
  scientificName?: string;
  patientName?: string;
  dosageText: string; // مثال: "قرص واحد كل 8 ساعات" أو "5 مل كل 12 ساعة"
  timingNote?: string; // مثال: "بعد الطعام"
  durationText?: string; // مثال: "لمدة 7 أيام"
  extraInstructions?: string; // مثال: "يُرجّ جيداً قبل الاستعمال"
  isColdChain: boolean;
  isControlled?: boolean;
  copies: number; // عدد الملصقات المطلوب طباعتها لهذا الصنف
  dispensedDate: string; // YYYY-MM-DD
  expiryDate?: string; // تاريخ صلاحية أقرب دفعة (اختياري)
}

export interface DosageLabelPrintOptions {
  size?: DosageLabelSize;
  showSecondaryTitle?: boolean;
  showScientificName?: boolean;
  pharmacyName?: string;
  pharmacyPhone?: string;
}

export interface DosageLabelPrintResult {
  ok: boolean;
  printedLabelsCount: number;
  mode: "THERMAL_HTML_PRINT" | "DESKTOP_SILENT_TEXT" | "BROWSER_SIMULATED" | "ERROR";
  message: string;
}
