/**
 * كيان الدفعة (Batch)
 * يمثل دفعة محددة من دواء معين بتاريخ صلاحية وكمية خاصة بها (لتطبيق نظام FIFO).
 */
export interface BatchEntity {
  id: string;
  productId?: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  qtyPacks: number;
  branchId?: string;
}

/**
 * كيان المنتج/الدواء (Product)
 * يمثل المعرّف الأساسي للدواء في الصيدلية مع حساباته المالية الأساسية.
 */
export interface ProductEntity {
  id: string;
  barcode: string;
  catalogSourceId?: number; // معرّف الصنف في الكتالوج المرجعي لتحديث الأسعار مستقبلاً
  name: string;
  secondaryName?: string; // الاسم الثانوي ثنائي اللغة (عربي/إنجليزي) للعرض والملصقات
  scientificName: string;
  category?: string;
  packPrice: number;
  weightedCostPrice: number; // متوسط التكلفة المرجح (بعد البونص)
  stripsPerPack: number;
  stockPacks: number;
  stockLooseStrips: number;
  minLimit: number;
  isControlled: boolean;
  isColdChain?: boolean; // وسم سلسلة التبريد (يُحفظ في البراد 2-8°م)
  defaultDosage?: string; // الجرعة الافتراضية المحفوظة لتسريع طباعة ملصقات الجرعات
  batches: BatchEntity[];
  branchId?: string;
  updatedAt?: string;
}

/**
 * كيان البيانات الوصفية للأدوية المراقبة والنفسية (Controlled Drugs)
 */
export interface ControlledDrugMeta {
  patientName: string;
  nationalId: string;
  doctorName: string;
  prescriptionId: string;
}

/**
 * تفصيل السحب من الدفعة حسب نظام الوارد أولاً يصرف أولاً (FIFO Allocation)
 */
export interface BatchAllocationEntity {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  deductedPacks: number;
  remainingPacks: number;
}

/**
 * كيان عنصر السلة (CartItem)
 * يمثل دواءً واحداً تم إدراجه في فاتورة البيع (إما علبة أو شريط).
 */
export interface CartItemEntity {
  cartKey: string; // صيغة مميزة: productId-unit لمنع التكرار
  product: ProductEntity;
  unit: "pack" | "strip";
  qty: number;
  unitPrice: number; // السعر المحسوب بناءً على الوحدة
  isControlled: boolean;
  controlledMeta?: ControlledDrugMeta;
  fifoAllocations?: BatchAllocationEntity[];
}

/**
 * كيان الفاتورة المعلقة (Held Invoice)
 */
export interface HeldInvoiceEntity {
  id: string;
  customerName: string;
  items: CartItemEntity[];
  heldAt: string;
}

export type DrugInteractionSeverity = "CONTRAINDICATED" | "HIGH" | "MODERATE";

export type DrugInteractionAlertType =
  | "DDI"
  | "DUPLICATE_INGREDIENT"
  | "THERAPEUTIC_DUPLICATION";

/**
 * كيان التداخل الدوائي (Drug-Drug Interaction Alert)
 */
export interface DrugInteractionAlert {
  id: string;
  drugAName: string;
  drugBName: string;
  scientificA: string;
  scientificB: string;
  severity: DrugInteractionSeverity;
  alertType?: DrugInteractionAlertType;
  mechanism?: string;
  description: string;
  recommendation: string;
}

/**
 * كيان سجل دفتر الأدوية المراقبة والنفسية (Controlled Drug Log)
 */
export interface ControlledDrugLogEntity {
  id: string;
  invoiceId: string;
  productId: string;
  productName: string;
  scientificName: string;
  barcode: string;
  unit: "pack" | "strip";
  qty: number;
  batchNumber: string;
  patientName: string;
  nationalId: string;
  doctorName: string;
  prescriptionId: string;
  dispensedAt: string;
  branchId: string;
}

export type CatalogPackSizeUnit = "COUNT" | "ML" | "G" | "UNKNOWN" | "";

/**
 * كيان عنصر الكتالوج المرجعي للسوق (Master Market Catalog)
 * يُخزّن في SQLite مع فهرس FTS5 ولا يُحمّل بالكامل في ذاكرة Zustand
 */
export interface MarketCatalogItemEntity {
  sourceId: number;
  primaryBarcode: string | null;
  secondaryBarcode: string | null;
  tradeName: string;
  arabicName: string;
  displayName: string;
  scientificName: string;
  canonicalSignature?: string;
  dosageForm: string;
  strength: string;
  packSizeLabel: string;
  packSizeValue?: number | null;
  packSizeUnit?: CatalogPackSizeUnit;
  unitsPerPack: number | null;
  manufacturerName: string;
  category: string; // أدوية | تجميل وعناية | مستلزمات طبية | رعاية أطفال | عناية شخصية ومتفرقات
  refCostPrice: number; // la_pr
  refSalePrice: number; // pr
  isControlled: boolean;
  isColdChain?: boolean;
  needsReview: boolean;
}
