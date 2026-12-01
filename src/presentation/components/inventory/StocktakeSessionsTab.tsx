import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Barcode,
  Check,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Plus,
  Save,
  Search,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { usePosStore } from "../../../application/store/usePosStore";
import { useCurrency } from "../../hooks/useCurrency";
import {
  ProductEntity,
  STOCKTAKE_SCOPE_LABELS,
  STOCKTAKE_STATUS_LABELS,
  StocktakeItemEntity,
  StocktakeScopeType,
  StocktakeSessionEntity,
} from "../../../domain/entities";

type ItemFilterMode = "ALL" | "UNCOUNTED" | "COUNTED" | "DISCREPANCY";

const formatVarianceStrips = (
  varianceStrips: number,
  stripsPerPack: number,
): string => {
  if (varianceStrips === 0) return "مطابق (0)";
  const sign = varianceStrips > 0 ? "+" : "-";
  const abs = Math.abs(varianceStrips);
  const safeSpP = Math.max(1, stripsPerPack);
  const packs = Math.floor(abs / safeSpP);
  const strips = abs % safeSpP;
  if (packs > 0 && strips > 0) return `${sign}${packs} علبة و ${strips} شريط`;
  if (packs > 0) return `${sign}${packs} علبة`;
  return `${sign}${strips} شريط`;
};

interface StocktakeItemRowProps {
  item: StocktakeItemEntity;
  isEditable: boolean;
  canViewCost: boolean;
  isHighlighted: boolean;
  onSaveCount: (
    productId: string,
    packs: number,
    looseStrips: number,
    notes?: string,
  ) => Promise<void>;
}

