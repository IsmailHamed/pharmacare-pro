import { v4 as uuidv4 } from "uuid";
import {
  ProductEntity,
  CashExpenseEntity,
  PurchaseOrderEntity,
  PurchaseOrderItemEntity,
  PurchaseOrderStatus,
  StocktakeItemEntity,
  StocktakeSessionEntity,
  computeStocktakeItemVariance,
  summarizeStocktakeItems,
} from "../../../domain/entities";
import { AddPurchaseWithBonusUseCase } from "../../use-cases/AddPurchaseWithBonus";
import { CreatePurchaseReturnUseCase } from "../../use-cases/CreatePurchaseReturnUseCase";
import { CompleteStocktakeSessionUseCase } from "../../use-cases/CompleteStocktakeSessionUseCase";
import { formatMoney } from "../../../domain/utils/currency";
import { CURRENT_BRANCH_ID } from "../../../infrastructure/db/database";
import {
  PosState,
  PosSlice,
  productRepo,
  batchRepo,
  invoiceRepo,
  purchaseOrderRepo,
  stocktakeRepo,
} from "../storeTypes";

export type InventoryPurchaseSlice = Pick<
  PosState,
  | "pendingOrderForInvoice"
  | "setPendingOrderForInvoice"
  | "createPurchaseWithBonus"
  | "loadPurchaseOrders"
  | "createPurchaseOrdersBatch"
  | "updatePurchaseOrderItems"
  | "markPurchaseOrderSent"
  | "cancelPurchaseOrder"
  | "deleteDraftPurchaseOrder"
  | "addNewProduct"
  | "updateProductDetails"
  | "importProductsBatch"
  | "applyBulkPricing"
  | "adjustProductStock"
  | "createPurchaseReturn"
  | "loadStocktakeSessions"
  | "createStocktakeSession"
  | "updateStocktakeItemCount"
  | "addProductToStocktakeSession"
  | "completeStocktakeSession"
  | "cancelStocktakeSession"
  | "deleteStocktakeSession"
>;
const promoteMissingCatalogProducts = async (
  incomingProducts: ProductEntity[],
  existingProducts: ProductEntity[],
): Promise<{
  resolvedByIncomingId: Map<string, ProductEntity>;
  refreshedProducts: ProductEntity[] | null;
}> => {
  const existingById = new Map<string, ProductEntity>();
  const existingByCatalogId = new Map<number, ProductEntity>();
  const existingBarcodes = new Set<string>();

  for (const p of existingProducts) {
    existingById.set(p.id, p);
    if (typeof p.catalogSourceId === "number") {
      existingByCatalogId.set(p.catalogSourceId, p);
    }
    existingBarcodes.add(p.barcode.trim().toLowerCase());
  }

  const resolvedByIncomingId = new Map<string, ProductEntity>();
  let promotedCount = 0;

  for (const prod of incomingProducts) {
    if (resolvedByIncomingId.has(prod.id)) continue;

    const byId = existingById.get(prod.id);
    if (byId) {
      resolvedByIncomingId.set(prod.id, byId);
      continue;
    }

    if (typeof prod.catalogSourceId === "number") {
      const byCatalog = existingByCatalogId.get(prod.catalogSourceId);
      if (byCatalog) {
        resolvedByIncomingId.set(prod.id, byCatalog);
        continue;
      }
    }

    const cleanBc = prod.barcode.trim();
    const safeBarcode =
      cleanBc && !existingBarcodes.has(cleanBc.toLowerCase())
        ? cleanBc
        : `CAT-${prod.catalogSourceId ?? prod.id.slice(0, 8)}`;

    const persisted: ProductEntity = {
      ...prod,
      barcode: safeBarcode,
      stockPacks: 0,
      stockLooseStrips: 0,
      batches: [],
    };

    await productRepo.upsertProduct(persisted);
    existingById.set(persisted.id, persisted);
    if (typeof persisted.catalogSourceId === "number") {
      existingByCatalogId.set(persisted.catalogSourceId, persisted);
    }
    existingBarcodes.add(persisted.barcode.toLowerCase());
    resolvedByIncomingId.set(prod.id, persisted);
    promotedCount++;
  }

  const refreshedProducts =
    promotedCount > 0 ? await productRepo.getAllProducts() : null;

  return { resolvedByIncomingId, refreshedProducts };
};

const buildStocktakeItemFromProduct = (
  product: ProductEntity,
  initialCountedPacks?: number,
): StocktakeItemEntity => {
  const stripsPerPack = Math.max(1, Math.floor(product.stripsPerPack || 1));
  const hasInitialCount = initialCountedPacks !== undefined;
  const countedPacks = hasInitialCount
    ? Math.max(0, Math.floor(Number(initialCountedPacks) || 0))
    : null;
  const countedLooseStrips = hasInitialCount ? 0 : null;

  const { varianceStrips, varianceValue } = computeStocktakeItemVariance({
    stripsPerPack,
    weightedCostPrice: product.weightedCostPrice,
    systemPacks: product.stockPacks,
    systemLooseStrips: product.stockLooseStrips,
    countedPacks,
    countedLooseStrips,
    isCounted: hasInitialCount,
  });

  return {
    id: `stki-${uuidv4().slice(0, 8)}`,
    productId: product.id,
    productName: product.name,
    scientificName: product.scientificName,
    barcode: product.barcode,
    category: product.category || "عام",
    stripsPerPack,
    weightedCostPrice: Number(product.weightedCostPrice || 0),
    systemPacks: product.stockPacks,
    systemLooseStrips: product.stockLooseStrips,
    countedPacks,
    countedLooseStrips,
    varianceStrips,
    varianceValue,
    isCounted: hasInitialCount,
    countedAt: hasInitialCount ? new Date().toISOString() : undefined,
  };
};

