import { usePosStore } from "../../application/store/usePosStore";
import { formatMoney } from "../../domain/utils/currency";

/**
 * Hook تفاعلي لمكونات React يعكس أي تعديل في رمز العملة فوراً على الواجهة
 */
export const useCurrency = () => {
  const currencySymbol = usePosStore((s) =>
    (s.settings.currencySymbol || "").trim(),
  );

  const format = (amount: number) => formatMoney(amount, currencySymbol);

  return { currencySymbol, format };
};