const StocktakeItemRow: React.FC<StocktakeItemRowProps> = ({
  item,
  isEditable,
  canViewCost,
  isHighlighted,
  onSaveCount,
}) => {
  const [packsInput, setPacksInput] = useState<string>(
    item.countedPacks !== null ? String(item.countedPacks) : "",
  );
  const [stripsInput, setStripsInput] = useState<string>(
    item.countedLooseStrips !== null ? String(item.countedLooseStrips) : "0",
  );
  const [saving, setSaving] = useState(false);
  const packsInputRef = useRef<HTMLInputElement>(null);
  const { format } = useCurrency();
  useEffect(() => {
    setPacksInput(item.countedPacks !== null ? String(item.countedPacks) : "");
    setStripsInput(
      item.countedLooseStrips !== null ? String(item.countedLooseStrips) : "0",
    );
  }, [item.countedPacks, item.countedLooseStrips, item.isCounted]);

  useEffect(() => {
    if (isHighlighted && isEditable) {
      packsInputRef.current?.focus();
      packsInputRef.current?.select();
    }
  }, [isHighlighted, isEditable]);

  const handleCommit = async () => {
    if (!isEditable || saving) return;
    if (packsInput.trim() === "" && stripsInput.trim() === "") return;
    const parsedPacks = Math.max(0, Math.floor(Number(packsInput) || 0));
    const parsedStrips = Math.max(0, Math.floor(Number(stripsInput) || 0));
    if (
      item.isCounted &&
      item.countedPacks === parsedPacks &&
      item.countedLooseStrips === parsedStrips
    ) {
      return;
    }
    setSaving(true);
    try {
      await onSaveCount(item.productId, parsedPacks, parsedStrips);
    } finally {
      setSaving(false);
    }
  };

  const handleMatchSystem = async () => {
    if (!isEditable || saving) return;
    setPacksInput(String(item.systemPacks));
    setStripsInput(String(item.systemLooseStrips));
    setSaving(true);
    try {
      await onSaveCount(
        item.productId,
        item.systemPacks,
        item.systemLooseStrips,
      );
    } finally {
      setSaving(false);
    }
  };

  const hasVariance = item.isCounted && item.varianceStrips !== 0;
  const isShortage = item.isCounted && item.varianceStrips < 0;
  const isSurplus = item.isCounted && item.varianceStrips > 0;

  return (
    <tr
      className={`border-b border-slate-800/80 transition ${
        isHighlighted
          ? "bg-amber-950/40 ring-1 ring-inset ring-amber-500/60"
          : isShortage
            ? "bg-rose-950/20 hover:bg-rose-950/30"
            : isSurplus
              ? "bg-emerald-950/20 hover:bg-emerald-950/30"
              : "hover:bg-slate-800/40"
      }`}
    >
      {/* الصنف */}
      <td className="px-3 py-2.5">
        <div className="font-bold text-slate-100">{item.productName}</div>
        <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
          <span>{item.scientificName}</span>
          <span className="font-mono text-slate-500">#{item.barcode}</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
            {item.category}
          </span>
        </div>
      </td>

      {/* الرصيد الدفتري */}
      <td className="px-3 py-2.5 text-center font-mono whitespace-nowrap">
        <div className="text-slate-200 font-bold">
          {item.systemPacks} علبة
          {item.stripsPerPack > 1 ? ` / ${item.systemLooseStrips} شريط` : ""}
        </div>
        {item.stripsPerPack > 1 && (
          <div className="text-[10px] text-slate-500">
            ({item.stripsPerPack} شريط/علبة)
          </div>
        )}
      </td>

      {/* العدّ الفعلي */}
      <td className="px-3 py-2.5">
        {isEditable ? (
          <div className="flex items-center justify-center gap-1.5">
            <div className="flex flex-col items-center">
              <span className="text-[9px] text-slate-500 mb-0.5">علب</span>
              <input
                ref={packsInputRef}
                type="number"
                min={0}
                value={packsInput}
                onChange={(e) => setPacksInput(e.target.value)}
                onBlur={handleCommit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleCommit();
                  }
                }}
                placeholder="-"
                className="w-16 px-2 py-1 text-center font-mono font-bold bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            {item.stripsPerPack > 1 && (
              <div className="flex flex-col items-center">
                <span className="text-[9px] text-slate-500 mb-0.5">أشرطة</span>
                <input
                  type="number"
                  min={0}
                  value={stripsInput}
                  onChange={(e) => setStripsInput(e.target.value)}
                  onBlur={handleCommit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleCommit();
                    }
                  }}
                  className="w-14 px-2 py-1 text-center font-mono font-bold bg-slate-950 border border-slate-700 rounded-lg text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleCommit}
              disabled={saving || packsInput.trim() === ""}
              title="حفظ العدد"
              className="mt-3 p-1.5 rounded-lg bg-amber-600/20 text-amber-300 border border-amber-700/50 hover:bg-amber-600 hover:text-white disabled:opacity-40 transition"
            >
              <Save className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleMatchSystem}
              disabled={saving}
              title="تأكيد مطابقة الرصيد الدفتري"
              className="mt-3 px-2 py-1 rounded-lg bg-emerald-950/60 text-emerald-300 border border-emerald-800/70 hover:bg-emerald-700 hover:text-white text-[11px] font-bold transition whitespace-nowrap"
            >
              مطابق
            </button>
          </div>
        ) : (
          <div className="text-center font-mono font-bold text-slate-200">
            {item.isCounted ? (
              <>
                {item.countedPacks} علبة
                {item.stripsPerPack > 1
                  ? ` / ${item.countedLooseStrips} شريط`
                  : ""}
              </>
            ) : (
              <span className="text-slate-500">لم يُعدّ</span>
            )}
          </div>
        )}
      </td>

      {/* الفارق */}
      <td className="px-3 py-2.5 text-center whitespace-nowrap">
        {!item.isCounted ? (
          <span className="text-slate-500">—</span>
        ) : (
          <div>
            <span
              className={`font-bold ${
                isShortage
                  ? "text-rose-400"
                  : isSurplus
                    ? "text-emerald-400"
                    : "text-slate-300"
              }`}
            >
              {formatVarianceStrips(item.varianceStrips, item.stripsPerPack)}
            </span>
            {canViewCost && hasVariance && (
              <div
                className={`text-[10px] font-mono mt-0.5 ${
                  isShortage ? "text-rose-300" : "text-emerald-300"
                }`}
              >
                {item.varianceValue > 0 ? "+" : ""}
                {format(item.varianceValue)}
              </div>
            )}
          </div>
        )}
      </td>

      {/* الحالة */}
      <td className="px-3 py-2.5 text-center whitespace-nowrap">
        {!item.isCounted ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[10px] font-bold">
            بانتظار العدّ
          </span>
        ) : hasVariance ? (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
              isShortage
                ? "bg-rose-950 text-rose-300 border border-rose-800/70"
                : "bg-emerald-950 text-emerald-300 border border-emerald-800/70"
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            {isShortage ? "عجز" : "زيادة"}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/70 text-emerald-300 border border-emerald-800/60 text-[10px] font-bold">
            <Check className="w-3 h-3" />
            مطابق
          </span>
        )}
      </td>
    </tr>
  );
};

