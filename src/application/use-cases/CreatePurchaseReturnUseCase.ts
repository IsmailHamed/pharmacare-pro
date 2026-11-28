import { v4 as uuidv4 } from "uuid";
import {
  ProductEntity,
  PurchaseReturnEntity,
  PurchaseReturnItemEntity,
  PurchaseReturnReason,
  PurchaseReturnSettlementMode,
} from "../../domain/entities";
import { IProductRepository } from "../../domain/repositories/IProductRepository";
import { IBatchRepository } from "../../domain/repositories/IBatchRepository";
import { IInvoiceRepository } from "../../domain/repositories/IInvoiceRepository";
import { CURRENT_BRANCH_ID } from "../../infrastructure/db/database";

export interface PurchaseReturnLineInput {
  product: ProductEntity;
  batchId: string;
  qtyPacks: number;
  unitCost: number;
  reason: PurchaseReturnReason;
}

export interface PurchaseReturnAuditContext {
  supplierId?: string;
  sourcePurchaseInvoiceId?: string;
  notes?: string;
  shiftId?: string;
  performedByUserId?: string;
  performedByName?: string;
}

export class CreatePurchaseReturnUseCase {
  constructor(
    private productRepo: IProductRepository,
    private batchRepo: IBatchRepository,
    private invoiceRepo: IInvoiceRepository,
  ) {}

  async execute(
    supplierName: string,
    settlementMode: PurchaseReturnSettlementMode,
    lines: PurchaseReturnLineInput[],
    context?: PurchaseReturnAuditContext,
  ): Promise<PurchaseReturnEntity> {
    const cleanSupplier = supplierName.trim();
    if (!cleanSupplier) {
      throw new Error(
        "يرجى تحديد اسم المستودع / المورّد لإتمام مرتجع المشتريات.",
      );
    }

    if (lines.length === 0) {
      throw new Error(
        "أضف صنفاً واحداً على الأقل لإنشاء إشعار مرتجع المشتريات.",
      );
    }

    // 1. مرحلة التحقق المسبق على نسخة عاملة قبل تعديل أي صف في قاعدة البيانات
    const workingProducts = new Map<string, ProductEntity>();
    const preparedItems: PurchaseReturnItemEntity[] = [];

    for (const line of lines) {
      const safeQty = Math.floor(Number(line.qtyPacks) || 0);
      const safeCost = Number(
        Math.max(0, Number(line.unitCost) || 0).toFixed(2),
      );

      if (safeQty <= 0) {
        throw new Error(
          `كمية الإرجاع للصنف (${line.product.name}) يجب أن تكون علبة واحدة على الأقل.`,
        );
      }

      const currentProduct = workingProducts.get(line.product.id) || {
        ...line.product,
        batches: line.product.batches.map((b) => ({ ...b })),
      };

      const targetBatch = currentProduct.batches.find(
        (b) => b.id === line.batchId,
      );
      if (!targetBatch) {
        throw new Error(
          `لم يتم العثور على التشغيلة المحددة للصنف (${currentProduct.name}).`,
        );
      }

      if (safeQty > targetBatch.qtyPacks) {
        throw new Error(
          `الكمية المطلوب إرجاعها من (${currentProduct.name}) للتشغيلة (${targetBatch.batchNumber}) تتجاوز رصيدها المتاح (${targetBatch.qtyPacks} علبة).`,
        );
      }

      if (safeQty > currentProduct.stockPacks) {
        throw new Error(
          `رصيد العلب المتاح من (${currentProduct.name}) هو (${currentProduct.stockPacks}) ولا يكفي لإرجاع (${safeQty}) علبة.`,
        );
      }

      targetBatch.qtyPacks -= safeQty;
      currentProduct.stockPacks -= safeQty;
      workingProducts.set(currentProduct.id, currentProduct);

      preparedItems.push({
        id: `preti-${uuidv4().slice(0, 8)}`,
        productId: currentProduct.id,
        productName: currentProduct.name,
        scientificName: currentProduct.scientificName,
        barcode: currentProduct.barcode,
        batchId: targetBatch.id,
        batchNumber: targetBatch.batchNumber,
        expiryDate: targetBatch.expiryDate,
        qtyPacks: safeQty,
        unitCost: safeCost,
        lineTotal: Number((safeQty * safeCost).toFixed(2)),
        reason: line.reason,
      });
    }

    // 2. ترحيل خصم المخزون والتشغيلات المحددة
    for (const updatedProduct of workingProducts.values()) {
      await this.productRepo.updateStock(
        updatedProduct.id,
        updatedProduct.stockPacks,
        updatedProduct.stockLooseStrips,
      );
      await this.batchRepo.updateBatchesAfterFIFO(
        updatedProduct.id,
        updatedProduct.batches,
      );
    }

    const totalAmount = Number(
      preparedItems.reduce((sum, it) => sum + it.lineTotal, 0).toFixed(2),
    );

    const purchaseReturn: PurchaseReturnEntity = {
      id: `PRET-${Date.now()}`,
      supplierId: context?.supplierId,
      supplierName: cleanSupplier,
      sourcePurchaseInvoiceId:
        context?.sourcePurchaseInvoiceId?.trim() || undefined,
      settlementMode,
      totalAmount,
      items: preparedItems,
      notes: context?.notes?.trim() || undefined,
      shiftId: context?.shiftId,
      performedByUserId: context?.performedByUserId,
      performedByName: context?.performedByName?.trim() || undefined,
      createdAt: new Date().toISOString(),
      branchId: CURRENT_BRANCH_ID,
    };

    await this.invoiceRepo.savePurchaseReturn(purchaseReturn);
    return purchaseReturn;
  }
}
