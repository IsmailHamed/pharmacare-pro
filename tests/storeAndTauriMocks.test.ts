// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { usePosStore } from "../src/application/store/usePosStore";
import { getSystemPrinters } from "../src/infrastructure/tauri/printer";
import { ProductEntity } from "../src/domain/entities";

const sampleProduct: ProductEntity = {
  id: "p-hold-1",
  barcode: "628999",
  name: "Panadol 500mg",
  scientificName: "Paracetamol",
  category: "مسكنات",
  packPrice: 20,
  weightedCostPrice: 12,
  stripsPerPack: 2,
  stockPacks: 10,
  stockLooseStrips: 0,
  minLimit: 2,
  isControlled: false,
  branchId: "MAIN_BRANCH",
  updatedAt: "2026-01-01T00:00:00.000Z",
  batches: [],
};

afterEach(() => {
  clearMocks();
  usePosStore.setState({ cart: [], heldInvoices: [], customerName: "" });
});

describe("usePosStore — تعليق واسترجاع الفواتير", () => {
  it("يعلّق الفاتورة الحالية ويفرغ السلة ثم يسترجعها بنفس الأصناف", () => {
    usePosStore.setState({
      customerName: "سعيد",
      cart: [
        {
          cartKey: "p-hold-1-pack",
          product: sampleProduct,
          unit: "pack",
          qty: 2,
          unitPrice: 20,
        },
      ],
    });

    usePosStore.getState().holdCurrentInvoice();

    expect(usePosStore.getState().cart).toHaveLength(0);
    expect(usePosStore.getState().heldInvoices).toHaveLength(1);
    expect(usePosStore.getState().heldInvoices[0].customerName).toBe("سعيد");

    const heldId = usePosStore.getState().heldInvoices[0].id;
    usePosStore.getState().resumeInvoice(heldId);

    expect(usePosStore.getState().heldInvoices).toHaveLength(0);
    expect(usePosStore.getState().cart).toHaveLength(1);
    expect(usePosStore.getState().cart[0].qty).toBe(2);
  });
});

describe("Tauri IPC Mock — محاكاة أوامر Rust بدون نافذة سطح المكتب", () => {
  it("يجلب قائمة الطابعات من أمر list_system_printers المحاكى عبر mockIPC", async () => {
    mockIPC((cmd) => {
      if (cmd === "list_system_printers") {
        return ["XP-80C Thermal", "Epson TM-T88V"];
      }
    });

    const printers = await getSystemPrinters();
    expect(printers).toEqual(["XP-80C Thermal", "Epson TM-T88V"]);
  });
});
