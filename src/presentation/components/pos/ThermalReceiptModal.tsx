import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  UnifiedReceiptTemplateSettings,
} from "../../../domain/entities";
import {
  InvoiceEntity,
  getInvoicePaymentModeLabel,
  resolveInvoicePaymentBreakdown,
} from "../../../domain/entities/Invoice";
import { usePosStore } from "../../../application/store/usePosStore";
import { printThermalReceipt } from "../../../infrastructure/tauri/printer";
import {
  DEFAULT_PRINT_PREFERENCES,
  ThermalReceiptConfig,
  buildInvoiceReceiptHtml,
  printHtmlDocument,
} from "../../../domain/utils/printTemplates";
import { ReceiptCustomizeBar } from "./receipt/ReceiptCustomizeBar";
import { ReceiptPreviewPane } from "./receipt/ReceiptPreviewPane";
import { Printer, Receipt, RotateCcw, Save, Tag, X, Zap } from "lucide-react";

interface Props {
  invoice: InvoiceEntity | null;
  onClose: () => void;
  onOpenDosageLabels?: (invoice: InvoiceEntity) => void;
}

const toLegacyReceiptConfig = (
  cfg: UnifiedReceiptTemplateSettings,
): ThermalReceiptConfig => ({
  ...DEFAULT_PRINT_PREFERENCES.receipt,
  paperWidthMm: cfg.paperWidthMm,
  marginMm: cfg.marginMm,
  fontScale: cfg.fontScale,
  showPharmacyHeader: cfg.showPharmacyHeader,
  showPhone: cfg.showPhone,
  showCashierName: cfg.showCashierName,
  showItemDiscount: cfg.showItemDiscount,
  showBarcodeOnItems: cfg.showBarcodeOnItems,
});

