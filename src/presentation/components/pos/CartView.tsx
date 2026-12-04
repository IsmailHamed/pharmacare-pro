import React, { useEffect, useMemo, useRef, useState } from "react";
import { CartItemEntity, ProductEntity } from "../../../domain/entities";
import {
  InvoiceEntity,
  InvoicePaymentMode,
} from "../../../domain/entities/Invoice";
import { usePosStore } from "../../../application/store/usePosStore";
import { useCurrency } from "../../hooks/useCurrency";
import { buildLasaRiskGroupSet } from "../../../domain/utils/lasaFormatter";
import { ReturnInvoiceLookupBar } from "./cart/ReturnInvoiceLookupBar";
import { CartItemRow } from "./cart/CartItemRow";
import { CashChangeCalculatorPopover } from "./cart/CashChangeCalculatorPopover";
import { CartShortcutsHintPopover } from "./cart/CartShortcutsHintPopover";
import {
  AlertCircle,
  Banknote,
  Pause,
  Printer,
  ShoppingCart,
  Undo2,
} from "lucide-react";

interface Props {
  cart: CartItemEntity[];
  subtotal: number;
  discountPercent: number;
  paymentMode: InvoicePaymentMode;
  splitCashAmount?: number;
  customerName: string;
  invoiceMode: "SALE" | "RETURN";
  heldCount: number;
  returnSourceInvoiceId?: string | null;
  recentSaleInvoices?: InvoiceEntity[];
  isShortcutsPaused?: boolean;
  onLoadInvoiceForReturn?: (invoiceId: string) => boolean;
  onSetDiscount: (percent: number) => void;
  onSetPaymentMode: (mode: InvoicePaymentMode) => void;
  onSetSplitCashAmount?: (amount: number) => void;
  onSetCustomerName: (name: string) => void;
  updateQty: (key: string, delta: number) => void;
  onToggleUnit: (key: string) => void;
  removeFromCart: (key: string) => void;
  onCheckout: () => void;
  onToggleReturn: () => void;
  onHold: () => void;
  isExpanded?: boolean;
}

