import {
  CartItemEntity,
  ControlledDrugLogEntity,
  BatchEntity,
  ProductEntity,
} from "../../domain/entities";
import {
  InvoiceEntity,
  InvoicePaymentMode,
} from "../../domain/entities/Invoice";
import { IProductRepository } from "../../domain/repositories/IProductRepository";
import { IInvoiceRepository } from "../../domain/repositories/IInvoiceRepository";
import { IBatchRepository } from "../../domain/repositories/IBatchRepository";
import { validateReturnCartAgainstSource } from "../../domain/utils/returnTracker";
import { formatMoney } from "../../domain/utils/currency";
import { CalculateFIFOUseCase } from "./CalculateFIFO";
import { CURRENT_BRANCH_ID } from "../../infrastructure/db/database";
import { v4 as uuidv4 } from "uuid";

export interface CheckoutAuditContext {
  shiftId?: string;
  performedByUserId?: string;
  performedByName?: string;
  returnSourceInvoiceId?: string;
  splitCashAmount?: number;
  currencySymbol?: string;
}

export class CompleteCheckoutUseCase {
  private fifoCalculator = new CalculateFIFOUseCase();

  constructor(
    private productRepo: IProductRepository,
    private invoiceRepo: IInvoiceRepository,
    private batchRepo?: IBatchRepository,
  ) {}

  /**
   * تنفيذ عملية إتمام البيع أو المرتجع مع تطبيق FIFO صارم ومنع تكرار/تجاوز المرتجع وتوثيق الأدوية المراقبة والمنفّذ
   */
  async execute(
    cart: CartItemEntity[],
    discountPercent: number,
    customerName: string,
    invoiceType: "SALE" | "RETURN" = "SALE",
    paymentMode: InvoicePaymentMode = "CASH",
    auditContext?: CheckoutAuditContext,
  ): Promise<InvoiceEntity> {
    if (cart.length === 0) {
      throw new Error("لا يمكن إتمام العملية، السلة فارغة.");
    }

    // التحقق الصارم من سقف الكميات القابلة للإرجاع ومنع تكرار المرتجع للفاتورة الأصلية
    const normalizedReturnSourceId =
      invoiceType === "RETURN"
        ? auditContext?.returnSourceInvoiceId?.trim() || undefined
        : undefined;

    if (normalizedReturnSourceId) {
      const allInvoices = await this.invoiceRepo.getAllInvoices();
      const sourceInvoice = allInvoices.find(
        (inv) => inv.id === normalizedReturnSourceId && inv.type === "SALE",
      );

      if (!sourceInvoice) {
        throw new Error(
          `لم يتم العثور على فاتورة المبيعات الأصلية (${normalizedReturnSourceId}) للتحقق من المرتجع.`,
        );
      }

      const validation = validateReturnCartAgainstSource(
        cart,
        sourceInvoice,
        allInvoices,
      );
      if (!validation.valid) {
        throw new Error(
          validation.message || "الكميات المطلوب إرجاعها غير صالحة.",
        );
      }
    }

    // التحقق الصارم من وجود بيانات الوصفة والمريض لأي دواء مراقب
    for (const item of cart) {
      if (invoiceType === "SALE" && item.product.isControlled) {
        const meta = item.controlledMeta;
        if (
          !meta ||
          !meta.patientName.trim() ||
          !meta.nationalId.trim() ||
          !meta.doctorName.trim() ||
          !meta.prescriptionId.trim()
        ) {
          throw new Error(
            `لا يمكن صرف الدواء المراقب (${item.product.name}) دون استكمال بيانات المريض، الرقم الوطني، الطبيب، ورقم الوصفة.`,
          );
        }
      }
    }

    // 1. الحسابات المالية وحساب التكلفة المرجحة وصافي الربح
    const subtotal = Number(
      cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0).toFixed(2),
    );
    const safeDiscount = Math.min(100, Math.max(0, discountPercent));
    const discountAmount = Number(((subtotal * safeDiscount) / 100).toFixed(2));
    const totalAmount = Number(
      Math.max(0, subtotal - discountAmount).toFixed(2),
    );

    // التحقق المحاسبي الصارم من تفصيل الدفع (نقدي / آجل / مختلط نقدي+آجل)
    const totalHalalas = Math.round(totalAmount * 100);
    let cashPaidAmount = 0;
    let creditAmount = 0;

    if (paymentMode === "CASH") {
      cashPaidAmount = totalHalalas / 100;
      creditAmount = 0;
    } else if (paymentMode === "CREDIT") {
      if (!customerName.trim()) {
        throw new Error(
          "في الدفع الآجل يجب إدخال اسم العميل لتقييد الفاتورة على حسابه.",
        );
      }
      cashPaidAmount = 0;
      creditAmount = totalHalalas / 100;
    } else {
      if (!customerName.trim()) {
        throw new Error(
          "في الدفع المختلط يجب إدخال اسم العميل لتقييد الجزء الآجل على حسابه.",
        );
      }

      const cashHalalas = Math.round(
        Number(auditContext?.splitCashAmount ?? 0) * 100,
      );
      if (
        totalHalalas <= 0 ||
        cashHalalas <= 0 ||
        cashHalalas >= totalHalalas
      ) {
        throw new Error(
          `في الدفع المختلط يجب أن يكون المبلغ المدفوع نقداً أكبر من 0 وأقل من الصافي (${formatMoney(totalAmount, auditContext?.currencySymbol)}).`,
        );
      }

      cashPaidAmount = cashHalalas / 100;
      creditAmount = (totalHalalas - cashHalalas) / 100;
    }

