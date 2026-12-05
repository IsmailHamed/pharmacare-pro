import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BarcodeLabelPresetId,
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  ProductEntity,
  UnifiedBarcodeTemplateSettings,
} from "../../domain/entities";
import { usePosStore } from "../../application/store/usePosStore";
import { useCurrency } from "../hooks/useCurrency";
import {
  DEFAULT_PRINT_PREFERENCES,
  ThermalLabelConfig,
  ThermalLabelPresetId,
  buildThermalLabelHtml,
  generateBarcodePattern,
  printHtmlDocument,
  savePrintPreferences,
} from "../../domain/utils/printTemplates";
import { printBarcodeLabelsSilent } from "../../infrastructure/tauri/barcodeLabelPrinter";
import {
  AlertTriangle,
  Barcode,
  Printer,
  RotateCcw,
  Save,
  SlidersHorizontal,
  X,
  Zap,
  ZoomIn,
} from "lucide-react";

interface Props {
  product: ProductEntity | null;
  onClose: () => void;
}

const MM_TO_PX = 3.7795275591;

const BARCODE_PRESETS: {
  id: Exclude<BarcodeLabelPresetId, "custom">;
  widthMm: number;
  heightMm: number;
  marginMm: number;
}[] = [
  { id: "38x25", widthMm: 38, heightMm: 25, marginMm: 1.4 },
  { id: "40x25", widthMm: 40, heightMm: 25, marginMm: 1.4 },
  { id: "50x25", widthMm: 50, heightMm: 25, marginMm: 1.5 },
  { id: "50x30", widthMm: 50, heightMm: 30, marginMm: 1.6 },
  { id: "60x40", widthMm: 60, heightMm: 40, marginMm: 2.0 },
];

const formatDimText = (w: number, h: number): string =>
  `\u200E${w} × ${h}\u200E مم`;

const toLegacyBarcodeConfig = (
  cfg: UnifiedBarcodeTemplateSettings,
): ThermalLabelConfig => ({
  ...DEFAULT_PRINT_PREFERENCES.label,
  preset: "custom" as ThermalLabelPresetId,
  widthMm: cfg.widthMm,
  heightMm: cfg.heightMm,
  marginMm: cfg.marginMm,
  fontScale: cfg.fontScale,
  showPharmacyName: cfg.showPharmacyName,
  showPrice: cfg.showPrice,
  showExpiry: cfg.showExpiry,
  showBarcodeNumber: cfg.showBarcodeNumber,
  showDosageLine: cfg.showDosageLine,
});

