import {
  CartItemEntity,
  DosageLabelDraft,
  DosageTimingCode,
  InvoiceEntity,
  ProductEntity,
} from "../../domain/entities";
import { formatProductDisplay } from "../../domain/utils/catalogDisplayFormatter";

export type DosageFormGroup =
  | "ORAL_SOLID"
  | "LIQUID"
  | "DROPS"
  | "TOPICAL"
  | "SPRAY"
  | "INJECTION"
  | "SUPPOSITORY"
  | "SACHET"
  | "GENERAL";

export interface DosagePresetOption {
  label: string;
  dosageText: string;
  defaultTiming?: string;
  defaultExtra?: string;
}

export interface DosageTimingOption {
  code: DosageTimingCode;
  label: string;
}

export const DOSAGE_TIMING_OPTIONS: DosageTimingOption[] = [
  { code: "AFTER_MEAL", label: "بعد الطعام" },
  { code: "BEFORE_MEAL", label: "قبل الطعام بنصف ساعة" },
  { code: "WITH_MEAL", label: "مع الطعام" },
  { code: "EMPTY_STOMACH", label: "على معدة فارغة" },
  { code: "BEDTIME", label: "قبل النوم" },
  { code: "AS_NEEDED", label: "عند اللزوم" },
  { code: "ANYTIME", label: "" },
];

export const DOSAGE_DURATION_PRESETS: string[] = [
  "لمدة 3 أيام",
  "لمدة 5 أيام",
  "لمدة 7 أيام",
  "لمدة 10 أيام",
  "لمدة أسبوعين",
  "لمدة شهر",
  "علاج مزمن مستمر",
];

export const DOSAGE_EXTRA_INSTRUCTIONS: string[] = [
  "يُرجّ جيداً قبل الاستعمال",
  "للاستعمال الخارجي فقط",
  "أكمل كامل العبوة حتى لو تحسنت الأعراض",
  "قد يسبب النعاس — تجنّب القيادة",
  "اشرب كوباً كاملاً من الماء",
  "تجنّب التعرّض المباشر للشمس",
];

export const DOSAGE_PRESETS_BY_GROUP: Record<
  DosageFormGroup,
  DosagePresetOption[]
