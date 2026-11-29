export type StocktakeSessionStatus = "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export type StocktakeScopeType =
  | "ALL"
  | "CATEGORY"
  | "LOW_STOCK"
  | "NEAR_EXPIRY"
  | "CUSTOM";

export interface StocktakeItemEntity {
  id: string;
  productId: string;
  productName: string;
  scientificName: string;
  barcode: string;
  category: string;
  stripsPerPack: number;
  weightedCostPrice: number;
  // الرصيد الدفتري لحظة فتح الجلسة
  systemPacks: number;
  systemLooseStrips: number;
  // الرصيد الفعلي المعدود (null قبل العدّ)
  countedPacks: number | null;
  countedLooseStrips: number | null;
  // الفارق بالشريط (الفعلي - الدفتري: السالب عجز، والموجب زيادة)
  varianceStrips: number;
  // قيمة الفارق بالتكلفة المرجحة
  varianceValue: number;
  isCounted: boolean;
  countedAt?: string;
  notes?: string;
}

export interface StocktakeSessionEntity {
  id: string;
  title: string;
  scopeType: StocktakeScopeType;
  scopeCategory?: string;
  status: StocktakeSessionStatus;
  items: StocktakeItemEntity[];
  totalItemsCount: number;
  countedItemsCount: number;
  discrepancyItemsCount: number;
  totalShortageValue: number;
  totalSurplusValue: number;
  netVarianceValue: number;
  recordLossInFinance: boolean;
  notes?: string;
  createdByUserId?: string;
  createdByName?: string;
  completedByUserId?: string;
  completedByName?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  cancelledAt?: string;
  branchId: string;
}

export const STOCKTAKE_STATUS_LABELS: Record<StocktakeSessionStatus, string> = {
  IN_PROGRESS: "قيد الجرد",
  COMPLETED: "معتمدة ومُرحّلة",
  CANCELLED: "ملغاة",
};

export const STOCKTAKE_SCOPE_LABELS: Record<StocktakeScopeType, string> = {
  ALL: "كامل المخزون",
  CATEGORY: "حسب التصنيف الدوائي",
  LOW_STOCK: "النواقص وحد الطلب",
  NEAR_EXPIRY: "قريب الانتهاء (خلال 90 يوماً)",
  CUSTOM: "أصناف مختارة / مسح بالباركود",
};

/**
 * حساب الفارق بالشريط وبالتكلفة المرجحة لبند جرد واحد بدقة منزلتين عشريتين
 */
export const computeStocktakeItemVariance = (params: {
  stripsPerPack: number;
  weightedCostPrice: number;
  systemPacks: number;
  systemLooseStrips: number;
  countedPacks: number | null;
  countedLooseStrips: number | null;
  isCounted: boolean;
}): { varianceStrips: number; varianceValue: number } => {
  if (
    !params.isCounted ||
    params.countedPacks === null ||
    params.countedLooseStrips === null
  ) {
    return { varianceStrips: 0, varianceValue: 0 };
  }

  const safeStripsPerPack = Math.max(1, Math.floor(params.stripsPerPack || 1));
  const systemTotalStrips =
    params.systemPacks * safeStripsPerPack + params.systemLooseStrips;
  const countedTotalStrips =
    params.countedPacks * safeStripsPerPack + params.countedLooseStrips;
  const varianceStrips = countedTotalStrips - systemTotalStrips;
  const stripCost = Number(params.weightedCostPrice || 0) / safeStripsPerPack;
  const varianceValue = Number((varianceStrips * stripCost).toFixed(2));

  return { varianceStrips, varianceValue };
};

/**
 * تجميع مؤشرات التقدم وقيم العجز والزيادة لجلسة الجرد
 */
export const summarizeStocktakeItems = (
  items: StocktakeItemEntity[],
): {
  totalItemsCount: number;
  countedItemsCount: number;
  discrepancyItemsCount: number;
  totalShortageValue: number;
  totalSurplusValue: number;
  netVarianceValue: number;
} => {
  let countedItemsCount = 0;
  let discrepancyItemsCount = 0;
  let totalShortageValue = 0;
  let totalSurplusValue = 0;

  for (const item of items) {
    if (!item.isCounted) continue;
    countedItemsCount += 1;
    if (item.varianceStrips !== 0) {
      discrepancyItemsCount += 1;
    }
    if (item.varianceValue < 0) {
      totalShortageValue += Math.abs(item.varianceValue);
    } else if (item.varianceValue > 0) {
      totalSurplusValue += item.varianceValue;
    }
  }

  const safeShortage = Number(totalShortageValue.toFixed(2));
  const safeSurplus = Number(totalSurplusValue.toFixed(2));

  return {
    totalItemsCount: items.length,
    countedItemsCount,
    discrepancyItemsCount,
    totalShortageValue: safeShortage,
    totalSurplusValue: safeSurplus,
    netVarianceValue: Number((safeSurplus - safeShortage).toFixed(2)),
  };
};
