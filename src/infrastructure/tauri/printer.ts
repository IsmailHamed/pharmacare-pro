import {
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  UnifiedReceiptTemplateSettings,
} from "../../domain/entities";
import {
  InvoiceEntity,
  getInvoicePaymentModeLabel,
  resolveInvoicePaymentBreakdown,
} from "../../domain/entities/Invoice";
import { SettingsService } from "../config/SettingsService";
import { isTauriDesktop } from "../db/connection";

export interface TestReceiptPrintResult {
  ok: boolean;
  mode: "DESKTOP_SILENT" | "BROWSER_SIMULATED" | "SKIPPED_VIRTUAL" | "ERROR";
  message: string;
}

const resolveReceiptConfig = (
  override?: Partial<UnifiedReceiptTemplateSettings>,
): UnifiedReceiptTemplateSettings => {
  const settings = SettingsService.getSettings();
  const saved =
    settings.printTemplates?.receipt ?? DEFAULT_UNIFIED_PRINT_SETTINGS.receipt;
  return { ...saved, ...(override ?? {}) };
};

/**
 * تنسيق نص الإيصال الحراري (58mm / 80mm) اعتماداً على إعدادات القالب المحفوظة في SQLite
 */
export const formatThermalReceiptText = (
  invoice: InvoiceEntity,
  overrideConfig?: Partial<UnifiedReceiptTemplateSettings>,
): string => {
  const settings = SettingsService.getSettings();
  const cfg = resolveReceiptConfig(overrideConfig);
  const is58mm = cfg.paperWidthMm === 58;
  const lineWidth = is58mm ? 30 : 40;
  const divider = "-".repeat(lineWidth);
  const doubleDivider = "=".repeat(lineWidth);

  const currencySuffix = settings.currencySymbol?.trim()
    ? ` ${settings.currencySymbol.trim()}`
    : "";
  const dateStr = new Date(invoice.createdAt).toLocaleString("ar-SA");
  const discountVal = (invoice.subtotal * invoice.discountPercent) / 100;
  const { cashAmount, creditAmount } = resolveInvoicePaymentBreakdown(invoice);
  const showSplitBreakdown = cashAmount > 0 && creditAmount > 0;
  const isReturn = invoice.type === "RETURN";

  const lines: string[] = [doubleDivider];

  if (cfg.showPharmacyHeader) {
    lines.push(settings.pharmacyName);
    if (settings.address) {
      lines.push(settings.address);
    }
    if (settings.taxNumber) {
      lines.push(`الرقم الضريبي: ${settings.taxNumber}`);
    }
  }

  if (cfg.showPhone && settings.phone) {
    lines.push(`هاتف: ${settings.phone}`);
  }

  lines.push(
    doubleDivider,
    `الفاتورة : ${invoice.id}`,
    `التاريخ  : ${dateStr}`,
    `العميل   : ${invoice.customerName || "عميل نقدي"}`,
    `الدفع    : ${isReturn ? "مرتجع" : "بيع"} (${getInvoicePaymentModeLabel(
      invoice.paymentMode,
    )})`,
  );

  if (cfg.showCashierName && invoice.performedByName?.trim()) {
    lines.push(`الصيدلي  : ${invoice.performedByName.trim()}`);
  }

  lines.push(
    divider,
    is58mm
      ? "الصنف | الكمية × السعر = المجموع"
      : "الصنف (الوحدة)            الكمية × السعر = الإجمالي",
    divider,
  );

  for (const item of invoice.items) {
    const unitLabel = item.unit === "pack" ? "علبة" : "شريط";
    const lineTotal = (item.qty * item.unitPrice).toFixed(2);
    lines.push(`${item.product.name} (${unitLabel})`);
    if (cfg.showBarcodeOnItems && item.product.barcode?.trim()) {
      lines.push(`  [${item.product.barcode.trim()}]`);
    }
    lines.push(
      `  ${item.qty} × ${item.unitPrice.toFixed(2)} = ${lineTotal}${currencySuffix}`,
    );
  }

  lines.push(
    divider,
    `الإجمالي الفرعي : ${invoice.subtotal.toFixed(2)}${currencySuffix}`,
  );

  if (cfg.showItemDiscount && invoice.discountPercent > 0) {
    lines.push(
      `الخصم (${invoice.discountPercent}%)     : -${discountVal.toFixed(2)}${currencySuffix}`,
    );
  }

  lines.push(
    doubleDivider,
    `الصافي المطلوب  : ${invoice.totalAmount.toFixed(2)}${currencySuffix}`,
  );

  if (showSplitBreakdown) {
    lines.push(
      `${isReturn ? "المسترد نقداً   " : "المدفوع نقداً   "}: ${cashAmount.toFixed(2)}${currencySuffix}`,
      `${isReturn ? "المخصوم من الذمم" : "المتبقي آجل     "}: ${creditAmount.toFixed(2)}${currencySuffix}`,
    );
  }

  lines.push(doubleDivider, `*${invoice.id}*`);

  if (settings.receiptFooter) {
    lines.push(divider, settings.receiptFooter);
  }

  lines.push("", "", "");
  return lines.join("\n");
};

