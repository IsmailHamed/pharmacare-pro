import React, { useMemo, useState } from "react";
import {
  ProductEntity,
  PurchaseOrderEntity,
  SupplierEntity,
} from "../../../../domain/entities";
import {
  buildProductSearchIndex,
  searchProductsFuzzy,
} from "../../../../domain/utils/fuzzySearch";
import { buildWhatsAppUrl } from "../../../../domain/utils/whatsappHelper";
import { usePosStore } from "../../../../application/store/usePosStore";
import { useCurrency } from "../../../hooks/useCurrency";
import { ProductSearchInput } from "../../common/ProductSearchInput";
import {
  OPEN_ORDER_STATUS_META,
  buildGroupedOrdersDraft,
  buildOpenOrdersByProductMap,
  getSuggestedQty,
  hasOpenOrderForSupplier,
} from "../shortages/shortages.config";
import {
  buildOrderWhatsAppMessage,
  resolveOrderSupplierPhone,
} from "./purchaseOrders.config";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  Minus,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface WizardItem {
  product: ProductEntity;
  qty: number;
  supplierId: string;
}

interface Props {
  products: ProductEntity[];
  activeSuppliers: SupplierEntity[];
  canViewCost: boolean;
  initialMode?: "blank" | "shortages";
  onClose: () => void;
  onOrdersCreated: (createdOrders: PurchaseOrderEntity[]) => void;
}

