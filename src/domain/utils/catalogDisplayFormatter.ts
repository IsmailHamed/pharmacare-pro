import {
  CatalogPackSizeUnit,
  MarketCatalogItemEntity,
  ProductEntity,
} from "../entities/Product";

export type CatalogDisplayLocale = "ar" | "en";

const DOSAGE_FORM_LABELS: Record<string, { ar: string; en: string }> = {
  TAB: { ar: "أقراص", en: "Tablets" },
  CAP: { ar: "كبسول", en: "Capsules" },
  SYR: { ar: "شراب", en: "Syrup" },
  SUSP: { ar: "معلّق", en: "Suspension" },
  AMP: { ar: "أمبول", en: "Ampoules" },
  VIAL: { ar: "فيال", en: "Vial" },
  EYE_DROP: { ar: "قطرة عينية", en: "Eye Drops" },
  OTIC_DROP: { ar: "قطرة أذنية", en: "Ear Drops" },
  NASAL_DROP: { ar: "قطرة أنفية", en: "Nasal Drops" },
  ORAL_DROP: { ar: "قطرة فموية", en: "Oral Drops" },
  DROP: { ar: "قطرة", en: "Drops" },
  NASAL_SPRAY: { ar: "بخاخ أنفي", en: "Nasal Spray" },
  SPRAY: { ar: "بخاخ", en: "Spray" },
  CREAM: { ar: "كريم", en: "Cream" },
  OINT: { ar: "مرهم", en: "Ointment" },
  EYE_OINT: { ar: "مرهم عيني", en: "Eye Ointment" },
  GEL: { ar: "جل", en: "Gel" },
  LOTION: { ar: "لوشن", en: "Lotion" },
  SUPP: { ar: "تحاميل", en: "Suppositories" },
  OVULE: { ar: "بيوض مهبلية", en: "Vaginal Ovules" },
  SACHET: { ar: "أكياس / فوار", en: "Sachets" },
  SOLUTION: { ar: "محلول", en: "Solution" },
};

const CATEGORY_LABELS: Record<string, { ar: string; en: string }> = {
  أدوية: { ar: "أدوية", en: "Medicines" },
  "مستلزمات طبية": { ar: "مستلزمات طبية", en: "Medical Supplies" },
  "تجميل وعناية": { ar: "تجميل وعناية", en: "Cosmetics & Care" },
  "رعاية أطفال": { ar: "رعاية أطفال", en: "Baby Care" },
  "عناية شخصية ومتفرقات": { ar: "عناية شخصية ومتفرقات", en: "Personal Care" },
};

const COUNT_UNIT_LABELS: Record<string, { ar: string; en: string }> = {
  TAB: { ar: "قرص", en: "Tabs" },
  CAP: { ar: "كبسولة", en: "Caps" },
  AMP: { ar: "أمبول", en: "Amps" },
  VIAL: { ar: "فيال", en: "Vials" },
  SUPP: { ar: "تحميلة", en: "Supps" },
  OVULE: { ar: "بيضة", en: "Ovules" },
  SACHET: { ar: "كيس", en: "Sachets" },
};

// كلمات دلالية للأدوية الحساسة للحرارة (سلسلة التبريد 2-8°م) كاستنتاج افتراضي قابل للتعديل يدوياً
const COLD_CHAIN_KEYWORDS: string[] = [
  "INSULIN",
  "LANTUS",
  "NOVORAPID",
  "NOVOMIX",
  "HUMALOG",
  "HUMULIN",
  "APIDRA",
  "TOUJEO",
  "TRESIBA",
  "LEVEMIR",
  "MIXTARD",
  "ACTRAPID",
  "INSULATARD",
  "ERYTHROPOIETIN",
  "EPOETIN",
  "DARBEPOETIN",
  "FILGRASTIM",
  "PEGFILGRASTIM",
  "SEMAGLUTIDE",
  "LIRAGLUTIDE",
  "DULAGLUTIDE",
  "TIRZEPATIDE",
  "OZEMPIC",
  "SAXENDA",
  "VICTOZA",
  "MOUNJARO",
  "VACCINE",
  "IMMUNOGLOBULIN",
  "RHOGAM",
  "ANTI-D",
  "INTERFERON",
  "ADALIMUMAB",
  "ETANERCEPT",
  "INFLIXIMAB",
  "RITUXIMAB",
  "BEVACIZUMAB",
  "TRASTUZUMAB",
  "SOMATROPIN",
  "FOLLITROPIN",
  "CHORIOGONADOTROPIN",
  "GONADOTROPHIN",
  "OXYTOCIN",
  "LATANOPROST",
  "CALCITONIN",
  "GLUCAGON",
  "BOTULINUM",
  "TUBERCULIN",
  "COLD CHAIN",
  "إنسولين",
  "انسولين",
  "لقاح",
  "مصل",
  "براد",
  "ثلاجة",
];

export interface FormattedCatalogItemDisplay {
  primaryTitle: string;
  secondaryTitle: string;
  dosageFormLabel: string;
  packSizeFormatted: string;
  categoryLabel: string;
  fullFormattedName: string;
  isColdChain: boolean;
}

export interface FormattedProductDisplay {
  primaryTitle: string;
  secondaryTitle: string;
  scientificName: string;
  isColdChain: boolean;
}