export const ThermalReceiptModal: React.FC<Props> = ({
  invoice,
  onClose,
  onOpenDosageLabels,
}) => {
  const { settings, currentUser, updatePharmacySettings, setNotification } =
    usePosStore();

  const canManageSettings =
    currentUser?.permissions.canManageSettingsAndBackup ?? false;

  const savedReceiptSettings = useMemo<UnifiedReceiptTemplateSettings>(
    () =>
      settings.printTemplates?.receipt ??
      DEFAULT_UNIFIED_PRINT_SETTINGS.receipt,
    [settings.printTemplates?.receipt],
  );

  const targetPrinterName = (
    savedReceiptSettings.printerName ||
    settings.thermalPrinterName ||
    ""
  ).trim();

  const [localReceipt, setLocalReceipt] =
    useState<UnifiedReceiptTemplateSettings>(savedReceiptSettings);
  const [isPrinting, setIsPrinting] = useState(false);
  const [showQuickCustomize, setShowQuickCustomize] = useState(false);

  // منع تكرار الطباعة الصامتة التلقائية لنفس الفاتورة
  const autoPrintedInvoiceIdRef = useRef<string | null>(null);

  // مزامنة إعدادات الفاتورة المحفوظة في SQLite عند فتح فاتورة جديدة
  useEffect(() => {
    if (!invoice) return;
    setLocalReceipt(savedReceiptSettings);
    setShowQuickCustomize(false);
  }, [invoice, savedReceiptSettings]);

  const hasTempChanges = useMemo(
    () => JSON.stringify(localReceipt) !== JSON.stringify(savedReceiptSettings),
    [localReceipt, savedReceiptSettings],
  );

  const legacyReceiptConfig = useMemo(
    () => toLegacyReceiptConfig(localReceipt),
    [localReceipt],
  );

  const resolvedFooter = settings.receiptFooter?.trim() || "";

  // طباعة الإيصال بالمقاس والتنسيق المحدد عبر قالب HTML معزول
  const handlePrintReceiptFormatted = useCallback(() => {
    if (!invoice) return;
    const { cashAmount, creditAmount } =
      resolveInvoicePaymentBreakdown(invoice);

    const html = buildInvoiceReceiptHtml({
      invoiceId: invoice.id,
      createdAt: invoice.createdAt,
      customerName: invoice.customerName || "عميل نقدي",
      typeLabel: invoice.type === "SALE" ? "مبيعات" : "مرتجع",
      paymentLabel: getInvoicePaymentModeLabel(invoice.paymentMode),
      pharmacyName: settings.pharmacyName,
      address: settings.address,
      phone: settings.phone,
      taxNumber: settings.taxNumber,
      cashierName: invoice.performedByName || currentUser?.name,
      items: invoice.items.map((item) => ({
        name: item.product.name,
        unitLabel: item.unit === "pack" ? "علبة" : "شريط",
        barcode: item.product.barcode,
        qty: item.qty,
        unitPrice: item.unitPrice,
      })),
      subtotal: invoice.subtotal,
      discountPercent: invoice.discountPercent,
      totalAmount: invoice.totalAmount,
      cashPaidAmount: cashAmount,
      creditAmount,
      footerText: resolvedFooter,
      currencySymbol: settings.currencySymbol,
      config: legacyReceiptConfig,
    });
    printHtmlDocument(html);
  }, [
    invoice,
    settings.pharmacyName,
    settings.address,
    settings.phone,
    settings.taxNumber,
    settings.currencySymbol,
    currentUser?.name,
    resolvedFooter,
    legacyReceiptConfig,
  ]);

  const handleSilentDirectPrint = useCallback(async () => {
    if (!invoice || isPrinting) return;
    setIsPrinting(true);
    try {
      const ok = await printThermalReceipt(invoice, localReceipt);
      if (ok) {
        setNotification({
          type: "success",
          message: `تم إرسال الإيصال (${invoice.id}) بالطباعة الصامتة الفورية إلى الطابعة (${targetPrinterName}).`,
        });
        onClose();
      } else {
        // الرجوع الآمن لطباعة القالب المعزول عند عدم توفر الطابعة الفعلية
        handlePrintReceiptFormatted();
      }
    } finally {
      setIsPrinting(false);
    }
  }, [
    invoice,
    isPrinting,
    localReceipt,
    targetPrinterName,
    setNotification,
    onClose,
    handlePrintReceiptFormatted,
  ]);

  // اختصارات لوحة المفاتيح: Esc للإغلاق، Ctrl+Enter للطباعة الفورية
  useEffect(() => {
    if (!invoice) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void handleSilentDirectPrint();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [invoice, onClose, handleSilentDirectPrint]);

  // الطباعة الصامتة التلقائية عند تعطيل خيار "معاينة سريعة قبل الطباعة" في SQLite
  useEffect(() => {
    if (!invoice) return;
    if (autoPrintedInvoiceIdRef.current === invoice.id) return;
    if (savedReceiptSettings.autoPreviewBeforePrint) return;

    autoPrintedInvoiceIdRef.current = invoice.id;
    let cancelled = false;

    void (async () => {
      setIsPrinting(true);
      const ok = await printThermalReceipt(invoice, savedReceiptSettings);
      if (cancelled) return;
      setIsPrinting(false);

      if (ok) {
        setNotification({
          type: "success",
          message: `تم إرسال الإيصال (${invoice.id}) بالطباعة الصامتة الفورية إلى الطابعة (${targetPrinterName}).`,
        });
        onClose();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    invoice,
    savedReceiptSettings,
    targetPrinterName,
    onClose,
    setNotification,
  ]);

  if (!invoice) return null;

  const handleUpdateTempReceipt = (patch: Partial<ThermalReceiptConfig>) => {
    setLocalReceipt((prev) => ({
      ...prev,
      ...(patch.paperWidthMm !== undefined
        ? { paperWidthMm: patch.paperWidthMm === 58 ? 58 : 80 }
        : {}),
      ...(patch.marginMm !== undefined ? { marginMm: patch.marginMm } : {}),
      ...(patch.fontScale !== undefined ? { fontScale: patch.fontScale } : {}),
      ...(patch.showPharmacyHeader !== undefined
        ? { showPharmacyHeader: patch.showPharmacyHeader }
        : {}),
      ...(patch.showPhone !== undefined ? { showPhone: patch.showPhone } : {}),
      ...(patch.showCashierName !== undefined
        ? { showCashierName: patch.showCashierName }
        : {}),
      ...(patch.showItemDiscount !== undefined
        ? { showItemDiscount: patch.showItemDiscount }
        : {}),
      ...(patch.showBarcodeOnItems !== undefined
        ? { showBarcodeOnItems: patch.showBarcodeOnItems }
        : {}),
    }));
  };

  const handleSaveAsDefault = () => {
    if (!canManageSettings) return;
    const baseTemplates =
      settings.printTemplates ?? DEFAULT_UNIFIED_PRINT_SETTINGS;
    updatePharmacySettings({
      ...settings,
      thermalPrinterName: localReceipt.printerName || targetPrinterName,
      printTemplates: {
        ...baseTemplates,
        receipt: localReceipt,
      },
    });
    setNotification({
      type: "success",
      message: "تم حفظ إعدادات قالب الفاتورة كافتراضي في قاعدة البيانات.",
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 text-xs"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* الترويسة */}
        <div className="p-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-extrabold">
              <Receipt className="w-3.5 h-3.5" />
              الإيصال الحراري (رول {localReceipt.paperWidthMm} مم)
            </span>
            <span className="text-[10.5px] text-slate-400 font-mono truncate">
              {targetPrinterName || "حوار الطباعة"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {hasTempChanges && (
              <button
                type="button"
                onClick={() => setLocalReceipt(savedReceiptSettings)}
                title="استعادة الإعدادات المحفوظة"
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10.5px] inline-flex items-center gap-1 transition"
              >
                <RotateCcw className="w-3 h-3" />
                استعادة
              </button>
            )}
            {hasTempChanges && canManageSettings && (
              <button
                type="button"
                onClick={handleSaveAsDefault}
                className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-bold text-[10.5px] inline-flex items-center gap-1 transition"
              >
                <Save className="w-3 h-3" />
                حفظ كافتراضي
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="إغلاق (Esc)"
              className="text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 p-1.5 rounded-lg transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* شريط التخصيص السريع المؤقت للفاتورة */}
        <ReceiptCustomizeBar
          activeTab="RECEIPT"
          receiptConfig={legacyReceiptConfig}
          labelConfig={DEFAULT_PRINT_PREFERENCES.label}
          showQuickCustomize={showQuickCustomize}
          onToggleQuickCustomize={() => setShowQuickCustomize((prev) => !prev)}
          onUpdateReceiptConfig={handleUpdateTempReceipt}
          onSelectLabelPreset={() => {}}
        />

        {/* معاينة الفاتورة الحرارية */}
        <div className="p-5 bg-slate-950 flex-1 overflow-y-auto scrollbar-auto-hide flex flex-col items-center">
          <ReceiptPreviewPane
            invoice={invoice}
            receiptConfig={legacyReceiptConfig}
            pharmacyName={settings.pharmacyName}
            address={settings.address}
            phone={settings.phone}
            taxNumber={settings.taxNumber}
            cashierName={invoice.performedByName || currentUser?.name}
            footerText={resolvedFooter}
          />
        </div>

        {/* أزرار الطباعة وفتح ملصقات الجرعات الموحّدة */}
        <div className="p-3.5 bg-slate-950/90 border-t border-slate-800 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleSilentDirectPrint()}
            disabled={isPrinting}
            className="flex-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 shadow-lg transition"
          >
            <Zap className="w-4 h-4" />
            {isPrinting
              ? "جاري الإرسال للطابعة..."
              : `طباعة صامتة (${targetPrinterName || "افتراضي"}) • Ctrl+Enter`}
          </button>

          <button
            type="button"
            onClick={handlePrintReceiptFormatted}
            title={`طباعة بالحوار (رول ${localReceipt.paperWidthMm} مم)`}
            className="px-3 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold rounded-xl flex items-center gap-1 transition"
          >
            <Printer className="w-4 h-4" />
          </button>

          {onOpenDosageLabels && invoice.type === "SALE" && (
            <button
              type="button"
              onClick={() => onOpenDosageLabels(invoice)}
              title="فتح نافذة ملصقات الجرعات الحرارية الموحّدة"
              className="px-3.5 py-2.5 bg-sky-600/20 hover:bg-sky-600 border border-sky-500/60 text-sky-200 hover:text-white font-bold rounded-xl flex items-center gap-1.5 transition"
            >
              <Tag className="w-4 h-4" />
              <span>ملصقات الجرعات</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
