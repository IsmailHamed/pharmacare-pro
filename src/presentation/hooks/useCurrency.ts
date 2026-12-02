import { useCallback, useMemo } from "react";
import { usePosStore } from "../../application/store/usePosStore";
import { formatMoney } from "../../domain/utils/currency";

/**
 * Hook تفاعلي لمكونات React يعكس أي تعديل في رمز العملة فوراً على الواجهة
 */
export const useCurrency = () => {
  const currencySymbol = usePosStore((s) =>
    (s.settings.currencySymbol || "").trim(),
  );

  const format = useCallback(
    (amount: number) => formatMoney(amount, currencySymbol),
    [currencySymbol],
  );

  return useMemo(() => ({ currencySymbol, format }), [currencySymbol, format]);
};
