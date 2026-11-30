import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePosStore } from "../../../application/store/usePosStore";
import { CurrencyRoundingMode } from "../../../domain/entities";
import {
  ROLE_DEFAULT_PERMISSIONS,
  UserEntity,
} from "../../../domain/entities/User";
import { isTauriDesktop } from "../../../infrastructure/db/connection";
import { AutoBackupService } from "../../../infrastructure/backup/AutoBackupService";
import {
  getSystemPrinters,
  printTestThermalReceipt,
  TestReceiptPrintResult,
} from "../../../infrastructure/tauri/printer";
import {
  AlertTriangle,
  Barcode,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  DatabaseBackup,
  Folder,
  KeyRound,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

interface OnboardingWizardModalProps {
  onComplete: () => void;
}

type WizardStep = 1 | 2 | 3;

interface BarcodeTestResult {
  code: string;
  avgIntervalMs: number | null;
  maxIntervalMs: number | null;
  isFastScanner: boolean;
  recommendedIntervalMs: number;
}

const CURRENCY_ROUNDING_OPTIONS: {
  value: CurrencyRoundingMode;
  label: string;
}[] = [
  { value: "EXACT_2_DECIMALS", label: "دقيق حتى خانتين عشريتين (0.01)" },
  { value: "NEAREST_0_25", label: "تقريب لأقرب ربع (0.25)" },
  { value: "NEAREST_0_50", label: "تقريب لأقرب نصف (0.50)" },
  { value: "NEAREST_1", label: "تقريب لأقرب عدد صحيح (1)" },
  { value: "NEAREST_5", label: "تقريب لأقرب 5" },
  { value: "NEAREST_10", label: "تقريب لأقرب 10" },
  { value: "NEAREST_50", label: "تقريب لأقرب 50" },
  { value: "NEAREST_100", label: "تقريب لأقرب 100" },
  { value: "NEAREST_500", label: "تقريب لأقرب 500" },
];

const QUICK_CURRENCY_SYMBOLS = ["ل.س", "ر.س", "د.أ", "ج.م", "$", "€"];

export const OnboardingWizardModal: React.FC<OnboardingWizardModalProps> = ({
  onComplete,
}) => {
  const {
    settings,
    users,
    currentUser,
    updatePharmacySettings,
    addOrUpdateUser,
    createAutoBackupSnapshot,
    setNotification,
  } = usePosStore();

  const desktopMode = isTauriDesktop();

  // تحديد حساب المدير الحالي لتحديث اسمه ورمزه السري بدلاً من إنشاء حساب مكرر
  const existingAdmin = useMemo(
    () =>
      users.find((u) => u.role === "ADMIN" && u.isActive) ||
      (currentUser?.role === "ADMIN" ? currentUser : null) ||
      users[0] ||
      null,
    [users, currentUser],
  );

  const [step, setStep] = useState<WizardStep>(1);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // حقول الخطوة الأولى: هوية الصيدلية والعملة والتقريب
  const [pharmacyName, setPharmacyName] = useState(settings.pharmacyName);
  const [phone, setPhone] = useState(settings.phone);
  const [address, setAddress] = useState(settings.address);
  const [taxNumber, setTaxNumber] = useState(settings.taxNumber);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);
  const [currencySymbol, setCurrencySymbol] = useState(
    settings.currencySymbol || "",
  );
  const [currencyRoundingMode, setCurrencyRoundingMode] =
    useState<CurrencyRoundingMode>(
      settings.currencyRoundingMode || "EXACT_2_DECIMALS",
    );

  // حقول الخطوة الثانية: الطابعة الحرارية واختبارها + قارئ الباركود + النسخ الاحتياطي التلقائي
  const [thermalPrinterName, setThermalPrinterName] = useState(
    settings.thermalPrinterName,
  );
  const [systemPrinters, setSystemPrinters] = useState<string[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);
  const [isTestingPrint, setIsTestingPrint] = useState(false);
  const [testPrintResult, setTestPrintResult] =
    useState<TestReceiptPrintResult | null>(null);

  const [scannerMaxIntervalMs, setScannerMaxIntervalMs] = useState<string>(
    String(settings.scannerMaxIntervalMs || 45),
  );
  const [barcodeTestInput, setBarcodeTestInput] = useState("");
  const [barcodeTestResult, setBarcodeTestResult] =
    useState<BarcodeTestResult | null>(null);
  const lastKeyTimeRef = useRef<number | null>(null);
  const keyIntervalsRef = useRef<number[]>([]);

  const [autoBackupEnabled, setAutoBackupEnabled] = useState(
    settings.autoBackupEnabled !== false,
  );
  const [autoBackupOnShiftClose, setAutoBackupOnShiftClose] = useState(
    settings.autoBackupOnShiftClose !== false,
  );
  const [autoBackupDir, setAutoBackupDir] = useState(
    settings.autoBackupDir || "",
  );
  const [resolvedBackupDir, setResolvedBackupDir] = useState("");

  // حقول الخطوة الثالثة: بيانات مدير الصيدلية والرمز السري (PIN)
  const [adminName, setAdminName] = useState(
    existingAdmin?.name || "مدير الصيدلية",
  );
  const [adminPin, setAdminPin] = useState(existingAdmin?.pinCode || "1234");
  const [confirmPin, setConfirmPin] = useState(
    existingAdmin?.pinCode || "1234",
  );

  // جلب قائمة الطابعات المتاحة عبر نفس جسر صفحة الأجهزة الطرفية (سطح المكتب والمتصفح)
  const loadSystemPrinters = async () => {
    setLoadingPrinters(true);
    try {
      const printers = await getSystemPrinters();
      setSystemPrinters(printers);
    } finally {
      setLoadingPrinters(false);
    }
  };

  // تحميل الطابعات تلقائياً عند فتح المعالج تماماً كما في صفحة الأجهزة الطرفية
  useEffect(() => {
    void loadSystemPrinters();
  }, []);

  // عرض المسار الفعلي لمجلد النسخ الاحتياطي التلقائي
  useEffect(() => {
    let active = true;
    void AutoBackupService.getResolvedBackupDir(autoBackupDir).then((dir) => {
      if (active) setResolvedBackupDir(dir);
    });
    return () => {
      active = false;
    };
  }, [autoBackupDir]);

  const handlePickBackupFolder = async () => {
    if (!desktopMode) return;
    const picked = await AutoBackupService.pickBackupFolder();
    if (picked) {
      setAutoBackupDir(picked);
    }
  };

  // إرسال إيصال تجريبي من 4 أسطر عربية للتحقق من الطابعة وسلامة الخط قبل البدء
  const handleTestPrintReceipt = async () => {
    if (isTestingPrint) return;
    setIsTestingPrint(true);
    setTestPrintResult(null);
    try {
      const result = await printTestThermalReceipt(
        thermalPrinterName,
        pharmacyName,
        currencySymbol,
      );
      setTestPrintResult(result);
    } finally {
      setIsTestingPrint(false);
    }
  };

  // التقاط نبضات قارئ الباركود الليزري وحساب الفاصل الزمني الفعلي لمعايرة scannerMaxIntervalMs
  const handleBarcodeTestKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const code = barcodeTestInput.trim();
      if (code.length < 3) return;

      const intervals = keyIntervalsRef.current;
      const avgIntervalMs =
        intervals.length > 0
          ? Math.round(
              intervals.reduce((sum, v) => sum + v, 0) / intervals.length,
            )
          : null;
      const maxIntervalMs =
        intervals.length > 0 ? Math.round(Math.max(...intervals)) : null;

      // اعتبار الإدخال مسحاً ليزرياً سريعاً إذا كان أقصى فاصل ضمن نطاق قارئات الباركود
      const isFastScanner = maxIntervalMs !== null && maxIntervalMs <= 120;
      const recommendedIntervalMs = isFastScanner
        ? Math.max(
            20,
            Math.min(120, Math.max(35, Math.ceil(maxIntervalMs * 1.5))),
          )
        : Math.max(20, Math.min(120, Number(scannerMaxIntervalMs) || 45));

      setBarcodeTestResult({
        code,
        avgIntervalMs,
        maxIntervalMs,
        isFastScanner,
        recommendedIntervalMs,
      });

      // ضبط قيمة الحساسية تلقائياً إذا تم التقاط مسحة ليزرية حقيقية تتجاوز القيمة الحالية
      if (isFastScanner) {
        setScannerMaxIntervalMs(String(recommendedIntervalMs));
      }

      // تصفير العداد استعداداً لمسحة اختبار جديدة
      setBarcodeTestInput("");
      lastKeyTimeRef.current = null;
      keyIntervalsRef.current = [];
      return;
    }

    if (e.key.length === 1) {
      const now = performance.now();
      if (lastKeyTimeRef.current !== null) {
        const delta = now - lastKeyTimeRef.current;
        if (delta > 500) {
          keyIntervalsRef.current = [];
        } else {
          keyIntervalsRef.current.push(delta);
        }
      }
      lastKeyTimeRef.current = now;
    }
  };

  // الانتقال للخطوة التالية مع التحقق من المدخلات الأساسية
  const handleNextStep = () => {
    setErrorMsg(null);
    if (step === 1) {
      if (!pharmacyName.trim()) {
        setErrorMsg("يرجى إدخال اسم الصيدلية قبل المتابعة.");
        return;
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
    }
  };

  // تخطي المعالج واعتماد الإعدادات الحالية للبدء السريع
  const handleSkipOnboarding = () => {
    updatePharmacySettings({
      ...settings,
      onboardingCompleted: true,
    });
    onComplete();
  };

  // اعتماد الإعدادات الأولية، تحديث حساب المدير، وحفظ أول لقطة أمان تلقائية
  const handleFinishSetup = async () => {
    setErrorMsg(null);

    const cleanPharmacyName = pharmacyName.trim();
    const cleanAdminName = adminName.trim();
    const cleanPin = adminPin.trim();

    if (!cleanPharmacyName) {
      setStep(1);
      setErrorMsg("يرجى إدخال اسم الصيدلية.");
      return;
    }
    if (!cleanAdminName) {
      setErrorMsg("يرجى إدخال اسم مدير الصيدلية.");
      return;
    }
    if (cleanPin.length < 4) {
      setErrorMsg("يجب أن يتكون الرمز السري (PIN) من 4 خانات على الأقل.");
      return;
    }
    if (cleanPin !== confirmPin.trim()) {
      setErrorMsg("الرمز السري (PIN) وتأكيده غير متطابقين.");
      return;
    }

    // منع تضارب الرمز السري مع أي موظف آخر مسجل مسبقاً
    const duplicatePinUser = users.find(
      (u) => u.pinCode === cleanPin && u.id !== existingAdmin?.id,
    );
    if (duplicatePinUser) {
      setErrorMsg(
        `الرمز السري مستخدم مسبقاً للموظف (${duplicatePinUser.name})، يرجى اختيار رمز آخر.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      // 1. تحديث بيانات حساب مدير النظام
      const updatedAdmin: UserEntity = {
        id: existingAdmin?.id || `USR-ADMIN-${Date.now()}`,
        name: cleanAdminName,
        role: "ADMIN",
        pinCode: cleanPin,
        isActive: true,
        permissions:
          existingAdmin?.permissions ?? ROLE_DEFAULT_PERMISSIONS.ADMIN,
        createdAt: existingAdmin?.createdAt || new Date().toISOString(),
      };
      await addOrUpdateUser(updatedAdmin);

      // 2. حفظ إعدادات الصيدلية والعملة والطابعة وقارئ الباركود والنسخ الاحتياطي واعتماد اكتمال التهيئة
      updatePharmacySettings({
        ...settings,
        pharmacyName: cleanPharmacyName,
        phone: phone.trim(),
        address: address.trim(),
        taxNumber: taxNumber.trim(),
        receiptFooter: receiptFooter.trim(),
        currencySymbol: currencySymbol.trim(),
        currencyRoundingMode,
        thermalPrinterName: thermalPrinterName.trim() || "POS-80-Series",
        scannerMaxIntervalMs: Math.max(
          20,
          Math.min(120, Number(scannerMaxIntervalMs) || 45),
        ),
        autoBackupEnabled,
        autoBackupOnShiftClose,
        autoBackupDir: autoBackupDir.trim(),
        onboardingCompleted: true,
      });

      // 3. أخذ أول نسخة احتياطية محلية تلقائياً إذا كان الخيار مفعّلاً
      if (autoBackupEnabled) {
        await createAutoBackupSnapshot("MANUAL_SNAPSHOT", true);
      }

      setNotification({
        type: "success",
        message: `أهلاً بك في PharmaCare Pro — تم تجهيز (${cleanPharmacyName}) بنجاح.`,
      });
      onComplete();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "تعذر حفظ الإعدادات الأولية.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-xs text-slate-200">
        {/* الترويسة العلوية للمعالج */}
        <div className="shrink-0 bg-slate-950 border-b border-slate-800 px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                معالج الإعداد الأولي — PharmaCare Pro
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                جهّز صيدليتك للعمل خلال دقيقة واحدة (يمكن تعديل أي خيار لاحقاً
                من الإعدادات)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleSkipOnboarding}
            className="text-slate-400 hover:text-white px-2.5 py-1 rounded-lg hover:bg-slate-800 transition"
          >
            تخطي والبدء الآن
          </button>
        </div>

        {/* مؤشر الخطوات الثلاث */}
        <div className="shrink-0 px-6 pt-4 pb-2 grid grid-cols-3 gap-2">
          {[
            {
              num: 1 as WizardStep,
              label: "1. الهوية والعملة",
              icon: Building2,
            },
            {
              num: 2 as WizardStep,
              label: "2. الأجهزة والنسخ الآمن",
              icon: Printer,
            },
            {
              num: 3 as WizardStep,
              label: "3. حساب المدير (PIN)",
              icon: ShieldCheck,
            },
          ].map(({ num, label, icon: Icon }) => {
            const isCurrent = step === num;
            const isDone = step > num;
            return (
              <button
                key={num}
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setStep(num);
                }}
                className={`px-3 py-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 transition ${
                  isCurrent
                    ? "bg-emerald-600/20 border-emerald-500 text-emerald-300"
                    : isDone
                      ? "bg-slate-800/80 border-emerald-800/60 text-emerald-400"
                      : "bg-slate-950 border-slate-800 text-slate-500 hover:text-slate-300"
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {/* جسم الخطوة النشطة مع تمرير مريح للشاشات المتوسطة */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-800 text-rose-200 font-bold">
              {errorMsg}
            </div>
          )}

          {/* الخطوة 1: بيانات الصيدلية الأساسية وإعدادات العملة والتقريب */}
          {step === 1 && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    اسم الصيدلية <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={pharmacyName}
                    onChange={(e) => setPharmacyName(e.target.value)}
                    placeholder="مثال: صيدلية الشفاء"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    رقم الهاتف (يظهر على الفاتورة)
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="011-0000000"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    العنوان
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="المدينة - الشارع"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    الرقم الضريبي / الترخيص (اختياري)
                  </label>
                  <input
                    type="text"
                    value={taxNumber}
                    onChange={(e) => setTaxNumber(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* قسم رمز العملة وطريقة التقريب المالي */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2.5">
                <div className="font-bold text-emerald-400 flex items-center gap-1.5">
                  <Coins className="w-4 h-4" /> رمز العملة وطريقة التقريب المالي
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1 text-[11px]">
                      رمز العملة على الإيصالات والتقارير
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      placeholder="مثال: ل.س أو ر.س أو $"
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <div className="flex items-center gap-1 flex-wrap mt-1.5">
                      {QUICK_CURRENCY_SYMBOLS.map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => setCurrencySymbol(sym)}
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold transition ${
                            currencySymbol === sym
                              ? "bg-emerald-600/25 border-emerald-500 text-emerald-300"
                              : "bg-slate-900 border-slate-700 text-slate-400 hover:text-white"
                          }`}
                        >
                          {sym}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1 text-[11px]">
                      طريقة تقريب المبالغ الإجمالية
                    </label>
                    <select
                      value={currencyRoundingMode}
                      onChange={(e) =>
                        setCurrencyRoundingMode(
                          e.target.value as CurrencyRoundingMode,
                        )
                      }
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-white focus:border-emerald-500 focus:outline-none"
                    >
                      {CURRENCY_ROUNDING_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-bold">
                  عبارة تذييل الإيصال الحراري
                </label>
                <input
                  type="text"
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* الخطوة 2: الطابعة الحرارية واختبارها + قارئ الباركود + النسخ الاحتياطي التلقائي */}
          {step === 2 && (
            <div className="space-y-4">
              {/* بطاقة الطابعة الحرارية (مطابقة لآلية صفحة الأجهزة الطرفية + طباعة إيصال تجريبي) */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="font-bold text-sky-400 flex items-center gap-1.5">
                    <Printer className="w-4 h-4" />
                    طابعة الإيصالات الحرارية (80mm)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingPrinters}
                      onClick={() => void loadSystemPrinters()}
                      className="text-[10px] text-slate-300 hover:text-white disabled:opacity-40 flex items-center gap-1 bg-slate-900 px-2.5 py-1 rounded border border-slate-800 transition"
                      title="تحديث قائمة طابعات الويندوز المتصلة"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${loadingPrinters ? "animate-spin text-sky-400" : ""}`}
                      />
                      تحديث الطابعات
                    </button>

                    <button
                      type="button"
                      disabled={isTestingPrint || !thermalPrinterName.trim()}
                      onClick={() => void handleTestPrintReceipt()}
                      className="text-[11px] bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold px-3 py-1 rounded-lg flex items-center gap-1.5 transition"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      {isTestingPrint
                        ? "جاري الطباعة..."
                        : "طباعة إيصال تجريبي"}
                    </button>
                  </div>
                </div>

                <label className="block text-slate-400 text-[11px]">
                  اسم الطابعة المعرّف في نظام ويندوز
                </label>
                <input
                  type="text"
                  value={thermalPrinterName}
                  onChange={(e) => {
                    setThermalPrinterName(e.target.value);
                    setTestPrintResult(null);
                  }}
                  placeholder="POS-80-Series"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono outline-none focus:border-sky-500"
                />

                {systemPrinters.length > 0 && (
                  <div className="pt-0.5">
                    <label className="block text-[10px] text-slate-400 mb-1">
                      أو اختر مباشرة من طابعات النظام المتصلة (
                      {systemPrinters.length}):
                    </label>
                    <select
                      value={
                        systemPrinters.includes(thermalPrinterName)
                          ? thermalPrinterName
                          : ""
                      }
                      onChange={(e) => {
                        if (e.target.value) {
                          setThermalPrinterName(e.target.value);
                          setTestPrintResult(null);
                        }
                      }}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-slate-200 font-mono text-[11px] outline-none focus:border-sky-500"
                    >
                      <option value="">-- اختر طابعة من النظام --</option>
                      {systemPrinters.map((printer) => (
                        <option key={printer} value={printer}>
                          {printer}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {testPrintResult && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                      testPrintResult.ok
                        ? "bg-emerald-950/40 border-emerald-800 text-emerald-200"
                        : testPrintResult.mode === "SKIPPED_VIRTUAL"
                          ? "bg-amber-950/40 border-amber-800 text-amber-200"
                          : "bg-rose-950/40 border-rose-800 text-rose-200"
                    }`}
                  >
                    {testPrintResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <span>{testPrintResult.message}</span>
                  </div>
                )}
              </div>

              {/* بطاقة اختبار قارئ الباركود الليزري ومعايرة الفاصل الزمني */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="font-bold text-amber-400 flex items-center gap-1.5">
                  <Barcode className="w-4 h-4" />
                  اختبار قارئ الباركود الليزري وضبط الحساسية
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-400 text-[11px] mb-1">
                      جرّب مسح أي باركود دواء هنا (يُضغط Enter تلقائياً من
                      القارئ)
                    </label>
                    <input
                      type="text"
                      value={barcodeTestInput}
                      onChange={(e) => {
                        setBarcodeTestInput(e.target.value);
                        if (!e.target.value) {
                          lastKeyTimeRef.current = null;
                          keyIntervalsRef.current = [];
                        }
                      }}
                      onKeyDown={handleBarcodeTestKeyDown}
                      placeholder="انقر هنا ثم امسح باركود أي علبة دواء..."
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 text-[11px] mb-1">
                      أقصى فاصل (20-120 ms)
                    </label>
                    <input
                      type="number"
                      min={20}
                      max={120}
                      value={scannerMaxIntervalMs}
                      onChange={(e) => setScannerMaxIntervalMs(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white font-mono outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                {barcodeTestResult && (
                  <div
                    className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${
                      barcodeTestResult.isFastScanner
                        ? "bg-emerald-950/40 border-emerald-800 text-emerald-200"
                        : "bg-amber-950/40 border-amber-800 text-amber-200"
                    }`}
                  >
                    {barcodeTestResult.isFastScanner ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div>
                        تم التقاط الرمز:{" "}
                        <b className="font-mono text-white">
                          {barcodeTestResult.code}
                        </b>
                        {barcodeTestResult.avgIntervalMs !== null && (
                          <span className="text-slate-300">
                            {" "}
                            (متوسط النبضة:{" "}
                            <b className="font-mono">
                              {barcodeTestResult.avgIntervalMs}ms
                            </b>{" "}
                            | الأقصى:{" "}
                            <b className="font-mono">
                              {barcodeTestResult.maxIntervalMs}ms
                            </b>
                            )
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] opacity-90">
                        {barcodeTestResult.isFastScanner
                          ? `قارئ الباركود جاهز — تم ضبط حساسية الالتقاط تلقائياً على ${barcodeTestResult.recommendedIntervalMs}ms.`
                          : "السرعة المسجلة تشبه الكتابة اليدوية — للحصول على معايرة دقيقة استخدم قارئ الباركود الليزري مباشرة."}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* بطاقة تأمين البيانات بالنسخ الاحتياطي التلقائي */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <DatabaseBackup className="w-4 h-4 text-emerald-400" />
                  تأمين البيانات بالنسخ الاحتياطي التلقائي
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoBackupEnabled}
                    onChange={(e) => setAutoBackupEnabled(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>
                    تفعيل النسخ الاحتياطي التلقائي اليومي (موصى به بشدة لحماية
                    بيانات الصيدلية)
                  </span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!autoBackupEnabled}
                    checked={autoBackupOnShiftClose}
                    onChange={(e) =>
                      setAutoBackupOnShiftClose(e.target.checked)
                    }
                    className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                  />
                  <span>حفظ نسخة احتياطية تلقائية فور إغلاق كل وردية</span>
                </label>

                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Folder className="w-3.5 h-3.5 text-amber-400" />
                      مسار حفظ النسخ الاحتياطية:
                    </span>
                    {desktopMode && (
                      <button
                        type="button"
                        onClick={() => void handlePickBackupFolder()}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold transition"
                      >
                        اختيار مجلد (مثل قرص D أو فلاشة)
                      </button>
                    )}
                  </div>
                  <div
                    dir="ltr"
                    className="font-mono text-[11px] text-emerald-300 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 truncate text-left"
                    title={resolvedBackupDir}
                  >
                    {resolvedBackupDir || "..."}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* الخطوة 3: تخصيص حساب مدير الصيدلية والرمز السري (PIN) */}
          {step === 3 && (
            <div className="space-y-3.5">
              <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/60 text-amber-200 flex items-start gap-2.5">
                <KeyRound className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  يُستخدم هذا الرمز السري (PIN) للدخول بصلاحية{" "}
                  <b>مدير النظام</b> (الاطلاع على التكلفة والأرباح، التسعير
                  الجماعي، والنسخ الاحتياطي). يُنصح بتغيير الرمز الافتراضي
                  المعتاد.
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1 font-bold">
                  اسم مدير الصيدلية <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="مثال: د. أحمد"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    الرمز السري الجديد (PIN){" "}
                    <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value)}
                    placeholder="4 أرقام على الأقل"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1 font-bold">
                    تأكيد الرمز السري (PIN){" "}
                    <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    placeholder="أعد إدخال الرمز السري"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* شريط الأزرار السفلي للتنقل والاعتماد */}
        <div className="shrink-0 bg-slate-950 border-t border-slate-800 px-6 py-4 flex items-center justify-between gap-3">
          {step > 1 ? (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => {
                setErrorMsg(null);
                setStep((prev) => (prev - 1) as WizardStep);
              }}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold flex items-center gap-1.5 transition"
            >
              <ChevronRight className="w-4 h-4" /> السابق
            </button>
          ) : (
            <div />
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={handleNextStep}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 shadow-lg transition"
            >
              التالي <ChevronLeft className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleFinishSetup()}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold flex items-center gap-2 shadow-lg transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSaving ? "جاري الحفظ..." : "اعتماد الإعدادات وبدء العمل"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
