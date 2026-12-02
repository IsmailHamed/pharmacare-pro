// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { sqliteEngine } from "../src/infrastructure/db/database";
import { SQLiteProductRepository } from "../src/infrastructure/persistence/SQLiteProductRepository";
import { SQLiteUserRepository } from "../src/infrastructure/persistence/SQLiteUserRepository";
import { SQLiteInvoiceRepository } from "../src/infrastructure/persistence/SQLiteInvoiceRepository";
import { ROLE_DEFAULT_PERMISSIONS } from "../src/domain/entities/User";

beforeEach(() => {
  sqliteEngine.resetToFactory();
});

describe("SQLite*Repositories — مستودعات الأصناف والموظفين والفواتير", () => {
  it("SQLiteProductRepository: يحدّث رصيد الصنف ويمنع القيم السالبة", async () => {
    const repo = new SQLiteProductRepository();
    const products = await repo.getAllProducts();
    expect(products.length).toBeGreaterThan(0);

    const target = products[0];
    await repo.updateStock(target.id, 15, 2);
    let updated = (await repo.getAllProducts()).find((p) => p.id === target.id);
    expect(updated?.stockPacks).toBe(15);
    expect(updated?.stockLooseStrips).toBe(2);

    await repo.updateStock(target.id, -5, -1);
    updated = (await repo.getAllProducts()).find((p) => p.id === target.id);
    expect(updated?.stockPacks).toBe(0);
    expect(updated?.stockLooseStrips).toBe(0);
  });

  it("SQLiteUserRepository: يحفظ موظفاً جديداً ويبحث بالـ PIN ويمنع تكراره", async () => {
    const repo = new SQLiteUserRepository();
    await repo.upsertUser({
      id: "u-test-1",
      name: "د. سارة",
      role: "PHARMACIST",
      pinCode: "9876",
      isActive: true,
      permissions: { ...ROLE_DEFAULT_PERMISSIONS.PHARMACIST },
      createdAt: "2026-01-01T00:00:00.000Z",
    });

    const found = await repo.getUserByPin("9876");
    expect(found?.name).toBe("د. سارة");

    await expect(
      repo.upsertUser({
        id: "u-test-2",
        name: "موظف مكرر",
        role: "CASHIER",
        pinCode: "9876",
        isActive: true,
        permissions: { ...ROLE_DEFAULT_PERMISSIONS.CASHIER },
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    ).rejects.toThrow(/مستخدم بالفعل/);
  });

  it("SQLiteInvoiceRepository: يحفظ الفاتورة ويحدّث رصيد الدرج للوردية المفتوحة تلقائياً", async () => {
    const repo = new SQLiteInvoiceRepository();
    const beforeShift = (await repo.getShifts()).find((s) => s.status === "OPEN");
    const initialExpected = beforeShift?.expectedDrawerCash ?? 0;

    await repo.saveInvoice({
      id: "INV-REPO-1",
      type: "SALE",
      paymentMode: "CASH",
      customerName: "عميل نقدي",
      subtotal: 120,
      discountPercent: 0,
      totalAmount: 120,
      cashPaidAmount: 120,
      creditAmount: 0,
      totalCostAmount: 80,
      netProfit: 40,
      items: [],
      createdAt: new Date().toISOString(),
      shiftId: beforeShift?.id,
      branchId: "MAIN_BRANCH",
    });

    const afterShift = (await repo.getShifts()).find((s) => s.status === "OPEN");
    expect(afterShift?.cashSalesTotal).toBe(120);
    expect(afterShift?.expectedDrawerCash).toBe(initialExpected + 120);
  });
});
