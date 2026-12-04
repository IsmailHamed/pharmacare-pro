import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Database,
  Loader2,
  Package,
  Plus,
  SearchX,
  ShoppingCart,
  Sparkles,
  Store,
  X,
} from "lucide-react";
import { usePosStore } from "../../../application/store/usePosStore";
import { ClinicalDecisionUseCase } from "../../../application/use-cases/ClinicalDecisionUseCase";
import {
  MarketCatalogItemEntity,
  ProductEntity,
} from "../../../domain/entities";
import { useCurrency } from "../../hooks/useCurrency";
import { parseLasaDisplay } from "../../../domain/utils/lasaFormatter";
import {
  formatCatalogItemDisplay,
  formatProductDisplay,
} from "../../../domain/utils/catalogDisplayFormatter";
import { ColdChainBadge } from "../common/ColdChainBadge";
import { MarketCatalogService } from "../../../infrastructure/db/MarketCatalogService";

interface Props {
  product?: ProductEntity | null;
  onClose?: () => void;
}

export const AlternativesModal: React.FC<Props> = ({
  product: propProduct,
  onClose: propOnClose,
}) => {
  const { format } = useCurrency();
  const {
    selectedProductForAlternatives,
    setSelectedProductForAlternatives,
    products,
    requestAddToCart,
    createPurchaseOrdersBatch,
    setNotification,
    settings,
  } = usePosStore();

  const targetProduct =
    propProduct !== undefined ? propProduct : selectedProductForAlternatives;

  const handleClose = () => {
    if (propOnClose) {
      propOnClose();
    } else {
      setSelectedProductForAlternatives(null);
    }
  };

  const [marketAlternatives, setMarketAlternatives] = useState<
    MarketCatalogItemEntity[]
  >([]);
  const [isLoadingMarket, setIsLoadingMarket] = useState(false);
  const [orderingCatalogIds, setOrderingCatalogIds] = useState<
    Record<number, boolean>
  >({});
  const [orderedCatalogIds, setOrderedCatalogIds] = useState<
    Record<number, boolean>
  >({});

  // إغلاق سريع بزر Escape
  useEffect(() => {
    if (!targetProduct) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [targetProduct]);

  // استخراج بدائل المخزون المحلي ومطابقة العيار والشكل الصيدلاني
  const { inStockAlternatives, outOfStockAlternatives } = useMemo(() => {
    if (!targetProduct) {
      return { inStockAlternatives: [], outOfStockAlternatives: [] };
    }
    const allLocal = ClinicalDecisionUseCase.findAlternatives(
      targetProduct,
      products,
    );

    const available: ProductEntity[] = [];
    const depleted: ProductEntity[] = [];

    for (const item of allLocal) {
      const hasStock = item.stockPacks > 0 || item.stockLooseStrips > 0;
      if (hasStock) {
        available.push(item);
      } else {
        depleted.push(item);
      }
    }

    return {
      inStockAlternatives: available,
      outOfStockAlternatives: depleted,
    };
  }, [targetProduct, products]);

  // جلب بدائل السوق السوري المرجعي (syria_catalog.db) بنفس المادة الفعالة
  useEffect(() => {
    let cancelled = false;
    if (!targetProduct) {
      setMarketAlternatives([]);
      return;
    }

    setOrderedCatalogIds({});
    setOrderingCatalogIds({});

    if (!MarketCatalogService.isAvailable()) {
      setMarketAlternatives([]);
      return;
    }

    setIsLoadingMarket(true);
    void ClinicalDecisionUseCase.findMarketAlternatives(targetProduct, 18)
      .then((items) => {
        if (cancelled) return;
        // استبعاد الأصناف الموجودة مسبقاً في المخزون المحلي لتجنب التكرار البصري
        const localSourceIds = new Set(
          products
            .map((p) => p.catalogSourceId)
            .filter((id): id is number => typeof id === "number"),
        );
        const localBarcodes = new Set(
          products.map((p) => p.barcode.trim().toLowerCase()),
        );

        const filtered = items.filter((m) => {
          if (localSourceIds.has(m.sourceId)) return false;
          if (
            m.primaryBarcode &&
            localBarcodes.has(m.primaryBarcode.trim().toLowerCase())
          ) {
            return false;
          }
          return true;
        });

        setMarketAlternatives(filtered);
      })
      .catch(() => {
        if (!cancelled) setMarketAlternatives([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMarket(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetProduct, products]);

  if (!targetProduct) return null;

  const targetLasa = parseLasaDisplay(
    targetProduct.name,
    targetProduct.category,
  );
  const targetHasStock =
    targetProduct.stockPacks > 0 || targetProduct.stockLooseStrips > 0;
  const targetDisplay = formatProductDisplay(targetProduct);
  const showSecondary = settings.showSecondaryNameInPos ?? true;
  const currencySymbol = settings.currencySymbol;

  const handleDispenseAlternative = (
    altProduct: ProductEntity,
    unit: "pack" | "strip",
  ) => {
    requestAddToCart(altProduct, unit);
    handleClose();
  };

  const handleAddMarketItemToDraftOrder = async (
    item: MarketCatalogItemEntity,
  ) => {
    if (orderingCatalogIds[item.sourceId] || orderedCatalogIds[item.sourceId]) {
      return;
    }

    setOrderingCatalogIds((prev) => ({ ...prev, [item.sourceId]: true }));
    try {
      const draftProduct = MarketCatalogService.toNewProductEntity(item);
      const created = await createPurchaseOrdersBatch([
        {
          supplierName: "طلبية بديل من الكتالوج",
          notes: `بديل علمي للصنف (${targetProduct.name}) — المادة الفعالة: ${targetProduct.scientificName}`,
          items: [{ product: draftProduct, orderedPacks: 1 }],
        },
      ]);

      if (created.length > 0) {
        setOrderedCatalogIds((prev) => ({ ...prev, [item.sourceId]: true }));
        setNotification({
          type: "success",
          message: `تمت إضافة البديل (${draftProduct.name}) إلى مسودة أمر الشراء (${created[0].id}).`,
        });
      }
    } finally {
      setOrderingCatalogIds((prev) => ({ ...prev, [item.sourceId]: false }));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* الترويسة: بيانات الدواء الأصلي والمادة الفعالة */}
        <div className="px-5 py-4 bg-slate-950/90 border-b border-slate-800 flex items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-300 text-xs font-extrabold">
                <ArrowLeftRight className="w-3.5 h-3.5" />
                البدائل العلمية المطابقة (F4)
              </span>

              {!targetHasStock ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[11px] font-bold">
                  <AlertTriangle className="w-3 h-3" />
                  نفد من المخزون (الرصيد: 0)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold">
                  الرصيد الحالي: {targetProduct.stockPacks} علبة
                  {targetProduct.stockLooseStrips > 0
                    ? ` و ${targetProduct.stockLooseStrips} شريط`
                    : ""}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-white truncate">
                {targetLasa.baseName}
              </h2>
              {targetLasa.strengths.map((st) => (
                <span
                  key={st.text}
                  className={`px-2 py-0.5 rounded border text-xs font-mono font-extrabold ${st.badgeClass}`}
                >
                  {st.text}
                </span>
              ))}
              {targetLasa.dosageForm && (
                <span
                  className={`px-2 py-0.5 rounded border text-[11px] ${targetLasa.dosageForm.badgeClass}`}
                >
                  {targetLasa.dosageForm.label}
                </span>
              )}
              {targetDisplay.isColdChain && <ColdChainBadge size="sm" />}
            </div>

            {showSecondary && targetDisplay.secondaryTitle && (
              <div className="text-xs text-sky-300/90 font-semibold truncate">
                {targetDisplay.secondaryTitle}
              </div>
            )}

            <div className="text-xs text-slate-400 font-mono truncate">
              المادة الفعالة:{" "}
              <span className="text-amber-300 font-bold">
                {targetProduct.scientificName || "غير محددة"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            title="إغلاق (Esc)"
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* المحتوى القابل للتمرير */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* القسم الأول: بدائل المخزون المحلي الجاهزة للصرف الفوري */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5">
                <Store className="w-4 h-4 text-emerald-400" />
                بدائل متوفرة في مخزون الصيدلية ({inStockAlternatives.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                مرتبة حسب توفر الرصيد وتطابق الشكل الصيدلاني
              </span>
            </div>

            {inStockAlternatives.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-center space-y-1">
                <div className="text-xs font-bold text-slate-300">
                  لا توجد بدائل متوفرة برصيد في المخزون المحلي حالياً بنفس
                  المادة الفعالة.
                </div>
                <div className="text-[11px] text-slate-500">
                  يمكنك الاطلاع على البدائل المتداولة في كتالوج السوق السوري
                  أدناه لإدراجها في طلبية.
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {inStockAlternatives.map((alt) => {
                  const lasa = parseLasaDisplay(alt.name, alt.category);
                  const altDisplay = formatProductDisplay(alt);
                  const canSellStrip =
                    alt.stripsPerPack > 1 &&
                    (alt.stockPacks > 0 || alt.stockLooseStrips > 0);
                  const stripPrice = Number(
                    (alt.packPrice / Math.max(1, alt.stripsPerPack)).toFixed(2),
                  );
                  const isSameForm =
                    Boolean(targetLasa.dosageForm?.key) &&
                    targetLasa.dosageForm?.key === lasa.dosageForm?.key;

                  return (
                    <div
                      key={alt.id}
                      className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 hover:border-emerald-500/50 transition flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white leading-snug">
                              {lasa.baseName}
                            </div>
                            {showSecondary && altDisplay.secondaryTitle && (
                              <div className="text-[11px] text-sky-300/85 font-medium truncate mt-0.5">
                                {altDisplay.secondaryTitle}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {altDisplay.isColdChain && (
                              <ColdChainBadge size="xs" compact />
                            )}
                            {isSameForm && (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                                نفس الشكل
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {lasa.strengths.map((st) => (
                            <span
                              key={st.text}
                              className={`px-1.5 py-0.5 rounded border text-[11px] font-mono font-extrabold ${st.badgeClass}`}
                            >
                              {st.text}
                            </span>
                          ))}
                          {lasa.dosageForm && (
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${lasa.dosageForm.badgeClass}`}
                            >
                              {lasa.dosageForm.label}
                            </span>
                          )}
                          {lasa.modifiers.map((mod) => (
                            <span
                              key={mod}
                              className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200 text-[10px] font-bold"
                            >
                              {mod}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-1 text-slate-400">
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold">
                            <Package className="w-3.5 h-3.5" />
                            المتاح: {alt.stockPacks} علبة
                            {alt.stockLooseStrips > 0
                              ? ` + ${alt.stockLooseStrips} شريط`
                              : ""}
                          </span>
                          <span className="font-mono font-extrabold text-slate-200">
                            {format(alt.packPrice)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1 border-t border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => handleDispenseAlternative(alt, "pack")}
                          className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          صرف علبة
                        </button>

                        {canSellStrip && (
                          <button
                            type="button"
                            onClick={() =>
                              handleDispenseAlternative(alt, "strip")
                            }
                            className="py-1.5 px-2.5 rounded-lg bg-sky-600/20 hover:bg-sky-600 border border-sky-500/50 text-sky-300 hover:text-white font-bold text-[11px] transition"
                          >
                            شريط ({format(stripPrice)})
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* بدائل مسجلة في المخزون لكن رصيدها صفر */}
            {outOfStockAlternatives.length > 0 && (
              <div className="pt-1">
                <div className="text-[11px] font-bold text-slate-400 mb-2">
                  بدائل مسجلة في الصيدلية لكن رصيدها نافد حالياً (
                  {outOfStockAlternatives.length}):
                </div>
                <div className="flex flex-wrap gap-2">
                  {outOfStockAlternatives.map((depleted) => {
                    const depDisplay = formatProductDisplay(depleted);
                    return (
                      <span
                        key={depleted.id}
                        className="px-2.5 py-1 rounded-lg bg-slate-950/60 border border-slate-800 text-slate-400 text-[11px] inline-flex items-center gap-1.5"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500/70" />
                        <span>{depleted.name}</span>
                        {showSecondary && depDisplay.secondaryTitle && (
                          <span className="text-sky-300/75">
                            ({depDisplay.secondaryTitle})
                          </span>
                        )}
                        {depDisplay.isColdChain && (
                          <ColdChainBadge size="xs" compact />
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* القسم الثاني: بدائل السوق السوري المرجعي (syria_catalog.db) */}
          <section className="space-y-3 pt-4 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-amber-400" />
                بدائل في كتالوج السوق السوري (غير مضافة للمخزون)
              </h3>
              {MarketCatalogService.isAvailable() && (
                <span className="text-[11px] text-slate-500">
                  syria_catalog.db
                </span>
              )}
            </div>

            {!MarketCatalogService.isAvailable() ? (
              <div className="p-3 rounded-xl bg-slate-950/50 border border-slate-800/80 text-[11px] text-slate-500">
                دليل السوق المرجعي متاح في تطبيق سطح المكتب (Tauri Desktop).
              </div>
            ) : isLoadingMarket ? (
              <div className="p-5 rounded-xl bg-slate-950/50 border border-slate-800 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                جاري البحث عن البدائل التجارية في دليل السوق...
              </div>
            ) : marketAlternatives.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-950/50 border border-slate-800/80 flex items-center gap-2 text-xs text-slate-400">
                <SearchX className="w-4 h-4 text-slate-500 shrink-0" />
                لم يتم العثور على بدائل إضافية في دليل السوق مطابقة تماماً
                للمادة الفعالة.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
                {marketAlternatives.map((item) => {
                  const formatted = formatCatalogItemDisplay(item, "ar");
                  const isOrdering = Boolean(orderingCatalogIds[item.sourceId]);
                  const isOrdered = Boolean(orderedCatalogIds[item.sourceId]);

                  return (
                    <div
                      key={item.sourceId}
                      className="p-3 flex items-center justify-between gap-3 hover:bg-slate-900/70 transition"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs text-slate-100">
                            {formatted.fullFormattedName || item.displayName}
                          </span>
                          {formatted.isColdChain && (
                            <ColdChainBadge size="xs" compact />
                          )}
                          {item.isControlled && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-bold">
                              مراقب
                            </span>
                          )}
                        </div>
                        {showSecondary && formatted.secondaryTitle && (
                          <div className="text-[11px] text-sky-300/85 font-medium truncate">
                            {formatted.secondaryTitle}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
                          {item.manufacturerName && (
                            <span>المعمل: {item.manufacturerName}</span>
                          )}
                          {item.refSalePrice > 0 && (
                            <span className="font-mono text-slate-300">
                              • السعر المرجعي: {format(item.refSalePrice)}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isOrdering || isOrdered}
                        onClick={() =>
                          void handleAddMarketItemToDraftOrder(item)
                        }
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 transition ${
                          isOrdered
                            ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 cursor-default"
                            : "bg-amber-600/20 hover:bg-amber-600 border border-amber-500/50 text-amber-200 hover:text-white"
                        }`}
                      >
                        {isOrdering ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isOrdered ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            أُضيف للطلبية
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            أضف لطلبية
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* التذييل */}
        <div className="px-5 py-3 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            تُطابق البدائل على أساس التطابق الكامل للمواد الفعالة
          </span>
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold transition"
          >
            إغلاق (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
