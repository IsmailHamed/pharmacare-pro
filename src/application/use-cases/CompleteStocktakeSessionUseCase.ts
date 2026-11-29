import { v4 as uuidv4 } from "uuid";
import {
  CashExpenseEntity,
  ProductEntity,
  StocktakeItemEntity,
  StocktakeSessionEntity,
  computeStocktakeItemVariance,
  summarizeStocktakeItems,
} from "../../domain/entities";
import { IStocktakeRepository } from "../../domain/repositories/IStocktakeRepository";
import { CURRENT_BRANCH_ID } from "../../infrastructure/db/database";

export interface StocktakeProductRepository {
  getAllProducts(): Promise<ProductEntity[]>;
  upsertProduct(product: ProductEntity): Promise<void>;
}

export interface StocktakeExpenseRepository {
  saveExpense(expense: CashExpenseEntity): Promise<void>;
}

export interface CompleteStocktakeOptions {
  recordLossInFinance?: boolean;
  notes?: string;
  completedByUserId?: string;
  completedByName?: string;
}

export interface CompleteStocktakeResult {
  session: StocktakeSessionEntity;
  adjustedProductsCount: number;
  recordedLossAmount: number;
}

export class CompleteStocktakeSessionUseCase {
  constructor(
    private readonly productRepo: StocktakeProductRepository,
    private readonly invoiceRepo: StocktakeExpenseRepository,
    private readonly stocktakeRepo: IStocktakeRepository,
  ) {}