    let totalCostAmount = 0;
    const enrichedItems: CartItemEntity[] = [];
    const invoiceId = `INV-${Date.now()}`;
    const createdAt = new Date().toISOString();

    // تتبّع أحدث حالة رصيد لكل صنف أثناء التنفيذ لمعالجة وجود سطرَي علبة وشريط لنفس الدواء في سلة واحدة بدقة
    const runningProducts = new Map<string, ProductEntity>();

    // 2. معالجة المخزون بنظام التجزئة و FIFO
    for (const item of cart) {
      const product = runningProducts.get(item.product.id) || item.product;
      const stripsPerPack = Math.max(1, product.stripsPerPack);
      const unitCost =
        item.unit === "pack"
          ? product.weightedCostPrice
          : Number((product.weightedCostPrice / stripsPerPack).toFixed(2));

      totalCostAmount = Number(
        (totalCostAmount + unitCost * item.qty).toFixed(2),
      );

      if (invoiceType === "SALE") {
        const fifoResult = this.fifoCalculator.execute(
          product,
          item.unit,
          item.qty,
        );

        await this.productRepo.updateStock(
          product.id,
          fifoResult.newStockPacks,
          fifoResult.newStockLooseStrips,
        );

        if (this.batchRepo) {
          await this.batchRepo.updateBatchesAfterFIFO(
            product.id,
            fifoResult.updatedBatches,
          );
        }

        runningProducts.set(product.id, {
          ...product,
          stockPacks: fifoResult.newStockPacks,
          stockLooseStrips: fifoResult.newStockLooseStrips,
          batches: fifoResult.updatedBatches,
        });

        const primaryBatchNumber =
          fifoResult.allocations[0]?.batchNumber ||
          product.batches[0]?.batchNumber ||
          "BATCH-GENERAL";

        // تسجيل الدواء المراقب في السجل الرسمي للجهات الصحية
        if (product.isControlled && item.controlledMeta) {
          const logEntry: ControlledDrugLogEntity = {
            id: uuidv4(),
            invoiceId,
            productId: product.id,
            productName: product.name,
            scientificName: product.scientificName,
            barcode: product.barcode,
            unit: item.unit,
            qty: item.qty,
            batchNumber: primaryBatchNumber,
            patientName: item.controlledMeta.patientName,
            nationalId: item.controlledMeta.nationalId,
            doctorName: item.controlledMeta.doctorName,
            prescriptionId: item.controlledMeta.prescriptionId,
            dispensedAt: createdAt,
            branchId: CURRENT_BRANCH_ID,
          };
          await this.invoiceRepo.saveControlledDrugLog(logEntry);
        }

        enrichedItems.push({
          ...item,
          fifoAllocations: fifoResult.allocations,
        });
      } else {
        // حالة المرتجع (RETURN): إعادة الكمية للمخزون
        const totalCurrentStrips =
          product.stockPacks * stripsPerPack + product.stockLooseStrips;
        const returnedStrips =
          item.unit === "pack" ? item.qty * stripsPerPack : item.qty;
        const updatedTotalStrips = totalCurrentStrips + returnedStrips;

        const newPacks = Math.floor(updatedTotalStrips / stripsPerPack);
        const newLooseStrips = updatedTotalStrips % stripsPerPack;
        const addedPacks = Math.max(0, newPacks - product.stockPacks);

        await this.productRepo.updateStock(
          product.id,
          newPacks,
          newLooseStrips,
        );

        if (this.batchRepo && addedPacks > 0) {
          const targetBatch: BatchEntity = product.batches[0]
            ? {
                ...product.batches[0],
                qtyPacks: addedPacks,
              }
            : {
                id: uuidv4(),
                productId: product.id,
                batchNumber: "RET-BATCH",
                expiryDate: "2028-12-31",
                qtyPacks: addedPacks,
                branchId: CURRENT_BRANCH_ID,
              };
          await this.batchRepo.saveBatch(product.id, targetBatch);
        }

        runningProducts.set(product.id, {
          ...product,
          stockPacks: newPacks,
          stockLooseStrips: newLooseStrips,
        });

        enrichedItems.push({ ...item });
      }
    }

    const netProfit = Number(
      (
        (invoiceType === "SALE" ? 1 : -1) *
        (totalAmount - totalCostAmount)
      ).toFixed(2),
    );

    const invoice: InvoiceEntity = {
      id: invoiceId,
      type: invoiceType,
      paymentMode,
      customerName:
        customerName.trim() ||
        (paymentMode === "CREDIT" ? "عميل آجل" : "زبون نقدي"),
      subtotal,
      discountPercent: safeDiscount,
      totalAmount,
      cashPaidAmount,
      creditAmount,
      totalCostAmount,
      netProfit,
      items: enrichedItems,
      createdAt,
      shiftId: auditContext?.shiftId,
      performedByUserId: auditContext?.performedByUserId,
      performedByName: auditContext?.performedByName?.trim() || undefined,
      returnSourceInvoiceId: normalizedReturnSourceId,
      branchId: CURRENT_BRANCH_ID,
    };

    await this.invoiceRepo.saveInvoice(invoice);
    return invoice;
  }
}
