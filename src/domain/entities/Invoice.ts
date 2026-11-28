import { CartItemEntity } from "./index";

export type InvoicePaymentMode = "CASH" | "CREDIT" | "SPLIT";

export interface InvoicePaymentBreakdown {
  cashAmount: number;
  creditAmount: number;
}

export interface InvoiceEntity {
  id: string;
  type: "SALE" | "RETURN";
  paymentMode: InvoicePaymentMode;
  customerName: string;
  subtotal: number;
  discountPercent: number;
  totalAmount: number;
  cashPaidAmount?: number; // الجزء المدفوع/المسترد نقداً من الدرج
  creditAmount?: number; // الجزء المقيّد/المخصوم آجلاً على ذمة العميل
  totalCostAmount?: number; // إجمالي تكلفة البضاعة المباعة لحساب صافي الربح
  netProfit?: number;
  items: CartItemEntity[];
  createdAt: string;
  shiftId?: string; // رقم الوردية التي صُدرت خلالها الفاتورة
  performedByUserId?: string; // معرّف المستخدم الذي نفّذ الفاتورة
  performedByName?: string; // اسم المستخدم الذي نفّذ الفاتورة
  returnSourceInvoiceId?: string; // رقم فاتورة البيع الأصلية في حال كانت الفاتورة مرتجعاً
  branchId: string;
}

/**
 * استخراج تفصيل (النقدي / الآجل) بدقة الهللة مع التوافق العكسي الكامل للفواتير القديمة
 */
export const resolveInvoicePaymentBreakdown = (
  invoice: Pick<
    InvoiceEntity,
    "paymentMode" | "totalAmount" | "cashPaidAmount" | "creditAmount"
  >,
): InvoicePaymentBreakdown => {
  const totalHalalas = Math.max(
    0,
    Math.round(Number(invoice.totalAmount || 0) * 100),
  );

  if (invoice.paymentMode === "CASH") {
    return { cashAmount: totalHalalas / 100, creditAmount: 0 };
  }

  if (invoice.paymentMode === "CREDIT") {
    return { cashAmount: 0, creditAmount: totalHalalas / 100 };
  }

  const rawCashHalalas =
    invoice.cashPaidAmount !== undefined && invoice.cashPaidAmount !== null
      ? Math.round(Number(invoice.cashPaidAmount) * 100)
      : Math.max(
          0,
          totalHalalas - Math.round(Number(invoice.creditAmount || 0) * 100),
        );

  const cashHalalas = Math.min(totalHalalas, Math.max(0, rawCashHalalas));
  const creditHalalas = totalHalalas - cashHalalas;

  return {
    cashAmount: cashHalalas / 100,
    creditAmount: creditHalalas / 100,
  };
};

export const getInvoicePaymentModeLabel = (
  mode: InvoicePaymentMode,
): string => {
  if (mode === "CASH") return "نقدي";
  if (mode === "CREDIT") return "آجل (ذمم)";
  return "مختلط (نقدي + آجل)";
};