  async execute(
    sessionId: string,
    options: CompleteStocktakeOptions = {},
  ): Promise<CompleteStocktakeResult> {
    const existing =
      await this.stocktakeRepo.getStocktakeSessionById(sessionId);
    if (!existing) {
      throw new Error("تعذر العثور على جلسة الجرد المطلوبة.");
    }

    if (existing.status !== "IN_PROGRESS") {
      throw new Error(
        "لا يمكن اعتماد هذه الجلسة لأنها معتمدة مسبقاً أو ملغاة.",
      );
    }

    const hasCountedItem = existing.items.some(
      (item) =>
        item.isCounted &&
        item.countedPacks !== null &&
        item.countedLooseStrips !== null,
    );

    if (!hasCountedItem) {
      throw new Error(
        "يجب عدّ صنف واحد على الأقل قبل اعتماد جلسة الجرد وترحيل الفروقات.",
      );
    }

    const nowIso = new Date().toISOString();
    const recordLossInFinance =
      options.recordLossInFinance ?? existing.recordLossInFinance;

    const allProducts = await this.productRepo.getAllProducts();
    const productById = new Map<string, ProductEntity>();
    for (const prod of allProducts) {
      productById.set(prod.id, prod);
    }

    let adjustedProductsCount = 0;
    let shortageItemsCount = 0;
    let totalShortageAmount = 0;

    const finalizedItems: StocktakeItemEntity[] = [];

    for (const item of existing.items) {
      if (
        !item.isCounted ||
        item.countedPacks === null ||
        item.countedLooseStrips === null
      ) {
        finalizedItems.push(item);
        continue;
      }

      const liveProduct = productById.get(item.productId);
      if (!liveProduct) {
        finalizedItems.push(item);
        continue;
      }

      const stripsPerPack = Math.max(
        1,
        Math.floor(liveProduct.stripsPerPack || 1),
      );
      const rawCountedTotalStrips = Math.max(
        0,
        Math.floor(item.countedPacks) * stripsPerPack +
          Math.floor(item.countedLooseStrips),
      );
      const actualPacks = Math.floor(rawCountedTotalStrips / stripsPerPack);
      const actualLooseStrips = rawCountedTotalStrips % stripsPerPack;

      const oldTotalStrips =
        liveProduct.stockPacks * stripsPerPack + liveProduct.stockLooseStrips;
      const diffStrips = rawCountedTotalStrips - oldTotalStrips;
      const diffPacks = actualPacks - liveProduct.stockPacks;

      const { varianceStrips, varianceValue } = computeStocktakeItemVariance({
        stripsPerPack,
        weightedCostPrice: liveProduct.weightedCostPrice,
        systemPacks: liveProduct.stockPacks,
        systemLooseStrips: liveProduct.stockLooseStrips,
        countedPacks: actualPacks,
        countedLooseStrips: actualLooseStrips,
        isCounted: true,
      });

      finalizedItems.push({
        ...item,
        stripsPerPack,
        weightedCostPrice: liveProduct.weightedCostPrice,
        systemPacks: liveProduct.stockPacks,
        systemLooseStrips: liveProduct.stockLooseStrips,
        countedPacks: actualPacks,
        countedLooseStrips: actualLooseStrips,
        varianceStrips,
        varianceValue,
        countedAt: item.countedAt || nowIso,
      });

      if (diffStrips === 0) {
        continue;
      }

      const updatedBatches = (liveProduct.batches || []).map((b) => ({ ...b }));

      if (updatedBatches.length === 0 && actualPacks > 0) {
        updatedBatches.push({
          id: `batch-${uuidv4().slice(0, 8)}`,
          productId: liveProduct.id,
          batchNumber: "STK-BATCH",
          expiryDate: "2028-12-31",
          qtyPacks: actualPacks,
          branchId: liveProduct.branchId || CURRENT_BRANCH_ID,
        });
      } else if (diffPacks > 0) {
        // زيادة جردية: تُضاف للدفعة الأبعد صلاحية لتجنب الإضافة على دفعة منتهية
        const sortedDesc = [...updatedBatches].sort((a, b) =>
          b.expiryDate.localeCompare(a.expiryDate),
        );
        const target = sortedDesc[0];
        if (target) {
          target.qtyPacks += diffPacks;
        }
      } else if (diffPacks < 0) {
        // عجز جردي: يُخصم تلقائياً من التشغيلات الأقدم صلاحية أولاً (FIFO/FEFO)
        let toDeduct = Math.abs(diffPacks);
        updatedBatches.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
        for (const batch of updatedBatches) {
          if (toDeduct <= 0) break;
          const taken = Math.min(batch.qtyPacks, toDeduct);
          batch.qtyPacks -= taken;
          toDeduct -= taken;
        }
      }

      const updatedProduct: ProductEntity = {
        ...liveProduct,
        stockPacks: actualPacks,
        stockLooseStrips: actualLooseStrips,
        batches: updatedBatches,
        updatedAt: nowIso,
      };

      await this.productRepo.upsertProduct(updatedProduct);
      adjustedProductsCount += 1;

      if (varianceValue < 0) {
        shortageItemsCount += 1;
        totalShortageAmount = Number(
          (totalShortageAmount + Math.abs(varianceValue)).toFixed(2),
        );
      }
    }

    const summary = summarizeStocktakeItems(finalizedItems);
    const branchId = existing.branchId || CURRENT_BRANCH_ID;
    let recordedLossAmount = 0;

    // تقييد خسارة العجز الجردي في قائمة الدخل دون خصمها من النقد الفعلي لدرج الوردية
    if (recordLossInFinance && totalShortageAmount > 0) {
      recordedLossAmount = totalShortageAmount;
      const lossExpense: CashExpenseEntity = {
        id: `STK-LOSS-${Date.now().toString().slice(-6)}`,
        title: `عجز جلسة جرد (${existing.id}): ${existing.title}`,
        category: "OTHER",
        amount: recordedLossAmount,
        notes: [
          `عجز جردي في ${shortageItemsCount} صنف من أصل ${summary.countedItemsCount} صنف مجرود`,
          options.notes?.trim() || existing.notes?.trim(),
        ]
          .filter(Boolean)
          .join(" — "),
        shiftId: "INVENTORY-LOSS",
        performedByUserId: options.completedByUserId,
        performedByName: options.completedByName,
        createdAt: nowIso,
        branchId,
      };
      await this.invoiceRepo.saveExpense(lossExpense);
    }

    const completedSession: StocktakeSessionEntity = {
      ...existing,
      status: "COMPLETED",
      items: finalizedItems,
      ...summary,
      recordLossInFinance,
      notes:
        options.notes !== undefined
          ? options.notes.trim() || undefined
          : existing.notes,
      completedByUserId: options.completedByUserId,
      completedByName: options.completedByName,
      completedAt: nowIso,
      updatedAt: nowIso,
      branchId,
    };

    await this.stocktakeRepo.upsertStocktakeSession(completedSession);

    return {
      session: completedSession,
      adjustedProductsCount,
      recordedLossAmount,
    };
  }
}