export const PurchaseOrderWizard: React.FC<Props> = ({
  products,
  activeSuppliers,
  canViewCost,
  initialMode = "blank",
  onClose,
  onOrdersCreated,
}) => {
  const {
    suppliers,
    purchaseOrders,
    purchaseInvoices,
    settings,
    createPurchaseOrdersBatch,
    markPurchaseOrderSent,
    setNotification,
  } = usePosStore();
  const { format } = useCurrency();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [singleSupplierId, setSingleSupplierId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [shortageFilter, setShortageFilter] = useState<"ALL" | "ZERO">("ALL");
  const [hideOpenOrdered, setHideOpenOrdered] = useState<boolean>(true);
  const [bulkSupplierId, setBulkSupplierId] = useState<string>("");
  const [notesBySupplier, setNotesBySupplier] = useState<
    Record<string, string>
  >({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdOrders, setCreatedOrders] = useState<PurchaseOrderEntity[]>([]);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const openOrdersByProduct = useMemo(
    () => buildOpenOrdersByProductMap(purchaseOrders),
    [purchaseOrders],
  );

  const suppliersById = useMemo(() => {
    const map = new Map<string, SupplierEntity>();
    suppliers.forEach((s) => map.set(s.id, s));
    return map;
  }, [suppliers]);

  // خريطة آخر مستودع نشط تم الشراء منه لكل صنف من سجل فواتير الشراء
  const lastSupplierByProductId = useMemo(() => {
    const map = new Map<string, string>();
    const activeByName = new Map<string, string>();
    activeSuppliers.forEach((s) =>
      activeByName.set(s.name.trim().toLowerCase(), s.id),
    );

    const sortedInvoices = [...purchaseInvoices].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );

    for (const inv of sortedInvoices) {
      const matchedSupId = activeByName.get(
        inv.supplierName.trim().toLowerCase(),
      );
      if (!matchedSupId) continue;

      for (const item of inv.items) {
        if (!map.has(item.productId)) {
          map.set(item.productId, matchedSupId);
        }
      }
    }
    return map;
  }, [purchaseInvoices, activeSuppliers]);

  const shortageProducts = useMemo(
    () =>
      products
        .filter((p) => p.stockPacks <= p.minLimit)
        .sort((a, b) => a.stockPacks - b.stockPacks),
    [products],
  );

  // تهيئة أولية: إذا فُتح المعالج من شريط النواقص نعبّئ النواقص غير المطلوبة تلقائياً
  const [selectedItems, setSelectedItems] = useState<WizardItem[]>(() => {
    if (initialMode !== "shortages") return [];
    return shortageProducts
      .filter((p) => !openOrdersByProduct.has(p.id))
      .map((p) => ({
        product: p,
        qty: getSuggestedQty(p),
        supplierId: lastSupplierByProductId.get(p.id) || "",
      }));
  });

  const selectedIdsSet = useMemo(
    () => new Set(selectedItems.map((i) => i.product.id)),
    [selectedItems],
  );

  const productSearchIndex = useMemo(
    () => buildProductSearchIndex(products),
    [products],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return searchProductsFuzzy(productSearchIndex, q, 12);
  }, [productSearchIndex, searchQuery]);

  const visibleShortages = useMemo(() => {
    return shortageProducts.filter((p) => {
      if (shortageFilter === "ZERO" && p.stockPacks !== 0) return false;
      if (hideOpenOrdered && openOrdersByProduct.has(p.id)) return false;
      return true;
    });
  }, [shortageProducts, shortageFilter, hideOpenOrdered, openOrdersByProduct]);

  const handleAddProduct = (product: ProductEntity) => {
    setSelectedItems((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, qty: i.qty + 1 } : i,
        );
      }
      return [
        {
          product,
          qty:
            product.stockPacks <= product.minLimit
              ? getSuggestedQty(product)
              : 1,
          supplierId:
            singleSupplierId || lastSupplierByProductId.get(product.id) || "",
        },
        ...prev,
      ];
    });
    setSearchQuery("");
  };

  const handleAddAllVisibleShortages = () => {
    const toAdd = visibleShortages.filter((p) => !selectedIdsSet.has(p.id));
    if (toAdd.length === 0) return;

    setSelectedItems((prev) => [
      ...prev,
      ...toAdd.map((p) => ({
        product: p,
        qty: getSuggestedQty(p),
        supplierId: singleSupplierId || lastSupplierByProductId.get(p.id) || "",
      })),
    ]);
  };

  const handleUpdateQty = (productId: string, nextQty: number) => {
    setSelectedItems((prev) =>
      prev.map((i) =>
        i.product.id === productId
          ? { ...i, qty: Math.max(1, Math.min(999, nextQty)) }
          : i,
      ),
    );
  };

  const handleRemoveItem = (productId: string) => {
    setSelectedItems((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const handleAssignSupplier = (productId: string, supplierId: string) => {
    setSelectedItems((prev) =>
      prev.map((i) => (i.product.id === productId ? { ...i, supplierId } : i)),
    );
  };

  const handleSelectSingleSupplier = (supId: string) => {
    setSingleSupplierId(supId);
    if (supId) {
      setSelectedItems((prev) =>
        prev.map((i) => ({ ...i, supplierId: supId })),
      );
    }
  };

  const handleAutoAssignLastSuppliers = () => {
    let updatedCount = 0;
    setSelectedItems((prev) =>
      prev.map((item) => {
        if (item.supplierId) return item;
        const lastSupId = lastSupplierByProductId.get(item.product.id);
        if (lastSupId) {
          updatedCount++;
          return { ...item, supplierId: lastSupId };
        }
        return item;
      }),
    );
    setNotification({
      type: updatedCount > 0 ? "success" : "info",
      message:
        updatedCount > 0
          ? `تم توجيه (${updatedCount}) صنف تلقائياً لآخر مستودع تم الشراء منه.`
          : "لا توجد أصناف غير موزّعة لها سجل شراء سابق لدى مستودع نشط.",
    });
  };

  const handleBulkAssignUnassigned = () => {
    if (!bulkSupplierId) return;
    setSelectedItems((prev) =>
      prev.map((item) =>
        item.supplierId ? item : { ...item, supplierId: bulkSupplierId },
      ),
    );
  };

  const groupedDrafts = useMemo(() => {
    const entries = selectedItems
      .filter((i) => i.qty > 0)
      .map((i) => ({
        product: i.product,
        qty: i.qty,
        supplier: i.supplierId ? suppliersById.get(i.supplierId) || null : null,
      }));
    return buildGroupedOrdersDraft(entries, openOrdersByProduct);
  }, [selectedItems, suppliersById, openOrdersByProduct]);

  const unassignedCount = useMemo(
    () => selectedItems.filter((i) => !i.supplierId).length,
    [selectedItems],
  );

  const handleConfirmCreateOrders = async () => {
    if (groupedDrafts.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const payload = groupedDrafts.map((draft) => ({
        ...draft,
        notes:
          (draft.supplierId && notesBySupplier[draft.supplierId]?.trim()) ||
          draft.notes,
      }));
      const created = await createPurchaseOrdersBatch(payload);
      if (created.length > 0) {
        setCreatedOrders(created);
        onOrdersCreated(created);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendWhatsApp = (order: PurchaseOrderEntity) => {
    const messageText = buildOrderWhatsAppMessage(order, settings);
    const resolvedPhone = resolveOrderSupplierPhone(order, suppliers);
    const directUrl = buildWhatsAppUrl(resolvedPhone, messageText);

    if (directUrl) {
      window.open(directUrl, "_blank", "noopener,noreferrer");
    } else {
      const shareUrl = `https://wa.me/?text=${encodeURIComponent(messageText)}`;
      window.open(shareUrl, "_blank", "noopener,noreferrer");
      void navigator.clipboard.writeText(messageText).catch(() => {});
    }
    void markPurchaseOrderSent(order.id, "WHATSAPP_LINK");
  };

  const handleCopyOrder = async (order: PurchaseOrderEntity) => {
    await navigator.clipboard.writeText(
      buildOrderWhatsAppMessage(order, settings),
    );
    setCopiedOrderId(order.id);
    window.setTimeout(() => {
      setCopiedOrderId((prev) => (prev === order.id ? null : prev));
    }, 2000);
  };

  return (
    <div className="w-full min-h-[calc(100vh-12rem)] bg-slate-950/90 border border-indigo-800/70 rounded-2xl p-6 flex flex-col gap-5 shadow-2xl">
      {/* الترويسة وشريط الخطوات */}
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-indigo-400" />
            معالج إنشاء طلبية مستودع (Purchase Order Wizard)
          </h3>
          <p className="text-[11px] text-slate-400 mt-0.5">
            جمّع النواقص أو أي دواء في 3 خطوات واضحة، وزّعها على المستودعات،
            وأرسلها مباشرة عبر واتساب.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {[
            { num: 1 as const, label: "1. الأصناف والكميات" },
            { num: 2 as const, label: "2. توزيع المستودعات" },
            { num: 3 as const, label: "3. المراجعة والإرسال" },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              disabled={
                createdOrders.length > 0 ||
                (s.num > 1 && selectedItems.length === 0)
              }
              onClick={() => setStep(s.num)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition disabled:opacity-40 ${
                step === s.num
                  ? "bg-indigo-600 border-indigo-500 text-white shadow"
                  : step > s.num
                    ? "bg-emerald-950/50 border-emerald-700/70 text-emerald-300"
                    : "bg-slate-900 border-slate-800 text-slate-400"
              }`}
            >
              {s.label}
            </button>
          ))}

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white transition"
            title="إغلاق المعالج"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ==================== الخطوة 1: اختيار الأصناف والكميات ==================== */}
      {step === 1 && (
        <div className="flex-1 flex flex-col gap-4 min-h-0">
          {/* خيار تسريع الطلب لمستودع واحد + البحث لإضافة أي دواء */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="lg:col-span-2 relative">
              <ProductSearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                accent="indigo"
                inputBgClass="bg-slate-900"
                placeholder="ابحث لإضافة أي دواء للطلبية (الاسم، العيار، الباركود، أو المادة الفعالة)..."
              />
              {searchResults.length > 0 && (
                <div className="absolute inset-x-0 top-full mt-1.5 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-30 max-h-64 overflow-y-auto divide-y divide-slate-800">
                  {searchResults.map((p) => {
                    const alreadyAdded = selectedIdsSet.has(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddProduct(p)}
                        className="w-full px-3.5 py-2 text-right hover:bg-slate-800 flex items-center justify-between gap-2 transition"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">
                            {p.name}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {p.scientificName} • الرصيد: {p.stockPacks} علبة
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-1 rounded-lg shrink-0 ${
                            alreadyAdded
                              ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                              : "bg-indigo-600 text-white"
                          }`}
                        >
                          {alreadyAdded ? "+1 زيادة" : "+ إضافة"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-400 shrink-0" />
              <select
                value={singleSupplierId}
                onChange={(e) => handleSelectSingleSupplier(e.target.value)}
                className="w-full bg-transparent text-xs font-bold text-slate-200 outline-none"
              >
                <option value="" className="bg-slate-900">
                  توزيع على عدة مستودعات (الخطوة 2)
                </option>
                {activeSuppliers.map((s) => (
                  <option key={s.id} value={s.id} className="bg-slate-900">
                    طلبية لمستودع واحد: {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 min-h-0">
            {/* العمود الأيمن: قائمة النواقص السريعة */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="font-bold text-white text-xs flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  نواقص الصيدلية ({visibleShortages.length})
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      setShortageFilter((prev) =>
                        prev === "ALL" ? "ZERO" : "ALL",
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                      shortageFilter === "ZERO"
                        ? "bg-rose-600/25 border-rose-500 text-rose-200"
                        : "bg-slate-950 border-slate-700 text-slate-400"
                    }`}
                  >
                    نفد (0) فقط
                  </button>

                  <button
                    type="button"
                    onClick={() => setHideOpenOrdered((prev) => !prev)}
                    className="px-2 py-1 rounded-lg text-[10px] font-bold border bg-slate-950 border-slate-700 text-slate-300 inline-flex items-center gap-1"
                  >
                    {hideOpenOrdered ? (
                      <Eye className="w-3 h-3 text-amber-400" />
                    ) : (
                      <EyeOff className="w-3 h-3 text-slate-400" />
                    )}
                    {hideOpenOrdered ? "مخفي قيد الطلب" : "إخفاء قيد الطلب"}
                  </button>

                  <button
                    type="button"
                    onClick={handleAddAllVisibleShortages}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white transition"
                  >
                    + إضافة الكل
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-[340px] max-h-[55vh] overflow-y-auto divide-y divide-slate-800/80 pr-1">
                {visibleShortages.length === 0 ? (
                  <div className="py-10 text-center text-slate-500 text-xs">
                    لا توجد نواقص مطابقة للفلتر الحالي.
                  </div>
                ) : (
                  visibleShortages.map((p) => {
                    const isAdded = selectedIdsSet.has(p.id);
                    const openList = openOrdersByProduct.get(p.id);
                    return (
                      <div
                        key={p.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-100 truncate">
                            {p.name}
                          </div>
                          <div className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                            <span
                              className={
                                p.stockPacks === 0
                                  ? "text-rose-400 font-bold"
                                  : "text-amber-300"
                              }
                            >
                              الرصيد: {p.stockPacks} / {p.minLimit}
                            </span>
                            {openList && openList.length > 0 && (
                              <span
                                className={`px-1.5 py-0.2 rounded border text-[9.5px] ${OPEN_ORDER_STATUS_META[openList[0].status].cls}`}
                              >
                                مطلوب مسبقاً ({openList[0].orderId})
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isAdded}
                          onClick={() => handleAddProduct(p)}
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold shrink-0 transition ${
                            isAdded
                              ? "bg-emerald-950/60 text-emerald-400 border border-emerald-800/70"
                              : "bg-slate-800 hover:bg-indigo-600 text-slate-200 hover:text-white"
                          }`}
                        >
                          {isAdded ? "مضاف ✓" : "+ إضافة"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* العمود الأيسر: سلة أصناف الطلبية المختارة */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3 min-h-0">
              <div className="flex items-center justify-between">
                <div className="font-bold text-white text-xs">
                  الأصناف المختارة للطلبية ({selectedItems.length})
                </div>
                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItems([])}
                    className="text-[10px] text-rose-400 hover:text-rose-300 font-bold"
                  >
                    تفريغ القائمة
                  </button>
                )}
              </div>

              <div className="flex-1 min-h-[340px] max-h-[55vh] overflow-y-auto divide-y divide-slate-800/80 pr-1">
                {selectedItems.length === 0 ? (
                  <div className="py-10 text-center text-slate-500 text-xs">
                    ابحث عن أي دواء في الأعلى أو أضف من قائمة النواقص للبدء.
                  </div>
                ) : (
                  selectedItems.map(({ product, qty }) => (
                    <div
                      key={product.id}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">
                          {product.name}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          الرصيد الحالي: {product.stockPacks} علبة
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleUpdateQty(product.id, qty - 1)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={qty}
                          onChange={(e) =>
                            handleUpdateQty(
                              product.id,
                              Number(e.target.value) || 1,
                            )
                          }
                          className="w-14 bg-slate-950 border border-slate-700 rounded-lg py-1 text-center font-mono font-bold text-white text-xs outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateQty(product.id, qty + 1)}
                          className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(product.id)}
                          className="p-1 rounded-lg text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="mt-auto flex items-center justify-between pt-3 border-t border-slate-800">
            <span className="text-[11px] text-slate-400">
              إجمالي الأصناف:{" "}
              <b className="text-white font-mono">{selectedItems.length}</b> •
              إجمالي العلب:{" "}
              <b className="text-indigo-300 font-mono">
                {selectedItems.reduce((s, i) => s + i.qty, 0)}
              </b>
            </span>
            <button
              type="button"
              disabled={selectedItems.length === 0}
              onClick={() => setStep(singleSupplierId ? 3 : 2)}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl inline-flex items-center gap-2 transition"
            >
              {singleSupplierId
                ? "التالي: المراجعة والإرسال"
                : "التالي: توزيع المستودعات"}
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== الخطوة 2: توزيع الأصناف على المستودعات ==================== */}
      {step === 2 && (
        <div className="flex-1 flex flex-col gap-4 min-h-0">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleAutoAssignLastSuppliers}
                className="bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/50 text-amber-200 font-bold px-3 py-1.5 rounded-xl text-[11px] inline-flex items-center gap-1.5 transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                توجيه تلقائي حسب آخر مستودع
              </button>

              {unassignedCount > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={bulkSupplierId}
                    onChange={(e) => setBulkSupplierId(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-white outline-none"
                  >
                    <option value="">
                      تعيين غير الموزّعة ({unassignedCount}) إلى...
                    </option>
                    {activeSuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!bulkSupplierId}
                    onClick={handleBulkAssignUnassigned}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition"
                  >
                    تطبيق
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-400">
              جاهز للتوليد:{" "}
              <b className="text-emerald-400 font-mono">
                {groupedDrafts.length} مستودع
              </b>
              {unassignedCount > 0 && (
                <span className="text-amber-400 mr-2">
                  ({unassignedCount} صنف بدون مستودع)
                </span>
              )}
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex-1 min-h-[380px] max-h-[60vh] overflow-y-auto divide-y divide-slate-800">
            {selectedItems.map(({ product, qty, supplierId }) => {
              const productOpenOrders = openOrdersByProduct.get(product.id);
              return (
                <div
                  key={product.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-white truncate">
                      {product.name}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      الكمية: <b className="text-indigo-300">{qty} علبة</b>
                      {canViewCost && (
                        <>
                          {" "}
                          • تقديري:{" "}
                          <b className="text-amber-300 font-mono">
                            {format(qty * product.weightedCostPrice)}
                          </b>
                        </>
                      )}
                    </div>
                  </div>

                  <select
                    value={supplierId}
                    onChange={(e) =>
                      handleAssignSupplier(product.id, e.target.value)
                    }
                    className={`w-64 rounded-xl px-3 py-1.5 text-xs font-bold border outline-none transition ${
                      supplierId
                        ? "bg-indigo-950/50 border-indigo-600 text-white"
                        : "bg-slate-950 border-amber-700/70 text-amber-300"
                    }`}
                  >
                    <option value="" className="bg-slate-900 text-slate-400">
                      — اختر المستودع —
                    </option>
                    {activeSuppliers.map((sup) => {
                      const openHere = hasOpenOrderForSupplier(
                        productOpenOrders,
                        sup,
                      );
                      return (
                        <option
                          key={sup.id}
                          value={sup.id}
                          className="bg-slate-900 text-white"
                        >
                          {sup.name}
                          {openHere ? " (أمر مفتوح)" : ""}
                        </option>
                      );
                    })}
                  </select>
                </div>
              );
            })}
          </div>

          <div className="mt-auto flex items-center justify-between pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-4 py-2 rounded-xl inline-flex items-center gap-1.5 transition"
            >
              <ArrowRight className="w-4 h-4" />
              السابق
            </button>
            <button
              type="button"
              disabled={groupedDrafts.length === 0}
              onClick={() => setStep(3)}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold px-5 py-2.5 rounded-xl inline-flex items-center gap-2 transition"
            >
              التالي: المراجعة والإرسال ({groupedDrafts.length} مستودع)
              <ArrowLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* ==================== الخطوة 3: المراجعة، الاعتماد، والإرسال ==================== */}
      {step === 3 && (
        <div className="flex-1 flex flex-col gap-4 min-h-0">
          {createdOrders.length === 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupedDrafts.map((draft) => {
                  const totalPacks = draft.items.reduce(
                    (s, it) => s + it.orderedPacks,
                    0,
                  );
                  const estTotal = draft.items.reduce(
                    (s, it) =>
                      s + it.orderedPacks * it.product.weightedCostPrice,
                    0,
                  );
                  return (
                    <div
                      key={draft.supplierId || draft.supplierName}
                      className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                        <div className="font-bold text-white flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-indigo-400" />
                          {draft.supplierName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-300">
                          {draft.items.length} صنف • {totalPacks} علبة
                          {canViewCost && (
                            <span className="text-amber-300 mr-2">
                              ({format(estTotal)})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="max-h-60 overflow-y-auto space-y-1.5 text-xs">
                        {draft.items.map(({ product, orderedPacks }) => (
                          <div
                            key={product.id}
                            className="flex items-center justify-between text-slate-300"
                          >
                            <span className="truncate">{product.name}</span>
                            <span className="font-mono font-bold text-indigo-300 shrink-0">
                              × {orderedPacks}
                            </span>
                          </div>
                        ))}
                      </div>

                      <input
                        type="text"
                        value={
                          (draft.supplierId &&
                            notesBySupplier[draft.supplierId]) ||
                          ""
                        }
                        onChange={(e) => {
                          if (!draft.supplierId) return;
                          setNotesBySupplier((prev) => ({
                            ...prev,
                            [draft.supplierId!]: e.target.value,
                          }));
                        }}
                        placeholder="ملاحظة للمستودع (اختياري: عرض بونص، وقت التوصيل...)"
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-indigo-500"
                      />
                    </div>
                  );
                })}
              </div>

              <div className="mt-auto flex items-center justify-between pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setStep(singleSupplierId ? 1 : 2)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-4 py-2 rounded-xl inline-flex items-center gap-1.5 transition"
                >
                  <ArrowRight className="w-4 h-4" />
                  السابق
                </button>
                <button
                  type="button"
                  disabled={groupedDrafts.length === 0 || isSubmitting}
                  onClick={() => void handleConfirmCreateOrders()}
                  className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold px-6 py-2.5 rounded-xl inline-flex items-center gap-2 shadow-lg transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isSubmitting
                    ? "جاري التوليد..."
                    : `اعتماد وتوليد (${groupedDrafts.length}) أمر شراء`}
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col gap-4">
              <div className="bg-emerald-950/40 border border-emerald-700/70 rounded-xl p-4 flex items-center gap-3 text-emerald-200">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold text-sm text-white">
                    تم توليد ({createdOrders.length}) أمر شراء بنجاح!
                  </div>
                  <div className="text-[11px] text-emerald-300/80">
                    يمكنك إرسال كل طلبية الآن مباشرة إلى واتساب المستودع أو نسخ
                    نصها، وستبقى محفوظة في سجل أوامر الشراء.
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {createdOrders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div>
                      <div className="font-bold text-white flex items-center gap-2">
                        <span className="font-mono text-indigo-300">
                          {order.id}
                        </span>
                        <span>• {order.supplierName}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {order.items.length} صنف • {order.totalOrderedPacks}{" "}
                        علبة
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSendWhatsApp(order)}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] inline-flex items-center gap-1.5 transition"
                      >
                        <Send className="w-3.5 h-3.5" />
                        إرسال واتساب
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyOrder(order)}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-3 py-1.5 rounded-lg text-[11px] inline-flex items-center gap-1.5 transition"
                      >
                        {copiedOrderId === order.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            نُسخ
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            نسخ
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-auto flex justify-end pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={onClose}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-5 py-2 rounded-xl transition"
                >
                  إنهاء والعودة لسجل الأوامر
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
