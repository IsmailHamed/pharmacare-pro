import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MarketCatalogItemEntity,
  ProductEntity,
} from "../../../domain/entities";
import {
  buildProductSearchIndex,
  searchProductsFuzzy,
} from "../../../domain/utils/fuzzySearch";
import {
  buildLasaRiskGroupSet,
  parseLasaDisplay,
} from "../../../domain/utils/lasaFormatter";
import { SoundFeedbackService } from "../../../infrastructure/audio/SoundFeedbackService";
import { MarketCatalogService } from "../../../infrastructure/db/MarketCatalogService";
import { usePosStore } from "../../../application/store/usePosStore";
import { useBarcodeScanner } from "../../hooks/useBarcodeScanner";
import { ProductSearchInput, SearchAccent } from "./ProductSearchInput";
import { AlertTriangle, Barcode, CornerDownLeft, Plus } from "lucide-react";

interface Props {
  products: ProductEntity[];
  onSelectProduct: (product: ProductEntity) => void;
  /** تفعيل البحث الموحّد الصامت في دليل السوق (syria_catalog.db) */
  enableMarketCatalog?: boolean;
  /** يُستدعى عند اختيار صنف جديد من دليل السوق لتجهيزه بالمسودة وترقيته عند الاعتماد */
  onSelectCatalogItem?: (item: MarketCatalogItemEntity) => void;
  onNotFound?: (rawQuery: string) => void;
  placeholder?: string;
  accent?: SearchAccent;
  inputBgClass?: string;
  showCost?: boolean;
  enableBarcodeScanner?: boolean;
  enableF2Shortcut?: boolean;
  maxResults?: number;
  actionLabel?: string;
  className?: string;
}

type PickerOption =
  | { kind: "local"; key: string; product: ProductEntity }
  | { kind: "catalog"; key: string; item: MarketCatalogItemEntity };

const normalizeBarcodeQuery = (raw: string): string => {
  const lower = raw.trim().toLowerCase();
  return lower.endsWith("-s") ? lower.slice(0, -2) : lower;
};

/**
 * مكوّن الالتقاط السريع للأدوية (باركود ليزري + بحث ضبابي وصوتي + بحث موحّد مع دليل السوق + شارات LASA)
 */
