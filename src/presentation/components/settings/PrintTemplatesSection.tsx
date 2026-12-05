import React, { useEffect, useMemo, useState } from "react";
import { usePosStore } from "../../../application/store/usePosStore";
import { useCurrency } from "../../hooks/useCurrency";
import {
  BarcodeLabelPresetId,
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  DosageLabelPresetId,
  ReceiptPaperWidthMm,
  UnifiedPrintSettings,
} from "../../../domain/entities";
import {
  DEFAULT_PRINT_PREFERENCES,
  ThermalLabelPresetId,
  buildSampleReceiptHtml,
  buildThermalLabelHtml,
  generateBarcodePattern,
  printHtmlDocument,
  savePrintPreferences,
} from "../../../domain/utils/printTemplates";
import {
  getSystemPrinters,
  printTestThermalReceipt,
} from "../../../infrastructure/tauri/printer";
import { printDosageCalibrationLabel } from "../../../infrastructure/tauri/dosageLabelPrinter";
import { printBarcodeCalibrationLabel } from "../../../infrastructure/tauri/barcodeLabelPrinter";
import {
  Barcode,
  Crosshair,
  Eye,
  Link2,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Tag,
  Zap,
} from "lucide-react";

interface Props {
  onGoToIdentity?: () => void;
}

type PrintSubTab = "RECEIPT" | "DOSAGE" | "BARCODE";

const DOSAGE_PRESETS: {
  id: Exclude<DosageLabelPresetId, "custom">;
  widthMm: number;
  heightMm: number;
  marginMm: number;
}[] = [
  { id: "50x30", widthMm: 50, heightMm: 30, marginMm: 1.8 },
  { id: "50x25", widthMm: 50, heightMm: 25, marginMm: 1.5 },
  { id: "40x25", widthMm: 40, heightMm: 25, marginMm: 1.4 },
  { id: "60x40", widthMm: 60, heightMm: 40, marginMm: 2.2 },
];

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

