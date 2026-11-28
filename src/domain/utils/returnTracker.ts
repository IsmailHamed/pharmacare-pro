import {
  CartItemEntity,
  ControlledDrugMeta,
  InvoiceEntity,
  ProductEntity,
} from "../entities";

export type InvoiceReturnStatus = "NONE" | "PARTIAL" | "FULL";

export interface ProductReturnSummary {
  productId: string;
  productName: string;
  stripsPerPack: number;
  soldStrips: number;
  returnedStrips: number;
  remainingStrips: number;
  soldOnlyStrips: boolean;
  packUnitPrice?: number;
  stripUnitPrice?: number;
  sourceProduct: ProductEntity;
  controlledMeta?: ControlledDrugMeta;
}

export interface InvoiceReturnSummary {
  sourceInvoiceId: string;
  status: InvoiceReturnStatus;
  linkedReturnIds: string[];
  totalSoldStrips: number;
  totalReturnedStrips: number;
  totalRemainingStrips: number;
  itemsByProduct: Map<string, ProductReturnSummary>;
  remainingStripsByProduct: Map<string, number>;
}

export interface ReturnValidationResult {
  valid: boolean;
  message?: string;
}

export const formatStripsLabel = (
  strips: number,
  stripsPerPack: number,
): string => {
  const safeStrips = Math.max(0, Math.floor(strips));
  const spp = Math.max(1, stripsPerPack);
  if (spp <= 1) return `${safeStrips} علبة`;

  const packs = Math.floor(safeStrips / spp);
  const loose = safeStrips % spp;

  if (packs > 0 && loose > 0) return `${packs} علبة و ${loose} شريط`;
  if (packs > 0) return `${packs} علبة`;
  return `${loose} شريط`;
};

const toStrips = (
  unit: "pack" | "strip",
  qty: number,
  stripsPerPack: number,
): number => {
  const spp = Math.max(1, stripsPerPack);
  return unit === "pack" ? qty * spp : qty;
};

/**
 * حساب ملخص الكميات المباعة والمُرجَعة سابقاً والمتبقية لكل صنف في فاتورة مبيعات
 */
export const computeInvoiceReturnSummary = (
  sourceInvoice: InvoiceEntity,
  allInvoices: InvoiceEntity[],
): InvoiceReturnSummary => {
  const itemsByProduct = new Map<string, ProductReturnSummary>();

  for (const item of sourceInvoice.items) {
    const productId = item.product.id;
    const spp = Math.max(1, item.product.stripsPerPack);
    const soldStrips = toStrips(item.unit, item.qty, spp);

    const existing = itemsByProduct.get(productId);
    if (existing) {
      existing.soldStrips += soldStrips;
      existing.remainingStrips += soldStrips;
      existing.soldOnlyStrips =
        existing.soldOnlyStrips && item.unit === "strip";
      if (item.unit === "pack") existing.packUnitPrice = item.unitPrice;
      if (item.unit === "strip") existing.stripUnitPrice = item.unitPrice;
      if (!existing.controlledMeta && item.controlledMeta) {
        existing.controlledMeta = item.controlledMeta;
      }
    } else {
      itemsByProduct.set(productId, {
        productId,
        productName: item.product.name,
        stripsPerPack: spp,
        soldStrips,
        returnedStrips: 0,
        remainingStrips: soldStrips,
        soldOnlyStrips: item.unit === "strip",
        packUnitPrice: item.unit === "pack" ? item.unitPrice : undefined,
        stripUnitPrice: item.unit === "strip" ? item.unitPrice : undefined,
        sourceProduct: item.product,
        controlledMeta: item.controlledMeta,
      });
    }
  }

  const linkedReturns = allInvoices.filter(
    (inv) =>
      inv.type === "RETURN" && inv.returnSourceInvoiceId === sourceInvoice.id,
  );

  for (const retInv of linkedReturns) {
    for (const retItem of retInv.items) {
      const entry = itemsByProduct.get(retItem.product.id);
      if (!entry) continue;
      entry.returnedStrips += toStrips(
        retItem.unit,
        retItem.qty,
        entry.stripsPerPack,
      );
    }
  }

  let totalSoldStrips = 0;
  let totalReturnedStrips = 0;
  let totalRemainingStrips = 0;
  const remainingStripsByProduct = new Map<string, number>();

  for (const entry of itemsByProduct.values()) {
    entry.remainingStrips = Math.max(
      0,
      entry.soldStrips - entry.returnedStrips,
    );
    totalSoldStrips += entry.soldStrips;
    totalReturnedStrips += Math.min(entry.soldStrips, entry.returnedStrips);
    totalRemainingStrips += entry.remainingStrips;
    remainingStripsByProduct.set(entry.productId, entry.remainingStrips);
  }

  let status: InvoiceReturnStatus = "NONE";
  if (totalSoldStrips > 0 && totalRemainingStrips === 0) {
    status = "FULL";
  } else if (totalReturnedStrips > 0) {
    status = "PARTIAL";
  }

  return {
    sourceInvoiceId: sourceInvoice.id,
    status,
    linkedReturnIds: linkedReturns.map((inv) => inv.id),
    totalSoldStrips,
    totalReturnedStrips,
    totalRemainingStrips,
    itemsByProduct,
    remainingStripsByProduct,
  };
};