> = {
  ORAL_SOLID: [
    {
      label: "قرص × 1 يومياً",
      dosageText: "قرص واحد مرة يومياً",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "قرص × 2 (كل 12 ساعة)",
      dosageText: "قرص واحد كل 12 ساعة",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "قرص × 3 (كل 8 ساعات)",
      dosageText: "قرص واحد كل 8 ساعات",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "قرص × 4 (كل 6 ساعات)",
      dosageText: "قرص واحد كل 6 ساعات",
      defaultTiming: "عند اللزوم",
    },
    {
      label: "كبسولة × 2 (كل 12 ساعة)",
      dosageText: "كبسولة واحدة كل 12 ساعة",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "نصف قرص يومياً",
      dosageText: "نصف قرص مرة يومياً",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "قرص صباحاً على الريق",
      dosageText: "قرص واحد صباحاً قبل الفطور بنصف ساعة",
      defaultTiming: "على معدة فارغة",
    },
    {
      label: "قرص قبل النوم",
      dosageText: "قرص واحد مساءً قبل النوم",
      defaultTiming: "قبل النوم",
    },
  ],
  LIQUID: [
    {
      label: "5 مل كل 8 ساعات",
      dosageText: "5 مل (ملعقة صغيرة) كل 8 ساعات",
      defaultTiming: "بعد الطعام",
      defaultExtra: "يُرجّ جيداً قبل الاستعمال",
    },
    {
      label: "5 مل كل 12 ساعة",
      dosageText: "5 مل (ملعقة صغيرة) كل 12 ساعة",
      defaultTiming: "بعد الطعام",
      defaultExtra: "يُرجّ جيداً قبل الاستعمال",
    },
    {
      label: "2.5 مل كل 8 ساعات",
      dosageText: "2.5 مل (نصف ملعقة صغيرة) كل 8 ساعات",
      defaultTiming: "بعد الطعام",
      defaultExtra: "يُرجّ جيداً قبل الاستعمال",
    },
    {
      label: "10 مل مرتين يومياً",
      dosageText: "10 مل (ملعقة كبيرة) مرتين يومياً",
      defaultTiming: "بعد الطعام",
      defaultExtra: "يُرجّ جيداً قبل الاستعمال",
    },
    {
      label: "5 مل عند اللزوم",
      dosageText: "5 مل كل 6 ساعات عند اللزوم",
      defaultTiming: "عند اللزوم",
      defaultExtra: "يُرجّ جيداً قبل الاستعمال",
    },
  ],
  DROPS: [
    {
      label: "قطرة × 2 يومياً",
      dosageText: "قطرة واحدة مرتين يومياً",
    },
    {
      label: "قطرتان كل 8 ساعات",
      dosageText: "قطرتان كل 8 ساعات في الجهة المصابة",
    },
    {
      label: "قطرة كل 6 ساعات",
      dosageText: "قطرة واحدة كل 6 ساعات",
    },
    {
      label: "قطرة قبل النوم",
      dosageText: "قطرة واحدة مساءً قبل النوم",
      defaultTiming: "قبل النوم",
    },
    {
      label: "10 نقاط فموية × 3",
      dosageText: "10 نقاط عن طريق الفم 3 مرات يومياً",
    },
  ],
  TOPICAL: [
    {
      label: "دهن × 2 يومياً",
      dosageText: "دهن طبقة رقيقة مرتين يومياً",
      defaultExtra: "للاستعمال الخارجي فقط",
    },
    {
      label: "دهن × 3 يومياً",
      dosageText: "دهن موضعي 3 مرات يومياً",
      defaultExtra: "للاستعمال الخارجي فقط",
    },
    {
      label: "دهن مساءً قبل النوم",
      dosageText: "دهن طبقة رقيقة مرة واحدة مساءً",
      defaultTiming: "قبل النوم",
      defaultExtra: "للاستعمال الخارجي فقط",
    },
  ],
  SPRAY: [
    {
      label: "بخة بكل فتحة × 2",
      dosageText: "بخة واحدة في كل فتحة أنف مرتين يومياً",
    },
    {
      label: "بختان عند اللزوم",
      dosageText: "بختان عند اللزوم (ضيق النفس)",
      defaultTiming: "عند اللزوم",
    },
    {
      label: "بخة صباحاً ومساءً",
      dosageText: "بخة واحدة صباحاً ومساءً",
    },
  ],
  INJECTION: [
    {
      label: "حقنة عضلية يومياً",
      dosageText: "أمبولة واحدة حقناً بالعضل يومياً",
    },
    {
      label: "حقنة كل 12 ساعة",
      dosageText: "حقنة واحدة كل 12 ساعة حسب وصفة الطبيب",
    },
    {
      label: "تحت الجلد حسب الوحدات",
      dosageText: "حقن تحت الجلد حسب عدد الوحدات الموصوفة",
    },
  ],
  SUPPOSITORY: [
    {
      label: "تحميلة كل 8 ساعات",
      dosageText: "تحميلة واحدة كل 8 ساعات عند اللزوم",
      defaultTiming: "عند اللزوم",
    },
    {
      label: "تحميلة مساءً",
      dosageText: "تحميلة واحدة مساءً قبل النوم",
      defaultTiming: "قبل النوم",
    },
  ],
  SACHET: [
    {
      label: "كيس في كوب ماء × 2",
      dosageText: "إذابة كيس واحد في نصف كوب ماء مرتين يومياً",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "كيس يومياً",
      dosageText: "إذابة كيس واحد في كوب ماء مرة يومياً",
      defaultTiming: "بعد الطعام",
    },
  ],
  GENERAL: [
    {
      label: "مرة يومياً",
      dosageText: "جرعة واحدة مرة يومياً",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "مرتين يومياً",
      dosageText: "جرعة واحدة كل 12 ساعة",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "3 مرات يومياً",
      dosageText: "جرعة واحدة كل 8 ساعات",
      defaultTiming: "بعد الطعام",
    },
    {
      label: "حسب إرشادات الطبيب",
      dosageText: "حسب إرشادات الطبيب أو الصيدلي",
    },
  ],
};

/**
 * استنتاج مجموعة الشكل الصيدلاني للدواء لتقديم قوالب جرعات مناسبة تلقائياً
 */
export const inferDosageFormGroup = (
  product: Pick<
    ProductEntity,
    "name" | "secondaryName" | "scientificName" | "category"
  >,
): DosageFormGroup => {
  const text =
    `${product.name || ""} ${product.secondaryName || ""} ${product.scientificName || ""}`.toUpperCase();

  if (/SYR|SUSP|شراب|معلّق|معلق|ORAL SOLUTION|محلول فموي/.test(text)) {
    return "LIQUID";
  }
  if (/EYE_DROP|OTIC_DROP|NASAL_DROP|DROP|قطرة|نقط|نقاط/.test(text)) {
    return "DROPS";
  }
  if (/SPRAY|INHALER|بخاخ|استنشاق|بخّة/.test(text)) {
    return "SPRAY";
  }
  if (/CREAM|OINT|GEL|LOTION|كريم|مرهم|جل|لوشن|دهون/.test(text)) {
    return "TOPICAL";
  }
  if (
    /AMP|VIAL|INJ|INSULIN|أمبول|امبول|فيال|حقن|إبرة|ابرة|إنسولين|انسولين/.test(
      text,
    )
  ) {
    return "INJECTION";
  }
  if (/SUPP|OVULE|تحاميل|تحميلة|بيوض/.test(text)) {
    return "SUPPOSITORY";
  }
  if (/SACHET|EFFERV|أكياس|اكياس|كيس|فوار|فوّار/.test(text)) {
    return "SACHET";
  }
  if (/TAB|CAP|أقراص|اقراص|قرص|كبسول|مضغوطات|حبوب/.test(text)) {
    return "ORAL_SOLID";
  }

  return "ORAL_SOLID";
};

