/**
 * دالة نطاق نقية لتنسيق المبالغ المالية مع إلحاق رمز العملة المعتمد
 * خالية تماماً من أي اعتمادية على طبقة التطبيق أو البنية التحتية
 */
export const formatMoney = (
  amount: number,
  currencySymbol?: string,
): string => {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const symbol = (currencySymbol || "").trim();
  const formatted = safeAmount.toFixed(2);
  return symbol ? `${formatted} ${symbol}` : formatted;
};
