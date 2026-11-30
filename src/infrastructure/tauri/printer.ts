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

/**
 * تنسيق نص الإيصال الحراري (80mm) ليرسل مباشرة إلى طابعة الكاشير عبر نواة Rust
 */
export const formatThermalReceiptText = (invoice: InvoiceEntity): string => {
  const settings = SettingsService.getSettings();
  const currencySuffix = settings.currencySymbol?.trim()
    ? ` ${settings.currencySymbol.trim()}`
    : "";
  const divider = "----------------------------------------";
  const doubleDivider = "========================================";
  const dateStr = new Date(invoice.createdAt).toLocaleString("ar-SA");
  const discountVal = (invoice.subtotal * invoice.discountPercent) / 100;
  const { cashAmount, creditAmount } = resolveInvoicePaymentBreakdown(invoice);
  const showSplitBreakdown = cashAmount > 0 && creditAmount > 0;
  const isReturn = invoice.type === "RETURN";

  const lines: string[] = [doubleDivider, `      ${settings.pharmacyName}`];

  if (settings.address) {
    lines.push(`   ${settings.address}`);
  }
  if (settings.phone) {
    lines.push(`   هاتف: ${settings.phone}`);
  }
  if (settings.taxNumber) {
    lines.push(`   الرقم الضريبي: ${settings.taxNumber}`);
  }

  lines.push(
    doubleDivider,
    `رقم الفاتورة : ${invoice.id}`,
    `التاريخ      : ${dateStr}`,
    `العميل       : ${invoice.customerName || "عميل نقدي"}`,
    `النوع / الدفع: ${isReturn ? "مرتجع" : "فاتورة بيع"} (${getInvoicePaymentModeLabel(
      invoice.paymentMode,
    )})`,
    divider,
    "الصنف (الوحدة)            الكمية × السعر = الإجمالي",
    divider,
  );

  for (const item of invoice.items) {
    const unitLabel = item.unit === "pack" ? "علبة" : "شريط";
    const lineTotal = (item.qty * item.unitPrice).toFixed(2);
    lines.push(`${item.product.name} (${unitLabel})`);
    lines.push(
      `   ${item.qty} × ${item.unitPrice.toFixed(2)} = ${lineTotal}${currencySuffix}`,
    );
  }

  lines.push(
    divider,
    `الإجمالي الفرعي : ${invoice.subtotal.toFixed(2)}${currencySuffix}`,
  );

  if (invoice.discountPercent > 0) {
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

  lines.push(doubleDivider, `         *${invoice.id}*`);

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
 * طباعة الإيصال الحراري بشكل صامت وفوري عبر Rust دون إظهار نافذة المتصفح
 */
export const printThermalReceipt = async (
  invoice: InvoiceEntity,
): Promise<boolean> => {
  const settings = SettingsService.getSettings();
  const receiptText = formatThermalReceiptText(invoice);

  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("print_thermal_receipt_silent", {
        printerName: settings.thermalPrinterName,
        receiptText,
      });
      console.info(
        `🖨️ [Silent Thermal Print]: Invoice ${invoice.id} printed directly to (${settings.thermalPrinterName}).`,
      );
      return true;
    } catch (error) {
      console.warn("⚠️ [Silent Print Error]:", error);
      return false;
    }
  }

  console.info(
    `🖨️ [Browser Mode Simulated Print -> ${settings.thermalPrinterName}]:\n${receiptText}`,
  );
  return true;
};

/**
 * طباعة إيصال تجريبي مختصر (4 أسطر عربية) عبر Rust للتحقق من الطابعة الحرارية وسلامة الخط قبل بدء البيع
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

  // تنبيه واضح عند اختيار طابعة افتراضية لأن الأمر الصامت في Rust يتجاوز طابعات PDF/XPS/Fax
  if (/PDF|XPS|OneNote|Fax/i.test(cleanPrinter)) {
    return {
      ok: false,
      mode: "SKIPPED_VIRTUAL",
      message: `الطابعة (${cleanPrinter}) طابعة افتراضية وليست طابعة كاشير حرارية — يرجى اختيار طابعة الإيصالات الفعلية.`,
    };
  }

  const resolvedName =
    pharmacyName?.trim() || SettingsService.getSettings().pharmacyName;
  const resolvedCurrency = currencySymbol?.trim() || "—";
  const nowStr = new Date().toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  // 4 أسطر عربية تجريبية واضحة للتحقق من الاتصال والمحاذاة وجودة الخط العربي
  const receiptText = [
    `اختبار طباعة — ${resolvedName}`,
    `الطابعة: ${cleanPrinter}`,
    `التاريخ: ${nowStr} | العملة: ${resolvedCurrency}`,
    "الحالة: اتصال الطابعة والخط العربي سليمان 100%",
    "",
    "",
  ].join("\n");

  if (isTauriDesktop()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("print_thermal_receipt_silent", {
        printerName: cleanPrinter,
        receiptText,
      });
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
