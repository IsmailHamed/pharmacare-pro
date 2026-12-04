export type ClinicalThemeMode = "standard" | "clinical-night";

const CLINICAL_THEME_STORAGE_KEY = "PHARMACARE_CLINICAL_THEME_V1";
const CLINICAL_STYLE_ELEMENT_ID = "pharmacare-clinical-night-styles";

/**
 * أنماط الوضع الليلي السريري (Clinical Night Mode)
 * تُحقن ديناميكياً في <head> بدون الحاجة لملف index.css خارجي
 */ const CLINICAL_NIGHT_CSS = `
  html[data-clinical-mode="clinical-night"] {
    color-scheme: light;
    background-color: #ffffff !important;
    color: #0f172a !important;
  }

  html[data-clinical-mode="clinical-night"] body,
  html[data-clinical-mode="clinical-night"] #root {
    background-color: #ffffff !important;
    color: #0f172a !important;
  }

  /* 1) تحويل الخلفيات الداكنة إلى أبيض ورمادي فاتح نظيف */
/* 1) تحويل الخلفيات الداكنة فقط (دون المساس بـ disabled: أو hover:) */
  html[data-clinical-mode="clinical-night"] [class^="bg-slate-950"],
  html[data-clinical-mode="clinical-night"] [class*=" bg-slate-950"],
  html[data-clinical-mode="clinical-night"] [class^="bg-slate-900"],
  html[data-clinical-mode="clinical-night"] [class*=" bg-slate-900"],
  html[data-clinical-mode="clinical-night"] [class^="bg-slate-800"],
  html[data-clinical-mode="clinical-night"] [class*=" bg-slate-800"] {
    background-color: #ffffff !important;
  }

  html[data-clinical-mode="clinical-night"] [class^="bg-slate-700"],
  html[data-clinical-mode="clinical-night"] [class*=" bg-slate-700"],
  html[data-clinical-mode="clinical-night"] [class^="bg-slate-600"],
  html[data-clinical-mode="clinical-night"] [class*=" bg-slate-600"] {
    background-color: #f8fafc !important;
    border-color: #cbd5e1 !important;
  }
  /* حالات التمرير Hover */
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-slate-950"]:hover,
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-slate-900"]:hover,
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-slate-800"]:hover,
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-slate-700"]:hover,
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-slate-600"]:hover {
    background-color: #f1f5f9 !important;
  }

  html[data-clinical-mode="clinical-night"] [class*="disabled:bg-slate-"]:disabled {
    background-color: #f8fafc !important;
    color: #94a3b8 !important;
  }

  /* 2) حقول الإدخال والقوائم المنسدلة */
  html[data-clinical-mode="clinical-night"] input:not([type="checkbox"]):not([type="radio"]),
  html[data-clinical-mode="clinical-night"] select,
  html[data-clinical-mode="clinical-night"] textarea {
    background-color: #ffffff !important;
    color: #0f172a !important;
    border-color: #cbd5e1 !important;
  }

  html[data-clinical-mode="clinical-night"] input::placeholder,
  html[data-clinical-mode="clinical-night"] textarea::placeholder {
    color: #94a3b8 !important;
  }

  /* 3) الحدود والفواصل */
  html[data-clinical-mode="clinical-night"] [class*="border-slate-900"],
  html[data-clinical-mode="clinical-night"] [class*="border-slate-800"] {
    border-color: #e2e8f0 !important;
  }

  html[data-clinical-mode="clinical-night"] [class*="border-slate-700"],
  html[data-clinical-mode="clinical-night"] [class*="border-slate-600"],
  html[data-clinical-mode="clinical-night"] [class*="border-slate-500"] {
    border-color: #cbd5e1 !important;
  }

  html[data-clinical-mode="clinical-night"] [class*="hover:border-slate-"]:hover {
    border-color: #94a3b8 !important;
  }

  html[data-clinical-mode="clinical-night"] [class*="divide-slate-"] > :not([hidden]) ~ :not([hidden]) {
    border-color: #e2e8f0 !important;
  }

  /* 4) تحويل النصوص البيضاء والفاتحة فوق الخلفيات البيضاء إلى ألوان داكنة واضحة */
  html[data-clinical-mode="clinical-night"] .text-white,
  html[data-clinical-mode="clinical-night"] .text-slate-100,
  html[data-clinical-mode="clinical-night"] .text-slate-200 {
    color: #0f172a !important;
  }

  html[data-clinical-mode="clinical-night"] .text-slate-300 {
    color: #334155 !important;
  }

  html[data-clinical-mode="clinical-night"] .text-slate-400 {
    color: #475569 !important;
  }

  html[data-clinical-mode="clinical-night"] .text-slate-500 {
    color: #64748b !important;
  }

  html[data-clinical-mode="clinical-night"] [class*="hover:text-white"]:hover,
  html[data-clinical-mode="clinical-night"] [class*="hover:text-slate-200"]:hover {
    color: #0f172a !important;
  }

  /* 5) تحويل بطاقات وشارات الحالة الداكنة (900/950) إلى تدرجات فاتحة متناسقة */
  html[data-clinical-mode="clinical-night"] [class*="bg-emerald-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-emerald-900"] {
    background-color: #ecfdf5 !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-rose-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-rose-900"] {
    background-color: #fff1f2 !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-amber-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-amber-900"] {
    background-color: #fffbeb !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-sky-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-sky-900"] {
    background-color: #f0f9ff !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-indigo-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-indigo-900"] {
    background-color: #eef2ff !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-purple-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-purple-900"] {
    background-color: #faf5ff !important;
    
  }

html[data-clinical-mode="clinical-night"] [class*="bg-red-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-red-900"] {
    background-color: #fee2e2 !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="border-red-900"],
  html[data-clinical-mode="clinical-night"] [class*="border-red-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-red-700"] {
    border-color: #fca5a5 !important;
  }
  html[data-clinical-mode="clinical-night"] [class*="bg-teal-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-teal-900"] { background-color: #f0fdfa !important; }
  html[data-clinical-mode="clinical-night"] [class*="bg-orange-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-orange-900"] { background-color: #fff7ed !important; }
  html[data-clinical-mode="clinical-night"] [class*="bg-yellow-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-yellow-900"] { background-color: #fefce8 !important; }
  html[data-clinical-mode="clinical-night"] [class*="bg-violet-950"],
  html[data-clinical-mode="clinical-night"] [class*="bg-violet-900"] { background-color: #f5f3ff !important; }

  /* حدود الشارات الفاتحة */
  html[data-clinical-mode="clinical-night"] [class*="border-emerald-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-emerald-700"] { border-color: #a7f3d0 !important; }
  html[data-clinical-mode="clinical-night"] [class*="border-rose-900"],
  html[data-clinical-mode="clinical-night"] [class*="border-rose-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-rose-700"] { border-color: #fecdd3 !important; }
  html[data-clinical-mode="clinical-night"] [class*="border-amber-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-amber-700"] { border-color: #fde68a !important; }
  html[data-clinical-mode="clinical-night"] [class*="border-sky-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-sky-700"] { border-color: #bae6fd !important; }
  html[data-clinical-mode="clinical-night"] [class*="border-indigo-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-indigo-700"] { border-color: #c7d2fe !important; }
  html[data-clinical-mode="clinical-night"] [class*="border-purple-800"],
  html[data-clinical-mode="clinical-night"] [class*="border-purple-700"] { border-color: #e9d5ff !important; }

  /* 6) تعميق ألوان النصوص الملونة الفاتحة لتكون مقروءة فوق الأبيض */
  html[data-clinical-mode="clinical-night"] [class*="text-emerald-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-emerald-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-emerald-300"] { color: #047857 !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-emerald-400"] { color: #059669 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-rose-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-rose-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-rose-300"] { color: #be123c !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-rose-400"] { color: #e11d48 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-amber-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-amber-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-amber-300"],
  html[data-clinical-mode="clinical-night"] [class*="text-yellow-200"] { color: #b45309 !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-amber-400"] { color: #d97706 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-sky-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-sky-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-sky-300"],
  html[data-clinical-mode="clinical-night"] [class*="text-cyan-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-blue-300"] { color: #0369a1 !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-sky-400"] { color: #0284c7 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-indigo-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-indigo-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-indigo-300"] { color: #4338ca !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-indigo-400"] { color: #4f46e5 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-purple-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-purple-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-purple-300"],
  html[data-clinical-mode="clinical-night"] [class*="text-violet-200"] { color: #7e22ce !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-purple-400"] { color: #9333ea !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-orange-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-orange-300"] { color: #c2410c !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-teal-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-teal-200"] { color: #0f766e !important; }


html[data-clinical-mode="clinical-night"] [class*="text-red-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-red-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-red-300"] { color: #b91c1c !important; }
  html[data-clinical-mode="clinical-night"] [class*="text-red-400"],
  html[data-clinical-mode="clinical-night"] [class*="text-red-500"] { color: #dc2626 !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-fuchsia-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-fuchsia-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-fuchsia-300"] { color: #a21caf !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-lime-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-lime-200"],
  html[data-clinical-mode="clinical-night"] [class*="text-lime-300"] { color: #4d7c0f !important; }

  html[data-clinical-mode="clinical-night"] [class*="text-cyan-100"],
  html[data-clinical-mode="clinical-night"] [class*="text-cyan-300"],
  html[data-clinical-mode="clinical-night"] [class*="text-cyan-400"] { color: #0e7490 !important; }

  /* 7) حماية النص الأبيض فوق الأزرار والتبويبات الملونة الصلبة ليبقى أبيض ناصعاً */
  html[data-clinical-mode="clinical-night"] :is(
    .bg-blue-500, .bg-blue-600, .bg-blue-700,
    .bg-sky-500, .bg-sky-600, .bg-sky-700,
    .bg-emerald-500, .bg-emerald-600, .bg-emerald-700,
    .bg-green-500, .bg-green-600, .bg-green-700,
    .bg-teal-500, .bg-teal-600, .bg-teal-700,
    .bg-indigo-500, .bg-indigo-600, .bg-indigo-700,
    .bg-purple-500, .bg-purple-600, .bg-purple-700,
    .bg-violet-500, .bg-violet-600, .bg-violet-700,
    .bg-rose-500, .bg-rose-600, .bg-rose-700,
    .bg-red-500, .bg-red-600, .bg-red-700,
    .bg-amber-500, .bg-amber-600, .bg-amber-700,
    .bg-orange-500, .bg-orange-600, .bg-orange-700
  ).text-white,
  html[data-clinical-mode="clinical-night"] :is(
    .bg-blue-500, .bg-blue-600, .bg-blue-700,
    .bg-sky-500, .bg-sky-600, .bg-sky-700,
    .bg-emerald-500, .bg-emerald-600, .bg-emerald-700,
    .bg-green-500, .bg-green-600, .bg-green-700,
    .bg-teal-500, .bg-teal-600, .bg-teal-700,
    .bg-indigo-500, .bg-indigo-600, .bg-indigo-700,
    .bg-purple-500, .bg-purple-600, .bg-purple-700,
    .bg-violet-500, .bg-violet-600, .bg-violet-700,
    .bg-rose-500, .bg-rose-600, .bg-rose-700,
    .bg-red-500, .bg-red-600, .bg-red-700,
    .bg-amber-500, .bg-amber-600, .bg-amber-700,
    .bg-orange-500, .bg-orange-600, .bg-orange-700
  ) :is(.text-white, .text-white\\/90, .text-slate-100, .text-slate-200) {
    color: #ffffff !important;
  }

  /* 8) تلطيف الخلفية المعتمة خلف النوافذ المنبثقة */
  html[data-clinical-mode="clinical-night"] .fixed.inset-0[class*="bg-black"] {
    background-color: rgba(15, 23, 42, 0.35) !important;
  }

  /* 9) الحفاظ على النص الأبيض عند التمرير على الأزرار الملونة */
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-emerald-600"]:hover { background-color: #059669 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-emerald-700"]:hover { background-color: #047857 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-amber-600"]:hover { background-color: #d97706 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-amber-500"]:hover { background-color: #f59e0b !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-rose-600"]:hover { background-color: #e11d48 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-rose-700"]:hover { background-color: #be123c !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-sky-600"]:hover { background-color: #0284c7 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-sky-700"]:hover { background-color: #0369a1 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-blue-600"]:hover { background-color: #2563eb !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-indigo-600"]:hover { background-color: #4f46e5 !important; color: #ffffff !important; }
  html[data-clinical-mode="clinical-night"] [class*="hover:bg-purple-600"]:hover { background-color: #9333ea !important; color: #ffffff !important; }
`;

