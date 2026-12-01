import React, { useMemo, useState } from "react";
import {
  PURCHASE_RETURN_REASON_LABELS,
  PURCHASE_RETURN_SETTLEMENT_LABELS,
  ProductEntity,
  PurchaseInvoiceEntity,
  PurchaseReturnEntity,
  PurchaseReturnReason,
  PurchaseReturnSettlementMode,
  SupplierEntity,
} from "../../../domain/entities";
import { PurchaseReturnLineInput } from "../../../application/use-cases/CreatePurchaseReturnUseCase";
import { useCurrency } from "../../hooks/useCurrency";
import {
  AlertTriangle,
  Banknote,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  CreditCard,
  Plus,
  Search,
  Trash2,
  Undo2,
  UserCheck,
} from "lucide-react";

interface Props {
  products: ProductEntity[];
  activeSuppliers: SupplierEntity[];
  purchaseInvoices: PurchaseInvoiceEntity[];
  purchaseReturns: PurchaseReturnEntity[];
  onCreatePurchaseReturn: (params: {
    supplierId?: string;
    supplierName: string;
    sourcePurchaseInvoiceId?: string;
    settlementMode: PurchaseReturnSettlementMode;
    lines: PurchaseReturnLineInput[];
    notes?: string;
  }) => Promise<PurchaseReturnEntity | null>;
}

interface DraftReturnLine extends PurchaseReturnLineInput {
  draftKey: string;
  batchNumber: string;
  expiryDate: string;
  maxBatchQty: number;
}

const getDaysUntilExpiry = (expiryDate: string): number => {
  const target = new Date(expiryDate).getTime();
  if (Number.isNaN(target)) return 9999;
  return Math.ceil((target - Date.now()) / (1000 * 60 * 60 * 24));
};

