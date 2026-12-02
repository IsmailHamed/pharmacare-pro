import React, { useMemo, useState } from "react";
import { PurchaseOrderEntity } from "../../../../domain/entities";
import { useCurrency } from "../../../hooks/useCurrency";
import { STATUS_META } from "../orders/purchaseOrders.config";
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  PackageCheck,
  X,
} from "lucide-react";

interface Props {
  purchaseOrders: PurchaseOrderEntity[];
  activePendingOrderId: string | null;
  draftLinesCount: number;
  canViewCost: boolean;
  onSelectOrder: (order: PurchaseOrderEntity) => void;
  onClearPendingOrder: () => void;
}

/**
 * شريط علوي مختصر داخل شاشة إدخال فاتورة الشراء
 * يعرض أوامر الشراء المفتوحة (SENT / PARTIAL) لتحميل بنودها المتبقية بضغطة واحدة
 */
export const OpenPurchaseOrdersQuickBar: React.FC<Props> = ({
  purchaseOrders,
  activePendingOrderId,
  draftLinesCount,
  canViewCost,
  onSelectOrder,
  onClearPendingOrder,
}) => {
  const { format } = useCurrency();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [includeDrafts, setIncludeDrafts] = useState(false);

  // الأوامر المرسلة أو المستلمة جزئياً (أولوية للمستلم جزئياً ثم الأحدث)
  const dispatchedOrders = useMemo(
    () =>
      purchaseOrders
        .filter((o) => o.status === "SENT" || o.status === "PARTIAL")
        .sort((a, b) => {
          if (a.status !== b.status) {
            return a.status === "PARTIAL" ? -1 : 1;
          }
          return b.createdAt.localeCompare(a.createdAt);
        }),
    [purchaseOrders],
  );

  const draftOrders = useMemo(
    () =>
      purchaseOrders
        .filter((o) => o.status === "DRAFT")
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [purchaseOrders],
  );

  const visibleOrders = useMemo(
    () =>
      includeDrafts ? [...dispatchedOrders, ...draftOrders] : dispatchedOrders,
    [dispatchedOrders, draftOrders, includeDrafts],
  );

  // إخفاء الشريط بالكامل إذا لم توجد أي أوامر مفتوحة أو مسودات
  if (dispatchedOrders.length === 0 && draftOrders.length === 0) {
    return null;
  }

  const handleLoadOrder = (order: PurchaseOrderEntity) => {
    if (activePendingOrderId === order.id) return;

    if (draftLinesCount > 0) {
      const confirmed = window.confirm(
        `توجد (${draftLinesCount}) أصناف في مسودة الفاتورة الحالية. هل تريد تحميل بنود أمر الشراء (${order.id})؟`,
      );
      if (!confirmed) return;
    }

    onSelectOrder(order);
  };

  return (
    <div className="mb-4 bg-slate-900/95 border border-indigo-900/70 rounded-2xl px-4 py-3 shadow-md">
      {/* السطر العلوي المختصر */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <ClipboardCheck className="w-4 h-4 text-indigo-400 shrink-0" />
          <span className="font-bold text-white text-xs">
            استلام سريع من أوامر الشراء المفتوحة
          </span>
          <span className="font-mono text-[10.5px] px-2 py-0.5 rounded-full bg-indigo-950 border border-indigo-800 text-indigo-200 font-bold">
            {dispatchedOrders.length} بانتظار الاستلام
          </span>

          {activePendingOrderId && (
            <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-700/80 text-emerald-300">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>محمّل حالياً: {activePendingOrderId}</span>
              <button
                type="button"
                onClick={onClearPendingOrder}
                title="فك ارتباط أمر الشراء الحالي"
                className="hover:text-white transition"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {draftOrders.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIncludeDrafts((prev) => !prev);
                setIsCollapsed(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold border transition ${
                includeDrafts
                  ? "bg-slate-800 border-slate-600 text-white"
                  : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              {includeDrafts
                ? `إخفاء المسودات (${draftOrders.length})`
                : `إظهار المسودات (${draftOrders.length})`}
            </button>
          )}

          {visibleOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setIsCollapsed((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[10.5px] font-bold inline-flex items-center gap-1 transition"
            >
              {isCollapsed ? (
                <>
                  <span>إظهار ({visibleOrders.length})</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </>
              ) : (
                <>
                  <span>طيّ الشريط</span>
                  <ChevronUp className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* بطاقات الأوامر القابلة للتمرير الأفقي السريع */}
      {!isCollapsed && visibleOrders.length > 0 && (
        <div className="mt-3 flex items-stretch gap-2.5 overflow-x-auto pb-1">
          {visibleOrders.map((order) => {
            const isLoaded = activePendingOrderId === order.id;
            const statusMeta = STATUS_META[order.status];
            const remainingItems = order.items.filter(
              (it) => it.orderedPacks > it.receivedPacks,
            ).length;
            const remainingPacks = Math.max(
              0,
              order.totalOrderedPacks - order.totalReceivedPacks,
            );

            return (
              <div
                key={order.id}
                className={`min-w-[245px] max-w-[290px] shrink-0 rounded-xl border px-3 py-2.5 flex flex-col justify-between gap-2 transition ${
                  isLoaded
                    ? "bg-emerald-950/30 border-emerald-600/80 shadow-md"
                    : "bg-slate-950/80 border-slate-800 hover:border-indigo-700/80"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-extrabold text-white text-[11px]">
                      {order.id}
                    </span>
                    <span
                      className={`text-[9.5px] px-2 py-0.5 rounded-full font-bold border ${statusMeta.badgeCls}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  <div className="font-bold text-slate-200 text-xs flex items-center gap-1.5 truncate">
                    <Building2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">{order.supplierName}</span>
                  </div>

                  <div className="text-[10.5px] text-slate-400 flex items-center justify-between gap-2">
                    <span>
                      متبقي{" "}
                      <b className="font-mono text-slate-200">
                        {remainingItems}
                      </b>{" "}
                      صنف ({remainingPacks} علبة)
                    </span>
                    {canViewCost && (
                      <span className="font-mono text-amber-300 font-bold">
                        {format(order.estimatedTotalAmount)}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isLoaded}
                  onClick={() => handleLoadOrder(order)}
                  className={`w-full py-1.5 px-2.5 rounded-lg font-bold text-[11px] inline-flex items-center justify-center gap-1.5 transition ${
                    isLoaded
                      ? "bg-emerald-900/50 text-emerald-300 border border-emerald-700/70 cursor-default"
                      : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm"
                  }`}
                >
                  {isLoaded ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      محمّل في الفاتورة
                    </>
                  ) : (
                    <>
                      <PackageCheck className="w-3.5 h-3.5" />
                      تحميل للفاتورة
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