/**
 * خدمة إدارة الوضع الليلي السريري (Clinical Dark Mode)
 * تحفظ التفضيل في localStorage وتطبّق السمة فوراً دون الحاجة لإعادة تحميل التطبيق
 */
export class ClinicalThemeService {
  private static currentMode: ClinicalThemeMode =
    ClinicalThemeService.loadMode();

  private static loadMode(): ClinicalThemeMode {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const saved = window.localStorage.getItem(CLINICAL_THEME_STORAGE_KEY);
        if (saved === "clinical-night" || saved === "standard") {
          return saved;
        }
      }
    } catch {
      // تجاهل أخطاء التخزين والعودة للوضع الافتراضي
    }
    return "standard";
  }

  private static ensureStyleElement(): void {
    if (typeof document === "undefined") return;
    if (document.getElementById(CLINICAL_STYLE_ELEMENT_ID)) return;

    const styleEl = document.createElement("style");
    styleEl.id = CLINICAL_STYLE_ELEMENT_ID;
    styleEl.textContent = CLINICAL_NIGHT_CSS;
    document.head.appendChild(styleEl);
  }

  static getMode(): ClinicalThemeMode {
    return ClinicalThemeService.currentMode;
  }

  static isClinicalNight(): boolean {
    return ClinicalThemeService.currentMode === "clinical-night";
  }

  /**
   * تهيئة وتطبيق الوضع المحفوظ عند إقلاع التطبيق
   */
  static init(): ClinicalThemeMode {
    ClinicalThemeService.applyMode(ClinicalThemeService.currentMode);
    return ClinicalThemeService.currentMode;
  }

  static applyMode(mode: ClinicalThemeMode): ClinicalThemeMode {
    ClinicalThemeService.currentMode = mode;
    ClinicalThemeService.ensureStyleElement();

    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-clinical-mode", mode);
    }

    try {
      if (typeof window !== "undefined" && window.localStorage) {
        window.localStorage.setItem(CLINICAL_THEME_STORAGE_KEY, mode);
      }
    } catch {
      // تجاهل أخطاء التخزين
    }

    return mode;
  }

  static toggle(): ClinicalThemeMode {
    const next: ClinicalThemeMode =
      ClinicalThemeService.currentMode === "clinical-night"
        ? "standard"
        : "clinical-night";
    return ClinicalThemeService.applyMode(next);
  }
}
