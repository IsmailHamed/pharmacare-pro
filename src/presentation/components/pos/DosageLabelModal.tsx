import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Minus,
  Plus,
  Printer,
  Save,
  Snowflake,
  Tag,
  User,
  X,
  Zap,
} from "lucide-react";
import {
  CartItemEntity,
  DEFAULT_UNIFIED_PRINT_SETTINGS,
  DosageLabelDraft,
  DosageLabelPresetId,
  DosageLabelPrintOptions,
  DosageLabelSize,
  InvoiceEntity,
  ProductEntity,
} from "../../../domain/entities";
import { usePosStore } from "../../../application/store/usePosStore";
import {
  DOSAGE_DURATION_PRESETS,
  DOSAGE_EXTRA_INSTRUCTIONS,
  DOSAGE_TIMING_OPTIONS,
  createDosageLabelDraftFromProduct,
  createDosageLabelDraftsFromCart,
  createDosageLabelDraftsFromInvoice,
  getPresetsForProduct,
} from "../../../application/helpers/dosagePresets";
import {
  DOSAGE_LABEL_SPECS,
  printDosageLabels,
  printDosageLabelsSilent,
} from "../../../infrastructure/tauri/dosageLabelPrinter";
import { ColdChainBadge } from "../common/ColdChainBadge";

interface DosageLabelModalProps {
  isOpen: boolean;
  onClose: () => void;
  invoice?: InvoiceEntity | null;
  cart?: CartItemEntity[];
  singleProduct?: ProductEntity | null;
  customerName?: string;
  onSaveDefaultDosage?: (
    productId: string,
    dosageText: string,
  ) => Promise<void>;
}

const LABEL_SIZES: {
  id: DosageLabelSize;
  widthMm: number;
  heightMm: number;
}[] = [
  { id: "50x30", widthMm: 50, heightMm: 30 },
  { id: "50x25", widthMm: 50, heightMm: 25 },
  { id: "40x25", widthMm: 40, heightMm: 25 },
  { id: "60x40", widthMm: 60, heightMm: 40 },
];

const formatDimText = (w: number, h: number): string =>
  `\u200E${w} × ${h}\u200E مم`;