const isProductNearExpiryWithin90Days = (product: ProductEntity): boolean => {
  const nowMs = Date.now();
  const limitMs = 90 * 24 * 60 * 60 * 1000;
  return (product.batches || []).some((b) => {
    if (b.qtyPacks <= 0 || !b.expiryDate) return false;
    const expMs = new Date(b.expiryDate).getTime();
    if (Number.isNaN(expMs)) return false;
    return expMs - nowMs <= limitMs;
  });
};

export const createInventoryPurchaseSlice: PosSlice<InventoryPurchaseSlice> = (
  set,
  get,
) => ({
  pendingOrderForInvoice: null,

  setPendingOrderForInvoice: (order) => {
    set({ pendingOrderForInvoice: order });
  },

  createPurchaseWithBonus: async (
    supplierName,
    supplierInvoiceNumber,
    paymentMode,
    lines,
    purchaseOrderId,
  ) => {
    // الترقية المؤجلة (On Submit): إنشاء أي صنف جديد قادم من دليل السوق في جدول products قبل إدراج الدفعات
    const existingProducts = get().products;
    const existingIds = new Set(existingProducts.map((p) => p.id));
    const existingBarcodes = new Set(
      existingProducts.map((p) => p.barcode.trim().toLowerCase()),
    );
    const promotedById = new Map<string, ProductEntity>();
    const resolvedLines = [];

    for (const line of lines) {
      const prod = line.product;

      // في حال تكرار نفس الصنف الجديد بأكثر من تشغيلة في نفس الفاتورة
      const alreadyPromoted = promotedById.get(prod.id);
      if (alreadyPromoted) {
        resolvedLines.push({ ...line, product: alreadyPromoted });
        continue;
      }

      if (existingIds.has(prod.id)) {
        resolvedLines.push(line);
        continue;
      }

      const cleanBc = prod.barcode.trim();
      const safeBarcode =
        cleanBc && !existingBarcodes.has(cleanBc.toLowerCase())
          ? cleanBc
          : `CAT-${prod.catalogSourceId ?? prod.id.slice(0, 8)}`;

      const initialPackPrice =
        line.newPackSalePrice > 0
          ? line.newPackSalePrice
          : prod.packPrice > 0
            ? prod.packPrice
            : line.purchasePricePerPack;

      const persistedProduct: ProductEntity = {
        ...prod,
        barcode: safeBarcode,
        packPrice: Number(initialPackPrice.toFixed(2)),
        weightedCostPrice: Number(line.purchasePricePerPack.toFixed(2)),
        stockPacks: 0,
        stockLooseStrips: 0,
        batches: [],
      };

      await productRepo.upsertProduct(persistedProduct);
      existingIds.add(persistedProduct.id);
      existingBarcodes.add(persistedProduct.barcode.toLowerCase());
      promotedById.set(prod.id, persistedProduct);

      resolvedLines.push({ ...line, product: persistedProduct });
    }

    const useCase = new AddPurchaseWithBonusUseCase(
      productRepo,
      batchRepo,
      invoiceRepo,
    );

    const savedPurchase = await useCase.execute(
      supplierName,
      supplierInvoiceNumber,
      paymentMode,
      resolvedLines,
      purchaseOrderId,
    );

    // في حال تم توريد الفاتورة من أمر شراء (PO)، نحدّث الكميات المستلمة وحالة الأمر تلقائياً
    let linkedOrderStatusNote = "";
    if (purchaseOrderId) {
      const targetOrder =
        await purchaseOrderRepo.getPurchaseOrderById(purchaseOrderId);

      if (targetOrder && targetOrder.status !== "CANCELLED") {
        // احتساب الكميات المشتراة المستلمة لكل صنف (أو البونص فقط في حال سطر بونص خالص)
        const receivedByProduct = new Map<string, number>();
        for (const invItem of savedPurchase.items) {
          const countedPacks =
            invItem.purchasedPacks > 0
              ? invItem.purchasedPacks
              : invItem.bonusPacks;
          receivedByProduct.set(
            invItem.productId,
            (receivedByProduct.get(invItem.productId) || 0) + countedPacks,
          );
        }

        const updatedItems: PurchaseOrderItemEntity[] = targetOrder.items.map(
          (item) => {
            const newlyReceived = receivedByProduct.get(item.productId) || 0;
            return {
              ...item,
              receivedPacks: item.receivedPacks + newlyReceived,
            };
          },
        );

        const totalReceivedPacks = updatedItems.reduce(
          (sum, it) => sum + it.receivedPacks,
          0,
        );
        const isFullyReceived =
          updatedItems.length > 0 &&
          updatedItems.every((it) => it.receivedPacks >= it.orderedPacks);
        const hasAnyReceived = updatedItems.some((it) => it.receivedPacks > 0);

        const nowIso = new Date().toISOString();
        const nextStatus: PurchaseOrderStatus = isFullyReceived
          ? "RECEIVED"
          : hasAnyReceived
            ? "PARTIAL"
            : targetOrder.status;

        const linkedIds = targetOrder.linkedPurchaseInvoiceIds.includes(
          savedPurchase.id,
        )
          ? targetOrder.linkedPurchaseInvoiceIds
          : [...targetOrder.linkedPurchaseInvoiceIds, savedPurchase.id];

        const updatedOrder: PurchaseOrderEntity = {
          ...targetOrder,
          status: nextStatus,
          items: updatedItems,
          totalReceivedPacks,
          linkedPurchaseInvoiceIds: linkedIds,
          completedAt: isFullyReceived ? nowIso : targetOrder.completedAt,
          updatedAt: nowIso,
        };

        await purchaseOrderRepo.upsertPurchaseOrder(updatedOrder);
        linkedOrderStatusNote = isFullyReceived
          ? ` — وتم إغلاق أمر الشراء (${updatedOrder.id}) كمستلم بالكامل.`
          : ` — وتم تحديث أمر الشراء (${updatedOrder.id}) كاستلام جزئي.`;
      }

      if (get().pendingOrderForInvoice?.id === purchaseOrderId) {
        set({ pendingOrderForInvoice: null });
      }
    }

    await get().loadInitialData();
    set({
      notification: {
        type: "success",
        message: `تم توريد فاتورة المشتريات (${savedPurchase.id}) وحساب التكلفة المرجحة مع البونص بنجاح!${linkedOrderStatusNote}`,
      },
    });

    return savedPurchase;
  },

  createPurchaseReturn: async ({
    supplierId,
    supplierName,
    sourcePurchaseInvoiceId,
    settlementMode,
    lines,
    notes,
  }) => {
    const { shifts, currentUser } = get();
    const openShift = shifts.find((s) => s.status === "OPEN");

    if (settlementMode === "CASH_REFUND" && !openShift) {
      set({
        notification: {
          type: "error",
          message:
            "لا يمكن تسجيل مرتجع مشتريات باسترداد نقدي للدرج والوردية مغلقة! افتح وردية أولاً أو اختر إشعار دائن.",
        },
      });
      return null;
    }

    try {
      const useCase = new CreatePurchaseReturnUseCase(
        productRepo,
        batchRepo,
        invoiceRepo,
      );

      const savedReturn = await useCase.execute(
        supplierName,
        settlementMode,
        lines,
        {
          supplierId,
          sourcePurchaseInvoiceId,
          notes,
          shiftId: openShift?.id,
          performedByUserId: currentUser?.id,
          performedByName: currentUser?.name,
        },
      );

      await get().loadInitialData();
      const currencySymbol = get().settings.currencySymbol;
      set({
        notification: {
          type: "success",
          message:
            settlementMode === "CASH_REFUND"
              ? `تم اعتماد مرتجع المشتريات (${savedReturn.id}) وإضافة ${formatMoney(savedReturn.totalAmount, currencySymbol)} نقداً إلى درج الوردية.`
              : `تم اعتماد إشعار الدائن (${savedReturn.id}) وخصم ${formatMoney(savedReturn.totalAmount, currencySymbol)} من ذمة (${savedReturn.supplierName}).`,
        },
      });
      return savedReturn;
    } catch (err) {
      set({
        notification: {
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "تعذر اعتماد مرتجع المشتريات للمستودع.",
        },
      });
      return null;
    }
  },

  loadPurchaseOrders: async () => {
    const [purchaseOrders, syncQueue] = await Promise.all([
      purchaseOrderRepo.getAllPurchaseOrders(),
      invoiceRepo.getSyncQueue(),
    ]);
    set({ purchaseOrders, syncQueue });
  },

  createPurchaseOrdersBatch: async (ordersInput) => {
    const validDrafts = ordersInput
      .map((draft) => ({
        ...draft,
        supplierName: draft.supplierName.trim() || "مستودع غير محدد",
        items: draft.items.filter((it) => it.orderedPacks > 0),
      }))
      .filter((draft) => draft.items.length > 0);

    if (validDrafts.length === 0) {
      set({
        notification: {
          type: "warning",
          message: "لا توجد أصناف بكميات مطلوبة صالحة لاعتماد أمر شراء.",
        },
      });
      return [];
    }

    const nowIso = new Date().toISOString();
    const baseStamp = Date.now().toString().slice(-6);
    const currentUser = get().currentUser;
    const createdOrders: PurchaseOrderEntity[] = [];

    const { resolvedByIncomingId: resolvedProductsMap, refreshedProducts } =
      await promoteMissingCatalogProducts(
        validDrafts.flatMap((d) => d.items.map((it) => it.product)),
        get().products,
      );
    if (refreshedProducts) set({ products: refreshedProducts });

    for (let idx = 0; idx < validDrafts.length; idx++) {
      const draft = validDrafts[idx];
      const orderItems: PurchaseOrderItemEntity[] = draft.items.map(
        ({ product: rawProduct, orderedPacks }) => {
          const product = resolvedProductsMap.get(rawProduct.id) ?? rawProduct;
          const safeQty = Math.max(1, Math.round(orderedPacks));
          const unitCost = Number(product.weightedCostPrice || 0);
          return {
            id: `poi-${uuidv4().slice(0, 8)}`,
            productId: product.id,
            productName: product.name,
            scientificName: product.scientificName,
            barcode: product.barcode,
            orderedPacks: safeQty,
            receivedPacks: 0,
            estimatedUnitCost: unitCost,
            lineEstimatedTotal: Number((safeQty * unitCost).toFixed(2)),
          };
        },
      );

      const totalOrderedPacks = orderItems.reduce(
        (sum, it) => sum + it.orderedPacks,
        0,
      );
      const estimatedTotalAmount = Number(
        orderItems
          .reduce((sum, it) => sum + it.lineEstimatedTotal, 0)
          .toFixed(2),
      );

      const orderId =
        validDrafts.length === 1
          ? `PO-${baseStamp}`
          : `PO-${baseStamp}-${idx + 1}`;

      const newOrder: PurchaseOrderEntity = {
        id: orderId,
        supplierId: draft.supplierId,
        supplierName: draft.supplierName,
        supplierPhone: draft.supplierPhone,
        salesRepName: draft.salesRepName,
        status: "DRAFT",
        items: orderItems,
        totalOrderedPacks,
        totalReceivedPacks: 0,
        estimatedTotalAmount,
        notes: draft.notes?.trim() || undefined,
        linkedPurchaseInvoiceIds: [],
        createdByUserId: currentUser?.id,
        createdByName: currentUser?.name,
        createdAt: nowIso,
        updatedAt: nowIso,
        branchId: CURRENT_BRANCH_ID,
      };

      await purchaseOrderRepo.upsertPurchaseOrder(newOrder);
      createdOrders.push(newOrder);
    }

    await get().loadPurchaseOrders();
    set({
      notification: {
        type: "success",
        message:
          createdOrders.length === 1
            ? `تم اعتماد أمر الشراء (${createdOrders[0].id}) للمستودع (${createdOrders[0].supplierName}) كمسودة بنجاح.`
            : `تم إنشاء (${createdOrders.length}) أوامر شراء مستقلة للمستودعات كمسودات بنجاح.`,
      },
    });

    return createdOrders;
  },

  updatePurchaseOrderItems: async (
    orderId,
    updatedItems,
    notes,
    addedItems = [],
  ) => {
    const existing = get().purchaseOrders.find((o) => o.id === orderId);
    if (!existing) return;

    if (existing.status !== "DRAFT") {
      set({
        notification: {
          type: "warning",
          message: "لا يمكن تعديل بنود أمر الشراء إلا وهو في حالة مسودة.",
        },
      });
      return;
    }

    const qtyByItemId = new Map<string, number>();
    updatedItems.forEach((u) => {
      qtyByItemId.set(u.itemId, Math.max(0, Math.round(u.orderedPacks)));
    });

    const nextItems: PurchaseOrderItemEntity[] = existing.items
      .map((item) => {
        const nextQty = qtyByItemId.has(item.id)
          ? (qtyByItemId.get(item.id) ?? item.orderedPacks)
          : item.orderedPacks;
        return {
          ...item,
          orderedPacks: nextQty,
          lineEstimatedTotal: Number(
            (nextQty * item.estimatedUnitCost).toFixed(2),
          ),
        };
      })
      .filter((item) => item.orderedPacks > 0);

    let resolvedAddedMap = new Map<string, ProductEntity>();
    if (addedItems.length > 0) {
      const { resolvedByIncomingId, refreshedProducts } =
        await promoteMissingCatalogProducts(
          addedItems.map((it) => it.product),
          get().products,
        );
      resolvedAddedMap = resolvedByIncomingId;
      if (refreshedProducts) set({ products: refreshedProducts });
    }
    // إضافة الأصناف الحرة الجديدة إلى المسودة أو دمج كميتها إذا كانت مضافة مسبقاً
    for (const draftItem of addedItems) {
      const safeQty = Math.max(0, Math.round(draftItem.orderedPacks));
      if (safeQty <= 0) continue;

      const resolvedProduct =
        resolvedAddedMap.get(draftItem.product.id) ?? draftItem.product;

      const existingIdx = nextItems.findIndex(
        (it) => it.productId === resolvedProduct.id,
      );
      if (existingIdx !== -1) {
        const mergedQty = nextItems[existingIdx].orderedPacks + safeQty;
        nextItems[existingIdx] = {
          ...nextItems[existingIdx],
          orderedPacks: mergedQty,
          lineEstimatedTotal: Number(
            (mergedQty * nextItems[existingIdx].estimatedUnitCost).toFixed(2),
          ),
        };
      } else {
        const unitCost = Number(resolvedProduct.weightedCostPrice || 0);
        nextItems.push({
          id: `poi-${uuidv4().slice(0, 8)}`,
          productId: resolvedProduct.id,
          productName: resolvedProduct.name,
          scientificName: resolvedProduct.scientificName,
          barcode: resolvedProduct.barcode,
          orderedPacks: safeQty,
          receivedPacks: 0,
          estimatedUnitCost: unitCost,
          lineEstimatedTotal: Number((safeQty * unitCost).toFixed(2)),
        });
      }
    }

    if (nextItems.length === 0) {
      set({
        notification: {
          type: "error",
          message:
            "يجب أن يحتوي أمر الشراء على صنف واحد على الأقل بكمية أكبر من الصفر.",
        },
      });
      return;
    }

    const updatedOrder: PurchaseOrderEntity = {
      ...existing,
      items: nextItems,
      totalOrderedPacks: nextItems.reduce(
        (sum, it) => sum + it.orderedPacks,
        0,
      ),
      estimatedTotalAmount: Number(
        nextItems
          .reduce((sum, it) => sum + it.lineEstimatedTotal, 0)
          .toFixed(2),
      ),
      notes: notes !== undefined ? notes.trim() || undefined : existing.notes,
      updatedAt: new Date().toISOString(),
    };

    await purchaseOrderRepo.upsertPurchaseOrder(updatedOrder);
    await get().loadPurchaseOrders();
    set({
      notification: {
        type: "success",
        message: `تم حفظ تعديلات أمر الشراء (${updatedOrder.id}) بنجاح (${updatedOrder.items.length} صنف).`,
      },
    });
  },

  markPurchaseOrderSent: async (orderId, channel = "MANUAL") => {
    const existing = get().purchaseOrders.find((o) => o.id === orderId);
    if (!existing) return;

    if (existing.status === "CANCELLED" || existing.status === "RECEIVED") {
      return;
    }

    const nowIso = new Date().toISOString();
    const isResend = existing.status !== "DRAFT";
    // إذا كان الأمر في حالة استلام جزئي نحافظ على حالته ولا نعيده إلى SENT عند إعادة إرسال المتبقي
    const nextStatus: PurchaseOrderStatus =
      existing.status === "DRAFT" ? "SENT" : existing.status;

    const updatedOrder: PurchaseOrderEntity = {
      ...existing,
      status: nextStatus,
      dispatchChannel: channel,
      sentAt: nowIso,
      updatedAt: nowIso,
    };

    await purchaseOrderRepo.upsertPurchaseOrder(updatedOrder);
    await get().loadPurchaseOrders();
    set({
      notification: {
        type: "success",
        message: isResend
          ? `تمت إعادة إرسال أمر الشراء (${updatedOrder.id}) إلى (${updatedOrder.supplierName}).`
          : `تم إرسال أمر الشراء (${updatedOrder.id}) إلى (${updatedOrder.supplierName}) وتحديث حالته إلى مُرسل.`,
      },
    });
  },

  cancelPurchaseOrder: async (orderId) => {
    const existing = get().purchaseOrders.find((o) => o.id === orderId);
    if (!existing) return;

    if (existing.status === "RECEIVED" || existing.status === "CANCELLED") {
      set({
        notification: {
          type: "warning",
          message: "لا يمكن إلغاء أمر شراء مستلم بالكامل أو ملغي مسبقاً.",
        },
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedOrder: PurchaseOrderEntity = {
      ...existing,
      status: "CANCELLED",
      cancelledAt: nowIso,
      updatedAt: nowIso,
    };

    await purchaseOrderRepo.upsertPurchaseOrder(updatedOrder);
    if (get().pendingOrderForInvoice?.id === orderId) {
      set({ pendingOrderForInvoice: null });
    }

    await get().loadPurchaseOrders();
    set({
      notification: {
        type: "info",
        message: `تم إلغاء أمر الشراء (${updatedOrder.id}) وحفظه في الأرشيف.`,
      },
    });
  },

  deleteDraftPurchaseOrder: async (orderId) => {
    const existing = get().purchaseOrders.find((o) => o.id === orderId);
    if (!existing) return;

    if (existing.status !== "DRAFT") {
      set({
        notification: {
          type: "warning",
          message:
            "يمكن حذف المسودات فقط — للأوامر المرسلة استخدم خيار الإلغاء للحفاظ على سجل التدقيق.",
        },
      });
      return;
    }

    await purchaseOrderRepo.deletePurchaseOrder(orderId);
    if (get().pendingOrderForInvoice?.id === orderId) {
      set({ pendingOrderForInvoice: null });
    }

    await get().loadPurchaseOrders();
    set({
      notification: {
        type: "info",
        message: `تم حذف مسودة أمر الشراء (${orderId}).`,
      },
    });
  },

  addNewProduct: async (newProductData) => {
    const product: ProductEntity = {
      ...newProductData,
      id: `prod-${uuidv4().slice(0, 8)}`,
      branchId: CURRENT_BRANCH_ID,
      updatedAt: new Date().toISOString(),
    };
    await productRepo.upsertProduct(product);
    await get().loadInitialData();
    set({
      notification: {
        type: "success",
        message: `تمت إضافة الصنف الدوائي (${product.name}) إلى قاعدة البيانات.`,
      },
    });
  },
  updateProductDetails: async (productId, patch) => {
    const existing = get().products.find((p) => p.id === productId);
    if (!existing) return;

    const nextBarcode = (patch.barcode ?? existing.barcode).trim();
    if (!nextBarcode) {
      throw new Error("لا يمكن ترك الباركود فارغاً.");
    }

    const barcodeTaken = get().products.some(
      (p) =>
        p.id !== productId &&
        p.barcode.trim().toLowerCase() === nextBarcode.toLowerCase(),
    );
    if (barcodeTaken) {
      throw new Error(`الباركود (${nextBarcode}) مستخدم بالفعل لصنف آخر.`);
    }
    const nextSecondaryName = Object.prototype.hasOwnProperty.call(
      patch,
      "secondaryName",
    )
      ? patch.secondaryName?.trim() || undefined
      : existing.secondaryName;

    const nextDefaultDosage = Object.prototype.hasOwnProperty.call(
      patch,
      "defaultDosage",
    )
      ? patch.defaultDosage?.trim() || undefined
      : existing.defaultDosage;
    const updatedProduct: ProductEntity = {
      ...existing,
      ...patch,
      barcode: nextBarcode,
      name: (patch.name ?? existing.name).trim(),
      secondaryName: nextSecondaryName,
      scientificName: (patch.scientificName ?? existing.scientificName).trim(),
      category: (patch.category ?? existing.category ?? "").trim() || "عام",
      packPrice: Math.max(0.5, Number(patch.packPrice ?? existing.packPrice)),
      weightedCostPrice: Math.max(
        0,
        Number(patch.weightedCostPrice ?? existing.weightedCostPrice),
      ),
      stripsPerPack: Math.max(
        1,
        Math.floor(Number(patch.stripsPerPack ?? existing.stripsPerPack) || 1),
      ),
      minLimit: Math.max(
        0,
        Math.floor(Number(patch.minLimit ?? existing.minLimit) || 0),
      ),
      isControlled: Boolean(patch.isControlled ?? existing.isControlled),
      isColdChain: Boolean(patch.isColdChain ?? existing.isColdChain),
      defaultDosage: nextDefaultDosage,
      // الحفاظ الصريح على الرصيد والدفعات وربط دليل السوق
      stockPacks: existing.stockPacks,
      stockLooseStrips: existing.stockLooseStrips,
      batches: existing.batches,
      catalogSourceId: existing.catalogSourceId,
      updatedAt: new Date().toISOString(),
    };

    await productRepo.upsertProduct(updatedProduct);
    await get().loadInitialData();
    set({
      notification: {
        type: "success",
        message: `تم تحديث بيانات الصنف (${updatedProduct.name}) بنجاح.`,
      },
    });
  },

  importProductsBatch: async (importedProducts) => {
    await productRepo.upsertProductsBulk(importedProducts);
    await get().loadInitialData();
    set({
      notification: {
        type: "success",
        message: `تم استيراد وتحديث (${importedProducts.length}) صنف دوائي دفعة واحدة بنجاح!`,
      },
    });
    return importedProducts.length;
  },

  applyBulkPricing: async (percentChange, categoryFilter) => {
    await productRepo.applyBulkPriceAdjustment(percentChange, categoryFilter);
    await get().loadInitialData();
    set({
      notification: {
        type: "success",
        message: `تم تطبيق تعديل الأسعار الجماعي (${
          percentChange > 0 ? `+${percentChange}%` : `${percentChange}%`
        }) بنجاح.`,
      },
    });
  },

  adjustProductStock: async ({
    productId,
    actualPacks,
    actualLooseStrips,
    targetBatchId,
    reason,
    notes,
    recordLossInFinance,
  }) => {
    const product = get().products.find((p) => p.id === productId);
    if (!product) return;

    const stripsPerPack = Math.max(1, product.stripsPerPack);
    const oldTotalStrips =
      product.stockPacks * stripsPerPack + product.stockLooseStrips;
    const newTotalStrips = actualPacks * stripsPerPack + actualLooseStrips;
    const diffStrips = newTotalStrips - oldTotalStrips;
    const diffPacks = actualPacks - product.stockPacks;

    const updatedBatches = product.batches.map((b) => ({ ...b }));

    if (updatedBatches.length === 0 && actualPacks > 0) {
      updatedBatches.push({
        id: `batch-${uuidv4().slice(0, 8)}`,
        productId: product.id,
        batchNumber: "ADJ-BATCH",
        expiryDate: "2028-12-31",
        qtyPacks: actualPacks,
        branchId: CURRENT_BRANCH_ID,
      });
    } else if (diffPacks > 0) {
      // زيادة جردية: تضاف للدفعة المحددة أو الأحدث
      const target =
        updatedBatches.find((b) => b.id === targetBatchId) || updatedBatches[0];
      if (target) {
        target.qtyPacks += diffPacks;
      }
    } else if (diffPacks < 0) {
      // نقص جردي أو إتلاف: يخصم من الدفعة المحددة ثم بالـ FIFO
      let toDeduct = Math.abs(diffPacks);
      if (targetBatchId !== "AUTO_FIFO") {
        const target = updatedBatches.find((b) => b.id === targetBatchId);
        if (target) {
          const taken = Math.min(target.qtyPacks, toDeduct);
          target.qtyPacks -= taken;
          toDeduct -= taken;
        }
      }
      updatedBatches.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
      for (const b of updatedBatches) {
        if (toDeduct <= 0) break;
        const taken = Math.min(b.qtyPacks, toDeduct);
        b.qtyPacks -= taken;
        toDeduct -= taken;
      }
    }

    const updatedProduct: ProductEntity = {
      ...product,
      stockPacks: actualPacks,
      stockLooseStrips: actualLooseStrips,
      batches: updatedBatches,
      updatedAt: new Date().toISOString(),
    };

    await productRepo.upsertProduct(updatedProduct);

    // تقييد الخسارة بالتكلفة المرجحة في قائمة الدخل دون خصمها من النقد الفعلي لدرج الوردية
    if (diffStrips < 0 && recordLossInFinance) {
      const lossAmount = Number(
        (
          Math.abs(diffStrips) *
          (product.weightedCostPrice / stripsPerPack)
        ).toFixed(2),
      );

      const reasonLabels: Record<typeof reason, string> = {
        STOCKTAKING: "فارق جرد فعلي",
        DAMAGED: "تالف وكسر مخزني",
        EXPIRED: "إعدام صلاحية منتهية",
        SHORTAGE: "عجز مخزني",
      };

      if (lossAmount > 0) {
        const lossExpense: CashExpenseEntity = {
          id: `ADJ-${Date.now().toString().slice(-6)}`,
          title: `${reasonLabels[reason]}: ${product.name}`,
          category: "OTHER",
          amount: lossAmount,
          notes:
            notes.trim() ||
            `تسوية مخزنية من (${product.stockPacks}ع/${product.stockLooseStrips}ش) إلى (${actualPacks}ع/${actualLooseStrips}ش)`,
          createdAt: new Date().toISOString(),
          shiftId: "INVENTORY-LOSS",
          branchId: CURRENT_BRANCH_ID,
        };
        await invoiceRepo.saveExpense(lossExpense);
      }
    }

    await get().loadInitialData();

    set({
      notification: {
        type: diffStrips < 0 ? "warning" : "success",
        message: `تمت تسوية جرد (${product.name}) بنجاح — الرصيد الفعلي الجديد: ${actualPacks} علبة و ${actualLooseStrips} شريط.`,
      },
    });
  },

  // =========================================================================
  // إجراءات جلسات الجرد الفعلي المنظّم (Cycle Stocktake)
  // =========================================================================

  loadStocktakeSessions: async () => {
    const [stocktakeSessions, syncQueue] = await Promise.all([
      stocktakeRepo.getAllStocktakeSessions(),
      invoiceRepo.getSyncQueue(),
    ]);
    set({ stocktakeSessions, syncQueue });
  },

  createStocktakeSession: async (input) => {
    const { products, currentUser } = get();
    let selectedProducts: ProductEntity[] = [];

    if (input.scopeType === "ALL") {
      selectedProducts = [...products];
    } else if (input.scopeType === "CATEGORY") {
      const cat = (input.scopeCategory || "").trim();
      selectedProducts = products.filter((p) => (p.category || "عام") === cat);
    } else if (input.scopeType === "LOW_STOCK") {
      selectedProducts = products.filter((p) => p.stockPacks <= p.minLimit);
    } else if (input.scopeType === "NEAR_EXPIRY") {
      selectedProducts = products.filter(isProductNearExpiryWithin90Days);
    } else if (input.scopeType === "CUSTOM") {
      if (input.productIds && input.productIds.length > 0) {
        const idSet = new Set(input.productIds);
        selectedProducts = products.filter((p) => idSet.has(p.id));
      } else {
        // يُسمح بفتح جلسة مخصصة فارغة للبدء المباشر بمسح الباركود على الرفوف
        selectedProducts = [];
      }
    }

    if (input.scopeType !== "CUSTOM" && selectedProducts.length === 0) {
      set({
        notification: {
          type: "warning",
          message: "لا توجد أصناف مطابقة لنطاق الجرد المختار.",
        },
      });
      return null;
    }

    const items = selectedProducts.map((p) => buildStocktakeItemFromProduct(p));
    const summary = summarizeStocktakeItems(items);
    const nowIso = new Date().toISOString();
    const sessionId = `STK-${Date.now().toString().slice(-6)}`;

    const newSession: StocktakeSessionEntity = {
      id: sessionId,
      title: input.title.trim() || `جلسة جرد ${nowIso.slice(0, 10)}`,
      scopeType: input.scopeType,
      scopeCategory:
        input.scopeType === "CATEGORY"
          ? input.scopeCategory?.trim() || undefined
          : undefined,
      status: "IN_PROGRESS",
      items,
      ...summary,
      recordLossInFinance: input.recordLossInFinance ?? true,
      notes: input.notes?.trim() || undefined,
      createdByUserId: currentUser?.id,
      createdByName: currentUser?.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      branchId: CURRENT_BRANCH_ID,
    };

    await stocktakeRepo.upsertStocktakeSession(newSession);
    await get().loadStocktakeSessions();

    set({
      notification: {
        type: "success",
        message: `تم فتح جلسة الجرد (${newSession.id}) بنجاح (${newSession.totalItemsCount} صنف).`,
      },
    });

    return newSession;
  },

  updateStocktakeItemCount: async ({
    sessionId,
    productId,
    countedPacks,
    countedLooseStrips,
    notes,
  }) => {
    const existing = get().stocktakeSessions.find((s) => s.id === sessionId);
    if (!existing || existing.status !== "IN_PROGRESS") return;

    const safePacks = Math.max(0, Math.floor(Number(countedPacks) || 0));
    const safeStrips = Math.max(0, Math.floor(Number(countedLooseStrips) || 0));
    const nowIso = new Date().toISOString();

    const idx = existing.items.findIndex((it) => it.productId === productId);
    let nextItems: StocktakeItemEntity[];

    if (idx >= 0) {
      const target = existing.items[idx];
      const { varianceStrips, varianceValue } = computeStocktakeItemVariance({
        stripsPerPack: target.stripsPerPack,
        weightedCostPrice: target.weightedCostPrice,
        systemPacks: target.systemPacks,
        systemLooseStrips: target.systemLooseStrips,
        countedPacks: safePacks,
        countedLooseStrips: safeStrips,
        isCounted: true,
      });

      nextItems = existing.items.map((item, i) =>
        i === idx
          ? {
              ...item,
              countedPacks: safePacks,
              countedLooseStrips: safeStrips,
              varianceStrips,
              varianceValue,
              isCounted: true,
              countedAt: nowIso,
              notes:
                notes !== undefined ? notes.trim() || undefined : item.notes,
            }
          : item,
      );
    } else {
      const product = get().products.find((p) => p.id === productId);
      if (!product) return;

      const base = buildStocktakeItemFromProduct(product, safePacks);
      const { varianceStrips, varianceValue } = computeStocktakeItemVariance({
        stripsPerPack: base.stripsPerPack,
        weightedCostPrice: base.weightedCostPrice,
        systemPacks: base.systemPacks,
        systemLooseStrips: base.systemLooseStrips,
        countedPacks: safePacks,
        countedLooseStrips: safeStrips,
        isCounted: true,
      });

      nextItems = [
        {
          ...base,
          countedPacks: safePacks,
          countedLooseStrips: safeStrips,
          varianceStrips,
          varianceValue,
          isCounted: true,
          countedAt: nowIso,
          notes: notes?.trim() || undefined,
        },
        ...existing.items,
      ];
    }

    const summary = summarizeStocktakeItems(nextItems);
    const updatedSession: StocktakeSessionEntity = {
      ...existing,
      items: nextItems,
      ...summary,
      updatedAt: nowIso,
    };

    await stocktakeRepo.upsertStocktakeSession(updatedSession);
    await get().loadStocktakeSessions();
  },

  addProductToStocktakeSession: async (
    sessionId,
    productId,
    initialCountedPacks,
  ) => {
    const existing = get().stocktakeSessions.find((s) => s.id === sessionId);
    if (!existing || existing.status !== "IN_PROGRESS") return false;

    if (existing.items.some((it) => it.productId === productId)) {
      return false;
    }

    const product = get().products.find((p) => p.id === productId);
    if (!product) return false;

    const newItem = buildStocktakeItemFromProduct(product, initialCountedPacks);
    const nextItems = [newItem, ...existing.items];
    const summary = summarizeStocktakeItems(nextItems);

    const updatedSession: StocktakeSessionEntity = {
      ...existing,
      items: nextItems,
      ...summary,
      updatedAt: new Date().toISOString(),
    };

    await stocktakeRepo.upsertStocktakeSession(updatedSession);
    await get().loadStocktakeSessions();
    return true;
  },

  completeStocktakeSession: async (sessionId, options) => {
    const { currentUser } = get();

    try {
      const useCase = new CompleteStocktakeSessionUseCase(
        productRepo,
        invoiceRepo,
        stocktakeRepo,
      );

      const { session, adjustedProductsCount, recordedLossAmount } =
        await useCase.execute(sessionId, {
          recordLossInFinance: options?.recordLossInFinance,
          notes: options?.notes,
          completedByUserId: currentUser?.id,
          completedByName: currentUser?.name,
        });

      await get().loadInitialData();
      const currencySymbol = get().settings.currencySymbol;
      set({
        notification: {
          type: recordedLossAmount > 0 ? "warning" : "success",
          message:
            recordedLossAmount > 0
              ? `تم اعتماد جلسة الجرد (${session.id}) وتسوية (${adjustedProductsCount}) صنف — وتقييد عجز بقيمة ${formatMoney(recordedLossAmount, currencySymbol)} في قائمة الدخل.`
              : `تم اعتماد جلسة الجرد (${session.id}) وتسوية (${adjustedProductsCount}) صنف بنجاح.`,
        },
      });

      return session;
    } catch (err) {
      set({
        notification: {
          type: "error",
          message:
            err instanceof Error
              ? err.message
              : "تعذر اعتماد جلسة الجرد الفعلي.",
        },
      });
      return null;
    }
  },

  cancelStocktakeSession: async (sessionId) => {
    const existing = get().stocktakeSessions.find((s) => s.id === sessionId);
    if (!existing) return;

    if (existing.status !== "IN_PROGRESS") {
      set({
        notification: {
          type: "warning",
          message: "يمكن إلغاء الجلسات المفتوحة (قيد الجرد) فقط.",
        },
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedSession: StocktakeSessionEntity = {
      ...existing,
      status: "CANCELLED",
      cancelledAt: nowIso,
      updatedAt: nowIso,
    };

    await stocktakeRepo.upsertStocktakeSession(updatedSession);
    await get().loadStocktakeSessions();

    set({
      notification: {
        type: "info",
        message: `تم إلغاء جلسة الجرد (${updatedSession.id}) وحفظها في الأرشيف.`,
      },
    });
  },

  deleteStocktakeSession: async (sessionId) => {
    const existing = get().stocktakeSessions.find((s) => s.id === sessionId);
    if (!existing) return;

    if (existing.status === "COMPLETED") {
      set({
        notification: {
          type: "warning",
          message:
            "لا يمكن حذف جلسة جرد معتمدة ومُرحّلة حفاظاً على سجل التدقيق.",
        },
      });
      return;
    }

    try {
      await stocktakeRepo.deleteStocktakeSession(sessionId);
      await get().loadStocktakeSessions();
      set({
        notification: {
          type: "info",
          message: `تم حذف جلسة الجرد (${sessionId}).`,
        },
      });
    } catch (err) {
      set({
        notification: {
          type: "error",
          message: err instanceof Error ? err.message : "تعذر حذف جلسة الجرد.",
        },
      });
    }
  },
});