/**
 * استنتاج ما إذا كان الصنف ينتمي لسلسلة التبريد (2-8°م) بناءً على مادته الفعالة أو اسمه
 */
export const inferIsColdChain = (
  scientificName?: string,
  name?: string,
  extraText?: string,
): boolean => {
  const haystack = `${scientificName || ""} ${name || ""} ${extraText || ""}`
    .toUpperCase()
    .trim();
  if (!haystack) return false;
  return COLD_CHAIN_KEYWORDS.some((kw) => haystack.includes(kw));
};

export const formatDosageFormLabel = (
  dosageForm: string,
  locale: CatalogDisplayLocale = "ar",
): string => {
  const key = (dosageForm || "").trim().toUpperCase();
  if (!key) return "";
  return DOSAGE_FORM_LABELS[key]?.[locale] ?? dosageForm.trim();
};

export const formatCategoryLabel = (
  category: string,
  locale: CatalogDisplayLocale = "ar",
): string => {
  const clean = (category || "").trim();
  if (!clean) return locale === "ar" ? "أدوية" : "Medicines";
  return CATEGORY_LABELS[clean]?.[locale] ?? clean;
};

export const formatCatalogPackSize = (
  item: Pick<
    MarketCatalogItemEntity,
    "packSizeValue" | "packSizeUnit" | "packSizeLabel" | "dosageForm"
  >,
  locale: CatalogDisplayLocale = "ar",
): string => {
  const val = item.packSizeValue;
  const unit: CatalogPackSizeUnit = item.packSizeUnit ?? "";

  if (val == null || Number.isNaN(val)) {
    return (item.packSizeLabel || "").trim();
  }

  const numStr = Number.isInteger(val) ? String(val) : String(val);

  if (unit === "ML") {
    return locale === "ar" ? `${numStr} مل` : `${numStr} ml`;
  }
  if (unit === "G") {
    return locale === "ar" ? `${numStr} غ` : `${numStr} g`;
  }
  if (unit === "COUNT") {
    const formKey = (item.dosageForm || "").trim().toUpperCase();
    const unitWord =
      COUNT_UNIT_LABELS[formKey]?.[locale] ??
      (locale === "ar" ? "وحدة" : "Units");
    return `${numStr.trim()} ${unitWord}`;
  }

  return (item.packSizeLabel || numStr).trim();
};

/**
 * بناء بيانات العرض المنظمة وثنائية اللغة لعنصر من دليل السوق
 */
export const formatCatalogItemDisplay = (
  item: MarketCatalogItemEntity,
  locale: CatalogDisplayLocale = "ar",
): FormattedCatalogItemDisplay => {
  const trade = (item.tradeName || "").trim();
  const arabic = (item.arabicName || "").trim();
  const hasDistinctArabic = Boolean(
    arabic && trade && arabic.toLowerCase() !== trade.toLowerCase(),
  );

  const primaryTitle = trade || arabic;
  const secondaryTitle = hasDistinctArabic ? arabic : "";

  const dosageFormLabel = formatDosageFormLabel(item.dosageForm, locale);
  const packSizeFormatted = formatCatalogPackSize(item, locale);
  const categoryLabel = formatCategoryLabel(item.category, locale);

  const parts: string[] = [primaryTitle];
  if (
    item.strength &&
    !primaryTitle.toLowerCase().includes(item.strength.toLowerCase())
  ) {
    parts.push(item.strength);
  }
  if (
    dosageFormLabel &&
    !primaryTitle.toLowerCase().includes(dosageFormLabel.toLowerCase())
  ) {
    parts.push(dosageFormLabel);
  }

  const base = parts.join(" ").trim();
  const fullFormattedName = packSizeFormatted
    ? `${base} (${packSizeFormatted})`
    : base;

  const isColdChain =
    Boolean(item.isColdChain) ||
    inferIsColdChain(
      item.scientificName,
      `${trade} ${arabic}`,
      item.dosageForm,
    );

  return {
    primaryTitle,
    secondaryTitle,
    dosageFormLabel,
    packSizeFormatted,
    categoryLabel,
    fullFormattedName,
    isColdChain,
  };
};

/**
 * تنسيق موحّد لعرض صنف من المخزون المحلي (العنوان الأساسي + العنوان الثانوي ثنائي اللغة + وسم التبريد)
 */
export const formatProductDisplay = (
  product?: Pick<
    ProductEntity,
    "name" | "secondaryName" | "scientificName" | "isColdChain"
  > | null,
): FormattedProductDisplay => {
  if (!product) {
    return {
      primaryTitle: "",
      secondaryTitle: "",
      scientificName: "",
      isColdChain: false,
    };
  }
  const primaryTitle = (product.name || "").trim();
  const rawSecondary = (product.secondaryName || "").trim();
  const secondaryTitle =
    rawSecondary && rawSecondary.toLowerCase() !== primaryTitle.toLowerCase()
      ? rawSecondary
      : "";

  const isColdChain =
    product.isColdChain !== undefined
      ? Boolean(product.isColdChain)
      : inferIsColdChain(
          product.scientificName,
          `${primaryTitle} ${secondaryTitle}`,
        );

  return {
    primaryTitle,
    secondaryTitle,
    scientificName: (product.scientificName || "").trim(),
    isColdChain,
  };
};
