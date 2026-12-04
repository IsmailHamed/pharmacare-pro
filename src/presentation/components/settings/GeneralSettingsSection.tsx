import React, { useEffect, useState } from "react";
import { usePosStore } from "../../../application/store/usePosStore";
import { formatMoney } from "../../../domain/utils/currency";
import { SoundFeedbackService } from "../../../infrastructure/audio/SoundFeedbackService";
import {
  Cog,
  Coins,
  Columns2,
  Lock,
  PanelTop,
  Save,
  Volume2,
  VolumeX,
  Languages,
} from "lucide-react";

const QUICK_CURRENCY_SYMBOLS = ["ل.س", "ر.س", "د.أ", "ج.م", "$", "€"];

const AUTO_LOCK_OPTIONS = [
  { value: 0, label: "معطّل (يدوي فقط)" },
  { value: 1, label: "بعد 1 دقيقة" },
  { value: 3, label: "بعد 3 دقائق" },
  { value: 5, label: "بعد 5 دقائق" },
  { value: 10, label: "بعد 10 دقائق" },
  { value: 15, label: "بعد 15 دقيقة" },
  { value: 30, label: "بعد 30 دقيقة" },
] as const;

export const GeneralSettingsSection: React.FC = () => {
  const { settings, updatePharmacySettings, currentUser } = usePosStore();

  const [currencySymbol, setCurrencySymbol] = useState(
    settings.currencySymbol || "",
  );
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(
    settings.autoLockMinutes ?? 0,
  );
  const [defaultPosLayoutMode, setDefaultPosLayoutMode] = useState<
    "split" | "dropdown"
  >(settings.defaultPosLayoutMode === "dropdown" ? "dropdown" : "split");
  const [soundFeedbackEnabled, setSoundFeedbackEnabled] = useState<boolean>(
    settings.soundFeedbackEnabled ?? SoundFeedbackService.isEnabled(),
  );

  const [showSecondaryNameInPos, setShowSecondaryNameInPos] = useState<boolean>(
    settings.showSecondaryNameInPos ?? true,
  );
  // تشديد الصلاحية بمبدأ الإغلاق الآمن (Fail-Closed)
  const canManageSettings =
    currentUser?.permissions.canManageSettingsAndBackup ?? false;

  // مزامنة الحقول تلقائياً عند تحديث الإعدادات من SQLite أو بعد استعادة نسخة احتياطية
  useEffect(() => {
    setCurrencySymbol(settings.currencySymbol || "");
    setAutoLockMinutes(settings.autoLockMinutes ?? 0);
    setDefaultPosLayoutMode(
      settings.defaultPosLayoutMode === "dropdown" ? "dropdown" : "split",
    );
    setSoundFeedbackEnabled(settings.soundFeedbackEnabled ?? true);
    setShowSecondaryNameInPos(settings.showSecondaryNameInPos ?? true);
  }, [settings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) return;

    updatePharmacySettings({
      ...settings,
      currencySymbol: currencySymbol.trim(),
      autoLockMinutes: Math.max(0, Number(autoLockMinutes) || 0),
      defaultPosLayoutMode,
      soundFeedbackEnabled,
      showSecondaryNameInPos,
    });
  };

  const handleTestSound = () => {
    const prev = SoundFeedbackService.isEnabled();
    if (!prev) {
      SoundFeedbackService.setEnabled(true, true);
    }
    SoundFeedbackService.playCheckoutSuccess();
    if (!prev) {
      window.setTimeout(() => {
        SoundFeedbackService.setEnabled(false, true);
      }, 450);
    }
  };

  const trimmedSymbol = currencySymbol.trim();

  return (
    <form onSubmit={handleSave} className="w-full space-y-5">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-lg">
        <div className="font-bold text-white text-sm flex items-center gap-2 border-b border-slate-800 pb-3">
          <Cog className="w-4 h-4 text-teal-400" /> الإعدادات العامة للنظام
        </div>

        {/* 1. إعداد رمز العملة */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 space-y-3.5">
          <div className="flex items-start justify-between flex-wrap gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Coins className="w-4 h-4 text-emerald-400" />
                رمز العملة الافتراضي
              </h3>
              <p className="text-[11px] text-slate-400">
                يُطبَّق تلقائياً على شاشة نقطة البيع، الفواتير الحرارية، لصاقات
                الباركود، كشوف الحساب، والتقارير (اتركه فارغاً لعرض الأرقام بدون
                رمز).
              </p>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl px-3.5 py-2 text-left">
              <div className="text-[10px] text-slate-400">معاينة العرض</div>
              <div className="font-mono font-extrabold text-sm text-emerald-400 mt-0.5">
                {formatMoney(125.5, trimmedSymbol)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            <input
              type="text"
              maxLength={10}
              disabled={!canManageSettings}
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              placeholder="مثال: ل.س أو $"
              className="w-36 bg-slate-800 border border-slate-700 rounded-xl p-2.5 text-white font-bold outline-none focus:border-teal-500 disabled:opacity-50"
            />
            <div className="flex items-center gap-1.5 flex-wrap">
              {QUICK_CURRENCY_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  disabled={!canManageSettings}
                  onClick={() => setCurrencySymbol(sym)}
                  className={`px-3 py-2 rounded-xl border text-[11px] font-bold disabled:opacity-40 transition ${
                    trimmedSymbol === sym
                      ? "bg-teal-600/25 border-teal-500 text-teal-300"
                      : "bg-slate-800 border-slate-700 text-slate-400 hover:text-white"
                  }`}
                >
                  {sym}
                </button>
              ))}
              {trimmedSymbol && (
                <button
                  type="button"
                  disabled={!canManageSettings}
                  onClick={() => setCurrencySymbol("")}
                  className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-rose-300 text-[11px] font-bold disabled:opacity-40 transition"
                >
                  بدون رمز
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. وضع واجهة نقطة البيع الافتراضي */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 space-y-3.5">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Columns2 className="w-4 h-4 text-sky-400" />
              وضع واجهة نقطة البيع الافتراضي (POS Layout)
            </h3>
            <p className="text-[11px] text-slate-400">
              اختر التخطيط الذي تفتح به شاشة البيع افتراضياً، مع إمكانية التبديل
              السريع مؤقتاً في أي وقت من داخل نقطة البيع.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!canManageSettings}
              onClick={() => setDefaultPosLayoutMode("split")}
              className={`p-4 rounded-xl border text-right transition disabled:opacity-50 ${
                defaultPosLayoutMode === "split"
                  ? "bg-sky-950/50 border-sky-500 text-white shadow"
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-bold text-xs flex items-center gap-2">
                <Columns2 className="w-4 h-4 text-sky-400" />
                الوضع الكلاسيكي المقسوم (Split)
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                يعرض جدول الأدوية الكامل يميناً بجانب السلة يساراً للتصفح والبحث
                السريع بالنقر.
              </p>
            </button>

            <button
              type="button"
              disabled={!canManageSettings}
              onClick={() => setDefaultPosLayoutMode("dropdown")}
              className={`p-4 rounded-xl border text-right transition disabled:opacity-50 ${
                defaultPosLayoutMode === "dropdown"
                  ? "bg-sky-950/50 border-sky-500 text-white shadow"
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="font-bold text-xs flex items-center gap-2">
                <PanelTop className="w-4 h-4 text-sky-400" />
                وضع البحث المنسدل الموسّع (Dropdown)
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                يعرض السلة بكامل العرض مع لوحة الدفع وحاسبة الباقي المفتوحة
                دائماً أسفلها (مثالي لقارئ الباركود).
              </p>
            </button>
          </div>
        </div>

        {/* 3. المؤثرات الصوتية لنقطة البيع */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 flex items-center justify-between flex-wrap gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              {soundFeedbackEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
              المؤثرات الصوتية لنقطة البيع (Sound Feedback)
            </h3>
            <p className="text-[11px] text-slate-400">
              تشغيل نغمات مميزة لإضافة العلبة أو الشريط، نجاح الفاتورة، ونغمة
              التحذير عند الصلاحية المنتهية أو التداخل الدوائي.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleTestSound}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-[11px] inline-flex items-center gap-1.5 transition"
            >
              <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              تجربة النغمة
            </button>

            <label className="inline-flex items-center gap-2.5 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={!canManageSettings}
                checked={soundFeedbackEnabled}
                onChange={(e) => setSoundFeedbackEnabled(e.target.checked)}
                className="accent-teal-500 w-4 h-4 rounded cursor-pointer disabled:opacity-50"
              />
              <span className="font-bold text-xs text-white">
                {soundFeedbackEnabled ? "مفعّلة" : "صامتة"}
              </span>
            </label>
          </div>
        </div>
        {/* 3.5 عرض الاسم الثانوي ثنائي اللغة */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 flex items-center justify-between flex-wrap gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Languages className="w-4 h-4 text-sky-400" />
              عرض الاسم الثانوي ثنائي اللغة (Bilingual Secondary Name)
            </h3>
            <p className="text-[11px] text-slate-400">
              إظهار الاسم الثانوي المقابل (عربي/إنجليزي) أسفل اسم الصنف في شاشة
              نقطة البيع والسلة والبدائل والمخزون، وضمن ملصقات الجرعات.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 bg-slate-900 border border-slate-700 rounded-xl px-3.5 py-2 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={!canManageSettings}
              checked={showSecondaryNameInPos}
              onChange={(e) => setShowSecondaryNameInPos(e.target.checked)}
              className="accent-teal-500 w-4 h-4 rounded cursor-pointer disabled:opacity-50"
            />
            <span className="font-bold text-xs text-white">
              {showSecondaryNameInPos ? "مفعّل" : "مخفي"}
            </span>
          </label>
        </div>
        {/* 4. إعداد القفل التلقائي للشاشة عند الخمول */}
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 flex items-center justify-between flex-wrap gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-teal-400" />
              القفل التلقائي للشاشة عند الخمول (Auto-Lock)
            </h3>
            <p className="text-[11px] text-slate-400">
              قفل شاشة التطبيق تلقائياً والمطالبة برمز PIN عند ترك الجهاز دون
              تفاعل، بالإضافة إلى القفل اليدوي الفوري عبر{" "}
              <b className="font-mono text-slate-300">Alt+L</b>.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <label
              htmlFor="general-auto-lock-minutes"
              className="text-xs text-slate-300 font-bold"
            >
              مدة الخمول:
            </label>
            <select
              id="general-auto-lock-minutes"
              disabled={!canManageSettings}
              value={autoLockMinutes}
              onChange={(e) =>
                setAutoLockMinutes(Math.max(0, Number(e.target.value) || 0))
              }
              className="bg-slate-800 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs text-white font-bold outline-none focus:border-teal-500 disabled:opacity-50"
            >
              {AUTO_LOCK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* زر الحفظ الموحّد */}
        <div className="pt-1 flex justify-end">
          <button
            type="submit"
            disabled={!canManageSettings}
            className="bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-white font-bold px-8 py-3 rounded-xl flex items-center gap-2 shadow-lg transition text-sm"
          >
            <Save className="w-4 h-4" /> حفظ وتطبيق الإعدادات العامة
          </button>
        </div>
      </div>
    </form>
  );
};