/**
 * جلب قائمة قوالب الجرعات الأنسب للصنف
 */
export const getPresetsForProduct = (
  product: Pick<
    ProductEntity,
    "name" | "secondaryName" | "scientificName" | "category"
  >,
): DosagePresetOption[] => {
  const group = inferDosageFormGroup(product);
  return DOSAGE_PRESETS_BY_GROUP[group] || DOSAGE_PRESETS_BY_GROUP.GENERAL;
};

const getTodayIsoDate = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getNearestBatchExpiry = (product: ProductEntity): string | undefined => {
  const batches = (product.batches || []).filter((b) => b.qtyPacks > 0);
  if (batches.length === 0) return undefined;
  const sorted = [...batches].sort((a, b) =>
    a.expiryDate.localeCompare(b.expiryDate),
  );
  return sorted[0]?.expiryDate;
};

export interface BuildDraftOptions {
  patientName?: string;
  copies?: number;
  dispensedDate?: string;
  idSuffix?: string;
}

/**
 * تحويل صنف دوائي واحد إلى مسودة ملصق جرعة جاهزة للتعديل والطباعة
 */
export const createDosageLabelDraftFromProduct = (
  product: ProductEntity,
  options?: BuildDraftOptions,
): DosageLabelDraft => {
  const display = formatProductDisplay(product);
  const group = inferDosageFormGroup(product);
  const presets =
    DOSAGE_PRESETS_BY_GROUP[group] || DOSAGE_PRESETS_BY_GROUP.GENERAL;
  const fallbackPreset = presets[0];

  const savedDosage = product.defaultDosage?.trim();
  const isSuspension = /SUSP|معلّق|معلق/.test(
    `${product.name} ${product.secondaryName || ""}`.toUpperCase(),
  );

  return {
    id: `lbl-${product.id}${options?.idSuffix ? `-${options.idSuffix}` : ""}`,
    productId: product.id,
    primaryTitle: display.primaryTitle,
    secondaryTitle: display.secondaryTitle || undefined,
    scientificName: display.scientificName || undefined,
    patientName: options?.patientName?.trim() || "",
    dosageText:
      savedDosage || fallbackPreset?.dosageText || "حسب إرشادات الطبيب",
    timingNote: savedDosage ? "" : fallbackPreset?.defaultTiming || "",
    durationText: "",
    extraInstructions: isSuspension
      ? "يُرجّ جيداً قبل الاستعمال"
      : fallbackPreset?.defaultExtra || "",
    isColdChain: display.isColdChain,
    isControlled: Boolean(product.isControlled),
    copies: Math.max(1, Math.min(20, Math.floor(options?.copies ?? 1))),
    dispensedDate: options?.dispensedDate || getTodayIsoDate(),
    expiryDate: getNearestBatchExpiry(product),
  };
};

/**
 * تحويل عناصر السلة الحالية إلى قائمة مسودات ملصقات جرعات (مع دمج الأصناف المكررة بوحدات مختلفة)
 */
export const createDosageLabelDraftsFromCart = (
  cart: CartItemEntity[],
  customerName?: string,
): DosageLabelDraft[] => {
  const byProductId = new Map<
    string,
    { product: ProductEntity; copies: number }
  >();

  for (const item of cart) {
    const existing = byProductId.get(item.product.id);
    const addedCopies = item.unit === "pack" ? Math.max(1, item.qty) : 1;
    if (existing) {
      existing.copies = Math.min(20, existing.copies + addedCopies);
    } else {
      byProductId.set(item.product.id, {
        product: item.product,
        copies: Math.min(20, addedCopies),
      });
    }
  }

  const dispensedDate = getTodayIsoDate();
  const drafts: DosageLabelDraft[] = [];

  byProductId.forEach(({ product, copies }) => {
    drafts.push(
      createDosageLabelDraftFromProduct(product, {
        patientName: customerName,
        copies,
        dispensedDate,
      }),
    );
  });

  return drafts;
};

/**
 * تحويل فاتورة بيع محفوظة إلى مسودات ملصقات جرعات
 */
export const createDosageLabelDraftsFromInvoice = (
  invoice: InvoiceEntity,
): DosageLabelDraft[] => {
  const cleanCustomer =
    invoice.customerName && invoice.customerName !== "عميل نقدي"
      ? invoice.customerName
      : "";
  return createDosageLabelDraftsFromCart(invoice.items, cleanCustomer);
};
