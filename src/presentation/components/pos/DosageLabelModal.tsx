import React, { useEffect, useMemo, useState } from "react";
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
} from "lucide-react";
import {
  CartItemEntity,
  DosageLabelDraft,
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

const LABEL_SIZES: DosageLabelSize[] = ["50x30", "40x25", "60x40"];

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

  const [drafts, setDrafts] = useState<DosageLabelDraft[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [labelSize, setLabelSize] = useState<DosageLabelSize>(
    settings.dosageLabelSize ?? "50x30",
  );
  const [showSecondaryTitle, setShowSecondaryTitle] = useState<boolean>(
    settings.showSecondaryNameInPos ?? true,
  );
  const [showScientificName, setShowScientificName] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSavingDefault, setIsSavingDefault] = useState(false);

  // بناء مسودات الملصقات تلقائياً عند فتح النافذة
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
    setLabelSize(settings.dosageLabelSize ?? "50x30");
    setShowSecondaryTitle(settings.showSecondaryNameInPos ?? true);
  }, [
    isOpen,
    invoice,
    cart,
    singleProduct,
    customerName,
    settings.dosageLabelSize,
    settings.showSecondaryNameInPos,
  ]);

  // إغلاق سريع بزر Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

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

  const handlePrint = async (silentMode = false) => {
    if (totalLabelsCount === 0 || isPrinting) return;
    setIsPrinting(true);
    try {
      const options = {
        size: labelSize,
        showSecondaryTitle,
        showScientificName,
        pharmacyName: settings.pharmacyName,
        pharmacyPhone: settings.phone,
      };

      const result = silentMode
        ? await printDosageLabelsSilent(
            drafts,
            settings.dosageLabelPrinterName || settings.thermalPrinterName,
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

  const spec = DOSAGE_LABEL_SPECS[labelSize];
  const previewWidthPx = Math.round(spec.widthMm * 5.2);
  const previewHeightPx = Math.round(spec.heightMm * 5.2);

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

  const hasDedicatedSilentPrinter = Boolean(
    settings.dosageLabelPrinterName?.trim(),
  );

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
        <div className="px-5 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-3">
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

          <div className="flex items-center gap-2">
            <div className="flex items-center bg-slate-900 border border-slate-700 rounded-lg p-0.5">
              {LABEL_SIZES.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setLabelSize(sz)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                    labelSize === sz
                      ? "bg-sky-600 text-white"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {sz} مم
                </button>
              ))}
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
                {/* المعاينة الحية بالمقاس الحراري */}
                <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col items-center gap-2.5">
                  <div className="w-full flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-bold text-slate-300">
                      معاينة الملصق الحراري — {spec.labelAr}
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
                      minHeight: `${previewHeightPx}px`,
                    }}
                    className="bg-white text-black rounded-md border-2 border-slate-600 shadow-lg p-2 flex flex-col justify-between select-none"
                  >
                    <div className="flex items-center justify-between border-b border-black pb-0.5 text-[10px] font-bold">
                      <span className="truncate max-w-[70%]">
                        {settings.pharmacyName || "صيدلية فارماكير"}
                      </span>
                      <span className="font-mono text-[9px]" dir="ltr">
                        {activeDraft.dispensedDate}
                      </span>
                    </div>

                    <div className="mt-1 leading-tight">
                      <div className="font-extrabold text-[12px] truncate">
                        {activeDraft.primaryTitle}
                      </div>
                      {previewHasDistinctSecondary && (
                        <div className="font-semibold text-[10px] text-neutral-800 truncate">
                          {activeDraft.secondaryTitle}
                        </div>
                      )}
                      {showScientificName && activeDraft.scientificName && (
                        <div
                          className="text-[9px] text-neutral-700 truncate font-mono"
                          dir="ltr"
                        >
                          {activeDraft.scientificName}
                        </div>
                      )}
                    </div>

                    <div className="border border-black rounded px-1.5 py-1 my-1 text-center leading-snug">
                      <div className="font-extrabold text-[12.5px]">
                        {activeDraft.dosageText || "حسب إرشادات الطبيب"}
                      </div>
                      {previewTimingLine && (
                        <div className="font-bold text-[10px]">
                          {previewTimingLine}
                        </div>
                      )}
                      {activeDraft.extraInstructions?.trim() && (
                        <div className="font-semibold text-[9.5px]">
                          {activeDraft.extraInstructions}
                        </div>
                      )}
                    </div>

                    {activeDraft.isColdChain && (
                      <div className="bg-black text-white text-[9.5px] font-extrabold text-center py-0.5 px-1 rounded-sm">
                        ❄ يُحفظ بالبراد (2–8°م) — لا يُجمّد
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-black pt-0.5 mt-1 text-[9px] font-semibold">
                      <span className="truncate max-w-[68%]">
                        {activeDraft.patientName?.trim()
                          ? `المريض: ${activeDraft.patientName.trim()}`
                          : "يُحفظ بعيداً عن متناول الأطفال"}
                      </span>
                      {settings.phone && (
                        <span dir="ltr">{settings.phone}</span>
                      )}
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
            {spec.labelAr})
          </div>

          <div className="flex items-center gap-2">
            {hasDedicatedSilentPrinter && (
              <button
                type="button"
                disabled={isPrinting || totalLabelsCount === 0}
                onClick={() => void handlePrint(true)}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-600 text-slate-200 font-bold inline-flex items-center gap-1.5 transition"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة صامتة ({settings.dosageLabelPrinterName})
              </button>
            )}

            <button
              type="button"
              disabled={isPrinting || totalLabelsCount === 0}
              onClick={() => void handlePrint(false)}
              className="px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-extrabold inline-flex items-center gap-1.5 transition"
            >
              <Printer className="w-4 h-4" />
              {isPrinting
                ? "جاري الإرسال للطابعة..."
                : `طباعة ملصقات الجرعات (${totalLabelsCount})`}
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