export const BarcodeLabelModal: React.FC<Props> = ({ product, onClose }) => {
  const { settings, currentUser, updatePharmacySettings, setNotification } =
    usePosStore();
  const { format } = useCurrency();

  const canManageSettings =
    currentUser?.permissions.canManageSettingsAndBackup ?? false;

  const savedBarcodeSettings = useMemo<UnifiedBarcodeTemplateSettings>(
    () =>
      settings.printTemplates?.barcode ??
      DEFAULT_UNIFIED_PRINT_SETTINGS.barcode,
    [settings.printTemplates?.barcode],
  );

  const dedicatedPrinterName = (savedBarcodeSettings.printerName || "").trim();
  const hasDedicatedSilentPrinter = Boolean(dedicatedPrinterName);

  const [unitType, setUnitType] = useState<"pack" | "strip">("pack");
  const [copies, setCopies] = useState<number>(1);
  const [selectedBatchIdx, setSelectedBatchIdx] = useState<number>(0);
  const [dosageText, setDosageText] = useState<string>("");
  const [zoom, setZoom] = useState<number>(1.5);
  const [localConfig, setLocalConfig] =
    useState<UnifiedBarcodeTemplateSettings>(savedBarcodeSettings);
  const [isOverflowing, setIsOverflowing] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  const previewLabelRef = useRef<HTMLDivElement>(null);

  // مزامنة القالب المحفوظ في SQLite وتعبئة الجرعة الافتراضية عند فتح نافذة لصنف جديد
  useEffect(() => {
    if (!product) return;
    setLocalConfig(savedBarcodeSettings);
    setUnitType("pack");
    setCopies(1);
    setSelectedBatchIdx(0);
    setDosageText(product.defaultDosage?.trim() || "");
  }, [product, savedBarcodeSettings]);

  const hasTempChanges = useMemo(
    () => JSON.stringify(localConfig) !== JSON.stringify(savedBarcodeSettings),
    [localConfig, savedBarcodeSettings],
  );

  const barcodeSvg = useMemo(() => {
    if (!product)
      return { totalWidth: 1, rects: [] as { x: number; width: number }[] };
    const pattern = generateBarcodePattern(product.barcode);
    let cursorX = 0;
    const rects: { x: number; width: number }[] = [];
    pattern.forEach((width, idx) => {
      if (idx % 2 === 0) {
        rects.push({ x: cursorX, width });
      }
      cursorX += width;
    });
    return { totalWidth: cursorX || 1, rects };
  }, [product]);

  // فحص تلقائي لتجاوز محتوى الملصق لحدود الرول الفعلي
  useEffect(() => {
    if (!product) return;
    const el = previewLabelRef.current;
    if (!el) return;
    const checkOverflow = () => {
      setIsOverflowing(
        el.scrollHeight > el.clientHeight + 2 ||
          el.scrollWidth > el.clientWidth + 2,
      );
    };
    const rafId = window.requestAnimationFrame(checkOverflow);
    return () => window.cancelAnimationFrame(rafId);
  }, [product, localConfig, unitType, selectedBatchIdx, dosageText, zoom]);

  const pharmacyName = settings.pharmacyName?.trim() || "صيدلية فارماكير برو";

  const selectedBatch = product
    ? (product.batches[selectedBatchIdx] ?? product.batches[0] ?? null)
    : null;

  const displayPrice = product
    ? unitType === "pack"
      ? product.packPrice
      : product.packPrice / Math.max(1, product.stripsPerPack)
    : 0;

  const displayBarcode = product
    ? unitType === "pack"
      ? product.barcode
      : `${product.barcode}-S`
    : "";

  const unitLabel = unitType === "pack" ? "علبة" : "شريط فرط";
  const priceText = `السعر: ${format(displayPrice)}`;

  const handlePrint = useCallback(
    async (silentMode: boolean) => {
      if (!product || isPrinting) return;
      setIsPrinting(true);
      try {
        if (silentMode) {
          const result = await printBarcodeLabelsSilent(
            {
              pharmacyName,
              productName: product.name,
              unitLabel,
              barcodeValue: displayBarcode,
              barcodePatternSource: product.barcode,
              priceText,
              expiryDate: selectedBatch?.expiryDate,
              dosageText: dosageText.trim() || undefined,
              copies,
            },
            dedicatedPrinterName,
            { config: localConfig },
          );
          setNotification({
            type: result.ok ? "success" : "error",
            message: result.message,
          });
          if (result.ok) {
            onClose();
          }
          return;
        }

        const html = buildThermalLabelHtml({
          pharmacyName,
          productName: product.name,
          unitLabel,
          barcodeValue: displayBarcode,
          barcodePatternSource: product.barcode,
          priceText,
          expiryDate: selectedBatch?.expiryDate,
          dosageText: dosageText.trim(),
          copies,
          config: toLegacyBarcodeConfig(localConfig),
          offsetXMm: localConfig.offsetXMm,
          offsetYMm: localConfig.offsetYMm,
        });
        printHtmlDocument(html);
      } finally {
        setIsPrinting(false);
      }
    },
    [
      product,
      isPrinting,
      pharmacyName,
      unitLabel,
      displayBarcode,
      priceText,
      selectedBatch?.expiryDate,
      dosageText,
      copies,
      dedicatedPrinterName,
      localConfig,
      setNotification,
      onClose,
    ],
  );

  // اختصارات لوحة المفاتيح: Esc للإغلاق، Ctrl+Enter للطباعة الفورية
  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void handlePrint(hasDedicatedSilentPrinter);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [product, onClose, handlePrint, hasDedicatedSilentPrinter]);

  if (!product) return null;

  const updateTempConfig = (patch: Partial<UnifiedBarcodeTemplateSettings>) => {
    setLocalConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveAsDefault = () => {
    if (!canManageSettings) return;
    const baseTemplates =
      settings.printTemplates ?? DEFAULT_UNIFIED_PRINT_SETTINGS;
    const nextTemplates = {
      ...baseTemplates,
      barcode: localConfig,
    };

    updatePharmacySettings({
      ...settings,
      printTemplates: nextTemplates,
    });

    // مزامنة القالب مع مساعدات الطباعة
    const receiptCfg = baseTemplates.receipt;
    savePrintPreferences({
      autoPreviewBeforePrint: receiptCfg.autoPreviewBeforePrint,
      receipt: {
        ...DEFAULT_PRINT_PREFERENCES.receipt,
        paperWidthMm: receiptCfg.paperWidthMm,
        marginMm: receiptCfg.marginMm,
        fontScale: receiptCfg.fontScale,
        showPharmacyHeader: receiptCfg.showPharmacyHeader,
        showPhone: receiptCfg.showPhone,
        showCashierName: receiptCfg.showCashierName,
        showItemDiscount: receiptCfg.showItemDiscount,
        showBarcodeOnItems: receiptCfg.showBarcodeOnItems,
      },
      label: toLegacyBarcodeConfig(localConfig),
    });

    setNotification({
      type: "success",
      message: "تم حفظ إعدادات قالب الباركود كافتراضي في قاعدة البيانات.",
    });
  };

  const safeWidthMm = Math.max(20, Math.min(100, localConfig.widthMm));
  const safeHeightMm = Math.max(15, Math.min(80, localConfig.heightMm));
  const safeMarginMm = Math.max(0.8, Math.min(4, localConfig.marginMm));
  const safeScale = Math.max(0.85, Math.min(1.25, localConfig.fontScale));
  const barcodeHeightMm = Math.max(5.5, Math.min(12, safeHeightMm * 0.28));
  const activeDimLabel = formatDimText(safeWidthMm, safeHeightMm);

  const scaledPreviewWidthPx = Math.round(safeWidthMm * MM_TO_PX * zoom);
  const scaledPreviewHeightPx = Math.round(safeHeightMm * MM_TO_PX * zoom);

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 text-xs"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* رأس النافذة */}
        <div className="p-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/40 text-indigo-300 font-extrabold">
              <Barcode className="w-4 h-4" />
              طباعة ملصق باركود — {activeDimLabel}
            </span>
            <span className="text-[11px] text-slate-400">
              الطابعة:{" "}
              <span className="font-mono text-indigo-300">
                {dedicatedPrinterName || "حوار طباعة النظام"}
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="إغلاق (Esc)"
            className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-1.5 rounded-lg transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* جسم النافذة المقسوم */}
        <div className="grid grid-cols-1 md:grid-cols-12 overflow-y-auto scrollbar-auto-hide">
          {/* العمود الأيمن: إعدادات الطباعة والتخصيص المؤقت */}
          <div className="md:col-span-6 p-4 space-y-3.5 border-b md:border-b-0 md:border-l border-slate-800">
            {/* الوحدة وعدد النسخ */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 font-bold mb-1">
                  نوع الوحدة
                </label>
                <select
                  value={unitType}
                  onChange={(e) =>
                    setUnitType(e.target.value as "pack" | "strip")
                  }
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white outline-none focus:border-indigo-500"
                >
                  <option value="pack">
                    علبة كاملة ({format(product.packPrice)})
                  </option>
                  {product.stripsPerPack > 1 && (
                    <option value="strip">
                      شريط فرط (
                      {format(product.packPrice / product.stripsPerPack)})
                    </option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 font-bold mb-1">
                  عدد الملصقات
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={copies}
                  onChange={(e) =>
                    setCopies(
                      Math.max(1, Math.min(50, Number(e.target.value) || 1)),
                    )
                  }
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white font-mono text-center outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            {/* اختيار التشغيلة (تاريخ الصلاحية) في حال تعدد الدفعات */}
            {product.batches.length > 1 && (
              <div>
                <label className="block text-slate-400 font-bold mb-1">
                  تاريخ الصلاحية المعروض على الملصق
                </label>
                <select
                  value={selectedBatchIdx}
                  onChange={(e) => setSelectedBatchIdx(Number(e.target.value))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white font-mono outline-none focus:border-indigo-500"
                >
                  {product.batches.map((b, idx) => (
                    <option key={idx} value={idx}>
                      EXP: {b.expiryDate} (دفعة #{idx + 1})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* مقاس الملصق الحراري والتنسيق (تعديل مؤقت مع خيار الحفظ كافتراضي) */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-slate-300 font-bold flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" />
                  المقاس والتنسيق (مؤقت لهذه الطباعة)
                </label>

                <div className="flex items-center gap-2">
                  {hasTempChanges && (
                    <button
                      type="button"
                      onClick={() => setLocalConfig(savedBarcodeSettings)}
                      className="text-[10.5px] text-slate-400 hover:text-white inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      استعادة المحفوظ
                    </button>
                  )}
                  {hasTempChanges && canManageSettings && (
                    <button
                      type="button"
                      onClick={handleSaveAsDefault}
                      className="text-[10.5px] font-bold text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" />
                      حفظ كافتراضي
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {BARCODE_PRESETS.map((preset) => {
                  const active = localConfig.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        updateTempConfig({
                          preset: preset.id,
                          widthMm: preset.widthMm,
                          heightMm: preset.heightMm,
                          marginMm: preset.marginMm,
                        })
                      }
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                        active
                          ? "bg-indigo-950/60 border-indigo-500 text-indigo-200"
                          : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                      }`}
                    >
                      {formatDimText(preset.widthMm, preset.heightMm)}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    العرض (مم)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={100}
                    value={localConfig.widthMm}
                    onChange={(e) =>
                      updateTempConfig({
                        preset: "custom",
                        widthMm: Math.max(
                          20,
                          Math.min(100, Number(e.target.value) || 38),
                        ),
                      })
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg p-1.5 text-center font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    الارتفاع (مم)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={80}
                    value={localConfig.heightMm}
                    onChange={(e) =>
                      updateTempConfig({
                        preset: "custom",
                        heightMm: Math.max(
                          15,
                          Math.min(80, Number(e.target.value) || 25),
                        ),
                      })
                    }
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg p-1.5 text-center font-mono text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    الهامش ({safeMarginMm} مم)
                  </label>
                  <input
                    type="range"
                    min={0.8}
                    max={4}
                    step={0.2}
                    value={localConfig.marginMm}
                    onChange={(e) =>
                      updateTempConfig({ marginMm: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-500 mt-1.5 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">
                    الخط ({Math.round(safeScale * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.85}
                    max={1.25}
                    step={0.05}
                    value={localConfig.fontScale}
                    onChange={(e) =>
                      updateTempConfig({ fontScale: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-500 mt-1.5 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* حقول الظهور وسطر الجرعة الاختياري */}
            <div className="space-y-2 pt-2 border-t border-slate-800">
              <div className="text-[11px] font-bold text-slate-300">
                العناصر الظاهرة على الملصق
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={localConfig.showPharmacyName}
                    onChange={(e) =>
                      updateTempConfig({ showPharmacyName: e.target.checked })
                    }
                    className="rounded accent-indigo-500"
                  />
                  اسم الصيدلية والوحدة
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={localConfig.showPrice}
                    onChange={(e) =>
                      updateTempConfig({ showPrice: e.target.checked })
                    }
                    className="rounded accent-indigo-500"
                  />
                  السعر
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={localConfig.showExpiry}
                    onChange={(e) =>
                      updateTempConfig({ showExpiry: e.target.checked })
                    }
                    className="rounded accent-indigo-500"
                  />
                  تاريخ الصلاحية (EXP)
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={localConfig.showBarcodeNumber}
                    onChange={(e) =>
                      updateTempConfig({ showBarcodeNumber: e.target.checked })
                    }
                    className="rounded accent-indigo-500"
                  />
                  رقم الباركود النصي
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-300 col-span-2">
                  <input
                    type="checkbox"
                    checked={localConfig.showDosageLine}
                    onChange={(e) =>
                      updateTempConfig({ showDosageLine: e.target.checked })
                    }
                    className="rounded accent-indigo-500"
                  />
                  إضافة سطر تعليمات الجرعة
                </label>
              </div>

              {localConfig.showDosageLine && (
                <input
                  type="text"
                  value={dosageText}
                  onChange={(e) => setDosageText(e.target.value)}
                  placeholder="مثال: حبة كل 8 ساعات بعد الأكل لمدة 5 أيام"
                  className="w-full bg-slate-800 border border-indigo-700/70 rounded-lg px-2.5 py-1.5 text-white outline-none focus:border-indigo-400"
                />
              )}
            </div>
          </div>

          {/* العمود الأيسر: المعاينة الحية بالمقاس الدقيق ومعايرة الإزاحة */}
          <div className="md:col-span-6 p-4 bg-slate-950 flex flex-col items-center justify-between gap-3">
            <div className="w-full flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-indigo-400" />
                معاينة حية — {activeDimLabel}
              </span>
              <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-0.5 rounded-lg">
                {[1, 1.5, 2].map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    onClick={() => setZoom(factor)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold transition ${
                      zoom === factor
                        ? "bg-indigo-600 text-white"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {Math.round(factor * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {(localConfig.offsetXMm !== 0 || localConfig.offsetYMm !== 0) && (
              <div className="text-[10.5px] text-slate-500 font-mono">
                إزاحة المعايرة المطبّقة: X{" "}
                {localConfig.offsetXMm >= 0 ? "+" : ""}
                {localConfig.offsetXMm} / Y{" "}
                {localConfig.offsetYMm >= 0 ? "+" : ""}
                {localConfig.offsetYMm} مم
              </div>
            )}

            <div className="flex-1 w-full flex flex-col items-center justify-center py-4 min-h-[200px] overflow-auto scrollbar-auto-hide">
              <div
                style={{
                  width: `${scaledPreviewWidthPx}px`,
                  height: `${scaledPreviewHeightPx}px`,
                }}
                className="relative shrink-0"
              >
                <div
                  ref={previewLabelRef}
                  style={{
                    width: `${safeWidthMm}mm`,
                    height: `${safeHeightMm}mm`,
                    padding: `${safeMarginMm}mm`,
                    transform: `scale(${zoom})`,
                    transformOrigin: "top right",
                  }}
                  className="bg-white text-black rounded-sm border border-slate-400 shadow-[0_8px_28px_rgba(0,0,0,0.45)] overflow-hidden"
                >
                  <div
                    style={{
                      transform: `translate(${localConfig.offsetXMm}mm, ${localConfig.offsetYMm}mm)`,
                    }}
                    className="w-full h-full flex flex-col justify-between items-center"
                  >
                    {localConfig.showPharmacyName && (
                      <div
                        style={{
                          fontSize: `${(6.5 * safeScale).toFixed(2)}pt`,
                        }}
                        className="w-full flex justify-between items-center font-bold border-b border-black pb-[0.35mm] gap-1"
                      >
                        <span className="truncate">{pharmacyName}</span>
                        <span className="shrink-0">{unitLabel}</span>
                      </div>
                    )}

                    <div
                      style={{ fontSize: `${(7.8 * safeScale).toFixed(2)}pt` }}
                      className="font-extrabold text-center truncate w-full leading-tight"
                    >
                      {product.name}
                    </div>

                    <div
                      style={{ height: `${barcodeHeightMm.toFixed(1)}mm` }}
                      className="w-full flex items-center"
                    >
                      <svg
                        viewBox={`0 0 ${barcodeSvg.totalWidth} 36`}
                        className="w-full h-full block"
                        preserveAspectRatio="none"
                      >
                        {barcodeSvg.rects.map((bar, idx) => (
                          <rect
                            key={idx}
                            x={bar.x}
                            y={0}
                            width={bar.width}
                            height={36}
                            fill="#000000"
                          />
                        ))}
                      </svg>
                    </div>

                    {localConfig.showBarcodeNumber && (
                      <div
                        style={{
                          fontSize: `${(6.4 * safeScale).toFixed(2)}pt`,
                        }}
                        className="font-mono tracking-wider font-bold leading-none"
                      >
                        {displayBarcode}
                      </div>
                    )}

                    {localConfig.showDosageLine && dosageText.trim() && (
                      <div
                        style={{
                          fontSize: `${(6.2 * safeScale).toFixed(2)}pt`,
                        }}
                        className="w-full text-center font-bold border border-black rounded-sm px-1 truncate"
                      >
                        {dosageText.trim()}
                      </div>
                    )}

                    {(localConfig.showPrice ||
                      (localConfig.showExpiry && selectedBatch)) && (
                      <div
                        style={{
                          fontSize: `${(6.6 * safeScale).toFixed(2)}pt`,
                        }}
                        className="w-full flex justify-between items-center pt-[0.35mm] border-t border-dashed border-black font-bold gap-1"
                      >
                        <span>{localConfig.showPrice ? priceText : ""}</span>
                        {localConfig.showExpiry && selectedBatch && (
                          <span
                            style={{
                              fontSize: `${(6 * safeScale).toFixed(2)}pt`,
                            }}
                            className="font-mono shrink-0"
                            dir="ltr"
                          >
                            EXP: {selectedBatch.expiryDate}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {copies > 1 && (
                <div className="mt-3 text-[10.5px] text-slate-400 font-mono">
                  سيتم طباعة <b className="text-indigo-400">{copies}</b> ملصق
                  متتابع دون فواصل فارغة
                </div>
              )}
            </div>

            {isOverflowing ? (
              <div className="w-full bg-amber-950/50 border border-amber-700/80 rounded-xl px-3 py-2 flex items-center gap-2 text-amber-200 text-[11px]">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  المحتوى يتجاوز ارتفاع الملصق الحالي — صغّر حجم الخط أو الهامش
                  أو اختر مقاساً أكبر لتفادي قص الملصق.
                </span>
              </div>
            ) : (
              <div className="w-full bg-emerald-950/25 border border-emerald-800/50 rounded-xl px-3 py-1.5 text-center text-emerald-300/90 text-[10.5px]">
                الأبعاد متناسقة وجاهزة للطباعة الحرارية بدقة 203 DPI
              </div>
            )}
          </div>
        </div>

        {/* التذييل وأزرار الطباعة */}
        <div className="px-4 py-3 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <div className="text-[11px] text-slate-400">
            جاهز للطباعة: <b className="text-white font-mono">{copies}</b> ملصق
            ({activeDimLabel})
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {hasDedicatedSilentPrinter && (
              <button
                type="button"
                disabled={isPrinting}
                onClick={() => void handlePrint(true)}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-extrabold inline-flex items-center gap-1.5 transition"
              >
                <Zap className="w-4 h-4" />
                {isPrinting
                  ? "جاري الإرسال للطابعة..."
                  : `طباعة صامتة (${dedicatedPrinterName}) • Ctrl+Enter`}
              </button>
            )}

            <button
              type="button"
              disabled={isPrinting}
              onClick={() => void handlePrint(false)}
              className={`px-4 py-2 rounded-lg disabled:opacity-40 font-extrabold inline-flex items-center gap-1.5 transition ${
                hasDedicatedSilentPrinter
                  ? "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200"
                  : "bg-indigo-600 hover:bg-indigo-500 text-white"
              }`}
            >
              <Printer className="w-4 h-4" />
              {isPrinting
                ? "جاري الإرسال..."
                : hasDedicatedSilentPrinter
                  ? "طباعة بالحوار"
                  : `طباعة (${copies}) ملصق باركود • Ctrl+Enter`}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition"
            >
              إغلاق (Esc)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