export const StocktakeSessionsTab: React.FC = () => {
  const {
    products,
    stocktakeSessions,
    createStocktakeSession,
    updateStocktakeItemCount,
    addProductToStocktakeSession,
    completeStocktakeSession,
    cancelStocktakeSession,
    deleteStocktakeSession,
    setNotification,
  } = usePosStore();

  const canViewCost = usePosStore(
    (s) => s.currentUser?.permissions.canViewCostAndProfit ?? false,
  );
  const { format } = useCurrency();
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );
  const [showCreatePanel, setShowCreatePanel] = useState(false);

  // حقول إنشاء جلسة جديدة
  const [newTitle, setNewTitle] = useState(
    () => `جرد دوري - ${new Date().toISOString().slice(0, 10)}`,
  );
  const [newScope, setNewScope] = useState<StocktakeScopeType>("ALL");
  const [newCategory, setNewCategory] = useState<string>("");
  const [newRecordLoss, setNewRecordLoss] = useState<boolean>(true);
  const [newNotes, setNewNotes] = useState<string>("");
  const [isCreating, setIsCreating] = useState(false);

  // أدوات العمل داخل الجلسة المفتوحة
  const [barcodeInput, setBarcodeInput] = useState("");
  const [scanIncrementMode, setScanIncrementMode] = useState(true);
  const [itemSearch, setItemSearch] = useState("");
  const [itemFilter, setItemFilter] = useState<ItemFilterMode>("ALL");
  const [highlightedProductId, setHighlightedProductId] = useState<
    string | null
  >(null);
  const [quickAddProductId, setQuickAddProductId] = useState("");

  // نافذة تأكيد الاعتماد والترحيل
  const [showCompleteConfirm, setShowCompleteConfirm] = useState(false);
  const [completeRecordLoss, setCompleteRecordLoss] = useState(true);
  const [completeNotes, setCompleteNotes] = useState("");
  const [isCompleting, setIsCompleting] = useState(false);

  const barcodeRef = useRef<HTMLInputElement>(null);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => set.add(p.category || "عام"));
    return Array.from(set).sort((a, b) => a.localeCompare(b, "ar"));
  }, [products]);

  useEffect(() => {
    if (newScope === "CATEGORY" && !newCategory && categories.length > 0) {
      setNewCategory(categories[0]);
    }
  }, [newScope, newCategory, categories]);

  const activeSession: StocktakeSessionEntity | null = useMemo(
    () => stocktakeSessions.find((s) => s.id === selectedSessionId) || null,
    [stocktakeSessions, selectedSessionId],
  );

  useEffect(() => {
    if (activeSession) {
      setCompleteRecordLoss(activeSession.recordLossInFinance);
      setCompleteNotes(activeSession.notes || "");
    }
  }, [activeSession?.id]);

  const filteredItems = useMemo(() => {
    if (!activeSession) return [];
    const q = itemSearch.trim().toLowerCase();
    return activeSession.items.filter((it) => {
      if (itemFilter === "UNCOUNTED" && it.isCounted) return false;
      if (itemFilter === "COUNTED" && !it.isCounted) return false;
      if (
        itemFilter === "DISCREPANCY" &&
        (!it.isCounted || it.varianceStrips === 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        it.productName.toLowerCase().includes(q) ||
        it.scientificName.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q)
      );
    });
  }, [activeSession, itemSearch, itemFilter]);

  const availableProductsToAdd: ProductEntity[] = useMemo(() => {
    if (!activeSession) return [];
    const existingIds = new Set(activeSession.items.map((i) => i.productId));
    return products.filter((p) => !existingIds.has(p.id));
  }, [activeSession, products]);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setIsCreating(true);
    try {
      const created = await createStocktakeSession({
        title: newTitle,
        scopeType: newScope,
        scopeCategory: newScope === "CATEGORY" ? newCategory : undefined,
        recordLossInFinance: newRecordLoss,
        notes: newNotes,
      });
      if (created) {
        setShowCreatePanel(false);
        setSelectedSessionId(created.id);
        setNewTitle(`جرد دوري - ${new Date().toISOString().slice(0, 10)}`);
        setNewNotes("");
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleBarcodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || activeSession.status !== "IN_PROGRESS") return;
    const raw = barcodeInput.trim();
    if (!raw) return;

    const normalized = raw.toLowerCase();
    const matchedItem = activeSession.items.find(
      (it) => it.barcode.toLowerCase() === normalized,
    );

    if (matchedItem) {
      if (scanIncrementMode) {
        const nextPacks = (matchedItem.countedPacks ?? 0) + 1;
        const nextStrips = matchedItem.countedLooseStrips ?? 0;
        await updateStocktakeItemCount({
          sessionId: activeSession.id,
          productId: matchedItem.productId,
          countedPacks: nextPacks,
          countedLooseStrips: nextStrips,
        });
      }
      setHighlightedProductId(matchedItem.productId);
      setBarcodeInput("");
      barcodeRef.current?.focus();
      return;
    }

    // البحث في قاعدة الأدوية وإضافته تلقائياً للجلسة إذا لم يكن ضمن النطاق
    const matchedProduct = products.find(
      (p) => p.barcode.toLowerCase() === normalized,
    );

    if (matchedProduct) {
      await addProductToStocktakeSession(
        activeSession.id,
        matchedProduct.id,
        scanIncrementMode ? 1 : undefined,
      );
      setHighlightedProductId(matchedProduct.id);
      setBarcodeInput("");
      barcodeRef.current?.focus();
      return;
    }

    setNotification({
      type: "warning",
      message: `لم يتم العثور على صنف بالباركود (${raw}).`,
    });
    setBarcodeInput("");
    barcodeRef.current?.focus();
  };

  const handleQuickAddProduct = async () => {
    if (!activeSession || !quickAddProductId) return;
    const added = await addProductToStocktakeSession(
      activeSession.id,
      quickAddProductId,
    );
    if (added) {
      setHighlightedProductId(quickAddProductId);
      setQuickAddProductId("");
    }
  };

  const handleConfirmComplete = async () => {
    if (!activeSession || isCompleting) return;
    setIsCompleting(true);
    try {
      const done = await completeStocktakeSession(activeSession.id, {
        recordLossInFinance: completeRecordLoss,
        notes: completeNotes,
      });
      if (done) {
        setShowCompleteConfirm(false);
      }
    } finally {
      setIsCompleting(false);
    }
  };

  const handleCancelSession = async (session: StocktakeSessionEntity) => {
    await cancelStocktakeSession(session.id);
  };

  const handleDeleteSession = async (session: StocktakeSessionEntity) => {
    await deleteStocktakeSession(session.id);
    if (selectedSessionId === session.id) {
      setSelectedSessionId(null);
    }
  };

  // =========================================================================
  // عرض تفاصيل جلسة جرد محددة (شاشة العمل الفعلي والباركود)
  // =========================================================================
  if (activeSession) {
    const isEditable = activeSession.status === "IN_PROGRESS";
    const progressPercent =
      activeSession.totalItemsCount > 0
        ? Math.round(
            (activeSession.countedItemsCount / activeSession.totalItemsCount) *
              100,
          )
        : 0;

    return (
      <div className="space-y-4">
        {/* شريط الرجوع وملخص الجلسة */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedSessionId(null);
                setShowCompleteConfirm(false);
                setHighlightedProductId(null);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition"
            >
              <ArrowRight className="w-4 h-4" />
              العودة للجلسات
            </button>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-white">
                  {activeSession.title}
                </h3>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {activeSession.id}
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                    activeSession.status === "IN_PROGRESS"
                      ? "bg-amber-950 text-amber-300 border border-amber-700/60"
                      : activeSession.status === "COMPLETED"
                        ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
                        : "bg-slate-800 text-slate-400 border border-slate-700"
                  }`}
                >
                  {STOCKTAKE_STATUS_LABELS[activeSession.status]}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-3 flex-wrap">
                <span>
                  النطاق: {STOCKTAKE_SCOPE_LABELS[activeSession.scopeType]}
                  {activeSession.scopeCategory
                    ? ` (${activeSession.scopeCategory})`
                    : ""}
                </span>
                {activeSession.createdByName && (
                  <span>أنشأها: {activeSession.createdByName}</span>
                )}
                {activeSession.completedByName && (
                  <span className="text-emerald-400">
                    اعتمدها: {activeSession.completedByName}
                  </span>
                )}
              </div>
            </div>
          </div>

          {isEditable && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowCompleteConfirm(true)}
                disabled={activeSession.countedItemsCount === 0}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold shadow transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                اعتماد وترحيل الفروقات
              </button>

              <button
                type="button"
                onClick={() => handleCancelSession(activeSession)}
                className="flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-300 border border-slate-700 transition"
              >
                <Ban className="w-3.5 h-3.5" />
                إلغاء الجلسة
              </button>
            </div>
          )}
        </div>

        {/* بطاقات المؤشرات */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
            <div className="text-slate-400 text-[11px]">نسبة الإنجاز</div>
            <div className="text-lg font-bold text-white font-mono mt-1">
              {activeSession.countedItemsCount} /{" "}
              {activeSession.totalItemsCount}{" "}
              <span className="text-xs text-amber-400">
                ({progressPercent}%)
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
            <div className="text-slate-400 text-[11px]">الأصناف ذات الفارق</div>
            <div
              className={`text-lg font-bold font-mono mt-1 ${
                activeSession.discrepancyItemsCount > 0
                  ? "text-amber-400"
                  : "text-emerald-400"
              }`}
            >
              {activeSession.discrepancyItemsCount} صنف
            </div>
            <div className="text-[10px] text-slate-500 mt-1">
              من أصل {activeSession.countedItemsCount} صنف مجرود
            </div>
          </div>

          {canViewCost && (
            <>
              <div className="bg-slate-900 border border-rose-900/40 rounded-xl p-3">
                <div className="text-slate-400 text-[11px]">
                  إجمالي العجز (بالتكلفة)
                </div>
                <div className="text-lg font-bold font-mono text-rose-400 mt-1">
                  -{format(activeSession.totalShortageValue)}
                </div>
                <div className="text-[10px] text-slate-500 mt-1">
                  يُقيّد كخسارة جردية عند التفعيل
                </div>
              </div>

              <div className="bg-slate-900 border border-emerald-900/40 rounded-xl p-3">
                <div className="text-slate-400 text-[11px]">
                  الزيادة / صافي الفارق
                </div>
                <div className="text-lg font-bold font-mono text-emerald-400 mt-1">
                  +{format(activeSession.totalSurplusValue)}
                </div>
                <div className="text-[10px] text-slate-400 font-mono mt-1">
                  الصافي: {activeSession.netVarianceValue > 0 ? "+" : ""}
                  {format(activeSession.netVarianceValue)}
                </div>
              </div>
            </>
          )}
        </div>

        {/* نافذة تأكيد اعتماد الجلسة وترحيل الفروقات */}
        {showCompleteConfirm && isEditable && (
          <div className="bg-emerald-950/30 border border-emerald-700/70 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-emerald-200 text-sm flex items-center gap-2">
                <PackageCheck className="w-4 h-4 text-emerald-400" />
                تأكيد اعتماد جلسة الجرد وترحيل الأرصدة الفعلية إلى المخزون
              </div>
              <button
                type="button"
                onClick={() => setShowCompleteConfirm(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-slate-300 leading-relaxed">
              سيتم تحديث أرصدة وتواريخ تشغيلات{" "}
              <strong className="text-white">
                {activeSession.discrepancyItemsCount} صنف
              </strong>{" "}
              بناءً على العدّ الفعلي (الأصناف غير المعدودة لن تتأثر وستبقى
              بأرصدتها الحالية).
            </p>

            <label className="flex items-center gap-2 text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={completeRecordLoss}
                onChange={(e) => setCompleteRecordLoss(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-emerald-500"
              />
              <span>
                تقييد قيمة العجز الجردي في قائمة الدخل (سجل خسائر المخزون — دون
                الخصم من نقد درج الكاشير)
                {canViewCost && activeSession.totalShortageValue > 0 && (
                  <strong className="text-rose-300 font-mono mr-1">
                    ({format(activeSession.totalShortageValue)})
                  </strong>
                )}
              </span>
            </label>

            <input
              type="text"
              value={completeNotes}
              onChange={(e) => setCompleteNotes(e.target.value)}
              placeholder="ملاحظات الاعتماد (اختياري)..."
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:border-emerald-500 focus:outline-none"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmComplete}
                disabled={isCompleting}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold transition"
              >
                {isCompleting ? "جاري الترحيل..." : "تأكيد الاعتماد النهائي"}
              </button>
              <button
                type="button"
                onClick={() => setShowCompleteConfirm(false)}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                تراجع
              </button>
            </div>
          </div>
        )}

        {/* شريط قارئ الباركود وإضافة صنف يدوي أثناء الجرد */}
        {isEditable && (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-3">
            <form
              onSubmit={handleBarcodeSubmit}
              className="flex-1 min-w-[260px] flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Barcode className="w-4 h-4 text-amber-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={barcodeRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="امسح باركود الدواء بالليزر هنا (أو اكتبه واضغط Enter)..."
                  className="w-full pr-9 pl-3 py-2 rounded-lg bg-slate-950 border border-amber-700/60 text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold transition"
              >
                مسح
              </button>
            </form>

            <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none bg-slate-950 px-3 py-2 rounded-lg border border-slate-800">
              <input
                type="checkbox"
                checked={scanIncrementMode}
                onChange={(e) => setScanIncrementMode(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-amber-500"
              />
              <span>عدّ تراكمي (+1 علبة لكل مسحة)</span>
            </label>

            {availableProductsToAdd.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  value={quickAddProductId}
                  onChange={(e) => setQuickAddProductId(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-slate-200 max-w-[220px]"
                >
                  <option value="">+ إضافة صنف آخر للجلسة...</option>
                  {availableProductsToAdd.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stockPacks} علبة)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleQuickAddProduct}
                  disabled={!quickAddProductId}
                  className="px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white font-bold transition"
                >
                  إضافة
                </button>
              </div>
            )}
          </div>
        )}

        {/* شريط البحث والفلاتر داخل الجلسة */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder="بحث داخل أصناف الجلسة بالاسم أو الباركود..."
              className="w-full pr-9 pl-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-lg border border-slate-800">
            {(
              [
                {
                  key: "ALL",
                  label: `الكل (${activeSession.totalItemsCount})`,
                },
                {
                  key: "UNCOUNTED",
                  label: `لم يُعدّ (${activeSession.totalItemsCount - activeSession.countedItemsCount})`,
                },
                {
                  key: "COUNTED",
                  label: `تم عدّه (${activeSession.countedItemsCount})`,
                },
                {
                  key: "DISCREPANCY",
                  label: `فروقات (${activeSession.discrepancyItemsCount})`,
                },
              ] as { key: ItemFilterMode; label: string }[]
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setItemFilter(f.key)}
                className={`px-2.5 py-1 rounded-md font-bold transition ${
                  itemFilter === f.key
                    ? "bg-amber-600 text-white"
                    : "text-slate-400 hover:text-white hover:bg-slate-800"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* جدول أصناف الجرد */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">الصنف الدوائي</th>
                  <th className="px-3 py-2.5 text-center">الرصيد الدفتري</th>
                  <th className="px-3 py-2.5 text-center">العدّ الفعلي</th>
                  <th className="px-3 py-2.5 text-center">الفارق</th>
                  <th className="px-3 py-2.5 text-center">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-slate-500"
                    >
                      {activeSession.items.length === 0
                        ? "الجلسة فارغة — امسح باركود أي دواء على الرف أو أضفه يدوياً للبدء بالعدّ."
                        : "لا توجد أصناف مطابقة للفلتر أو البحث الحالي."}
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => (
                    <StocktakeItemRow
                      key={item.id}
                      item={item}
                      isEditable={isEditable}
                      canViewCost={canViewCost}
                      isHighlighted={highlightedProductId === item.productId}
                      onSaveCount={async (productId, packs, looseStrips) => {
                        await updateStocktakeItemCount({
                          sessionId: activeSession.id,
                          productId,
                          countedPacks: packs,
                          countedLooseStrips: looseStrips,
                        });
                      }}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // الشاشة الرئيسية: قائمة جلسات الجرد + إنشاء جلسة جديدة
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* شريط العنوان وزر فتح جلسة جرد جديدة */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-amber-400" />
            جلسات الجرد الفعلي المنظّم (Cycle Stocktake)
          </h3>
          <p className="text-slate-400 mt-0.5">
            افتح جلسة جرد حسب التصنيف أو النواقص أو الرف بالباركود، وتابع التقدم
            ثم اعتمد الفروقات دفعة واحدة.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreatePanel((v) => !v)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold shadow transition"
        >
          {showCreatePanel ? (
            <>
              <X className="w-4 h-4" />
              إغلاق النموذج
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              فتح جلسة جرد جديدة
            </>
          )}
        </button>
      </div>

      {/* نموذج فتح جلسة جرد جديدة */}
      {showCreatePanel && (
        <form
          onSubmit={handleCreateSession}
          className="bg-slate-900 border border-amber-700/50 rounded-xl p-4 space-y-3"
        >
          <div className="font-bold text-amber-300 text-sm">
            إعدادات جلسة الجرد الجديدة
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">اسم الجلسة</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="مثال: جرد المضادات الحيوية - نوفمبر"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">نطاق الجرد</label>
              <select
                value={newScope}
                onChange={(e) =>
                  setNewScope(e.target.value as StocktakeScopeType)
                }
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:border-amber-500 focus:outline-none"
              >
                {(
                  Object.keys(STOCKTAKE_SCOPE_LABELS) as StocktakeScopeType[]
                ).map((scopeKey) => (
                  <option key={scopeKey} value={scopeKey}>
                    {STOCKTAKE_SCOPE_LABELS[scopeKey]}
                  </option>
                ))}
              </select>
            </div>

            {newScope === "CATEGORY" ? (
              <div>
                <label className="block text-slate-400 mb-1">
                  اختر التصنيف الدوائي
                </label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:border-amber-500 focus:outline-none"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-slate-400 mb-1">
                  ملاحظات (اختياري)
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="مثال: جرد رفوف القسم الأمامي..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newRecordLoss}
                onChange={(e) => setNewRecordLoss(e.target.checked)}
                className="rounded border-slate-600 bg-slate-950 text-amber-500"
              />
              <span>
                تفعيل تقييد العجز الجردي في قائمة الدخل عند اعتماد الجلسة
              </span>
            </label>

            <button
              type="submit"
              disabled={isCreating}
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold transition"
            >
              {isCreating ? "جاري الإنشاء..." : "بدء جلسة الجرد"}
            </button>
          </div>
        </form>
      )}

      {/* قائمة جلسات الجرد السابقة والحالية */}
      {stocktakeSessions.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-10 text-center space-y-2">
          <ClipboardList className="w-10 h-10 text-slate-600 mx-auto" />
          <div className="text-slate-300 font-bold text-sm">
            لا توجد جلسات جرد مسجّلة حتى الآن
          </div>
          <p className="text-slate-500">
            اضغط على «فتح جلسة جرد جديدة» لبدء أول جرد منظم لمخزون الصيدلية.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {stocktakeSessions.map((session) => {
            const pct =
              session.totalItemsCount > 0
                ? Math.round(
                    (session.countedItemsCount / session.totalItemsCount) * 100,
                  )
                : 0;
            return (
              <div
                key={session.id}
                className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl p-4 flex flex-col justify-between gap-3 transition"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-white text-sm">
                        {session.title}
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="font-mono">{session.id}</span>
                        <span>•</span>
                        <span>
                          {STOCKTAKE_SCOPE_LABELS[session.scopeType]}
                          {session.scopeCategory
                            ? ` (${session.scopeCategory})`
                            : ""}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap ${
                        session.status === "IN_PROGRESS"
                          ? "bg-amber-950 text-amber-300 border border-amber-700/60"
                          : session.status === "COMPLETED"
                            ? "bg-emerald-950 text-emerald-300 border border-emerald-700/60"
                            : "bg-slate-800 text-slate-400 border border-slate-700"
                      }`}
                    >
                      {STOCKTAKE_STATUS_LABELS[session.status]}
                    </span>
                  </div>

                  {/* شريط التقدم */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span>
                        تم عدّ {session.countedItemsCount} من{" "}
                        {session.totalItemsCount} صنف ({pct}%)
                      </span>
                      <span
                        className={
                          session.discrepancyItemsCount > 0
                            ? "text-amber-400 font-bold"
                            : "text-emerald-400"
                        }
                      >
                        فروقات: {session.discrepancyItemsCount}
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          session.status === "COMPLETED"
                            ? "bg-emerald-500"
                            : "bg-amber-500"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* ملخص مالي ومعلومات التدقيق */}
                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 flex-wrap gap-2">
                    <span>
                      التاريخ:{" "}
                      {new Date(session.createdAt).toLocaleDateString("ar-EG")}
                    </span>
                    {canViewCost && session.countedItemsCount > 0 && (
                      <span className="font-mono">
                        العجز:{" "}
                        <strong className="text-rose-400">
                          -{format(session.totalShortageValue)}
                        </strong>{" "}
                        | الزيادة:{" "}
                        <strong className="text-emerald-400">
                          +{format(session.totalSurplusValue)}
                        </strong>
                      </span>
                    )}
                  </div>
                </div>

                {/* أزرار التحكم */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setSelectedSessionId(session.id)}
                    className={`flex-1 py-1.5 px-3 rounded-lg font-bold transition ${
                      session.status === "IN_PROGRESS"
                        ? "bg-amber-600 hover:bg-amber-500 text-white"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                    }`}
                  >
                    {session.status === "IN_PROGRESS"
                      ? "متابعة العدّ والجرد"
                      : "استعراض تفاصيل الجلسة"}
                  </button>

                  {session.status !== "COMPLETED" && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(session)}
                      title="حذف الجلسة"
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 transition"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}

                  {session.status === "COMPLETED" && (
                    <span
                      title="جلسة معتمدة ومؤرشفة"
                      className="p-1.5 text-emerald-500"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                  )}

                  {session.status === "CANCELLED" && (
                    <span title="جلسة ملغاة" className="p-1.5 text-slate-500">
                      <XCircle className="w-4 h-4" />
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