/**
 * جلب قائمة الطابعات المعرفة في نظام ويندوز عبر نواة Rust
 */
export const getSystemPrinters = async (): Promise<string[]> => {
  if (!isTauriDesktop()) {
    return ["POS-80-Series", "Microsoft Print to PDF", "XP-80C"];
  }
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const printers = await invoke<string[]>("list_system_printers");
    return printers.length > 0 ? printers : ["POS-80-Series"];
  } catch (err) {
    console.warn("Could not list system printers:", err);
    return ["POS-80-Series"];
  }
};

/**
 * طباعة الإيصال الحراري بشكل صامت وفوري عبر Rust اعتماداً على إعدادات SQLite
 */
export const printThermalReceipt = async (
  invoice: InvoiceEntity,
  overrideConfig?: Partial<UnifiedReceiptTemplateSettings>,
): Promise<boolean> => {
  const settings = SettingsService.getSettings();
  const cfg = resolveReceiptConfig(overrideConfig);
  const targetPrinter = (
    cfg.printerName ||
    settings.thermalPrinterName ||
    ""
  ).trim();

  if (!targetPrinter) return false;

  const receiptText = formatThermalReceiptText(invoice, cfg);

  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<string>("print_thermal_receipt_silent", {
        printerName: targetPrinter,
        receiptText,
        paperWidthMm: cfg.paperWidthMm,
        fontScale: cfg.fontScale,
      });
      if (res === "PRINTER_SKIPPED") {
        return false;
      }
      console.info(
        `🖨️ [Silent Thermal Print]: Invoice ${invoice.id} printed directly to (${targetPrinter}) [${cfg.paperWidthMm}mm].`,
      );
      return true;
    } catch (error) {
      console.warn("⚠️ [Silent Print Error]:", error);
      return false;
    }
  }

  console.info(
    `🖨️ [Browser Mode Simulated Print -> ${targetPrinter} (${cfg.paperWidthMm}mm, scale=${cfg.fontScale})]:\n${receiptText}`,
  );
  return true;
};

/**
 * طباعة إيصال تجريبي مختصر عبر Rust للتحقق من الطابعة الحرارية وسلامة الخط
 */
export const printTestThermalReceipt = async (
  printerName: string,
  pharmacyName?: string,
  currencySymbol?: string,
): Promise<TestReceiptPrintResult> => {
  const cleanPrinter = printerName.trim();
  if (!cleanPrinter) {
    return {
      ok: false,
      mode: "ERROR",
      message: "يرجى اختيار أو كتابة اسم الطابعة الحرارية أولاً.",
    };
  }

  if (/PDF|XPS|OneNote|Fax/i.test(cleanPrinter)) {
    return {
      ok: false,
      mode: "SKIPPED_VIRTUAL",
      message: `الطابعة (${cleanPrinter}) طابعة افتراضية وليست طابعة كاشير حرارية — يرجى اختيار طابعة الإيصالات الفعلية.`,
    };
  }

  const settings = SettingsService.getSettings();
  const cfg = resolveReceiptConfig();
  const resolvedName = pharmacyName?.trim() || settings.pharmacyName;
  const resolvedCurrency = currencySymbol?.trim() || "—";
  const nowStr = new Date().toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  const receiptText = [
    `اختبار طباعة — ${resolvedName}`,
    `الطابعة: ${cleanPrinter} (${cfg.paperWidthMm} مم)`,
    `التاريخ: ${nowStr} | العملة: ${resolvedCurrency}`,
    "الحالة: اتصال الطابعة والخط العربي سليمان 100%",
    "",
    "",
  ].join("\n");

  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const res = await invoke<string>("print_thermal_receipt_silent", {
        printerName: cleanPrinter,
        receiptText,
        paperWidthMm: cfg.paperWidthMm,
        fontScale: cfg.fontScale,
      });
      if (res === "PRINTER_SKIPPED") {
        return {
          ok: false,
          mode: "ERROR",
          message: `الطابعة (${cleanPrinter}) غير مثبّتة أو غير متاحة حالياً في ويندوز.`,
        };
      }
      return {
        ok: true,
        mode: "DESKTOP_SILENT",
        message: `تم إرسال الإيصال التجريبي بنجاح إلى الطابعة (${cleanPrinter}).`,
      };
    } catch (error) {
      return {
        ok: false,
        mode: "ERROR",
        message:
          error instanceof Error
            ? `تعذر إرسال الإيصال التجريبي: ${error.message}`
            : "تعذر إرسال الإيصال التجريبي إلى الطابعة.",
      };
    }
  }

  console.info(
    `🖨️ [Browser Mode Simulated Test Receipt -> ${cleanPrinter}]:\n${receiptText}`,
  );
  return {
    ok: true,
    mode: "BROWSER_SIMULATED",
    message: `تمت محاكاة طباعة الإيصال التجريبي على (${cleanPrinter}) في وضع المتصفح (الطباعة الفعلية تعمل على نسخة سطح المكتب).`,
  };
};