export const PurchaseReturnsTab: React.FC<Props> = ({
  products,
  activeSuppliers,
  purchaseInvoices,
  purchaseReturns,
  onCreatePurchaseReturn,
}) => {
  const [supplierName, setSupplierName] = useState("");
  const { format } = useCurrency();
  const [settlementMode, setSettlementMode] =
    useState<PurchaseReturnSettlementMode>("CREDIT_NOTE");
  const [sourcePurchaseInvoiceId, setSourcePurchaseInvoiceId] = useState("");
  const [notes, setNotes] = useState("");

  // حالة اختيار الصنف والتشغيلة لإضافتها للمسودة
  const [productQuery, setProductQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [qtyPacks, setQtyPacks] = useState(1);
  const [unitCost, setUnitCost] = useState(0);
  const [reason, setReason] = useState<PurchaseReturnReason>("NEAR_EXPIRY");

  const [draftLines, setDraftLines] = useState<DraftReturnLine[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // فلاتر سجل مرتجعات المشتريات
  const [historySearch, setHistorySearch] = useState("");
  const [historyModeFilter, setHistoryModeFilter] = useState<
    "ALL" | PurchaseReturnSettlementMode
  >("ALL");
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  // الأصناف التي تحتوي على رصيد علب وتشغيلات نشطة
  const returnableProducts = useMemo(
    () =>
      products.filter(
        (p) =>
          p.stockPacks > 0 && (p.batches || []).some((b) => b.qtyPacks > 0),
      ),
    [products],
  );

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return returnableProducts.slice(0, 40);
    return returnableProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.scientificName.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [returnableProducts, productQuery]);

  // تشغيلات منتهية أو قريبة الانتهاء خلال 90 يوماً لاختيارها بضغطة واحدة
  const expiringBatchShortcuts = useMemo(() => {
    const list: Array<{
      product: ProductEntity;
      batchId: string;
      batchNumber: string;
      expiryDate: string;
      qtyPacks: number;
      daysLeft: number;
    }> = [];

    for (const p of returnableProducts) {
      for (const b of p.batches || []) {
        if (b.qtyPacks <= 0 || !b.expiryDate) continue;
        const daysLeft = getDaysUntilExpiry(b.expiryDate);
        if (daysLeft <= 90) {
          list.push({
            product: p,
            batchId: b.id,
            batchNumber: b.batchNumber,
            expiryDate: b.expiryDate,
            qtyPacks: Math.min(b.qtyPacks, p.stockPacks),
            daysLeft,
          });
        }
      }
    }

    return list.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 8);
  }, [returnableProducts]);

  const selectedProduct = useMemo(
    () => returnableProducts.find((p) => p.id === selectedProductId) || null,
    [returnableProducts, selectedProductId],
  );

  const activeBatchesForSelected = useMemo(
    () =>
      (selectedProduct?.batches || [])
        .filter((b) => b.qtyPacks > 0)
        .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)),
    [selectedProduct],
  );

  const selectedBatch = useMemo(
    () =>
      activeBatchesForSelected.find((b) => b.id === selectedBatchId) || null,
    [activeBatchesForSelected, selectedBatchId],
  );

  const matchedSupplierInvoices = useMemo(() => {
    const cleanSup = supplierName.trim().toLowerCase();
    if (!cleanSup) return purchaseInvoices.slice(0, 20);
    return purchaseInvoices
      .filter((inv) => inv.supplierName.trim().toLowerCase() === cleanSup)
      .slice(0, 20);
  }, [purchaseInvoices, supplierName]);

  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    const prod = returnableProducts.find((p) => p.id === productId);
    if (!prod) {
      setSelectedBatchId("");
      setUnitCost(0);
      setQtyPacks(1);
      return;
    }

    const sortedBatches = (prod.batches || [])
      .filter((b) => b.qtyPacks > 0)
      .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
    const firstBatch = sortedBatches[0];

    setSelectedBatchId(firstBatch?.id || "");
    setUnitCost(Number(prod.weightedCostPrice || 0));
    setQtyPacks(1);
    if (firstBatch && getDaysUntilExpiry(firstBatch.expiryDate) <= 0) {
      setReason("EXPIRED");
    } else if (firstBatch && getDaysUntilExpiry(firstBatch.expiryDate) <= 90) {
      setReason("NEAR_EXPIRY");
    }
  };

  const handleAddLine = (customParams?: {
    product: ProductEntity;
    batchId: string;
    qtyPacks: number;
    unitCost: number;
    reason: PurchaseReturnReason;
  }) => {
    const targetProduct = customParams?.product ?? selectedProduct;
    const targetBatchId = customParams?.batchId ?? selectedBatchId;
    if (!targetProduct || !targetBatchId) return;

    const batch = (targetProduct.batches || []).find(
      (b) => b.id === targetBatchId && b.qtyPacks > 0,
    );
    if (!batch) return;

    const maxBatchQty = Math.min(batch.qtyPacks, targetProduct.stockPacks);
    const safeQty = Math.min(
      maxBatchQty,
      Math.max(1, Math.floor(customParams?.qtyPacks ?? qtyPacks)),
    );
    const safeCost = Number(
      Math.max(
        0,
        customParams?.unitCost ?? unitCost ?? targetProduct.weightedCostPrice,
      ).toFixed(2),
    );
    const lineReason = customParams?.reason ?? reason;
    const draftKey = `${targetProduct.id}::${batch.id}`;

    setDraftLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.draftKey === draftKey);
      if (existingIdx >= 0) {
        return prev.map((line, idx) =>
          idx === existingIdx
            ? {
                ...line,
                qtyPacks: Math.min(maxBatchQty, line.qtyPacks + safeQty),
                unitCost: safeCost,
                reason: lineReason,
              }
            : line,
        );
      }

      return [
        {
          draftKey,
          product: targetProduct,
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          expiryDate: batch.expiryDate,
          maxBatchQty,
          qtyPacks: safeQty,
          unitCost: safeCost,
          reason: lineReason,
        },
        ...prev,
      ];
    });
  };

  const handleUpdateDraftQty = (draftKey: string, nextQty: number) => {
    setDraftLines((prev) =>
      prev.map((line) =>
        line.draftKey === draftKey
          ? {
              ...line,
              qtyPacks: Math.min(
                line.maxBatchQty,
                Math.max(1, Math.floor(nextQty) || 1),
              ),
            }
          : line,
      ),
    );
  };

  const handleUpdateDraftCost = (draftKey: string, nextCost: number) => {
    setDraftLines((prev) =>
      prev.map((line) =>
        line.draftKey === draftKey
          ? { ...line, unitCost: Number(Math.max(0, nextCost || 0).toFixed(2)) }
          : line,
      ),
    );
  };

  const draftTotalAmount = useMemo(
    () =>
      Number(
        draftLines
          .reduce((sum, l) => sum + l.qtyPacks * l.unitCost, 0)
          .toFixed(2),
      ),
    [draftLines],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierName.trim() || draftLines.length === 0 || isSubmitting) return;

    const matchedSupplier = activeSuppliers.find(
      (s) => s.name.trim().toLowerCase() === supplierName.trim().toLowerCase(),
    );

    setIsSubmitting(true);
    const saved = await onCreatePurchaseReturn({
      supplierId: matchedSupplier?.id,
      supplierName: supplierName.trim(),
      sourcePurchaseInvoiceId: sourcePurchaseInvoiceId.trim() || undefined,
      settlementMode,
      lines: draftLines.map((l) => ({
        product: l.product,
        batchId: l.batchId,
        qtyPacks: l.qtyPacks,
        unitCost: l.unitCost,
        reason: l.reason,
      })),
      notes: notes.trim() || undefined,
    });
    setIsSubmitting(false);

    if (saved) {
      setDraftLines([]);
      setSourcePurchaseInvoiceId("");
      setNotes("");
      setSelectedProductId("");
      setSelectedBatchId("");
      setQtyPacks(1);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return purchaseReturns.filter((ret) => {
      if (
        historyModeFilter !== "ALL" &&
        ret.settlementMode !== historyModeFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ret.id.toLowerCase().includes(q) ||
        ret.supplierName.toLowerCase().includes(q) ||
        (ret.sourcePurchaseInvoiceId || "").toLowerCase().includes(q) ||
        ret.items.some(
          (it) =>
            it.productName.toLowerCase().includes(q) ||
            it.batchNumber.toLowerCase().includes(q) ||
            it.barcode.toLowerCase().includes(q),
        )
      );
    });
  }, [purchaseReturns, historySearch, historyModeFilter]);

  const historyTotals = useMemo(() => {
    let creditNotes = 0;
    let cashRefunds = 0;
    purchaseReturns.forEach((ret) => {
      if (ret.settlementMode === "CREDIT_NOTE") creditNotes += ret.totalAmount;
      else cashRefunds += ret.totalAmount;
    });
    return {
      creditNotes,
      cashRefunds,
      grandTotal: creditNotes + cashRefunds,
    };
  }, [purchaseReturns]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-5">
      {/* بطاقة إنشاء إشعار مرتجع مشتريات جديد */}
      <form
        onSubmit={handleSubmit}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Undo2 className="w-4 h-4 text-rose-400" />
              إنشاء إشعار مرتجع مشتريات للمستودع (Supplier Return Note)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              خصم الكمية المرتجعة مباشرة من التشغيلة المحددة وتنزيل قيمتها من
              ذمة المستودع أو استردادها نقداً إلى الدرج.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-slate-400">إجمالي الإشعار:</span>
            <span className="font-mono font-extrabold text-base text-rose-400">
              {format(draftTotalAmount)}
            </span>
          </div>
        </div>

        {/* بيانات المستودع وطريقة التسوية والمرجع */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-300 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-indigo-400" /> المستودع /
              المورّد *
            </label>
            <input
              type="text"
              list="return-suppliers-list"
              required
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="اختر أو اكتب اسم المستودع..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-rose-500 rounded-xl px-3 py-2 text-white outline-none"
            />
            <datalist id="return-suppliers-list">
              {activeSuppliers.map((sup) => (
                <option key={sup.id} value={sup.name} />
              ))}
            </datalist>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-300">
              طريقة التسوية المحاسبية *
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setSettlementMode("CREDIT_NOTE")}
                className={`py-2 px-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1 transition ${
                  settlementMode === "CREDIT_NOTE"
                    ? "bg-purple-600 border-purple-400 text-white"
                    : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" /> إشعار دائن
              </button>
              <button
                type="button"
                onClick={() => setSettlementMode("CASH_REFUND")}
                className={`py-2 px-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1 transition ${
                  settlementMode === "CASH_REFUND"
                    ? "bg-emerald-600 border-emerald-400 text-white"
                    : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"
                }`}
              >
                <Banknote className="w-3.5 h-3.5" /> استرداد نقدي
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-300">
              رقم فاتورة الشراء الأصلية (اختياري)
            </label>
            <input
              type="text"
              list="return-source-purchases-list"
              value={sourcePurchaseInvoiceId}
              onChange={(e) => setSourcePurchaseInvoiceId(e.target.value)}
              placeholder="مثال: PUR-... أو رقم المورد"
              className="w-full bg-slate-950 border border-slate-700 focus:border-rose-500 rounded-xl px-3 py-2 text-white font-mono outline-none"
            />
            <datalist id="return-source-purchases-list">
              {matchedSupplierInvoices.map((inv) => (
                <option
                  key={inv.id}
                  value={inv.supplierInvoiceNumber || inv.id}
                >
                  {inv.supplierName} — {format(inv.totalAmount)}
                </option>
              ))}
            </datalist>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold text-slate-300">
              ملاحظات الإشعار (اختياري)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="اسم المندوب المستلم أو تفاصيل التسوية..."
              className="w-full bg-slate-950 border border-slate-700 focus:border-rose-500 rounded-xl px-3 py-2 text-white outline-none"
            />
          </div>
        </div>

        {/* اختصارات التشغيلات المنتهية أو القريبة من الانتهاء (90 يوماً) */}
        {expiringBatchShortcuts.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-800/60 space-y-2">
            <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
              <CalendarClock className="w-3.5 h-3.5" />
              رادار الإرجاع السريع — تشغيلات منتهية أو تنتهي خلال 90 يوماً (انقر
              للإضافة المباشرة):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {expiringBatchShortcuts.map((item) => {
                const isExpired = item.daysLeft <= 0;
                return (
                  <button
                    key={`${item.product.id}-${item.batchId}`}
                    type="button"
                    onClick={() =>
                      handleAddLine({
                        product: item.product,
                        batchId: item.batchId,
                        qtyPacks: item.qtyPacks,
                        unitCost: Number(item.product.weightedCostPrice || 0),
                        reason: isExpired ? "EXPIRED" : "NEAR_EXPIRY",
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1.5 transition ${
                      isExpired
                        ? "bg-rose-950/70 hover:bg-rose-900 border-rose-700 text-rose-200"
                        : "bg-amber-950/70 hover:bg-amber-900 border-amber-700 text-amber-200"
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{item.product.name}</span>
                    <span className="font-mono text-[10px] opacity-85">
                      ({item.batchNumber} • {item.expiryDate} • {item.qtyPacks}{" "}
                      علبة)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* شريط اختيار الصنف والتشغيلة والكمية والسبب */}
        <div className="p-3.5 bg-slate-950/80 border border-slate-800 rounded-xl grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">
              ابحث واختر الصنف الدوائي
            </label>
            <input
              type="text"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="فلترة بالاسم أو الباركود..."
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none mb-1"
            />
            <select
              value={selectedProductId}
              onChange={(e) => handleSelectProduct(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white outline-none"
            >
              <option value="">— اختر الصنف —</option>
              {filteredProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (رصيد: {p.stockPacks} علبة)
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">
              التشغيلة (Batch) والصلاحية
            </label>
            <select
              value={selectedBatchId}
              disabled={!selectedProduct}
              onChange={(e) => setSelectedBatchId(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 disabled:opacity-50 rounded-lg px-2.5 py-1.5 text-white font-mono outline-none"
            >
              <option value="">— اختر التشغيلة —</option>
              {activeBatchesForSelected.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batchNumber} | {b.expiryDate} ({b.qtyPacks} علبة)
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">
              الكمية
            </label>
            <input
              type="number"
              min={1}
              max={
                selectedBatch && selectedProduct
                  ? Math.min(selectedBatch.qtyPacks, selectedProduct.stockPacks)
                  : 1
              }
              value={qtyPacks}
              onChange={(e) => setQtyPacks(Number(e.target.value) || 1)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center font-mono text-white outline-none"
            />
          </div>

          <div className="md:col-span-1 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">
              التكلفة
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={unitCost}
              onChange={(e) => setUnitCost(Number(e.target.value) || 0)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-center font-mono text-white outline-none"
            />
          </div>

          <div className="md:col-span-2 space-y-1">
            <label className="text-[11px] font-bold text-slate-400">
              سبب الإرجاع
            </label>
            <select
              value={reason}
              onChange={(e) =>
                setReason(e.target.value as PurchaseReturnReason)
              }
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-white outline-none"
            >
              {(
                Object.entries(PURCHASE_RETURN_REASON_LABELS) as [
                  PurchaseReturnReason,
                  string,
                ][]
              ).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1">
            <button
              type="button"
              disabled={!selectedProduct || !selectedBatch}
              onClick={() => handleAddLine()}
              className="w-full bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold py-2 px-2 rounded-lg flex items-center justify-center gap-1 transition"
            >
              <Plus className="w-4 h-4" /> إضافة
            </button>
          </div>
        </div>

        {/* جدول أصناف مسودة إشعار المرتجع */}
        {draftLines.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 px-3">الصنف</th>
                  <th className="py-2 px-3">التشغيلة والصلاحية</th>
                  <th className="py-2 px-3 text-center">السبب</th>
                  <th className="py-2 px-3 text-center">الكمية (علبة)</th>
                  <th className="py-2 px-3 text-center">تكلفة الوحدة</th>
                  <th className="py-2 px-3 text-center">الإجمالي</th>
                  <th className="py-2 px-3 text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {draftLines.map((line) => (
                  <tr key={line.draftKey} className="bg-slate-950/40">
                    <td className="py-2 px-3 font-bold text-white">
                      {line.product.name}
                      <div className="text-[10px] font-mono text-slate-500">
                        {line.product.barcode}
                      </div>
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-300">
                      {line.batchNumber}
                      <div className="text-[10px] text-amber-400">
                        انتهاء: {line.expiryDate} (متاح: {line.maxBatchQty})
                      </div>
                    </td>
                    <td className="py-2 px-3 text-center">
                      <span className="px-2 py-0.5 rounded-full bg-rose-950/70 border border-rose-800 text-rose-300 text-[10px] font-bold">
                        {PURCHASE_RETURN_REASON_LABELS[line.reason]}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="number"
                        min={1}
                        max={line.maxBatchQty}
                        value={line.qtyPacks}
                        onChange={(e) =>
                          handleUpdateDraftQty(
                            line.draftKey,
                            Number(e.target.value),
                          )
                        }
                        className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-center font-mono text-white outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={line.unitCost}
                        onChange={(e) =>
                          handleUpdateDraftCost(
                            line.draftKey,
                            Number(e.target.value),
                          )
                        }
                        className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-center font-mono text-white outline-none"
                      />
                    </td>
                    <td className="py-2 px-3 text-center font-mono font-bold text-rose-400">
                      {format(line.qtyPacks * line.unitCost)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          setDraftLines((prev) =>
                            prev.filter((l) => l.draftKey !== line.draftKey),
                          )
                        }
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-700 text-slate-300 hover:text-white transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between flex-wrap gap-3 pt-2 border-t border-slate-800">
          <div className="text-[11px] text-slate-400">
            {PURCHASE_RETURN_SETTLEMENT_LABELS[settlementMode]}
          </div>
          <button
            type="submit"
            disabled={
              isSubmitting || !supplierName.trim() || draftLines.length === 0
            }
            className="bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl flex items-center gap-2 shadow transition"
          >
            <CheckCircle2 className="w-4 h-4" />
            {isSubmitting
              ? "جاري اعتماد إشعار المرتجع..."
              : `اعتماد إشعار المرتجع (${format(draftTotalAmount)})`}
          </button>
        </div>
      </form>

      {/* سجل إشعارات مرتجع المشتريات السابقة */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="text-sm font-bold text-white">
              سجل إشعارات مرتجع المشتريات للمستودعات ({purchaseReturns.length})
            </h3>
            <div className="flex items-center gap-4 text-[11px] text-slate-400 mt-1 font-mono">
              <span>
                إشعارات دائنة:{" "}
                <b className="text-purple-400">
                  {format(historyTotals.creditNotes)}
                </b>
              </span>
              <span>
                استردادات نقدية:{" "}
                <b className="text-emerald-400">
                  {format(historyTotals.cashRefunds)}
                </b>
              </span>
              <span>
                الإجمالي:{" "}
                <b className="text-rose-400">
                  {format(historyTotals.grandTotal)}
                </b>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-2.5" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="بحث برقم الإشعار، المستودع، الدواء، التشغيلة..."
                className="bg-slate-950 border border-slate-700 rounded-xl pr-8 pl-3 py-1.5 text-white outline-none w-64"
              />
            </div>

            {(
              [
                { id: "ALL", label: "الكل" },
                { id: "CREDIT_NOTE", label: "إشعار دائن" },
                { id: "CASH_REFUND", label: "استرداد نقدي" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHistoryModeFilter(opt.id)}
                className={`px-3 py-1.5 rounded-xl font-bold text-[11px] border transition ${
                  historyModeFilter === opt.id
                    ? "bg-rose-600 border-rose-500 text-white"
                    : "bg-slate-950 border-slate-700 text-slate-400 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="py-10 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
            {purchaseReturns.length === 0
              ? "لا توجد إشعارات مرتجع مشتريات مسجلة حتى الآن."
              : "لا توجد إشعارات مطابقة لمعايير البحث الحالية."}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-right text-[11px]">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">رقم الإشعار والتاريخ</th>
                  <th className="py-2.5 px-3">المستودع والمرجع</th>
                  <th className="py-2.5 px-3 text-center">طريقة التسوية</th>
                  <th className="py-2.5 px-3">المنفّذ / الوردية</th>
                  <th className="py-2.5 px-3 text-center">الأصناف</th>
                  <th className="py-2.5 px-3 text-center">إجمالي المرتجع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredHistory.map((ret) => {
                  const isExpanded = Boolean(expandedIds[ret.id]);
                  const isCreditNote = ret.settlementMode === "CREDIT_NOTE";

                  return (
                    <React.Fragment key={ret.id}>
                      <tr
                        onClick={() => toggleExpand(ret.id)}
                        className={`cursor-pointer transition ${
                          isExpanded
                            ? "bg-rose-950/20"
                            : "bg-slate-950/40 hover:bg-slate-800/55"
                        }`}
                      >
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            ) : (
                              <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="font-mono font-extrabold text-white">
                              {ret.id}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5 pr-5">
                            {new Date(ret.createdAt).toLocaleString("ar-SA", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-100">
                            {ret.supplierName}
                          </div>
                          {ret.sourcePurchaseInvoiceId && (
                            <div className="text-[10px] font-mono text-indigo-300/90 mt-0.5">
                              مرجع شراء: {ret.sourcePurchaseInvoiceId}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <span
                            className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold inline-flex items-center gap-1 border ${
                              isCreditNote
                                ? "bg-purple-950 text-purple-300 border-purple-800"
                                : "bg-emerald-950 text-emerald-300 border-emerald-800"
                            }`}
                          >
                            {isCreditNote ? (
                              <>
                                <CreditCard className="w-3 h-3" /> إشعار دائن
                              </>
                            ) : (
                              <>
                                <Banknote className="w-3 h-3" /> استرداد نقدي
                              </>
                            )}
                          </span>
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1 text-sky-400 font-semibold">
                            <UserCheck className="w-3.5 h-3.5 shrink-0" />
                            <span>{ret.performedByName || "غير موثّق"}</span>
                          </div>
                          {ret.shiftId && (
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {ret.shiftId}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-300">
                          {ret.items.length} صنف
                        </td>

                        <td className="py-3 px-3 text-center font-mono font-extrabold text-sm text-rose-400">
                          {format(ret.totalAmount)}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-950/80">
                          <td colSpan={6} className="p-3.5">
                            <div className="space-y-2.5">
                              {ret.notes && (
                                <div className="text-[11px] text-slate-300 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2">
                                  <span className="text-slate-500 font-bold ml-1">
                                    ملاحظات:
                                  </span>
                                  {ret.notes}
                                </div>
                              )}
                              <div className="overflow-x-auto rounded-lg border border-slate-800">
                                <table className="w-full text-right text-[11px]">
                                  <thead className="bg-slate-900 text-slate-400 border-b border-slate-800">
                                    <tr>
                                      <th className="py-1.5 px-2.5">الصنف</th>
                                      <th className="py-1.5 px-2.5">
                                        التشغيلة
                                      </th>
                                      <th className="py-1.5 px-2.5">
                                        الصلاحية
                                      </th>
                                      <th className="py-1.5 px-2.5 text-center">
                                        السبب
                                      </th>
                                      <th className="py-1.5 px-2.5 text-center">
                                        الكمية
                                      </th>
                                      <th className="py-1.5 px-2.5 text-center">
                                        التكلفة
                                      </th>
                                      <th className="py-1.5 px-2.5 text-center">
                                        الإجمالي
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-800/60">
                                    {ret.items.map((item) => (
                                      <tr key={item.id}>
                                        <td className="py-1.5 px-2.5 font-bold text-slate-200">
                                          {item.productName}
                                          <span className="block text-[10px] font-mono text-slate-500">
                                            {item.barcode}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2.5 font-mono text-slate-300">
                                          {item.batchNumber}
                                        </td>
                                        <td className="py-1.5 px-2.5 font-mono text-amber-400">
                                          {item.expiryDate}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center">
                                          <span className="px-2 py-0.5 rounded-full bg-rose-950/60 border border-rose-800/80 text-rose-300 text-[10px]">
                                            {
                                              PURCHASE_RETURN_REASON_LABELS[
                                                item.reason
                                              ]
                                            }
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center font-mono font-bold text-white">
                                          {item.qtyPacks} علبة
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center font-mono text-slate-300">
                                          {item.unitCost.toFixed(2)}
                                        </td>
                                        <td className="py-1.5 px-2.5 text-center font-mono font-bold text-rose-400">
                                          {format(item.lineTotal)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