export const CartView: React.FC<Props> = ({
  cart,
  subtotal,
  discountPercent,
  paymentMode,
  splitCashAmount,
  customerName,
  invoiceMode,
  heldCount,
  returnSourceInvoiceId,
  recentSaleInvoices = [],
  isShortcutsPaused = false,
  onLoadInvoiceForReturn,
  onSetDiscount,
  onSetPaymentMode,
  onSetSplitCashAmount,
  onSetCustomerName,
  updateQty,
  onToggleUnit,
  removeFromCart,
  onCheckout,
  onToggleReturn,
  onHold,
  isExpanded = false,
}) => {
  const [cashTenderedInput, setCashTenderedInput] = useState("");
  const [isCalcOpen, setIsCalcOpen] = useState(false);
  const [calcFocusSignal, setCalcFocusSignal] = useState(0);
  const [isShortcutsHintOpen, setIsShortcutsHintOpen] = useState(false);

  const calcContainerRef = useRef<HTMLDivElement>(null);

  const canProcessReturn = usePosStore(
    (s) => s.currentUser?.permissions.canProcessReturn ?? false,
  );
  const storeSplitCashAmount = usePosStore((s) => s.splitCashAmount);
  const storeSetSplitCashAmount = usePosStore((s) => s.setSplitCashAmount);
  const { format } = useCurrency();

  const activeSplitCash = splitCashAmount ?? storeSplitCashAmount;
  const handleSplitCashChange = onSetSplitCashAmount ?? storeSetSplitCashAmount;

  const cartLasaRiskGroups = useMemo(() => {
    const uniqueById = new Map<string, ProductEntity>();
    for (const item of cart) {
      if (!uniqueById.has(item.product.id)) {
        uniqueById.set(item.product.id, item.product);
      }
    }
    return buildLasaRiskGroupSet(Array.from(uniqueById.values()));
  }, [cart]);

  const discountAmount = Number(
    ((subtotal * discountPercent) / 100).toFixed(2),
  );
  const total = Number(Math.max(0, subtotal - discountAmount).toFixed(2));

  // حساب تفصيل الدفع المختلط (بالهللة)
  const totalHalalas = Math.round(total * 100);
  const splitCashHalalas = Math.max(0, Math.round(activeSplitCash * 100));
  const splitCreditHalalas = Math.max(0, totalHalalas - splitCashHalalas);
  const splitCreditAmount = splitCreditHalalas / 100;
  const isSplitValid =
    paymentMode !== "SPLIT" ||
    (Boolean(customerName.trim()) &&
      totalHalalas > 0 &&
      splitCashHalalas > 0 &&
      splitCashHalalas < totalHalalas);
  const isCreditCustomerMissing =
    paymentMode === "CREDIT" && !customerName.trim();
  // المبلغ النقدي المطلوب فعلياً لحاسبة الباقي (كامل الفاتورة في النقدي، أو الجزء النقدي فقط في المختلط)
  const cashTargetTotal =
    invoiceMode === "RETURN" || paymentMode === "CREDIT"
      ? 0
      : paymentMode === "SPLIT"
        ? Math.min(total, splitCashHalalas / 100)
        : total;
  const showCashCalculator =
    (paymentMode === "CASH" || paymentMode === "SPLIT") &&
    invoiceMode === "SALE" &&
    cart.length > 0 &&
    cashTargetTotal > 0;

  useEffect(() => {
    if (!showCashCalculator) {
      setCashTenderedInput("");
      setIsCalcOpen(false);
      setCalcFocusSignal(0);
    }
  }, [showCashCalculator]);

  useEffect(() => {
    if (isExpanded) {
      setIsCalcOpen(false);
    }
  }, [isExpanded]);

  useEffect(() => {
    const handleCalcKeyDown = (e: KeyboardEvent) => {
      if (isShortcutsPaused) return;

      if (
        e.key === "F8" &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        if (!isExpanded && !showCashCalculator) return;
        e.preventDefault();
        if (isExpanded) {
          setCalcFocusSignal((prev) => prev + 1);
        } else {
          setIsCalcOpen((prev) => !prev);
        }
        return;
      }

      if (e.key === "Escape") {
        if (!isExpanded && isCalcOpen) {
          e.preventDefault();
          setIsCalcOpen(false);
        } else if (isShortcutsHintOpen) {
          e.preventDefault();
          setIsShortcutsHintOpen(false);
        }
      }
    };

    window.addEventListener("keydown", handleCalcKeyDown);
    return () => window.removeEventListener("keydown", handleCalcKeyDown);
  }, [
    isShortcutsPaused,
    showCashCalculator,
    isExpanded,
    isCalcOpen,
    isShortcutsHintOpen,
  ]);

  // إغلاق الحاسبة العائمة عند النقر خارجها في الوضع المقسوم فقط (أما في وضع البحث المنسدل فتبقى مفتوحة تلقائياً)
  useEffect(() => {
    if (isExpanded || !isCalcOpen) return;

    const handleOutsideClick = (e: MouseEvent) => {
      if (
        calcContainerRef.current &&
        !calcContainerRef.current.contains(e.target as Node)
      ) {
        setIsCalcOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [isExpanded, isCalcOpen]);

  const hasCashInput = cashTenderedInput.trim() !== "";
  const tenderedAmount = hasCashInput
    ? Math.max(0, Number(cashTenderedInput) || 0)
    : 0;
  const diffHalalas =
    Math.round(tenderedAmount * 100) - Math.round(cashTargetTotal * 100);
  const isCashSufficient = diffHalalas >= 0;
  const changeDue = Math.max(0, diffHalalas) / 100;
  const remainingDue = Math.max(0, -diffHalalas) / 100;

  const handleAddDenomination = (noteValue: number) => {
    const current = Math.max(0, Number(cashTenderedInput) || 0);
    const next = Number((current + noteValue).toFixed(2));
    setCashTenderedInput(String(next));
  };

  const handleExactCash = () => {
    setCashTenderedInput(cashTargetTotal.toFixed(2));
  };

  const isReturnToggleDisabled = !canProcessReturn && invoiceMode === "SALE";
  const isReturnCheckoutBlocked = invoiceMode === "RETURN" && !canProcessReturn;

  return (
    <div
      className={
        isExpanded
          ? "flex-1 w-full p-4 flex flex-col bg-slate-900/20 overflow-hidden"
          : "w-5/12 p-3 flex flex-col bg-slate-900/20"
      }
    >
      {canProcessReturn &&
        invoiceMode === "RETURN" &&
        onLoadInvoiceForReturn && (
          <ReturnInvoiceLookupBar
            returnSourceInvoiceId={returnSourceInvoiceId}
            recentSaleInvoices={recentSaleInvoices}
            onLoadInvoiceForReturn={onLoadInvoiceForReturn}
          />
        )}

      {isReturnCheckoutBlocked && (
        <div className="mb-2 p-2.5 bg-rose-950/40 border border-rose-800 rounded-xl text-rose-300 text-xs font-bold flex items-center justify-between gap-2">
          <span>
            المستخدم الحالي لا يملك صلاحية اعتماد المرتجع. أعد الوضع إلى البيع
            أو بدّل المستخدم.
          </span>
          <button
            type="button"
            onClick={onToggleReturn}
            className="bg-rose-800 hover:bg-rose-700 text-white px-2.5 py-1 rounded-lg shrink-0"
          >
            عودة للبيع
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex flex-col">
        {/* قائمة أصناف السلة تأخذ كامل العرض في الأعلى */}
        <div
          className={`flex-1 min-h-0 overflow-y-auto border border-slate-800 rounded-xl bg-slate-900/60 space-y-2 no-scrollbar ${
            isExpanded ? "p-3.5" : "p-2.5"
          }`}
        >
          {cart.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs text-center px-4">
              <ShoppingCart className="w-8 h-8 mb-2 stroke-1" />
              <p>السلة فارغة — ابدأ بإضافة الأدوية أو امسح الباركود بالليزر</p>
            </div>
          ) : (
            cart.map((item, idx) => (
              <CartItemRow
                key={item.cartKey}
                item={item}
                isActiveForKeyboard={idx === 0}
                cartLasaRiskGroups={cartLasaRiskGroups}
                onToggleUnit={onToggleUnit}
                onUpdateQty={updateQty}
                onRemove={removeFromCart}
              />
            ))
          )}
        </div>

        {/* كامل القسم اليساري (لوحة الدفع + حاسبة الباقي المفتوحة تلقائياً بجانبها) أسفل السلة في وضع البحث المنسدل */}
        <div
          className={
            isExpanded
              ? "shrink-0 mt-3 flex flex-col lg:flex-row gap-3 items-stretch"
              : "shrink-0 mt-2.5"
          }
        >
          <div
            ref={calcContainerRef}
            className={
              isExpanded
                ? "relative flex-1 bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs flex flex-col justify-between"
                : "relative bg-slate-900 border border-slate-800 rounded-xl p-3 space-y-2 text-xs"
            }
          >
            {!isExpanded && showCashCalculator && isCalcOpen && (
              <CashChangeCalculatorPopover
                total={cashTargetTotal}
                isExpanded={false}
                cashTenderedInput={cashTenderedInput}
                hasCashInput={hasCashInput}
                isCashSufficient={isCashSufficient}
                changeDue={changeDue}
                remainingDue={remainingDue}
                onChangeCashInput={setCashTenderedInput}
                onExactCash={handleExactCash}
                onAddDenomination={handleAddDenomination}
                onClose={() => setIsCalcOpen(false)}
              />
            )}

            {/* السطر الأول: العميل + زر المرتجع + تلميح الاختصارات */}
            <div className="flex gap-1.5 items-center">
              <input
                type="text"
                value={customerName}
                onChange={(e) => onSetCustomerName(e.target.value)}
                placeholder={
                  paymentMode === "CREDIT"
                    ? "اسم العميل (إلزامي للدفع الآجل)"
                    : paymentMode === "SPLIT"
                      ? "اسم العميل (إلزامي للدفع المختلط)"
                      : "اسم العميل (اختياري)"
                }
                className={`flex-1 bg-slate-800 border rounded-lg px-2.5 py-1.5 text-white outline-none ${
                  (paymentMode === "CREDIT" || paymentMode === "SPLIT") &&
                  !customerName.trim()
                    ? "border-amber-500/90 focus:border-amber-400"
                    : "border-slate-700 focus:border-blue-500"
                }`}
              />
              <button
                type="button"
                onClick={onToggleReturn}
                disabled={isReturnToggleDisabled}
                title={
                  isReturnToggleDisabled
                    ? "لا تملك صلاحية إجراء مرتجعات المبيعات"
                    : "تبديل وضع المرتجع (F6)"
                }
                className={`px-2.5 py-1.5 rounded-lg font-bold border transition disabled:opacity-40 disabled:cursor-not-allowed ${
                  invoiceMode === "RETURN"
                    ? "bg-amber-950 text-amber-300 border-amber-700 animate-pulse"
                    : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
                }`}
              >
                <Undo2 className="w-3.5 h-3.5 inline ml-1" />
                {invoiceMode === "RETURN" ? "مرتجع" : "بيع"}
              </button>

              <CartShortcutsHintPopover
                isOpen={isShortcutsHintOpen}
                isExpanded={false}
                onToggle={() => setIsShortcutsHintOpen((prev) => !prev)}
                onClose={() => setIsShortcutsHintOpen(false)}
              />
            </div>

            {/* السطر الثاني: طريقة الدفع (نقدي / آجل / مختلط) + الخصم */}
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => onSetPaymentMode("CASH")}
                className={`flex-1 py-1.5 rounded-lg font-bold transition ${
                  paymentMode === "CASH"
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                }`}
              >
                نقدي
              </button>
              <button
                type="button"
                onClick={() => onSetPaymentMode("CREDIT")}
                className={`flex-1 py-1.5 rounded-lg font-bold transition ${
                  paymentMode === "CREDIT"
                    ? "bg-amber-600 text-white"
                    : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                }`}
              >
                آجل
              </button>
              <button
                type="button"
                onClick={() => onSetPaymentMode("SPLIT")}
                title="دفع مختلط: جزء نقدي والباقي آجل على ذمة العميل"
                className={`flex-1 py-1.5 rounded-lg font-bold transition ${
                  paymentMode === "SPLIT"
                    ? "bg-purple-600 text-white"
                    : "bg-slate-800 text-slate-400 hover:bg-slate-700"
                }`}
              >
                مختلط
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={discountPercent}
                  onChange={(e) => onSetDiscount(Number(e.target.value) || 0)}
                  className="w-12 bg-slate-800 border border-slate-700 rounded-lg px-1.5 py-1.5 text-center text-white font-mono outline-none"
                  title="خصم %"
                />
                <span className="text-slate-500 text-[11px]">%</span>
              </div>
            </div>
            {isCreditCustomerMissing && cart.length > 0 && (
              <div className="text-[10.5px] text-amber-300 flex items-center gap-1 px-1">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>أدخل اسم العميل لتقييد الفاتورة الآجلة على حسابه.</span>
              </div>
            )}
            {/* لوحة تقسيم الدفع المختلط (نقدي + آجل فقط) */}
            {paymentMode === "SPLIT" && (
              <div className="p-2.5 rounded-xl bg-purple-950/35 border border-purple-700/60 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-purple-200 shrink-0">
                    {invoiceMode === "RETURN"
                      ? "المسترد نقداً:"
                      : "المدفوع نقداً:"}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={total}
                      step="any"
                      dir="ltr"
                      value={activeSplitCash > 0 ? activeSplitCash : ""}
                      onChange={(e) =>
                        handleSplitCashChange(Number(e.target.value) || 0)
                      }
                      placeholder="0.00"
                      className="w-24 bg-slate-950 border border-purple-600/80 focus:border-purple-400 rounded-lg px-2 py-1 text-left font-mono font-bold text-white outline-none"
                    />
                    {total > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleSplitCashChange(Number((total / 2).toFixed(2)))
                        }
                        className="px-2 py-1 rounded-lg bg-purple-900/70 hover:bg-purple-800 border border-purple-600/60 text-purple-200 text-[10px] font-bold transition"
                      >
                        50%
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-purple-800/50">
                  <span className="text-amber-300 font-bold">
                    {invoiceMode === "RETURN"
                      ? "المخصوم من الذمة:"
                      : "المتبقي آجل (ذمم):"}
                  </span>
                  <span className="font-mono font-extrabold text-amber-300">
                    {format(splitCreditAmount)}
                  </span>
                </div>

                {!isSplitValid && cart.length > 0 && (
                  <div className="text-[10.5px] text-amber-300 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {!customerName.trim()
                        ? "أدخل اسم العميل لتقييد الجزء الآجل على حسابه."
                        : "أدخل مبلغاً نقدياً أكبر من 0 وأقل من صافي الفاتورة."}
                    </span>
                  </div>
                )}
              </div>
            )}

            {discountPercent > 0 && (
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>
                  الفرعي: <b className="font-mono">{format(subtotal)}</b>
                </span>
                <span className="text-rose-400">
                  الخصم ({discountPercent}%):{" "}
                  <b className="font-mono">-{format(discountAmount)}</b>
                </span>
              </div>
            )}

            <div className="flex justify-between items-center gap-2 pt-1.5 border-t border-slate-800">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-300">الصافي:</span>
                <span
                  className={`font-extrabold font-mono text-emerald-400 ${
                    isExpanded ? "text-2xl" : "text-lg"
                  }`}
                >
                  {format(total)}
                </span>
              </div>

              {(isExpanded || showCashCalculator) && (
                <button
                  type="button"
                  onClick={() => {
                    if (isExpanded) {
                      setCalcFocusSignal((prev) => prev + 1);
                    } else {
                      setIsCalcOpen((prev) => !prev);
                    }
                  }}
                  title={
                    isExpanded
                      ? "التركيز على حاسبة الفئات النقدية والباقي (F8)"
                      : "فتح/إغلاق حاسبة الفئات النقدية والباقي (F8)"
                  }
                  className={`px-2.5 py-1 rounded-lg border font-bold text-[11px] flex items-center gap-1.5 transition ${
                    !isExpanded && isCalcOpen
                      ? "bg-emerald-700 border-emerald-400 text-white shadow"
                      : hasCashInput
                        ? isCashSufficient
                          ? "bg-emerald-950/70 hover:bg-emerald-900/70 border-emerald-600/80 text-emerald-300"
                          : "bg-amber-950/60 hover:bg-amber-900/60 border-amber-600/80 text-amber-300"
                        : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  {hasCashInput ? (
                    <span className="font-mono">
                      {isCashSufficient ? "الباقي" : "المتبقي"}:{" "}
                      {format(isCashSufficient ? changeDue : remainingDue)}
                    </span>
                  ) : (
                    <span>حاسبة الباقي</span>
                  )}
                  <kbd className="bg-slate-950/70 border border-current/25 px-1 rounded text-[9.5px] font-mono">
                    F8
                  </kbd>
                </button>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onHold}
                title="تعليق الفاتورة (F5)"
                className="bg-slate-700 hover:bg-slate-600 text-white px-3 py-2 rounded-lg font-bold flex items-center gap-1.5"
              >
                <Pause className="w-4 h-4" />
                {heldCount > 0 ? `(${heldCount})` : ""}
              </button>
              <button
                type="button"
                onClick={onCheckout}
                disabled={isReturnCheckoutBlocked}
                className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white py-2 rounded-lg font-bold flex items-center justify-center gap-1.5 shadow"
              >
                <Printer className="w-4 h-4" />
                {invoiceMode === "RETURN"
                  ? "تسجيل المرتجع وطباعة"
                  : "بيع وطباعة"}{" "}
                [F1]
              </button>
            </div>
          </div>

          {isExpanded && (
            <div className="w-full lg:w-[430px] xl:w-[460px] shrink-0">
              <CashChangeCalculatorPopover
                total={cashTargetTotal}
                isExpanded
                focusSignal={calcFocusSignal}
                cashTenderedInput={cashTenderedInput}
                hasCashInput={hasCashInput}
                isCashSufficient={isCashSufficient}
                changeDue={changeDue}
                remainingDue={remainingDue}
                onChangeCashInput={setCashTenderedInput}
                onExactCash={handleExactCash}
                onAddDenomination={handleAddDenomination}
                onClose={() => setIsCalcOpen(false)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