export const ProductQuickPicker: React.FC<Props> = ({
  products,
  onSelectProduct,
  enableMarketCatalog = false,
  onSelectCatalogItem,
  onNotFound,
  placeholder = "امسح الباركود أو ابحث بالاسم والعيار (مثلاً: pan 500 أو اموكس 1g) أو المادة الفعالة لإضافة بند... (F2)",
  accent = "indigo",
  inputBgClass = "bg-slate-950",
  showCost = false,
  enableBarcodeScanner = true,
  enableF2Shortcut = true,
  maxResults = 25,
  actionLabel = "إضافة",
  className = "",
}) => {
  const setNotification = usePosStore((s) => s.setNotification);
  const canViewCost = usePosStore(
    (s) => s.currentUser?.permissions.canViewCostAndProfit ?? false,
  );

  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [showEmptyList, setShowEmptyList] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [catalogResults, setCatalogResults] = useState<
    MarketCatalogItemEntity[]
  >([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const catalogReqIdRef = useRef(0);

  const hasQuery = query.trim().length > 0;
  const catalogActive = Boolean(enableMarketCatalog && onSelectCatalogItem);

  // فهرسة الأدوية مرة واحدة عند تغيّر القائمة لضمان السرعة مع 10,000+ صنف
  const searchIndex = useMemo(
    () => buildProductSearchIndex(products),
    [products],
  );

  // خريطة باركود سريعة O(1) للالتقاط اللحظي من الماسح الليزري
  const barcodeMap = useMemo(() => {
    const map = new Map<string, ProductEntity>();
    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      const key = p.barcode.trim().toLowerCase();
      if (key) map.set(key, p);
    }
    return map;
  }, [products]);

  const localCatalogSourceIds = useMemo(() => {
    const set = new Set<number>();
    for (let i = 0; i < products.length; i++) {
      const srcId = products[i].catalogSourceId;
      if (typeof srcId === "number") set.add(srcId);
    }
    return set;
  }, [products]);

  const localResults = useMemo(() => {
    if (!hasQuery && !showEmptyList) return [];
    return searchProductsFuzzy(searchIndex, query, maxResults);
  }, [searchIndex, query, hasQuery, showEmptyList, maxResults]);

  // استعلام FTS5 مؤجّل (120ms) في دليل السوق واستبعاد ما هو موجود أصلاً في المخزون المحلي
  useEffect(() => {
    const trimmed = query.trim();
    if (!catalogActive || !isOpen || trimmed.length < 2) {
      catalogReqIdRef.current += 1;
      setCatalogResults([]);
      return;
    }

    const reqId = ++catalogReqIdRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const raw = await MarketCatalogService.search(trimmed, 15);
        if (catalogReqIdRef.current !== reqId) return;
        setCatalogResults(raw);
      } catch (err) {
        if (catalogReqIdRef.current !== reqId) return;
        console.error("MarketCatalog search error:", err);
        setCatalogResults([]);
      }
    }, 120);

    return () => window.clearTimeout(timer);
  }, [catalogActive, isOpen, query]);

  const filteredCatalogResults = useMemo(() => {
    if (!catalogActive || catalogResults.length === 0) return [];
    return catalogResults.filter((item) => {
      if (localCatalogSourceIds.has(item.sourceId)) return false;
      const bc1 = item.primaryBarcode?.trim().toLowerCase();
      const bc2 = item.secondaryBarcode?.trim().toLowerCase();
      if (bc1 && barcodeMap.has(bc1)) return false;
      if (bc2 && barcodeMap.has(bc2)) return false;
      return true;
    });
  }, [catalogActive, catalogResults, localCatalogSourceIds, barcodeMap]);

  // دمج نتائج المخزون المحلي أولاً ثم نتائج دليل السوق في قائمة واحدة سلسة
  const combinedOptions = useMemo<PickerOption[]>(() => {
    const list: PickerOption[] = localResults.map((product) => ({
      kind: "local",
      key: `local:${product.id}`,
      product,
    }));

    for (let i = 0; i < filteredCatalogResults.length; i++) {
      const item = filteredCatalogResults[i];
      list.push({
        kind: "catalog",
        key: `catalog:${item.sourceId}`,
        item,
      });
    }

    return list;
  }, [localResults, filteredCatalogResults]);

  // كشف مجموعات LASA عبر القائمة الموحّدة بالكامل
  const lasaRiskGroups = useMemo(() => {
    const synthetic: ProductEntity[] = combinedOptions.map((opt) =>
      opt.kind === "local"
        ? opt.product
        : MarketCatalogService.toNewProductEntity(opt.item, {
            id: `catalog-${opt.item.sourceId}`,
          }),
    );
    return buildLasaRiskGroupSet(synthetic);
  }, [combinedOptions]);

  const shouldRenderDropdown = isOpen && (hasQuery || showEmptyList);

  const notifyNotFound = useCallback(
    (rawCode: string) => {
      SoundFeedbackService.playWarningBuzzer();
      if (onNotFound) {
        onNotFound(rawCode);
        return;
      }
      setNotification({
        type: "warning",
        message: `لم يتم العثور على صنف دوائي مطابق لـ (${rawCode})`,
      });
    },
    [onNotFound, setNotification],
  );

  const resetPicker = useCallback(() => {
    setQuery("");
    setIsOpen(false);
    setShowEmptyList(false);
    setCatalogResults([]);
    setActiveIndex(0);
  }, []);

  const handlePickProduct = useCallback(
    (product: ProductEntity) => {
      onSelectProduct(product);
      resetPicker();
    },
    [onSelectProduct, resetPicker],
  );

  const handlePickCatalogItem = useCallback(
    (item: MarketCatalogItemEntity) => {
      if (!onSelectCatalogItem) return;
      onSelectCatalogItem(item);
      resetPicker();
    },
    [onSelectCatalogItem, resetPicker],
  );

  // محاولة الالتقاط الصامت بالباركود من دليل السوق عند عدم وجوده محلياً
  const resolveCatalogByBarcode = useCallback(
    async (rawCode: string) => {
      const baseBarcode = normalizeBarcodeQuery(rawCode);
      if (!catalogActive || !MarketCatalogService.isAvailable()) {
        notifyNotFound(rawCode.trim());
        return;
      }

      const matches = await MarketCatalogService.findByBarcode(baseBarcode);
      if (matches.length === 1) {
        handlePickCatalogItem(matches[0]);
        return;
      }

      if (matches.length > 1) {
        // عند تكرار الباركود لأكثر من صنف نفتح القائمة مباشرةً لاختيار الصنف الصحيح
        catalogReqIdRef.current += 1;
        setQuery(baseBarcode);
        setCatalogResults(matches);
        setIsOpen(true);
        setShowEmptyList(false);
        setActiveIndex(0);
        inputRef.current?.focus();
        return;
      }

      notifyNotFound(rawCode.trim());
    },
    [catalogActive, handlePickCatalogItem, notifyNotFound],
  );

  // معالج قارئ الباركود الليزري العالمي للشاشة النشطة
  const handleHardwareScan = useCallback(
    (scannedCode: string): boolean => {
      const baseBarcode = normalizeBarcodeQuery(scannedCode);
      const exactProduct = barcodeMap.get(baseBarcode);
      if (exactProduct) {
        handlePickProduct(exactProduct);
        return true;
      }

      if (catalogActive && MarketCatalogService.isAvailable()) {
        void resolveCatalogByBarcode(scannedCode);
        return true;
      }

      notifyNotFound(scannedCode.trim());
      return false;
    },
    [
      barcodeMap,
      catalogActive,
      handlePickProduct,
      notifyNotFound,
      resolveCatalogByBarcode,
    ],
  );

  useBarcodeScanner(
    enableBarcodeScanner,
    () => {
      setQuery("");
      setIsOpen(false);
      setShowEmptyList(false);
      setCatalogResults([]);
    },
    handleHardwareScan,
  );

  // إعادة ضبط مؤشر الصف المظلّل عند تغيّر النص
  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // إغلاق القائمة عند النقر خارجها
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        setShowEmptyList(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // اختصار F2 (أو / خارج حقول الإدخال) للتركيز السريع على خانة البحث
  useEffect(() => {
    if (!enableF2Shortcut) return;
    const handleGlobalFocus = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (e.key === "F2" || (e.key === "/" && !isEditable)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };

    window.addEventListener("keydown", handleGlobalFocus);
    return () => window.removeEventListener("keydown", handleGlobalFocus);
  }, [enableF2Shortcut]);

  // تمرير النتيجة المظللة تلقائياً عند التنقل بالأسهم
  useEffect(() => {
    if (!shouldRenderDropdown || combinedOptions.length === 0) return;
    const current = combinedOptions[activeIndex];
    if (current) {
      itemRefs.current[current.key]?.scrollIntoView({ block: "nearest" });
    }
  }, [shouldRenderDropdown, combinedOptions, activeIndex]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        if (!hasQuery) setShowEmptyList(true);
        setActiveIndex(0);
        return;
      }
      if (combinedOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % combinedOptions.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (shouldRenderDropdown && combinedOptions.length > 0) {
        setActiveIndex(
          (prev) =>
            (prev - 1 + combinedOptions.length) % combinedOptions.length,
        );
      }
      return;
    }

    if (e.key === "Escape") {
      if (isOpen || hasQuery) {
        e.preventDefault();
        setIsOpen(false);
        setShowEmptyList(false);
      }
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      const trimmed = query.trim();

      if (!trimmed) {
        const pickedEmpty = shouldRenderDropdown
          ? combinedOptions[activeIndex]
          : undefined;
        if (pickedEmpty) {
          if (pickedEmpty.kind === "local") {
            handlePickProduct(pickedEmpty.product);
          } else {
            handlePickCatalogItem(pickedEmpty.item);
          }
        }
        return;
      }

      // 1. أولوية لمطابقة الباركود المباشرة في المخزون المحلي
      const exactProduct = barcodeMap.get(normalizeBarcodeQuery(trimmed));
      if (exactProduct) {
        handlePickProduct(exactProduct);
        return;
      }

      // 2. اختيار النتيجة المظللة أو الأولى من القائمة الموحّدة (محلي + دليل السوق)
      const picked = combinedOptions[activeIndex] || combinedOptions[0];
      if (picked) {
        if (picked.kind === "local") {
          handlePickProduct(picked.product);
        } else {
          handlePickCatalogItem(picked.item);
        }
        return;
      }

      // 3. إذا أدخل المستخدم باركوداً ولصقه بسرعة قبل انتهاء مهلة الـ debounce
      if (catalogActive && /^\d{8,}$/.test(normalizeBarcodeQuery(trimmed))) {
        void resolveCatalogByBarcode(trimmed);
        return;
      }

      notifyNotFound(trimmed);
    }
  };

  const displayCost = showCost && canViewCost;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <ProductSearchInput
        ref={inputRef}
        value={query}
        onChange={(val) => {
          setQuery(val);
          if (val.trim().length > 0) {
            setIsOpen(true);
            setShowEmptyList(false);
          } else {
            setShowEmptyList(false);
            setIsOpen(false);
            setCatalogResults([]);
          }
        }}
        onFocus={() => {
          if (hasQuery) setIsOpen(true);
        }}
        onKeyDown={handleInputKeyDown}
        resultsCount={hasQuery ? combinedOptions.length : undefined}
        placeholder={placeholder}
        shortcutHint={enableF2Shortcut ? "F2" : undefined}
        accent={accent}
        inputBgClass={inputBgClass}
      />

      {/* شريط إرشادي صغير أسفل خانة البحث */}
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10.5px] text-slate-500 px-1 flex-wrap">
        <span className="inline-flex items-center gap-1.5">
          <Barcode className="w-3.5 h-3.5 text-indigo-400" />
          يدعم قارئ الباركود الليزري المباشر والبحث الضبابي/الصوتي مع تمييز
          العيارات (LASA)
        </span>
        <span className="font-mono hidden sm:inline">
          ↓ لفتح القائمة • ↑/↓ للتنقل • Enter للإدراج الفوري
        </span>
      </div>

      {/* القائمة المنسدلة الموحّدة للنتائج */}
      {shouldRenderDropdown && (
        <div className="absolute left-0 right-0 top-[44px] z-30 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
          {combinedOptions.length === 0 ? (
            <div className="py-8 px-4 text-center text-slate-400 text-xs">
              لا توجد أصناف مطابقة لـ «{query.trim()}» — جرّب الاسم مع العيار
              (مثل: pan 500) أو الباركود أو المادة الفعالة.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/70">
              {combinedOptions.map((opt, idx) => {
                const isActive = idx === activeIndex;

                if (opt.kind === "local") {
                  const p = opt.product;
                  const lasa = parseLasaDisplay(p.name, p.category);
                  const isLasaRisk =
                    lasa.lasaGroupKey.length >= 3 &&
                    lasaRiskGroups.has(lasa.lasaGroupKey);
                  const isLowStock = p.stockPacks <= p.minLimit;

                  return (
                    <button
                      key={opt.key}
                      ref={(el) => {
                        itemRefs.current[opt.key] = el;
                      }}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handlePickProduct(p)}
                      className={`w-full text-right px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
                        isActive
                          ? "bg-indigo-950/65"
                          : isLasaRisk
                            ? "bg-amber-950/10 hover:bg-amber-950/25"
                            : "hover:bg-slate-800/70"
                      } ${isLasaRisk ? "border-r-2 border-r-amber-500/80" : ""}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-white text-xs tracking-tight">
                            {lasa.baseName}
                          </span>

                          {lasa.strengths.map((strength) => (
                            <span
                              key={strength.text}
                              dir="ltr"
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[11px] font-black font-mono ${strength.badgeClass}`}
                            >
                              {strength.text}
                            </span>
                          ))}

                          {lasa.modifiers.map((mod) => (
                            <span
                              key={mod}
                              className="inline-flex items-center px-1.5 py-0.5 rounded border bg-yellow-500/15 text-yellow-200 border-yellow-400/70 text-[10px] font-extrabold"
                            >
                              {mod}
                            </span>
                          ))}

                          {lasa.dosageForm && (
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] ${lasa.dosageForm.badgeClass}`}
                            >
                              {lasa.dosageForm.label}
                            </span>
                          )}

                          {p.isControlled && (
                            <span className="bg-rose-950 text-rose-300 border border-rose-800 text-[9.5px] px-1.5 py-0.5 rounded font-bold">
                              مراقب 🔒
                            </span>
                          )}

                          {isLasaRisk && (
                            <span className="inline-flex items-center gap-0.5 bg-amber-950/90 border border-amber-600/70 text-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded">
                              <AlertTriangle className="w-2.5 h-2.5" /> LASA
                            </span>
                          )}
                        </div>

                        <div className="text-[10.5px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                          <span>{p.scientificName}</span>
                          <span className="font-mono text-slate-500">
                            • {p.barcode}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-left font-mono text-[11px]">
                          <div
                            className={`font-bold ${
                              p.stockPacks === 0
                                ? "text-rose-400"
                                : isLowStock
                                  ? "text-amber-400"
                                  : "text-slate-300"
                            }`}
                          >
                            رصيد: {p.stockPacks} علبة
                          </div>
                          <div className="text-[10px] text-slate-400">
                            بيع:{" "}
                            <b className="text-emerald-400">
                              {p.packPrice.toFixed(2)}
                            </b>
                            {displayCost && (
                              <>
                                {" | "}تكلفة:{" "}
                                <b className="text-amber-400">
                                  {p.weightedCostPrice.toFixed(2)}
                                </b>
                              </>
                            )}
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 border ${
                            isActive
                              ? "bg-indigo-600 border-indigo-400 text-white"
                              : "bg-slate-800 border-slate-700 text-slate-200"
                          }`}
                        >
                          {isActive ? (
                            <>
                              <CornerDownLeft className="w-3 h-3" />{" "}
                              {actionLabel}
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" /> {actionLabel}
                            </>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                }

                // عنصر من دليل السوق (يُرقّى صامتاً إلى جدول products عند اعتماد الفاتورة/الطلبية)
                const item = opt.item;
                const lasa = parseLasaDisplay(item.displayName, item.category);
                const isLasaRisk =
                  lasa.lasaGroupKey.length >= 3 &&
                  lasaRiskGroups.has(lasa.lasaGroupKey);

                return (
                  <button
                    key={opt.key}
                    ref={(el) => {
                      itemRefs.current[opt.key] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handlePickCatalogItem(item)}
                    className={`w-full text-right px-3.5 py-2.5 flex items-center justify-between gap-3 transition ${
                      isActive
                        ? "bg-indigo-950/65"
                        : "bg-slate-950/40 hover:bg-slate-800/70"
                    } ${isLasaRisk ? "border-r-2 border-r-amber-500/80" : ""}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-100 text-xs tracking-tight">
                          {lasa.baseName}
                        </span>

                        {lasa.strengths.map((strength) => (
                          <span
                            key={strength.text}
                            dir="ltr"
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[11px] font-black font-mono ${strength.badgeClass}`}
                          >
                            {strength.text}
                          </span>
                        ))}

                        {lasa.dosageForm && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-md border text-[10px] ${lasa.dosageForm.badgeClass}`}
                          >
                            {lasa.dosageForm.label}
                          </span>
                        )}

                        <span className="bg-sky-950/80 text-sky-300 border border-sky-800/80 text-[9.5px] px-1.5 py-0.5 rounded font-bold">
                          جديد
                        </span>

                        {item.isControlled && (
                          <span className="bg-rose-950 text-rose-300 border border-rose-800 text-[9.5px] px-1.5 py-0.5 rounded font-bold">
                            مراقب 🔒
                          </span>
                        )}

                        {isLasaRisk && (
                          <span className="inline-flex items-center gap-0.5 bg-amber-950/90 border border-amber-600/70 text-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded">
                            <AlertTriangle className="w-2.5 h-2.5" /> LASA
                          </span>
                        )}
                      </div>

                      <div className="text-[10.5px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        {item.scientificName && (
                          <span>{item.scientificName}</span>
                        )}
                        {item.manufacturerName && (
                          <span className="text-slate-500">
                            • {item.manufacturerName}
                          </span>
                        )}
                        {item.primaryBarcode && (
                          <span className="font-mono text-slate-500">
                            • {item.primaryBarcode}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-left font-mono text-[11px]">
                        <div className="text-[10px] text-sky-400 font-bold">
                          يُنشأ عند الاعتماد
                        </div>
                        <div className="text-[10px] text-slate-400">
                          مرجعي:{" "}
                          <b className="text-emerald-400">
                            {item.refSalePrice.toFixed(2)}
                          </b>
                          {displayCost && item.refCostPrice > 0 && (
                            <>
                              {" | "}نت:{" "}
                              <b className="text-amber-400">
                                {item.refCostPrice.toFixed(2)}
                              </b>
                            </>
                          )}
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 border ${
                          isActive
                            ? "bg-indigo-600 border-indigo-400 text-white"
                            : "bg-slate-800 border-slate-700 text-slate-200"
                        }`}
                      >
                        {isActive ? (
                          <>
                            <CornerDownLeft className="w-3 h-3" /> {actionLabel}
                          </>
                        ) : (
                          <>
                            <Plus className="w-3 h-3" /> {actionLabel}
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
