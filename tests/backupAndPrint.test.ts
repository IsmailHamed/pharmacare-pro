import { describe, it, expect } from "vitest";
import { parseAndValidateBackupJson } from "../src/infrastructure/backup/backupValidator";
import { buildSampleReceiptHtml } from "../src/domain/utils/print/receiptHtml";

describe("backupValidator — التحقق من سلامة النسخ الاحتياطي", () => {
  it("يرفض الملفات التالفة التي ليست بصيغة JSON صالحة", () => {
    expect(() => parseAndValidateBackupJson("{invalid-json")).toThrow(
      /تالف|JSON/,
    );
  });

  it("يرفض الملفات غير المتوافقة التي تفتقر لجداول products أو invoices", () => {
    expect(() =>
      parseAndValidateBackupJson(JSON.stringify({ data: { shifts: [] } })),
    ).toThrow(/غير متوافق/);
  });

  it("يحقن المدير الافتراضي تلقائياً عند غياب مدير نشط ويمنع تكرار المستودعات", () => {
    const payload = {
      meta: {
        app: "PharmaCare Pro",
        version: "1.0.0",
        branchId: "MAIN_BRANCH",
        exportedAt: "2026-01-01T00:00:00.000Z",
      },
      data: {
        products: [],
        invoices: [],
        users: [
          {
            id: "u-cashier",
            name: "كاشير فقط",
            role: "CASHIER",
            pinCode: "1111",
            isActive: true,
            permissions: {},
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        suppliers: [
          { id: "s1", name: "مستودع الشفاء", isActive: true },
          { id: "s2", name: "مستودع الشفاء", isActive: true },
        ],
      },
    };

    const result = parseAndValidateBackupJson(JSON.stringify(payload));

    expect(result.overwriteUsersTable).toBe(true);
    expect(
      result.snapshot.users?.some((u) => u.role === "ADMIN" && u.isActive),
    ).toBe(true);
    expect(result.snapshot.suppliers).toHaveLength(1);
  });
});

describe("receiptHtml — قوالب الطباعة الحرارية وحماية النصوص", () => {
  it("يولّد قالب إيصال بمقاس 80mm ويعقّم النصوص الخطرة ضد XSS", () => {
    const html = buildSampleReceiptHtml({
      pharmacyName: "صيدلية <script>alert(1)</script> الأمل",
      phone: "0500000000",
      cashierName: "د. عمر",
      footerText: "نتمنى لكم الشفاء العاجل",
      config: {
        paperWidthMm: 80,
        marginMm: 3,
        fontScale: 1,
        showPharmacyHeader: true,
        showPhone: true,
        showTaxNumber: false,
        showCashierName: true,
        showBarcode: true,
        showFooter: true,
        autoPrintSilent: false,
        previewBeforePrint: true,
      },
    });

    expect(html).toContain("width: 80mm;");
    expect(html).toContain("0500000000");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });
});