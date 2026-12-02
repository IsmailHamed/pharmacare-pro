import { describe, it, expect } from "vitest";
import { normalizeSearchText, toPhoneticKey } from "../src/domain/utils/fuzzySearch";
import { formatStripsLabel } from "../src/domain/utils/returnTracker";
import { CalculateFIFOUseCase } from "../src/application/use-cases/CalculateFIFO";
import { AddPurchaseWithBonusUseCase } from "../src/application/use-cases/AddPurchaseWithBonus";
import { ClinicalDecisionUseCase } from "../src/application/use-cases/ClinicalDecisionUseCase";
import { CartItemEntity, ProductEntity } from "../src/domain/entities";

const makeDrug = (
  id: string,
  name: string,
  scientificName: string,
  overrides: Partial<ProductEntity> = {},
): ProductEntity => ({
  id,
  barcode: `628000${id}`,
  name,
  scientificName,
  category: "عام",
  packPrice: 30,
  weightedCostPrice: 20,
  stripsPerPack: 3,
  stockPacks: 10,
  stockLooseStrips: 0,
  minLimit: 2,
  isControlled: false,
  branchId: "MAIN_BRANCH",
  updatedAt: "2026-01-01T00:00:00.000Z",
  batches: [
    {
      id: "b-new",
      productId: id,
      batchNumber: "B-NEW",
      expiryDate: "2027-06-01",
      qtyPacks: 6,
      branchId: "MAIN_BRANCH",
    },
    {
      id: "b-old",
      productId: id,
      batchNumber: "B-OLD",
      expiryDate: "2026-12-01",
      qtyPacks: 4,
      branchId: "MAIN_BRANCH",
    },
  ],
  ...overrides,
});

describe("domain/utils — البحث الضبابي وتنسيق المرتجعات", () => {
  it("يوحّد الهمزات والتشكيل والأرقام العربية في البحث", () => {
    expect(normalizeSearchText("أُوجْمِنتين ١٠٠٠")).toBe("اوجمنتين 1000");
  });

  it("يطابق النطق الصوتي للأدوية الإنجليزية (ph -> f)", () => {
    expect(toPhoneticKey("Cephalexin")).toContain("sefal");
  });

  it("ينسّق عدد الأشرطة إلى علب وأشرطة بدقة", () => {
    const label = formatStripsLabel(5, 3);
    expect(label).toContain("1");
    expect(label).toContain("2");
  });
});

describe("use-cases — FIFO والبونص والتداخلات الدوائية", () => {
  it("CalculateFIFO: يخصم من أقرب تشغيلة للانتهاء أولاً", () => {
    const res = new CalculateFIFOUseCase().execute(
      makeDrug("1", "Panadol", "Paracetamol"),
      "pack",
      6,
    );
    expect(res.newStockPacks).toBe(4);
    expect(res.allocations[0].batchNumber).toBe("B-OLD");
    expect(res.allocations[1].batchNumber).toBe("B-NEW");
  });

  it("AddPurchaseWithBonus: يحسب متوسط التكلفة المرجحة مع البونص", () => {
    const calc = AddPurchaseWithBonusUseCase.calculateWeightedCost(10, 20, 10, 5, 10);
    expect(calc.lineTotalCost).toBe(100);
    expect(calc.bonusSavedValue).toBe(50);
    expect(calc.newWeightedCostPrice).toBe(12);
  });

  it("ClinicalDecision: يكشف التداخل الخطير بين Warfarin وIbuprofen", () => {
    const w = makeDrug("w", "Coumadin", "Warfarin Sodium");
    const b = makeDrug("b", "Brufen", "Ibuprofen");
    const cart: CartItemEntity[] = [
      { cartKey: "w", product: w, unit: "pack", qty: 1, unitPrice: 30 },
      { cartKey: "b", product: b, unit: "pack", qty: 1, unitPrice: 30 },
    ];
    const alerts = ClinicalDecisionUseCase.detectDrugInteractions(cart);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe("HIGH");
  });

  it("ClinicalDecision: يجلب البدائل المطابقة للمادة الفعالة", () => {
    const p1 = makeDrug("1", "Panadol", "Paracetamol");
    const p2 = makeDrug("2", "Fevadol", "Paracetamol");
    const p3 = makeDrug("3", "Brufen", "Ibuprofen");
    const alts = ClinicalDecisionUseCase.findAlternatives(p1, [p1, p2, p3]);
    expect(alts).toHaveLength(1);
    expect(alts[0].id).toBe("2");
  });
});