export const DosageLabelModal: React.FC<DosageLabelModalProps> = ({
  isOpen,
  onClose,
  invoice,
  cart,
  singleProduct,
  customerName,
  onSaveDefaultDosage,
}) => {
  const { settings, products, setNotification } = usePosStore();

  const dosageSettings = useMemo(
    () =>
      settings.printTemplates?.dosage ?? DEFAULT_UNIFIED_PRINT_SETTINGS.dosage,
    [settings.printTemplates?.dosage],
  );

  const dedicatedPrinterName = (dosageSettings.printerName || "").trim();
  const hasDedicatedSilentPrinter = Boolean(dedicatedPrinterName);

  const [drafts, setDrafts] = useState<DosageLabelDraft[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labelSize, setLabelSize] = useState<DosageLabelPresetId>(
    dosageSettings.preset,
  );
  const [showSecondaryTitle, setShowSecondaryTitle] = useState<boolean>(
    dosageSettings.showSecondaryTitle,
  );
  const [showScientificName, setShowScientificName] = useState<boolean>(
    dosageSettings.showScientificName,
  );
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSavingDefault, setIsSavingDefault] = useState(false);

  // بناء مسودات الملصقات ومزامنة إعدادات القالب عند فتح النافذة
  useEffect(() => {
    if (!isOpen) return;

    let initialDrafts: DosageLabelDraft[] = [];
    if (invoice) {
      initialDrafts = createDosageLabelDraftsFromInvoice(invoice);
    } else if (singleProduct) {
      initialDrafts = [
        createDosageLabelDraftFromProduct(singleProduct, {
          patientName: customerName,
          copies: 1,
        }),
      ];
    } else if (cart && cart.length > 0) {
      initialDrafts = createDosageLabelDraftsFromCart(cart, customerName);
    }

    setDrafts(initialDrafts);
    setSelectedId(initialDrafts[0]?.id ?? null);
    setLabelSize(dosageSettings.preset);
    setShowSecondaryTitle(dosageSettings.showSecondaryTitle);
    setShowScientificName(dosageSettings.showScientificName);
  }, [
    isOpen,
    invoice,
    cart,
    singleProduct,
    customerName,
    dosageSettings.preset,
    dosageSettings.showSecondaryTitle,
    dosageSettings.showScientificName,
  ]);

  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === selectedId) ?? drafts[0] ?? null,
    [drafts, selectedId],
  );

  const activeProduct = useMemo(() => {
    if (!activeDraft) return null;
    if (singleProduct && singleProduct.id === activeDraft.productId) {
      return singleProduct;
    }
    const fromStore = products.find((p) => p.id === activeDraft.productId);
    if (fromStore) return fromStore;
    const fromInvoice = invoice?.items.find(
      (i) => i.product.id === activeDraft.productId,
    )?.product;
    if (fromInvoice) return fromInvoice;
    return (
      cart?.find((i) => i.product.id === activeDraft.productId)?.product ?? null
    );
  }, [activeDraft, products, singleProduct, invoice, cart]);

  const activePresets = useMemo(() => {
    if (activeProduct) return getPresetsForProduct(activeProduct);
    if (!activeDraft) return [];
    return getPresetsForProduct({
      name: activeDraft.primaryTitle,
      secondaryName: activeDraft.secondaryTitle,
      scientificName: activeDraft.scientificName || "",
    });
  }, [activeProduct, activeDraft]);

  const totalLabelsCount = useMemo(
    () => drafts.reduce((sum, d) => sum + Math.max(0, d.copies || 0), 0),
    [drafts],
  );

  const handlePrint = useCallback(
    async (silentMode = false) => {
      if (totalLabelsCount === 0 || isPrinting) return;
      setIsPrinting(true);
      try {
        const isCustom = labelSize === "custom";
        const selectedSpec = !isCustom ? DOSAGE_LABEL_SPECS[labelSize] : null;
        const options: DosageLabelPrintOptions = {
          size: labelSize,
          widthMm: selectedSpec ? selectedSpec.widthMm : dosageSettings.widthMm,
          heightMm: selectedSpec
            ? selectedSpec.heightMm
            : dosageSettings.heightMm,
          marginMm:
            !isCustom && labelSize !== dosageSettings.preset && selectedSpec
              ? selectedSpec.paddingMm
              : dosageSettings.marginMm,
          fontScale: dosageSettings.fontScale,
          offsetXMm: dosageSettings.offsetXMm,
          offsetYMm: dosageSettings.offsetYMm,
          showPharmacyName: dosageSettings.showPharmacyName,
          showPharmacyPhone: dosageSettings.showPharmacyPhone,
          showDispensedDate: dosageSettings.showDispensedDate,
          showSecondaryTitle,
          showScientificName,
          showExpiryDate: dosageSettings.showExpiryDate,
          showColdChainBanner: dosageSettings.showColdChainBanner,
          pharmacyName: settings.pharmacyName,
          pharmacyPhone: settings.phone,
        };

        const result = silentMode
          ? await printDosageLabelsSilent(
              drafts,
              dedicatedPrinterName || settings.thermalPrinterName,
              options,
            )
          : await printDosageLabels(drafts, options);

        setNotification({
          type: result.ok ? "success" : "error",
          message: result.message,
        });

        if (result.ok) {
          onClose();
        }
      } finally {
        setIsPrinting(false);
      }
    },
    [
      totalLabelsCount,
      isPrinting,
      labelSize,
      dosageSettings,
      showSecondaryTitle,
      showScientificName,
      settings.pharmacyName,
      settings.phone,
      settings.thermalPrinterName,
      dedicatedPrinterName,
      drafts,
      setNotification,
      onClose,
    ],
  );

  // اختصارات لوحة المفاتيح: Esc للإغلاق، Ctrl+Enter للطباعة الفورية
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void handlePrint(hasDedicatedSilentPrinter);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose, handlePrint, hasDedicatedSilentPrinter]);

  if (!isOpen) return null;

  const updateDraft = (
    draftId: string,
    patch: Partial<DosageLabelDraft>,
  ): void => {
    setDrafts((prev) =>
      prev.map((item) => (item.id === draftId ? { ...item, ...patch } : item)),
    );
  };

  const applyPatientNameToAll = (name: string): void => {
    setDrafts((prev) => prev.map((item) => ({ ...item, patientName: name })));
  };

  const adjustCopies = (draftId: string, delta: number): void => {
    setDrafts((prev) =>
      prev.map((item) => {
        if (item.id !== draftId) return item;
        const next = Math.max(0, Math.min(20, (item.copies || 0) + delta));
        return { ...item, copies: next };
      }),
    );
  };

  const handleSaveAsDefaultDosage = async () => {
    if (
      !activeDraft ||
      !onSaveDefaultDosage ||
      !activeDraft.dosageText.trim() ||
      isSavingDefault
    ) {
      return;
    }
    setIsSavingDefault(true);
    try {
      await onSaveDefaultDosage(
        activeDraft.productId,
        activeDraft.dosageText.trim(),
      );
      setNotification({
        type: "success",
        message: `تم حفظ الجرعة الافتراضية للصنف (${activeDraft.primaryTitle}).`,
      });
    } finally {
      setIsSavingDefault(false);
    }
  };

  const activeSpec =
    labelSize !== "custom" ? DOSAGE_LABEL_SPECS[labelSize] : null;
  const activeWidthMm = activeSpec
    ? activeSpec.widthMm
    : dosageSettings.widthMm;
  const activeHeightMm = activeSpec
    ? activeSpec.heightMm
    : dosageSettings.heightMm;
  const activeMarginMm =
    activeSpec && labelSize !== dosageSettings.preset
      ? activeSpec.paddingMm
      : dosageSettings.marginMm;
  const activeSizeLabel = formatDimText(activeWidthMm, activeHeightMm);

  const previewWidthPx = Math.round(activeWidthMm * 5.2);
  const previewHeightPx = Math.round(activeHeightMm * 5.2);
  const previewScale = dosageSettings.fontScale;

  const previewTimingLine = activeDraft
    ? [activeDraft.timingNote?.trim(), activeDraft.durationText?.trim()]
        .filter(Boolean)
        .join(" • ")
    : "";

  const previewHasDistinctSecondary = Boolean(
    activeDraft &&
    showSecondaryTitle &&
    activeDraft.secondaryTitle?.trim() &&
    activeDraft.secondaryTitle.trim().toLowerCase() !==
      activeDraft.primaryTitle.trim().toLowerCase(),
  );

  const previewFooterLeft = activeDraft
    ? [
        dosageSettings.showExpiryDate && activeDraft.expiryDate?.trim()
          ? `EXP:${activeDraft.expiryDate.trim()}`
          : "",
        dosageSettings.showPharmacyPhone && settings.phone?.trim()
          ? settings.phone.trim()
          : "",
      ]
        .filter(Boolean)
        .join(" | ")
    : "";

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 text-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-slate-900 border border-slate-700/90 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* الترويسة */}
        <div className="px-5 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-300 font-extrabold">
              <Tag className="w-4 h-4" />
              طباعة ملصقات الجرعات الحرارية
            </span>
            {invoice && (
              <span className="text-[11px] text-slate-400 font-mono">
                فاتورة: {invoice.id}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center bg-slate-900 border border-slate-700 rounded-lg p-0.5 flex-wrap">
              {LABEL_SIZES.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() => setLabelSize(sz.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    labelSize === sz.id
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {formatDimText(sz.widthMm, sz.heightMm)}
                </button>
              ))}
              {dosageSettings.preset === "custom" && (
                <button
                  type="button"
                  onClick={() => setLabelSize("custom")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    labelSize === "custom"
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  مخصص (
                  {formatDimText(
                    dosageSettings.widthMm,
                    dosageSettings.heightMm,
                  )}
                  )
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              title="إغلاق (Esc)"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* المحتوى الرئيسي */}
        {drafts.length === 0 ? (
          <div className="p-10 text-center text-slate-400">
            لا توجد أصناف جاهزة لتوليد ملصقات الجرعات حالياً.
          </div>
        ) : (
          <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            {/* العمود الأيمن: قائمة الأصناف وعدد النسخ */}
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-l border-slate-800 bg-slate-950/50 overflow-y-auto p-3 space-y-2">
              <div className="flex items-center justify-between px-1 pb-1 text-[11px] text-slate-400 font-bold">
                <span>أصناف الوصفة ({drafts.length})</span>
                <span className="text-sky-300">
                  إجمالي الملصقات: {totalLabelsCount}
                </span>
              </div>

              {drafts.map((item) => {
                const isSelected = activeDraft?.id === item.id;
                const isEnabled = item.copies > 0;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`p-2.5 rounded-xl border cursor-pointer transition space-y-2 ${
                      isSelected
                        ? "bg-sky-950/40 border-sky-500/70"
                        : "bg-slate-900/70 border-slate-800 hover:border-slate-700"
                    } ${!isEnabled ? "opacity-55" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-100 truncate">
                          {item.primaryTitle}
                        </div>
                        {item.secondaryTitle && (
                          <div className="text-[10.5px] text-sky-300/80 truncate">
                            {item.secondaryTitle}
                          </div>
                        )}
                      </div>
                      {item.isColdChain && <ColdChainBadge size="xs" compact />}
                    </div>

                    <div className="text-[11px] text-amber-300/90 truncate">
                      {item.dosageText || "—"}
                    </div>

                    <div
                      className="flex items-center justify-between pt-1 border-t border-slate-800/80"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          updateDraft(item.id, {
                            copies: isEnabled ? 0 : 1,
                          })
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold border transition ${
                          isEnabled
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        {isEnabled ? "مُفعّل" : "مُستبعد"}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] text-slate-400">
                          النسخ:
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustCopies(item.id, -1)}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-5 text-center font-mono font-bold text-white">
                          {item.copies}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustCopies(item.id, 1)}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* العمود الأيسر: محرر الجرعة + المعاينة الحية */}
            {activeDraft && (
              <div className="lg:col-span-8 overflow-y-auto p-4 space-y-4">
                {/* المعاينة الحية بالمقاس والتنسيق الموحّد */}
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col items-center gap-2.5">
                  <div className="w-full flex items-center justify-between text-[11px] text-slate-400 flex-wrap gap-2">
                    <span className="font-bold text-slate-300">
                      معاينة الملصق الحراري — {activeSizeLabel} (الخط{" "}
                      {Math.round(previewScale * 100)}%)
                    </span>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showSecondaryTitle}
                          onChange={(e) =>
                            setShowSecondaryTitle(e.target.checked)
                          }
                        />
                        <span>الاسم الثانوي</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={showScientificName}
                          onChange={(e) =>
                            setShowScientificName(e.target.checked)
                          }
                        />
                        <span>المادة الفعالة</span>
                      </label>
                    </div>
                  </div>

                  {/* بطاقة الملصق البيضاء المطابقة للطباعة */}
                  <div
                    style={{
                      width: `${previewWidthPx}px`,
                      height: `${previewHeightPx}px`,
                      padding: `${Math.round(activeMarginMm * 4.5)}px`,
                    }}
                    className="bg-white text-black rounded-md border-2 border-slate-600 shadow-lg select-none overflow-hidden"
                  >
                    <div
                      style={{
                        transform: `translate(${dosageSettings.offsetXMm * 2}px, ${dosageSettings.offsetYMm * 2}px)`,
                      }}
                      className="w-full h-full flex flex-col justify-between"
                    >
                      {(dosageSettings.showPharmacyName ||
                        dosageSettings.showDispensedDate) && (
                        <div
                          style={{
                            fontSize: `${(9.5 * previewScale).toFixed(1)}px`,
                          }}
                          className="flex items-center justify-between border-b border-black pb-0.5 font-bold leading-none"
                        >
                          <span className="truncate max-w-[70%]">
                            {dosageSettings.showPharmacyName
                              ? settings.pharmacyName || "صيدلية فارماكير"
                              : ""}
                          </span>
                          {dosageSettings.showDispensedDate && (
                            <span className="font-mono" dir="ltr">
                              {activeDraft.dispensedDate}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="leading-tight">
                        <div
                          style={{
                            fontSize: `${(11.5 * previewScale).toFixed(1)}px`,
                          }}
                          className="font-extrabold truncate"
                        >
                          {activeDraft.primaryTitle}
                        </div>
                        {previewHasDistinctSecondary && (
                          <div
                            style={{
                              fontSize: `${(9.5 * previewScale).toFixed(1)}px`,
                            }}
                            className="font-semibold text-neutral-800 truncate"
                          >
                            {activeDraft.secondaryTitle}
                          </div>
                        )}
                        {showScientificName && activeDraft.scientificName && (
                          <div
                            style={{
                              fontSize: `${(8.5 * previewScale).toFixed(1)}px`,
                            }}
                            className="text-neutral-700 truncate font-mono"
                            dir="ltr"
                          >
                            {activeDraft.scientificName}
                          </div>
                        )}
                      </div>

                      <div className="border border-black rounded px-1.5 py-0.5 text-center leading-snug">
                        <div
                          style={{
                            fontSize: `${(11.8 * previewScale).toFixed(1)}px`,
                          }}
                          className="font-extrabold truncate"
                        >
                          {activeDraft.dosageText || "حسب إرشادات الطبيب"}
                        </div>
                        {previewTimingLine && (
                          <div
                            style={{
                              fontSize: `${(9.4 * previewScale).toFixed(1)}px`,
                            }}
                            className="font-bold truncate"
                          >
                            {previewTimingLine}
                          </div>
                        )}
                        {activeDraft.extraInstructions?.trim() && (
                          <div
                            style={{
                              fontSize: `${(8.8 * previewScale).toFixed(1)}px`,
                            }}
                            className="font-semibold truncate"
                          >
                            {activeDraft.extraInstructions}
                          </div>
                        )}
                      </div>

                      {activeDraft.isColdChain &&
                        dosageSettings.showColdChainBanner && (
                          <div
                            style={{
                              fontSize: `${(8.8 * previewScale).toFixed(1)}px`,
                            }}
                            className="bg-black text-white font-extrabold text-center py-0.5 px-1 rounded-sm truncate"
                          >
                            ❄ يُحفظ بالبراد (2–8°م) — لا يُجمّد
                          </div>
                        )}

                      <div
                        style={{
                          fontSize: `${(8.5 * previewScale).toFixed(1)}px`,
                        }}
                        className="flex items-center justify-between gap-1 border-t border-black pt-0.5 font-semibold leading-none"
                      >
                        <span className="truncate">
                          {activeDraft.patientName?.trim()
                            ? `المريض: ${activeDraft.patientName.trim()}`
                            : "يُحفظ بعيداً عن متناول الأطفال"}
                        </span>
                        {previewFooterLeft && (
                          <span className="shrink-0 font-mono" dir="ltr">
                            {previewFooterLeft}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* قوالب الجرعة السريعة حسب الشكل الصيدلاني */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-400">
                    قوالب جرعات سريعة مقترحة لهذا الصنف:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activePresets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          updateDraft(activeDraft.id, {
                            dosageText: preset.dosageText,
                            timingNote:
                              preset.defaultTiming !== undefined
                                ? preset.defaultTiming
                                : activeDraft.timingNote,
                            extraInstructions:
                              preset.defaultExtra !== undefined
                                ? preset.defaultExtra
                                : activeDraft.extraInstructions,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-sky-600 border border-slate-700 hover:border-sky-500 text-slate-200 hover:text-white text-[11px] font-bold transition"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* حقول تعديل الملصق */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="md:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400 font-bold">
                        تعليمات الجرعة الأساسية *
                      </label>
                      {onSaveDefaultDosage && (
                        <button
                          type="button"
                          disabled={
                            isSavingDefault || !activeDraft.dosageText.trim()
                          }
                          onClick={() => void handleSaveAsDefaultDosage()}
                          className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-300 hover:text-amber-200 disabled:opacity-40"
                        >
                          <Save className="w-3 h-3" />
                          {isSavingDefault
                            ? "جاري الحفظ..."
                            : "حفظ كجرعة افتراضية للصنف"}
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={activeDraft.dosageText}
                      onChange={(e) =>
                        updateDraft(activeDraft.id, {
                          dosageText: e.target.value,
                        })
                      }
                      placeholder="مثال: قرص واحد كل 8 ساعات"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-white font-bold outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 font-bold mb-1">
                      التوقيت مع الطعام / اليوم
                    </label>
                    <select
                      value={activeDraft.timingNote || ""}
                      onChange={(e) =>
                        updateDraft(activeDraft.id, {
                          timingNote: e.target.value,
                        })
                      }
                      className="w-full bg-slate-800 border border-slate-700 focus:border-sky-500 rounded-lg px-2.5 py-2 text-white outline-none"
                    >
                      {DOSAGE_TIMING_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.label}>
                          {opt.label || "— بدون توقيت محدد —"}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 font-bold mb-1">
                      مدة العلاج (اختياري)
                    </label>
                    <input
                      type="text"
                      value={activeDraft.durationText || ""}
                      onChange={(e) =>
                        updateDraft(activeDraft.id, {
                          durationText: e.target.value,
                        })
                      }
                      list="dosage-duration-options"
                      placeholder="مثال: لمدة 7 أيام"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-white outline-none"
                    />
                    <datalist id="dosage-duration-options">
                      {DOSAGE_DURATION_PRESETS.map((dur) => (
                        <option key={dur} value={dur} />
                      ))}
                    </datalist>
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-slate-400 font-bold mb-1">
                      ملاحظة إضافية على الملصق
                    </label>
                    <input
                      type="text"
                      value={activeDraft.extraInstructions || ""}
                      onChange={(e) =>
                        updateDraft(activeDraft.id, {
                          extraInstructions: e.target.value,
                        })
                      }
                      placeholder="مثال: يُرجّ جيداً قبل الاستعمال"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-white outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {DOSAGE_EXTRA_INSTRUCTIONS.map((note) => (
                        <button
                          key={note}
                          type="button"
                          onClick={() =>
                            updateDraft(activeDraft.id, {
                              extraInstructions: note,
                            })
                          }
                          className="px-2 py-0.5 rounded bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-300 transition"
                        >
                          {note}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-slate-400 font-bold inline-flex items-center gap-1">
                        <User className="w-3.5 h-3.5" />
                        اسم المريض
                      </label>
                      {drafts.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            applyPatientNameToAll(activeDraft.patientName || "")
                          }
                          className="text-[10px] text-sky-400 hover:text-sky-300 font-bold"
                        >
                          تعميم على كل الأصناف
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={activeDraft.patientName || ""}
                      onChange={(e) =>
                        updateDraft(activeDraft.id, {
                          patientName: e.target.value,
                        })
                      }
                      placeholder="اختياري — يظهر أسفل الملصق"
                      className="w-full bg-slate-800 border border-slate-700 focus:border-sky-500 rounded-lg px-3 py-2 text-white outline-none"
                    />
                  </div>

                  <div className="flex items-end">
                    <label className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border cursor-pointer transition bg-cyan-950/30 border-cyan-500/40 text-cyan-200 font-bold">
                      <span className="inline-flex items-center gap-1.5">
                        <Snowflake className="w-4 h-4 text-cyan-300" />
                        إدراج تنبيه التبريد (2–8°م)
                      </span>
                      <input
                        type="checkbox"
                        checked={activeDraft.isColdChain}
                        onChange={(e) =>
                          updateDraft(activeDraft.id, {
                            isColdChain: e.target.checked,
                          })
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* التذييل وأزرار الطباعة */}
        <div className="px-5 py-3 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-[11px] text-slate-400">
            عدد الملصقات الجاهزة للطباعة:{" "}
            <b className="text-white font-mono">{totalLabelsCount}</b> ملصق (
            {activeSizeLabel})
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {hasDedicatedSilentPrinter && (
              <button
                type="button"
                disabled={isPrinting || totalLabelsCount === 0}
                onClick={() => void handlePrint(true)}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-extrabold inline-flex items-center gap-1.5 transition"
              >
                <Zap className="w-4 h-4" />
                {isPrinting
                  ? "جاري الإرسال للطابعة..."
                  : `طباعة صامتة (${dedicatedPrinterName}) • Ctrl+Enter`}
              </button>
            )}

            <button
              type="button"
              disabled={isPrinting || totalLabelsCount === 0}
              onClick={() => void handlePrint(false)}
              className={`px-4 py-2 rounded-lg disabled:opacity-40 font-extrabold inline-flex items-center gap-1.5 transition ${
                hasDedicatedSilentPrinter
                  ? "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200"
                  : "bg-sky-600 hover:bg-sky-500 text-white"
              }`}
            >
              <Printer className="w-4 h-4" />
              {isPrinting
                ? "جاري الإرسال..."
                : hasDedicatedSilentPrinter
                  ? "طباعة بالحوار"
                  : `طباعة ملصقات الجرعات (${totalLabelsCount}) • Ctrl+Enter`}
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