/**
 * بناء بنود سلة المرتجع بالكميات المتبقية غير المُرجَعة فقط مع الحفاظ على أسعار البيع الأصلية
 */
export const buildRemainingReturnCartItems = (
  sourceInvoice: InvoiceEntity,
  currentProducts: ProductEntity[],
  allInvoices: InvoiceEntity[],
): { summary: InvoiceReturnSummary; items: CartItemEntity[] } => {
  const summary = computeInvoiceReturnSummary(sourceInvoice, allInvoices);
  const items: CartItemEntity[] = [];

  for (const entry of summary.itemsByProduct.values()) {
    if (entry.remainingStrips <= 0) continue;

    const latestProduct =
      currentProducts.find((p) => p.id === entry.productId) ||
      entry.sourceProduct;
    const spp = entry.stripsPerPack;

    if (entry.soldOnlyStrips && spp > 1) {
      const stripPrice =
        entry.stripUnitPrice ??
        Number((latestProduct.packPrice / spp).toFixed(2));
      items.push({
        cartKey: `${latestProduct.id}-strip`,
        product: latestProduct,
        unit: "strip",
        qty: entry.remainingStrips,
        unitPrice: stripPrice,
        isControlled: latestProduct.isControlled,
        controlledMeta: entry.controlledMeta,
      });
      continue;
    }

    if (spp <= 1) {
      const packPrice =
        entry.packUnitPrice ?? Number(latestProduct.packPrice.toFixed(2));
      items.push({
        cartKey: `${latestProduct.id}-pack`,
        product: latestProduct,
        unit: "pack",
        qty: entry.remainingStrips,
        unitPrice: packPrice,
        isControlled: latestProduct.isControlled,
        controlledMeta: entry.controlledMeta,
      });
      continue;
    }

    const fullPacks = Math.floor(entry.remainingStrips / spp);
    const looseStrips = entry.remainingStrips % spp;
    const resolvedPackPrice =
      entry.packUnitPrice ??
      Number(
        ((entry.stripUnitPrice ?? latestProduct.packPrice / spp) * spp).toFixed(
          2,
        ),
      );
    const resolvedStripPrice =
      entry.stripUnitPrice ?? Number((resolvedPackPrice / spp).toFixed(2));

    if (fullPacks > 0) {
      items.push({
        cartKey: `${latestProduct.id}-pack`,
        product: latestProduct,
        unit: "pack",
        qty: fullPacks,
        unitPrice: resolvedPackPrice,
        isControlled: latestProduct.isControlled,
        controlledMeta: entry.controlledMeta,
      });
    }

    if (looseStrips > 0) {
      items.push({
        cartKey: `${latestProduct.id}-strip`,
        product: latestProduct,
        unit: "strip",
        qty: looseStrips,
        unitPrice: resolvedStripPrice,
        isControlled: latestProduct.isControlled,
        controlledMeta: entry.controlledMeta,
      });
    }
  }

  return { summary, items };
};

/**
 * التحقق الصارم قبل اعتماد المرتجع من عدم تجاوز الكميات المتبقية أو إرجاع صنف غير موجود في الفاتورة الأصلية
 */
export const validateReturnCartAgainstSource = (
  cart: CartItemEntity[],
  sourceInvoice: InvoiceEntity,
  allInvoices: InvoiceEntity[],
): ReturnValidationResult => {
  const summary = computeInvoiceReturnSummary(sourceInvoice, allInvoices);

  if (summary.status === "FULL") {
    return {
      valid: false,
      message: `تم إرجاع كامل أصناف الفاتورة (${sourceInvoice.id}) مسبقاً ولا يمكن تكرار المرتجع.`,
    };
  }

  const requestedByProduct = new Map<string, number>();

  for (const item of cart) {
    const productSummary = summary.itemsByProduct.get(item.product.id);
    if (!productSummary) {
      return {
        valid: false,
        message: `الصنف (${item.product.name}) غير مدرج في الفاتورة الأصلية (${sourceInvoice.id}).`,
      };
    }

    const addedStrips = toStrips(
      item.unit,
      item.qty,
      productSummary.stripsPerPack,
    );
    requestedByProduct.set(
      item.product.id,
      (requestedByProduct.get(item.product.id) || 0) + addedStrips,
    );
  }

  for (const [productId, requestedStrips] of requestedByProduct.entries()) {
    const productSummary = summary.itemsByProduct.get(productId);
    if (!productSummary) continue;

    if (productSummary.remainingStrips <= 0) {
      return {
        valid: false,
        message: `تم إرجاع كامل كمية (${productSummary.productName}) من الفاتورة (${sourceInvoice.id}) مسبقاً.`,
      };
    }

    if (requestedStrips > productSummary.remainingStrips) {
      return {
        valid: false,
        message: `الكمية المطلوب إرجاعها من (${productSummary.productName}) تتجاوز المتبقي في الفاتورة (${sourceInvoice.id}) — الحد الأقصى المتاح: ${formatStripsLabel(productSummary.remainingStrips, productSummary.stripsPerPack)}.`,
      };
    }
  }

  return { valid: true };
};