export const PrintTemplatesSection: React.FC<Props> = ({ onGoToIdentity }) => {
  const { settings, currentUser, updatePharmacySettings, setNotification } =
    usePosStore();

  const { currencySymbol, format } = useCurrency();
  const canManage =
    currentUser?.permissions.canManageSettingsAndBackup ?? false;

  const initialTemplates: UnifiedPrintSettings = useMemo(
    () => settings.printTemplates ?? DEFAULT_UNIFIED_PRINT_SETTINGS,
    [settings.printTemplates],
  );

  const [activeTab, setActiveTab] = useState<PrintSubTab>("RECEIPT");
  const [draft, setDraft] = useState<UnifiedPrintSettings>(initialTemplates);
  const [systemPrinters, setSystemPrinters] = useState<string[]>([]);
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(false);
  const [isTestingSilent, setIsTestingSilent] = useState(false);

  useEffect(() => {
    setDraft(initialTemplates);
  }, [initialTemplates]);

  const loadPrintersList = async () => {
    setIsLoadingPrinters(true);
    try {
      const list = await getSystemPrinters();
      setSystemPrinters(list);
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  useEffect(() => {
    void loadPrintersList();
  }, []);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(initialTemplates),
    [draft, initialTemplates],
  );

  const sampleBarcode = "628100000501";
  const barcodeRects = useMemo(() => {
    const pattern = generateBarcodePattern(sampleBarcode);
    let x = 0;
    const rects: { x: number; width: number }[] = [];
    pattern.forEach((width, idx) => {
      if (idx % 2 === 0) rects.push({ x, width });
      x += width;
    });
    return { rects, totalWidth: x };
  }, []);

  const pharmacyName = settings.pharmacyName?.trim() || "صيدلية فارماكير برو";
  const pharmacyPhone = settings.phone?.trim() || "";
  const cashierName = currentUser?.name || "الصيدلي المناوب";
  const receiptFooter = settings.receiptFooter?.trim() || "";
  const todayIso = new Date().toISOString().slice(0, 10);

  const { receipt, dosage, barcode } = draft;

  const toLegacyReceiptConfig = () => ({
    ...DEFAULT_PRINT_PREFERENCES.receipt,
    paperWidthMm: receipt.paperWidthMm,
    marginMm: receipt.marginMm,
    fontScale: receipt.fontScale,
    showPharmacyHeader: receipt.showPharmacyHeader,
    showPhone: receipt.showPhone,
    showCashierName: receipt.showCashierName,
    showItemDiscount: receipt.showItemDiscount,
    showBarcodeOnItems: receipt.showBarcodeOnItems,
  });

  const toLegacyBarcodeConfig = () => ({
    ...DEFAULT_PRINT_PREFERENCES.label,
    preset: "custom" as ThermalLabelPresetId,
    widthMm: barcode.widthMm,
    heightMm: barcode.heightMm,
    marginMm: barcode.marginMm,
    fontScale: barcode.fontScale,
    showPharmacyName: barcode.showPharmacyName,
    showPrice: barcode.showPrice,
    showExpiry: barcode.showExpiry,
    showBarcodeNumber: barcode.showBarcodeNumber,
    showDosageLine: barcode.showDosageLine,
  });

  const handleSave = () => {
    if (!canManage) return;
    // مصدر الحقيقة الأساسي في SQLite (pharmacy_settings.payload)
    updatePharmacySettings({
      ...settings,
      printTemplates: draft,
      thermalPrinterName: receipt.printerName,
      autoOpenDosageLabelModal: dosage.autoOpenAfterSale,
      showSecondaryNameInPos: dosage.showSecondaryTitle,
    });
    // مزامنة فورية مع مساعدات القوالب المستهلكة من نوافذ أخرى
    savePrintPreferences({
      autoPreviewBeforePrint: receipt.autoPreviewBeforePrint,
      receipt: toLegacyReceiptConfig(),
      label: toLegacyBarcodeConfig(),
    });
    setNotification({
      type: "success",
      message: "تم حفظ قوالب الطباعة الحرارية في قاعدة البيانات بنجاح.",
    });
  };

  const handleResetDefaults = () => {
    if (!canManage) return;
    setDraft(DEFAULT_UNIFIED_PRINT_SETTINGS);
    updatePharmacySettings({
      ...settings,
      printTemplates: DEFAULT_UNIFIED_PRINT_SETTINGS,
      thermalPrinterName: DEFAULT_UNIFIED_PRINT_SETTINGS.receipt.printerName,
      autoOpenDosageLabelModal:
        DEFAULT_UNIFIED_PRINT_SETTINGS.dosage.autoOpenAfterSale,
      showSecondaryNameInPos:
        DEFAULT_UNIFIED_PRINT_SETTINGS.dosage.showSecondaryTitle,
    });
    savePrintPreferences(DEFAULT_PRINT_PREFERENCES);
    setNotification({
      type: "info",
      message: "تمت استعادة الإعدادات الافتراضية لقوالب الطباعة.",
    });
  };

  // أزرار الاختبار الفوري الموحّدة لكل قالب
  const handleTestReceiptDialog = () => {
    const html = buildSampleReceiptHtml({
      pharmacyName,
      phone: pharmacyPhone,
      cashierName,
      footerText: receiptFooter,
      currencySymbol,
      config: toLegacyReceiptConfig(),
    });
    printHtmlDocument(html);
  };

  const handleTestReceiptSilent = async () => {
    if (isTestingSilent) return;
    setIsTestingSilent(true);
    try {
      const result = await printTestThermalReceipt(
        receipt.printerName,
        pharmacyName,
        currencySymbol,
      );
      setNotification({
        type: result.ok ? "success" : "error",
        message: result.message,
      });
    } finally {
      setIsTestingSilent(false);
    }
  };

  const handleTestDosageLabel = async (silentMode: boolean) => {
    if (isTestingSilent) return;
    setIsTestingSilent(true);
    try {
      const result = await printDosageCalibrationLabel(
        {
          size: dosage.preset,
          widthMm: dosage.widthMm,
          heightMm: dosage.heightMm,
          marginMm: dosage.marginMm,
          fontScale: dosage.fontScale,
          offsetXMm: dosage.offsetXMm,
          offsetYMm: dosage.offsetYMm,
          showPharmacyName: dosage.showPharmacyName,
          showPharmacyPhone: dosage.showPharmacyPhone,
          showDispensedDate: dosage.showDispensedDate,
          showSecondaryTitle: dosage.showSecondaryTitle,
          showScientificName: dosage.showScientificName,
          showExpiryDate: dosage.showExpiryDate,
          showColdChainBanner: dosage.showColdChainBanner,
          pharmacyName,
          pharmacyPhone,
        },
        silentMode ? dosage.printerName : undefined,
      );
      setNotification({
        type: result.ok ? "success" : "error",
        message: result.message,
      });
    } finally {
      setIsTestingSilent(false);
    }
  };

  const handleTestBarcodeDialog = () => {
    const html = buildThermalLabelHtml({
      pharmacyName,
      productName: "Panadol Extra 500mg",
      unitLabel: "علبة",
      barcodeValue: sampleBarcode,
      barcodePatternSource: sampleBarcode,
      priceText: `السعر: ${format(16)}`,
      expiryDate: "2028-06",
      dosageText: "قرصان عند اللزوم كل 6 ساعات",
      copies: 1,
      config: toLegacyBarcodeConfig(),
    });
    printHtmlDocument(html);
  };

  const handleTestBarcodeSilent = async () => {
    if (isTestingSilent) return;
    setIsTestingSilent(true);
    try {
      const result = await printBarcodeCalibrationLabel(barcode.printerName, {
        pharmacyName,
        priceText: `السعر: ${format(16)}`,
        config: barcode,
      });
      setNotification({
        type: result.ok ? "success" : "error",
        message: result.message,
      });
    } finally {
      setIsTestingSilent(false);
    }
  };

  const renderPrinterSelect = (
    value: string,
    onChange: (next: string) => void,
    emptyLabel: string,
  ) => (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-slate-400 text-[11px] font-bold">
          الطابعة المخصصة على ويندوز
        </label>
        <button
          type="button"
          onClick={() => void loadPrintersList()}
          disabled={isLoadingPrinters}
          className="text-[10.5px] text-sky-400 hover:text-sky-300 font-bold inline-flex items-center gap-1"
        >
          <RefreshCw
            className={`w-3 h-3 ${isLoadingPrinters ? "animate-spin" : ""}`}
          />
          تحديث القائمة
        </button>
      </div>
      <select
        disabled={!canManage}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl p-2.5 text-white text-xs outline-none disabled:opacity-50"
      >
        <option value="">{emptyLabel}</option>
        {value && !systemPrinters.includes(value) && (
          <option value={value}>{value} (محفوظة)</option>
        )}
        {systemPrinters.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
    </div>
  );

  const renderLabelDimensionsAndCalibration = (params: {
    widthMm: number;
    heightMm: number;
    marginMm: number;
    fontScale: number;
    offsetXMm: number;
    offsetYMm: number;
    accentClass: string;
    onChangeWidth: (v: number) => void;
    onChangeHeight: (v: number) => void;
    onChangeMargin: (v: number) => void;
    onChangeFontScale: (v: number) => void;
    onChangeOffsetX: (v: number) => void;
    onChangeOffsetY: (v: number) => void;
  }) => (
    <div className="space-y-4">
      {/* مقاس مخصص: عرض × ارتفاع */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-slate-400 text-[11px] mb-1">
            العرض المخصص (مم)
          </label>
          <input
            type="number"
            disabled={!canManage}
            min={20}
            max={100}
            value={params.widthMm}
            onChange={(e) =>
              params.onChangeWidth(
                Math.max(20, Math.min(100, Number(e.target.value) || 50)),
              )
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-center font-mono text-white outline-none disabled:opacity-50"
          />
        </div>
        <div>
          <label className="block text-slate-400 text-[11px] mb-1">
            الارتفاع المخصص (مم)
          </label>
          <input
            type="number"
            disabled={!canManage}
            min={15}
            max={80}
            value={params.heightMm}
            onChange={(e) =>
              params.onChangeHeight(
                Math.max(15, Math.min(80, Number(e.target.value) || 30)),
              )
            }
            className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-center font-mono text-white outline-none disabled:opacity-50"
          />
        </div>
      </div>

      {/* التنسيق الموحّد: حجم الخط + الهامش الداخلي */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-slate-400 text-[11px] mb-1.5">
            حجم الخط:{" "}
            <span className="font-mono text-white">
              {Math.round(params.fontScale * 100)}%
            </span>
          </label>
          <input
            type="range"
            disabled={!canManage}
            min={0.85}
            max={1.25}
            step={0.05}
            value={params.fontScale}
            onChange={(e) => params.onChangeFontScale(Number(e.target.value))}
            className={`w-full ${params.accentClass} cursor-pointer`}
          />
        </div>
        <div>
          <label className="block text-slate-400 text-[11px] mb-1.5">
            الهامش الداخلي:{" "}
            <span className="font-mono text-white">{params.marginMm} مم</span>
          </label>
          <input
            type="range"
            disabled={!canManage}
            min={0.8}
            max={4}
            step={0.2}
            value={params.marginMm}
            onChange={(e) => params.onChangeMargin(Number(e.target.value))}
            className={`w-full ${params.accentClass} cursor-pointer`}
          />
        </div>
      </div>

      {/* معايرة حساس الفجوة: Offset X / Offset Y */}
      <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-400 text-[11px] mb-1">
              إزاحة أفقية Offset X (مم)
            </label>
            <input
              type="number"
              disabled={!canManage}
              min={-10}
              max={10}
              step={0.5}
              value={params.offsetXMm}
              onChange={(e) =>
                params.onChangeOffsetX(
                  Math.max(-10, Math.min(10, Number(e.target.value) || 0)),
                )
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-center font-mono text-white outline-none disabled:opacity-50"
            />
          </div>
          <div>
            <label className="block text-slate-400 text-[11px] mb-1">
              إزاحة عمودية Offset Y (مم)
            </label>
            <input
              type="number"
              disabled={!canManage}
              min={-10}
              max={10}
              step={0.5}
              value={params.offsetYMm}
              onChange={(e) =>
                params.onChangeOffsetY(
                  Math.max(-10, Math.min(10, Number(e.target.value) || 0)),
                )
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-center font-mono text-white outline-none disabled:opacity-50"
            />
          </div>
        </div>
        <div className="text-[11px] text-slate-400 bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2">
          القيمة الموجبة في <b className="text-slate-200">X</b> تدفع الطباعة
          لليمين، وفي <b className="text-slate-200">Y</b> تدفعها للأسفل — اختبر
          استقامة الإطار الأسود على حواف الرول بزر المعايرة.
        </div>
      </div>
    </div>
  );

  const subTabs: {
    id: PrintSubTab;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    activeClass: string;
  }[] = [
    {
      id: "RECEIPT",
      title: "فاتورة نقطة البيع",
      subtitle: `رول ${receipt.paperWidthMm} مم • ${receipt.printerName || "غير محددة"}`,
      icon: <Receipt className="w-4 h-4" />,
      activeClass:
        "bg-emerald-950/60 border-emerald-500/80 text-emerald-200 shadow-lg shadow-emerald-950/30",
    },
    {
      id: "DOSAGE",
      title: "ملصقات الجرعات",
      subtitle: `${formatDimText(dosage.widthMm, dosage.heightMm)} • ${dosage.printerName || "حوار الطباعة"}`,
      icon: <Tag className="w-4 h-4" />,
      activeClass:
        "bg-sky-950/60 border-sky-500/80 text-sky-200 shadow-lg shadow-sky-950/30",
    },
    {
      id: "BARCODE",
      title: "ملصقات الباركود والرف",
      subtitle: `${formatDimText(barcode.widthMm, barcode.heightMm)} • ${barcode.printerName || "حوار الطباعة"}`,
      icon: <Barcode className="w-4 h-4" />,
      activeClass:
        "bg-indigo-950/60 border-indigo-500/80 text-indigo-200 shadow-lg shadow-indigo-950/30",
    },
  ];

  // نسب معاينة ملصق الجرعة
  const dosageScale = dosage.fontScale;
  const dosageFooterLeft = [
    dosage.showExpiryDate ? "EXP:2028-06" : "",
    dosage.showPharmacyPhone && pharmacyPhone ? pharmacyPhone : "",
  ]
    .filter(Boolean)
    .join(" | ");

  // نسب معاينة ملصق الباركود
  const barcodeScale = barcode.fontScale;

  return (
    <div className="space-y-5">
      {/* 1. الشريط العلوي الموحّد */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="font-extrabold text-white text-sm flex items-center gap-2">
              <Printer className="w-4 h-4 text-sky-400" />
              إدارة ومعايرة قوالب الطباعة الحرارية
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              تُحفظ جميع إعدادات القوالب الثلاثة ومعايرة الطابعات مباشرةً في
              قاعدة البيانات المحلية.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {hasUnsavedChanges && (
              <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold">
                تعديلات غير محفوظة
              </span>
            )}
            <button
              type="button"
              disabled={!canManage}
              onClick={handleResetDefaults}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-300 font-bold text-xs inline-flex items-center gap-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              الافتراضي
            </button>
            <button
              type="button"
              disabled={!canManage}
              onClick={handleSave}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow transition"
            >
              <Save className="w-4 h-4" />
              حفظ جميع القوالب
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {subTabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`p-3 rounded-xl border text-right transition flex items-center gap-3 ${
                  isActive
                    ? tab.activeClass
                    : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700 hover:bg-slate-950"
                }`}
              >
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    isActive
                      ? "bg-white/10 text-white"
                      : "bg-slate-900 text-slate-400"
                  }`}
                >
                  {tab.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-extrabold text-xs truncate">
                    {tab.title}
                  </div>
                  <div className="text-[10.5px] opacity-75 truncate mt-0.5">
                    {tab.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. مساحة العمل الموحّدة */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* ================= العمود الأيمن: الإعدادات (3 بطاقات موحّدة) ================= */}
        <div className="xl:col-span-7 space-y-4">
          {activeTab === "RECEIPT" && (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Printer className="w-4 h-4 text-emerald-400" />
                  1. الطابعة وسلوك التشغيل
                </h3>

                {renderPrinterSelect(
                  receipt.printerName,
                  (val) =>
                    setDraft((p) => ({
                      ...p,
                      receipt: { ...p.receipt, printerName: val },
                    })),
                  "— اختر طابعة فواتير الكاشير —",
                )}

                <label className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-200 text-xs flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      إظهار معاينة سريعة قبل طباعة الفاتورة
                    </div>
                    <div className="text-[10.5px] text-slate-400 mt-0.5">
                      عند إيقافه تُرسل الفاتورة مباشرةً بالطباعة الصامتة فور
                      إتمام البيع.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={receipt.autoPreviewBeforePrint}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        receipt: {
                          ...p.receipt,
                          autoPreviewBeforePrint: e.target.checked,
                        },
                      }))
                    }
                    className="rounded accent-emerald-500 w-4 h-4 shrink-0"
                  />
                </label>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Sliders className="w-4 h-4 text-emerald-400" />
                  2. المقاس والتنسيق (رول مستمر)
                </h3>

                <div className="grid grid-cols-2 gap-2.5">
                  {([80, 58] as ReceiptPaperWidthMm[]).map((width) => {
                    const active = receipt.paperWidthMm === width;
                    return (
                      <button
                        key={width}
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            receipt: { ...p.receipt, paperWidthMm: width },
                          }))
                        }
                        className={`px-3 py-2.5 rounded-xl border font-bold text-xs transition disabled:opacity-50 ${
                          active
                            ? "bg-emerald-950/60 border-emerald-500 text-emerald-200"
                            : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                        }`}
                      >
                        رول {width} مم (
                        {width === 80 ? "قياسي عريض" : "مدمج صغير"})
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-400 text-[11px] mb-1.5">
                      حجم الخط:{" "}
                      <span className="font-mono text-white">
                        {Math.round(receipt.fontScale * 100)}%
                      </span>
                    </label>
                    <input
                      type="range"
                      disabled={!canManage}
                      min={0.85}
                      max={1.25}
                      step={0.05}
                      value={receipt.fontScale}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          receipt: {
                            ...p.receipt,
                            fontScale: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 text-[11px] mb-1.5">
                      الهامش الجانبي:{" "}
                      <span className="font-mono text-white">
                        {receipt.marginMm} مم
                      </span>
                    </label>
                    <input
                      type="range"
                      disabled={!canManage}
                      min={1}
                      max={6}
                      step={0.5}
                      value={receipt.marginMm}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          receipt: {
                            ...p.receipt,
                            marginMm: Number(e.target.value),
                          },
                        }))
                      }
                      className="w-full accent-emerald-500 cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Receipt className="w-4 h-4 text-emerald-400" />
                  3. العناصر الظاهرة على الفاتورة
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {(
                    [
                      {
                        key: "showPharmacyHeader",
                        text: "ترويسة اسم الصيدلية",
                      },
                      { key: "showPhone", text: "رقم هاتف الصيدلية" },
                      { key: "showCashierName", text: "اسم الصيدلي البائع" },
                      { key: "showItemDiscount", text: "إظهار سطر الخصم" },
                      {
                        key: "showBarcodeOnItems",
                        text: "إظهار الباركود أسفل الصنف",
                      },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2 cursor-pointer text-slate-200"
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={receipt[item.key]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            receipt: {
                              ...p.receipt,
                              [item.key]: e.target.checked,
                            },
                          }))
                        }
                        className="rounded accent-emerald-500"
                      />
                      {item.text}
                    </label>
                  ))}
                </div>

                <div className="bg-slate-950/80 border border-slate-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-slate-400">
                      تذييل الفاتورة (يُدار من «هوية الصيدلية»):
                    </div>
                    <div className="text-[11px] text-slate-200 truncate mt-0.5">
                      {receiptFooter || "لا يوجد نص تذييل محدد حالياً"}
                    </div>
                  </div>
                  {onGoToIdentity && (
                    <button
                      type="button"
                      onClick={onGoToIdentity}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-bold text-[10.5px] shrink-0 transition"
                    >
                      تعديل من هوية الصيدلية
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === "DOSAGE" && (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Printer className="w-4 h-4 text-sky-400" />
                  1. الطابعة وسلوك التشغيل
                </h3>

                {renderPrinterSelect(
                  dosage.printerName,
                  (val) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, printerName: val },
                    })),
                  "— غير محددة (الطباعة عبر حوار النظام) —",
                )}

                <label className="flex items-center justify-between gap-3 bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-200 text-xs">
                      فتح نافذة ملصقات الجرعات تلقائياً بعد إتمام البيع
                    </div>
                    <div className="text-[10.5px] text-slate-400 mt-0.5">
                      تُجهّز الجرعات تلقائياً وتُطبع فوراً بضغطة Ctrl+Enter.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={dosage.autoOpenAfterSale}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        dosage: {
                          ...p.dosage,
                          autoOpenAfterSale: e.target.checked,
                        },
                      }))
                    }
                    className="accent-sky-500 w-4 h-4 rounded shrink-0"
                  />
                </label>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Sliders className="w-4 h-4 text-sky-400" />
                  2. المقاس والتنسيق ومعايرة حساس الفجوة (203 DPI)
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {DOSAGE_PRESETS.map((preset) => {
                    const active = dosage.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            dosage: {
                              ...p.dosage,
                              preset: preset.id,
                              widthMm: preset.widthMm,
                              heightMm: preset.heightMm,
                              marginMm: preset.marginMm,
                            },
                          }))
                        }
                        className={`py-2.5 px-2 rounded-xl border font-bold text-xs transition disabled:opacity-50 ${
                          active
                            ? "bg-sky-950/60 border-sky-500 text-sky-200"
                            : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <span dir="ltr">
                          {preset.widthMm} × {preset.heightMm}
                        </span>{" "}
                        مم
                      </button>
                    );
                  })}
                </div>

                {renderLabelDimensionsAndCalibration({
                  widthMm: dosage.widthMm,
                  heightMm: dosage.heightMm,
                  marginMm: dosage.marginMm,
                  fontScale: dosage.fontScale,
                  offsetXMm: dosage.offsetXMm,
                  offsetYMm: dosage.offsetYMm,
                  accentClass: "accent-sky-500",
                  onChangeWidth: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, preset: "custom", widthMm: v },
                    })),
                  onChangeHeight: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, preset: "custom", heightMm: v },
                    })),
                  onChangeMargin: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, marginMm: v },
                    })),
                  onChangeFontScale: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, fontScale: v },
                    })),
                  onChangeOffsetX: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, offsetXMm: v },
                    })),
                  onChangeOffsetY: (v) =>
                    setDraft((p) => ({
                      ...p,
                      dosage: { ...p.dosage, offsetYMm: v },
                    })),
                })}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Tag className="w-4 h-4 text-sky-400" />
                  3. العناصر الظاهرة على ملصق الجرعة
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {(
                    [
                      { key: "showPharmacyName", text: "إظهار اسم الصيدلية" },
                      { key: "showPharmacyPhone", text: "إظهار هاتف الصيدلية" },
                      { key: "showDispensedDate", text: "إظهار تاريخ الصرف" },
                      {
                        key: "showSecondaryTitle",
                        text: "إظهار الاسم الثانوي (عربي/إنجليزي)",
                      },
                      {
                        key: "showScientificName",
                        text: "إظهار المادة الفعالة افتراضياً",
                      },
                      {
                        key: "showExpiryDate",
                        text: "إظهار تاريخ الصلاحية (EXP)",
                      },
                      {
                        key: "showColdChainBanner",
                        text: "إظهار تنبيه التبريد (2–8°م)",
                      },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2 cursor-pointer text-slate-200"
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={dosage[item.key]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            dosage: {
                              ...p.dosage,
                              [item.key]: e.target.checked,
                            },
                          }))
                        }
                        className="rounded accent-sky-500"
                      />
                      {item.text}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === "BARCODE" && (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Printer className="w-4 h-4 text-indigo-400" />
                  1. الطابعة وسلوك التشغيل
                </h3>

                {renderPrinterSelect(
                  barcode.printerName,
                  (val) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, printerName: val },
                    })),
                  "— غير محددة (الطباعة عبر حوار النظام) —",
                )}

                {canManage &&
                  dosage.printerName.trim() &&
                  dosage.printerName.trim() !== barcode.printerName.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          barcode: {
                            ...p.barcode,
                            printerName: p.dosage.printerName,
                          },
                        }))
                      }
                      className="w-full py-2 px-3 rounded-xl bg-indigo-950/40 hover:bg-indigo-900/50 border border-indigo-700/60 text-indigo-200 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      استخدام نفس طابعة ملصقات الجرعات ({dosage.printerName})
                    </button>
                  )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Sliders className="w-4 h-4 text-indigo-400" />
                  2. المقاس والتنسيق ومعايرة حساس الفجوة (203 DPI)
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BARCODE_PRESETS.map((preset) => {
                    const active = barcode.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={!canManage}
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            barcode: {
                              ...p.barcode,
                              preset: preset.id,
                              widthMm: preset.widthMm,
                              heightMm: preset.heightMm,
                              marginMm: preset.marginMm,
                            },
                          }))
                        }
                        className={`py-2.5 px-2 rounded-xl border font-bold text-xs transition disabled:opacity-50 ${
                          active
                            ? "bg-indigo-950/60 border-indigo-500 text-indigo-200"
                            : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <span dir="ltr">
                          {preset.widthMm} × {preset.heightMm}
                        </span>{" "}
                        مم
                      </button>
                    );
                  })}
                </div>

                {renderLabelDimensionsAndCalibration({
                  widthMm: barcode.widthMm,
                  heightMm: barcode.heightMm,
                  marginMm: barcode.marginMm,
                  fontScale: barcode.fontScale,
                  offsetXMm: barcode.offsetXMm,
                  offsetYMm: barcode.offsetYMm,
                  accentClass: "accent-indigo-500",
                  onChangeWidth: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, preset: "custom", widthMm: v },
                    })),
                  onChangeHeight: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, preset: "custom", heightMm: v },
                    })),
                  onChangeMargin: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, marginMm: v },
                    })),
                  onChangeFontScale: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, fontScale: v },
                    })),
                  onChangeOffsetX: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, offsetXMm: v },
                    })),
                  onChangeOffsetY: (v) =>
                    setDraft((p) => ({
                      ...p,
                      barcode: { ...p.barcode, offsetYMm: v },
                    })),
                })}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-white text-xs flex items-center gap-2 border-b border-slate-800 pb-2.5">
                  <Barcode className="w-4 h-4 text-indigo-400" />
                  3. العناصر الظاهرة على ملصق الباركود
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {(
                    [
                      { key: "showPharmacyName", text: "إظهار اسم الصيدلية" },
                      { key: "showPrice", text: "إظهار السعر" },
                      { key: "showExpiry", text: "إظهار الصلاحية (EXP)" },
                      { key: "showBarcodeNumber", text: "إظهار رقم الباركود" },
                      {
                        key: "showDosageLine",
                        text: "إظهار سطر الجرعة افتراضياً",
                      },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center gap-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2 cursor-pointer text-slate-200"
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={barcode[item.key]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            barcode: {
                              ...p.barcode,
                              [item.key]: e.target.checked,
                            },
                          }))
                        }
                        className="rounded accent-indigo-500"
                      />
                      {item.text}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* ================= العمود الأيسر: المعاينة الحية والاختبار الفوري ================= */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-bold text-white text-xs flex items-center gap-2">
              <Eye className="w-4 h-4 text-sky-400" />
              المعاينة الحية والاختبار الفوري
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-slate-950 border border-slate-700 text-[10.5px] font-bold text-slate-300">
              {activeTab === "RECEIPT" && `رول ${receipt.paperWidthMm} مم`}
              {activeTab === "DOSAGE" &&
                formatDimText(dosage.widthMm, dosage.heightMm)}
              {activeTab === "BARCODE" &&
                formatDimText(barcode.widthMm, barcode.heightMm)}
            </span>
          </div>

          <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 min-h-[270px] flex flex-col items-center justify-center overflow-x-auto">
            {/* معاينة فاتورة نقطة البيع */}
            {activeTab === "RECEIPT" && (
              <div
                style={{
                  width: `${receipt.paperWidthMm}mm`,
                  padding: `${receipt.marginMm}mm`,
                  fontSize: `${(8.2 * receipt.fontScale).toFixed(2)}pt`,
                }}
                className="bg-white text-slate-950 rounded-sm shadow-xl border border-slate-300 space-y-1.5 transition-all"
              >
                {receipt.showPharmacyHeader && (
                  <div className="text-center font-extrabold text-[1.15em]">
                    {pharmacyName}
                  </div>
                )}
                {receipt.showPhone && pharmacyPhone && (
                  <div className="text-center font-mono text-[0.85em] text-slate-600">
                    هاتف: {pharmacyPhone}
                  </div>
                )}
                <div className="border-t border-dashed border-slate-400 my-1" />
                <div className="flex justify-between text-[0.85em] text-slate-700">
                  <span className="font-mono">INV-TEST-001</span>
                  {receipt.showCashierName && <span>{cashierName}</span>}
                </div>
                <div className="border-t border-dashed border-slate-400 my-1" />
                <div className="space-y-1 text-[0.9em]">
                  <div className="flex justify-between">
                    <div>
                      <div className="font-bold">Panadol Extra 500mg × 2</div>
                      {receipt.showBarcodeOnItems && (
                        <div className="font-mono text-[0.8em] text-slate-500">
                          628100000101
                        </div>
                      )}
                    </div>
                    <span className="font-mono font-bold">32.00</span>
                  </div>
                  <div className="flex justify-between">
                    <div>
                      <div className="font-bold">Augmentin 1g × 1</div>
                      {receipt.showBarcodeOnItems && (
                        <div className="font-mono text-[0.8em] text-slate-500">
                          628100000205
                        </div>
                      )}
                    </div>
                    <span className="font-mono font-bold">68.00</span>
                  </div>
                </div>
                <div className="border-t border-dashed border-slate-400 my-1" />
                {receipt.showItemDiscount && (
                  <div className="flex justify-between text-[0.85em] text-slate-600">
                    <span>الخصم (5%)</span>
                    <span className="font-mono">{format(-5)}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-[1.08em]">
                  <span>الصافي للدفع</span>
                  <span className="font-mono">{format(95)}</span>
                </div>
                {receiptFooter && (
                  <>
                    <div className="border-t border-dashed border-slate-400 my-1" />
                    <div className="text-center text-[0.82em] text-slate-600">
                      {receiptFooter}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* معاينة ملصق الجرعة (متفاعلة مع المقاس والخط والهامش والإزاحة والعناصر الـ 7) */}
            {activeTab === "DOSAGE" && (
              <div className="flex flex-col items-center gap-3">
                <div className="text-[10.5px] text-slate-500 font-mono">
                  الخط: {Math.round(dosageScale * 100)}% • إزاحة: X{" "}
                  {dosage.offsetXMm >= 0 ? "+" : ""}
                  {dosage.offsetXMm} / Y {dosage.offsetYMm >= 0 ? "+" : ""}
                  {dosage.offsetYMm} مم
                </div>
                <div
                  style={{
                    width: `${Math.round(dosage.widthMm * 5)}px`,
                    height: `${Math.round(dosage.heightMm * 5)}px`,
                    padding: `${Math.round(dosage.marginMm * 4.5)}px`,
                  }}
                  className="bg-white text-black rounded-md border-2 border-slate-500 shadow-xl select-none overflow-hidden"
                >
                  <div
                    style={{
                      transform: `translate(${dosage.offsetXMm * 2}px, ${dosage.offsetYMm * 2}px)`,
                    }}
                    className="w-full h-full flex flex-col justify-between transition-transform"
                  >
                    {(dosage.showPharmacyName || dosage.showDispensedDate) && (
                      <div
                        style={{
                          fontSize: `${(9.5 * dosageScale).toFixed(1)}px`,
                        }}
                        className="flex items-center justify-between border-b border-black pb-0.5 font-bold leading-none"
                      >
                        <span className="truncate max-w-[70%]">
                          {dosage.showPharmacyName ? pharmacyName : ""}
                        </span>
                        {dosage.showDispensedDate && (
                          <span className="font-mono" dir="ltr">
                            {todayIso}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="leading-tight">
                      <div
                        style={{
                          fontSize: `${(11.5 * dosageScale).toFixed(1)}px`,
                        }}
                        className="font-extrabold truncate"
                      >
                        Augmentin 1g Tab
                      </div>
                      {dosage.showSecondaryTitle && (
                        <div
                          style={{
                            fontSize: `${(9.5 * dosageScale).toFixed(1)}px`,
                          }}
                          className="font-semibold text-neutral-800 truncate"
                        >
                          أوجمنتين 1غ مضغوطات
                        </div>
                      )}
                      {dosage.showScientificName && (
                        <div
                          style={{
                            fontSize: `${(8.5 * dosageScale).toFixed(1)}px`,
                          }}
                          className="text-neutral-700 truncate font-mono"
                          dir="ltr"
                        >
                          AMOXICILLIN + CLAVULANIC ACID
                        </div>
                      )}
                    </div>

                    <div className="border border-black rounded px-1.5 py-0.5 text-center leading-snug">
                      <div
                        style={{
                          fontSize: `${(11.5 * dosageScale).toFixed(1)}px`,
                        }}
                        className="font-extrabold truncate"
                      >
                        قرص واحد كل 12 ساعة
                      </div>
                      <div
                        style={{
                          fontSize: `${(9.2 * dosageScale).toFixed(1)}px`,
                        }}
                        className="font-bold truncate"
                      >
                        بعد الطعام • لمدة 7 أيام
                      </div>
                    </div>

                    {dosage.showColdChainBanner && (
                      <div
                        style={{
                          fontSize: `${(8.8 * dosageScale).toFixed(1)}px`,
                        }}
                        className="bg-black text-white font-extrabold text-center py-0.5 px-1 rounded-sm truncate"
                      >
                        ❄ يُحفظ بالبراد (2–8°م) — لا يُجمّد
                      </div>
                    )}

                    <div
                      style={{
                        fontSize: `${(8.5 * dosageScale).toFixed(1)}px`,
                      }}
                      className="flex items-center justify-between gap-1 border-t border-black pt-0.5 font-semibold leading-none"
                    >
                      <span className="truncate">المريض: اختبار معايرة</span>
                      {dosageFooterLeft && (
                        <span className="shrink-0 font-mono" dir="ltr">
                          {dosageFooterLeft}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* معاينة ملصق الباركود (إصلاح حجم الخط + سطر الجرعة + الإزاحة) */}
            {activeTab === "BARCODE" && (
              <div className="flex flex-col items-center gap-3">
                <div className="text-[10.5px] text-slate-500 font-mono">
                  الخط: {Math.round(barcodeScale * 100)}% • إزاحة: X{" "}
                  {barcode.offsetXMm >= 0 ? "+" : ""}
                  {barcode.offsetXMm} / Y {barcode.offsetYMm >= 0 ? "+" : ""}
                  {barcode.offsetYMm} مم
                </div>
                <div
                  style={{
                    width: `${barcode.widthMm}mm`,
                    height: `${barcode.heightMm}mm`,
                    padding: `${barcode.marginMm}mm`,
                    transform: "scale(1.45)",
                  }}
                  className="bg-white text-slate-950 rounded-sm border border-slate-400 shadow-xl overflow-hidden my-7"
                >
                  <div
                    style={{
                      transform: `translate(${barcode.offsetXMm}mm, ${barcode.offsetYMm}mm)`,
                    }}
                    className="w-full h-full flex flex-col justify-between items-center transition-transform"
                  >
                    {barcode.showPharmacyName && (
                      <div
                        style={{
                          fontSize: `${(6.2 * barcodeScale).toFixed(2)}pt`,
                        }}
                        className="w-full flex justify-between font-bold border-b border-slate-400 pb-[0.25mm] leading-tight"
                      >
                        <span className="truncate">{pharmacyName}</span>
                        <span className="shrink-0">علبة</span>
                      </div>
                    )}

                    <div
                      style={{
                        fontSize: `${(7.4 * barcodeScale).toFixed(2)}pt`,
                      }}
                      className="font-extrabold truncate w-full text-center leading-tight"
                    >
                      Panadol Extra 500mg
                    </div>

                    <svg
                      viewBox={`0 0 ${barcodeRects.totalWidth} 36`}
                      className={`w-full ${barcode.showDosageLine ? "h-[5.4mm]" : "h-[7mm]"}`}
                      preserveAspectRatio="none"
                    >
                      {barcodeRects.rects.map((r, idx) => (
                        <rect
                          key={idx}
                          x={r.x}
                          y={0}
                          width={r.width}
                          height={36}
                          fill="#000"
                        />
                      ))}
                    </svg>

                    {barcode.showBarcodeNumber && (
                      <div
                        style={{
                          fontSize: `${(5.8 * barcodeScale).toFixed(2)}pt`,
                        }}
                        className="font-mono font-bold leading-none"
                      >
                        {sampleBarcode}
                      </div>
                    )}

                    {barcode.showDosageLine && (
                      <div
                        style={{
                          fontSize: `${(5.6 * barcodeScale).toFixed(2)}pt`,
                        }}
                        className="w-full text-center font-bold text-slate-900 truncate leading-tight"
                      >
                        قرصان عند اللزوم كل 6 ساعات
                      </div>
                    )}

                    {(barcode.showPrice || barcode.showExpiry) && (
                      <div
                        style={{
                          fontSize: `${(5.9 * barcodeScale).toFixed(2)}pt`,
                        }}
                        className="w-full flex justify-between font-bold border-t border-dashed border-slate-400 pt-[0.25mm] leading-tight"
                      >
                        <span>
                          {barcode.showPrice ? `السعر: ${format(16)}` : ""}
                        </span>
                        <span className="font-mono" dir="ltr">
                          {barcode.showExpiry ? "EXP: 2028-06" : ""}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* أزرار الاختبار الفوري الموحّدة */}
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            {activeTab === "RECEIPT" && (
              <>
                <button
                  type="button"
                  disabled={isTestingSilent || !receipt.printerName.trim()}
                  onClick={() => void handleTestReceiptSilent()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Zap className="w-4 h-4" />
                  {isTestingSilent ? "جاري الإرسال..." : "اختبار صامت مباشر"}
                </button>
                <button
                  type="button"
                  onClick={handleTestReceiptDialog}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة بالحوار
                </button>
              </>
            )}

            {activeTab === "DOSAGE" && (
              <>
                <button
                  type="button"
                  disabled={isTestingSilent || !dosage.printerName.trim()}
                  onClick={() => void handleTestDosageLabel(true)}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Crosshair className="w-4 h-4" />
                  {isTestingSilent ? "جاري المعايرة..." : "ملصق معايرة صامت"}
                </button>
                <button
                  type="button"
                  disabled={isTestingSilent}
                  onClick={() => void handleTestDosageLabel(false)}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-sky-300 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  معايرة بالحوار
                </button>
              </>
            )}

            {activeTab === "BARCODE" && (
              <>
                <button
                  type="button"
                  disabled={isTestingSilent || !barcode.printerName.trim()}
                  onClick={() => void handleTestBarcodeSilent()}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Crosshair className="w-4 h-4" />
                  {isTestingSilent
                    ? "جاري المعايرة..."
                    : "ملصق باركود معايرة صامت"}
                </button>
                <button
                  type="button"
                  onClick={handleTestBarcodeDialog}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-indigo-300 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  طباعة بالحوار
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
