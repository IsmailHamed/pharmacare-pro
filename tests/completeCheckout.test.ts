import { describe, it, expect, vi, beforeEach } from "vitest";
import { CompleteCheckoutUseCase } from "../src/application/use-cases/CompleteCheckoutUseCase";
import { CartItemEntity, ProductEntity } from "../src/domain/entities";
import { IProductRepository } from "../src/domain/repositories/IProductRepository";
import { IInvoiceRepository } from "../src/domain/repositories/IInvoiceRepository";
import { IBatchRepository } from "../src/domain/repositories/IBatchRepository";

const makeProduct = (overrides: Partial<ProductEntity> = {}): ProductEntity => ({
  id: "p-1",
  barcode: "628001",
  name: "Augmentin 1g",
  scientificName: "Amoxicillin + Clavulanic",
  category: "مضادات حيوية",
  packPrice: 50,
  weightedCostPrice: 30,
  stripsPerPack: 2,
  stockPacks: 10,
  stockLooseStrips: 0,
  minLimit: 2,
  isControlled: false,
  branchId: "MAIN_BRANCH",
  updatedAt: "2026-01-01T00:00:00.000Z",
  batches: [
    {
      id: "b-1",
      productId: "p-1",
      batchNumber: "AUG-2026",
      expiryDate: "2026-12-01",
      qtyPacks: 10,
      branchId: "MAIN_BRANCH",
    },
  ],
  ...overrides,
});

describe("CompleteCheckoutUseCase —  إتمام البيع والمرتجعات والدفع المختلط", () => {
  let productRepo: IProductRepository;
  let invoiceRepo: IInvoiceRepository;
  let batchRepo: IBatchRepository;
  let useCase: CompleteCheckoutUseCase;

  beforeEach(() => {
    productRepo = {
      updateStock: vi.fn().mockResolvedValue(undefined),
    } as unknown as IProductRepository;

    invoiceRepo = {
      saveInvoice: vi.fn().mockResolvedValue(undefined),
      saveControlledDrugLog: vi.fn().mockResolvedValue(undefined),
      getAllInvoices: vi.fn().mockResolvedValue([]),
    } as unknown as IInvoiceRepository;

    batchRepo = {
      updateBatchesAfterFIFO: vi.fn().mockResolvedValue(undefined),
      saveBatch: vi.fn().mockResolvedValue(undefined),
    } as unknown as IBatchRepository;

    useCase = new CompleteCheckoutUseCase(productRepo, invoiceRepo, batchRepo);
  });

  it("يرفض إتمام البيع إذا كانت السلة فارغة", async () => {
    await expect(useCase.execute([], 0, "")).rejects.toThrow(/السلة فارغة/);
  });

  it("يحسب الخصم وصافي الربح ويخصم المخزون وFIFO في البيع النقدي", async () => {
    const product = makeProduct();
    const cart: CartItemEntity[] = [
      { cartKey: "p-1-pack", product, unit: "pack", qty: 2, unitPrice: 50 },
    ];

    const inv = await useCase.execute(cart, 10, "أحمد", "SALE", "CASH", {
      shiftId: "SHIFT-1",
      performedByName: "د. عمر",
    });

    expect(inv.subtotal).toBe(100);
    expect(inv.totalAmount).toBe(90);
    expect(inv.cashPaidAmount).toBe(90);
    expect(inv.creditAmount).toBe(0);
    expect(inv.totalCostAmount).toBe(60);
    expect(inv.netProfit).toBe(30);
    expect(productRepo.updateStock).toHaveBeenCalledWith("p-1", 8, 0);
    expect(batchRepo.updateBatchesAfterFIFO).toHaveBeenCalledTimes(1);
    expect(invoiceRepo.saveInvoice).toHaveBeenCalledTimes(1);
  });

  it("يقسّم الدفع المختلط (SPLIT) بدقة ويرفضه بدون اسم عميل", async () => {
    const product = makeProduct();
    const cart: CartItemEntity[] = [
      { cartKey: "p-1-pack", product, unit: "pack", qty: 2, unitPrice: 50 },
    ];

    await expect(
      useCase.execute(cart, 0, "", "SALE", "SPLIT", { splitCashAmount: 40 }),
    ).rejects.toThrow(/اسم العميل/);

    const inv = await useCase.execute(cart, 0, "خالد", "SALE", "SPLIT", {
      splitCashAmount: 40,
    });

    expect(inv.totalAmount).toBe(100);
    expect(inv.cashPaidAmount).toBe(40);
    expect(inv.creditAmount).toBe(60);
  });

  it("يمنع بيع دواء مراقب بدون بيانات الوصفة ويوثّقه تلقائياً عند اكتمالها", async () => {
    const controlled = makeProduct({ isControlled: true, name: "Lyrica 75mg" });

    await expect(
      useCase.execute(
        [{ cartKey: "c-1", product: controlled, unit: "pack", qty: 1, unitPrice: 50 }],
        0,
        "مريض",
      ),
    ).rejects.toThrow(/الدواء المراقب/);

    await useCase.execute(
      [
        {
          cartKey: "c-1",
          product: controlled,
          unit: "pack",
          qty: 1,
          unitPrice: 50,
          controlledMeta: {
            patientName: "سالم علي",
            nationalId: "1020304050",
            doctorName: "د. فهد",
            prescriptionId: "RX-991",
          },
        },
      ],
      0,
      "سالم  علي",
    );

    expect(invoiceRepo.saveControlledDrugLog).toHaveBeenCalledTimes(1);
  });

  it("يعيد الكمية للمخزون ويسجّل الربح بالسالب في حالة المرتجع (RETURN)", async () => {
    const product = makeProduct({ stockPacks: 5 });
    const cart: CartItemEntity[] = [
      { cartKey: "p-1-pack", product, unit: "pack", qty: 1, unitPrice: 50 },
    ];

    const ret = await useCase.execute(cart, 0, "أحمد", "RETURN", "CASH");

    expect(ret.type).toBe("RETURN");
    expect(ret.netProfit).toBe(-20);
    expect(productRepo.updateStock).toHaveBeenCalledWith("p-1", 6, 0);
  });
});