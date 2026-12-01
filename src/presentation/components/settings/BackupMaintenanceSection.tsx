import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  usePosStore,
  selectPendingSyncCount,
} from "../../../application/store/usePosStore";
import { CURRENT_BRANCH_ID } from "../../../infrastructure/db/database";
import { isTauriDesktop } from "../../../infrastructure/db/connection";
import {
  AutoBackupEntry,
  AutoBackupService,
  AutoBackupTrigger,
} from "../../../infrastructure/backup/AutoBackupService";
import {
  DatabaseBackup,
  Download,
  Upload,
  CloudUpload,
  ShieldCheck,
  RotateCcw,
  FolderOpen,
  Folder,
  RefreshCw,
  Trash2,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  History,
} from "lucide-react";

const TRIGGER_LABELS: Record<AutoBackupTrigger, string> = {
  DAILY: "مجدول يومي",
  SHIFT_CLOSE: "إغلاق وردية",
  MANUAL_SNAPSHOT: "لقطة فورية",
};

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
};

const formatDateTime = (iso?: string | null): string => {
  if (!iso) return "لم يتم بعد";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const BackupMaintenanceSection: React.FC = () => {
  const {
    products,
    invoices,
    purchaseInvoices,
    ledgerPayments,
    shifts,
    settings,
    updatePharmacySettings,
    exportDatabaseBackup,
    restoreDatabaseBackup,
    createAutoBackupSnapshot,
    restoreAutoBackupSnapshot,
    resetDemoDatabase,
    syncPendingBatchToCloud,
    importProductsBatch,
    currentUser,
  } = usePosStore();

  const pendingSyncCount = usePosStore(selectPendingSyncCount);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  // تشديد الصلاحية بمبدأ الإغلاق الآمن (Fail-Closed): عند غياب المستخدم الحالي تكون الصلاحية false
  const canManageSettings =
    currentUser?.permissions.canManageSettingsAndBackup ?? false;
  const desktopMode = isTauriDesktop();

  const [resolvedDir, setResolvedDir] = useState<string>("");
  const [autoBackups, setAutoBackups] = useState<AutoBackupEntry[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [busyFileName, setBusyFileName] = useState<string | null>(null);

  const health = useMemo(
    () => AutoBackupService.getBackupHealthStatus(settings),
    [settings],
  );

  const refreshAutoBackups = useCallback(async () => {
    setLoadingList(true);
    try {
      const [dir, list] = await Promise.all([
        AutoBackupService.getResolvedBackupDir(settings.autoBackupDir),
        AutoBackupService.listAutoBackups(settings.autoBackupDir),
      ]);
      setResolvedDir(dir);
      setAutoBackups(list);
    } catch {
      setAutoBackups([]);
    } finally {
      setLoadingList(false);
    }
  }, [settings.autoBackupDir]);

  useEffect(() => {
    void refreshAutoBackups();
  }, [refreshAutoBackups, settings.lastAutoBackupAt]);

  const handleBackupFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !canManageSettings) {
      e.target.value = "";
      return;
    }

    const confirmed = window.confirm(
      `هل أنت متأكد من استعادة النسخة الاحتياطية من الملف (${file.name})؟ سيتم استبدال البيانات الحالية بالبيانات الموجودة في النسخة الاحتياطية.`,
    );

    if (confirmed) {
      await restoreDatabaseBackup(file);
    }
    e.target.value = "";
  };

  const handleCreateSnapshotNow = async () => {
    if (!canManageSettings || creatingSnapshot) return;
    setCreatingSnapshot(true);
    try {
      const ok = await createAutoBackupSnapshot("MANUAL_SNAPSHOT", false);
      if (ok) {
        await refreshAutoBackups();
      }
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handlePickFolder = async () => {
    if (!canManageSettings || !desktopMode) return;
    const picked = await AutoBackupService.pickBackupFolder();
    if (picked) {
      updatePharmacySettings({
        ...settings,
        autoBackupDir: picked,
      });
    }
  };

  const handleResetDefaultFolder = () => {
    if (!canManageSettings || !desktopMode) return;
    updatePharmacySettings({
      ...settings,
      autoBackupDir: "",
    });
  };

  const handleRestoreSnapshot = async (entry: AutoBackupEntry) => {
    if (!canManageSettings || busyFileName) return;
    const confirmed = window.confirm(
      `هل أنت متأكد من استعادة النسخة الاحتياطية (${entry.fileName})؟ سيتم استبدال جميع البيانات الحالية بالبيانات المحفوظة في هذه اللقطة.`,
    );
    if (!confirmed) return;

    setBusyFileName(entry.fileName);
    try {
      await restoreAutoBackupSnapshot(entry.fileName);
    } finally {
      setBusyFileName(null);
    }
  };

  const handleDeleteSnapshot = async (entry: AutoBackupEntry) => {
    if (!canManageSettings || busyFileName) return;
    const confirmed = window.confirm(
      `هل تريد حذف النسخة الاحتياطية (${entry.fileName}) نهائياً؟`,
    );
    if (!confirmed) return;

    setBusyFileName(entry.fileName);
    try {
      await AutoBackupService.deleteAutoBackup(
        entry.fileName,
        settings.autoBackupDir,
      );
      await refreshAutoBackups();
    } finally {
      setBusyFileName(null);
    }
  };

  const handleReopenOnboarding = () => {
    if (!canManageSettings) return;
    updatePharmacySettings({
      ...settings,
      onboardingCompleted: false,
    });
  };

  const handleFactoryReset = async () => {
    if (!canManageSettings) return;

    const confirmed = window.confirm(
      "تحذير: هل أنت متأكد من إعادة ضبط قاعدة البيانات للبيانات الافتراضية؟ يُنصح بتصدير نسخة احتياطية أولاً.",
    );
    if (confirmed) {
      await resetDemoDatabase();
    }
  };

  // مولّد بيانات دوائية ضخمة لاختبار سرعة البحث والفهرسة والـ Pagination
  const handleGenerateBulkTestData = async (count: number) => {
    if (!canManageSettings) return;

    const confirmed = window.confirm(
      `هل تريد توليد وإدخال (${count}) دواء تجريبي لاختبار سرعة النظام مع البيانات الضخمة؟`,
    );
    if (!confirmed) return;

    const sampleNames = [
      "Panadol Extra",
      "Augmentin 1g",
      "Brufen 600mg",
      "Nexium 40mg",
      "Concor 5mg",
      "Lipitor 20mg",
      "Glucophage 1000mg",
      "Zyrtec 10mg",
      "Voltaren 50mg",
      "Amoxil 500mg",
      "Cataflam 50mg",
      "Claritine 10mg",
    ];
    const sampleScientific = [
      "Paracetamol",
      "Amoxicillin + Clavulanic Acid",
      "Ibuprofen",
      "Esomeprazole",
      "Bisoprolol",
      "Atorvastatin",
      "Metformin",
      "Cetirizine",
      "Diclofenac Sodium",
      "Amoxicillin",
      "Diclofenac Potassium",
      "Loratadine",
    ];
    const sampleCategories = [
      "مسكنات",
      "مضادات حيوية",
      "أدوية المعدة",
      "القلب والضغط",
      "السكري",
      "الحساسية",
    ];
    const expirySamples = [
      "2026-12-05",
      "2027-01-25",
      "2027-04-15",
      "2028-10-30",
      "2029-06-15",
    ];

    const generated = Array.from({ length: count }, (_, idx) => {
      const i = idx + 1;
      const baseIdx = idx % sampleNames.length;
      const packPrice = Number((12 + (idx % 90)).toFixed(2));
      const costPrice = Number((packPrice * 0.72).toFixed(2));
      const stockPacks = idx % 7 === 0 ? 2 : 15 + (idx % 40);
      const expiryDate = expirySamples[idx % expirySamples.length];

      return {
        id: `stress-prod-${i}`,
        barcode: `628999${String(i).padStart(6, "0")}`,
        name: `${sampleNames[baseIdx]} #${i}`,
        scientificName: sampleScientific[baseIdx],
        category: sampleCategories[idx % sampleCategories.length],
        packPrice,
        weightedCostPrice: costPrice,
        stripsPerPack: (idx % 3) + 1,
        stockPacks,
        stockLooseStrips: 0,
        minLimit: 5,
        isControlled: false,
        branchId: CURRENT_BRANCH_ID,
        updatedAt: new Date().toISOString(),
        batches: [
          {
            id: `stress-batch-${i}`,
            productId: `stress-prod-${i}`,
            batchNumber: `B-${2026}-${(idx % 99) + 1}`,
            expiryDate,
            qtyPacks: stockPacks,
            branchId: CURRENT_BRANCH_ID,
          },
        ],
      };
    });

    await importProductsBatch(generated);
  };

  return (
    <div className="w-full space-y-6">
      {/* شريط الحالة الصحية للنسخ الاحتياطي */}
      <div
        className={`rounded-2xl p-4 border flex items-center justify-between flex-wrap gap-3 ${
          health.level === "OK"
            ? "bg-emerald-950/30 border-emerald-800/70 text-emerald-200"
            : health.level === "WARNING"
              ? "bg-amber-950/30 border-amber-700/70 text-amber-200"
              : "bg-rose-950/30 border-rose-800/70 text-rose-200"
        }`}
      >
        <div className="flex items-center gap-3">
          {health.level === "OK" ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle
              className={`w-5 h-5 shrink-0 ${
                health.level === "WARNING" ? "text-amber-400" : "text-rose-400"
              }`}
            />
          )}
          <div>
            <div className="font-bold text-sm">
              {health.level === "OK"
                ? "حالة النسخ الاحتياطي آمنة ومحدّثة"
                : health.level === "WARNING"
                  ? "تنبيه: مرّ أكثر من 24 ساعة منذ آخر نسخة احتياطية"
                  : "تحذير مهم: لا توجد نسخة احتياطية حديثة لبيانات الصيدلية"}
            </div>
            <div className="text-[11px] opacity-85 mt-0.5 flex items-center gap-3 flex-wrap">
              <span>
                آخر نسخة تلقائية:{" "}
                <b>{formatDateTime(settings.lastAutoBackupAt)}</b>
              </span>
              <span>•</span>
              <span>
                آخر تصدير يدوي:{" "}
                <b>{formatDateTime(settings.lastManualBackupAt)}</b>
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={!canManageSettings || creatingSnapshot}
          onClick={() => void handleCreateSnapshotNow()}
          className="px-4 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-white font-bold flex items-center gap-2 disabled:opacity-40 transition"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${creatingSnapshot ? "animate-spin" : ""}`}
          />
          {creatingSnapshot ? "جاري الحفظ..." : "أخذ نسخة تلقائية الآن"}
        </button>
      </div>

      {/* الصف الأول: النسخ اليدوي + النسخ التلقائي المجدول */}
      <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* القسم الأيمن (7 أعمدة): النسخ التلقائي + سجل اللقطات + النسخ اليدوي */}
        <div className="lg:col-span-7 space-y-6">
          {/* بطاقة النسخ الاحتياطي التلقائي المحلي */}
          <div className="bg-slate-900 border border-sky-800/60 rounded-2xl p-6 space-y-4 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <Clock className="w-5 h-5 text-sky-400" /> النسخ الاحتياطي
                التلقائي المحلي (Auto-Backup)
              </h3>
              <span className="bg-sky-950 border border-sky-800 text-sky-300 text-[10px] px-2.5 py-0.5 rounded-full font-bold">
                {desktopMode ? "حفظ مباشر على القرص" : "IndexedDB محلي"}
              </span>
            </div>

            {/* خيارات الجدولة والاحتفاظ */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2.5 bg-slate-950 p-3 rounded-xl border border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!canManageSettings}
                  checked={settings.autoBackupEnabled !== false}
                  onChange={(e) =>
                    updatePharmacySettings({
                      ...settings,
                      autoBackupEnabled: e.target.checked,
                    })
                  }
                  className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <div>
                  <div className="font-bold text-white">
                    تفعيل النسخ التلقائي
                  </div>
                  <div className="text-[10px] text-slate-400">
                    حفظ نسخة احتياطية آمنة تلقائياً عند الإقلاع والفاصل الزمني
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 bg-slate-950 p-3 rounded-xl border border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={
                    !canManageSettings || settings.autoBackupEnabled === false
                  }
                  checked={settings.autoBackupOnShiftClose !== false}
                  onChange={(e) =>
                    updatePharmacySettings({
                      ...settings,
                      autoBackupOnShiftClose: e.target.checked,
                    })
                  }
                  className="rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                <div>
                  <div className="font-bold text-white">
                    نسخة تلقائية عند إغلاق الوردية
                  </div>
                  <div className="text-[10px] text-slate-400">
                    تأمين جميع مبيعات وصندوق الوردية فور اعتماد إغلاقها
                  </div>
                </div>
              </label>

              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <label className="block text-slate-400 text-[11px] mb-1">
                  الفاصل الزمني للنسخ الدوري
                </label>
                <select
                  disabled={
                    !canManageSettings || settings.autoBackupEnabled === false
                  }
                  value={settings.autoBackupIntervalHours ?? 24}
                  onChange={(e) =>
                    updatePharmacySettings({
                      ...settings,
                      autoBackupIntervalHours: Number(e.target.value),
                    })
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value={6}>كل 6 ساعات</option>
                  <option value={12}>كل 12 ساعة</option>
                  <option value={24}>مرة كل 24 ساعة (يومي — موصى به)</option>
                  <option value={48}>كل يومين (48 ساعة)</option>
                  <option value={168}>أسبوعياً</option>
                </select>
              </div>

              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <label className="block text-slate-400 text-[11px] mb-1">
                  الاحتفاظ بآخر عدد نسخ (تدوير تلقائي)
                </label>
                <select
                  disabled={!canManageSettings}
                  value={settings.autoBackupRetentionCount ?? 10}
                  onChange={(e) =>
                    updatePharmacySettings({
                      ...settings,
                      autoBackupRetentionCount: Number(e.target.value),
                    })
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value={5}>آخر 5 نسخ</option>
                  <option value={10}>آخر 10 نسخ (موصى به)</option>
                  <option value={15}>آخر 15 نسخة</option>
                  <option value={20}>آخر 20 نسخة</option>
                  <option value={30}>آخر 30 نسخة</option>
                </select>
              </div>
            </div>

            {/* مسار حفظ النسخ الاحتياطية على سطح المكتب */}
            <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-slate-400 text-[11px] flex items-center gap-1.5">
                  <Folder className="w-3.5 h-3.5 text-amber-400" />
                  مجلد حفظ النسخ التلقائية:
                </span>
                {desktopMode && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!canManageSettings}
                      onClick={() => void handlePickFolder()}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 font-bold transition"
                    >
                      تغيير المجلد (قرص D / فلاشة)
                    </button>
                    {settings.autoBackupDir && (
                      <button
                        type="button"
                        disabled={!canManageSettings}
                        onClick={handleResetDefaultFolder}
                        className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-700 transition"
                      >
                        الافتراضي
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void AutoBackupService.openBackupFolder(
                          settings.autoBackupDir,
                        )
                      }
                      className="px-2.5 py-1 rounded-lg bg-sky-950 hover:bg-sky-900 text-sky-300 border border-sky-800/70 font-bold flex items-center gap-1 transition"
                    >
                      <FolderOpen className="w-3.5 h-3.5" /> فتح المجلد
                    </button>
                  </div>
                )}
              </div>
              <div
                dir="ltr"
                className="font-mono text-[11px] text-emerald-300 bg-slate-900 px-3 py-1.5 rounded-lg border border-slate-800 truncate text-left"
                title={resolvedDir}
              >
                {resolvedDir || "..."}
              </div>
            </div>

            {/* سجل النسخ الاحتياطية التلقائية المتوفرة */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-300 flex items-center gap-1.5">
                  <History className="w-4 h-4 text-sky-400" />
                  سجل النسخ التلقائية المحفوظة ({autoBackups.length})
                </div>
                <button
                  type="button"
                  onClick={() => void refreshAutoBackups()}
                  className="text-slate-400 hover:text-white flex items-center gap-1 text-[11px]"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${loadingList ? "animate-spin" : ""}`}
                  />
                  تحديث القائمة
                </button>
              </div>

              {autoBackups.length === 0 ? (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-center text-slate-500">
                  لا توجد نسخ تلقائية محفوظة في هذا المسار بعد. اضغط «أخذ نسخة
                  تلقائية الآن» لإنشاء أول لقطة أمان.
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/80 bg-slate-950 border border-slate-800 rounded-xl">
                  {autoBackups.map((entry) => {
                    const isBusy = busyFileName === entry.fileName;
                    return (
                      <div
                        key={entry.fileName}
                        className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-900/70 transition"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-200">
                              {formatDateTime(entry.createdAt)}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-sky-300 font-bold">
                              {TRIGGER_LABELS[entry.trigger]}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {formatBytes(entry.sizeBytes)}
                            </span>
                          </div>
                          <div
                            dir="ltr"
                            className="font-mono text-[10px] text-slate-500 truncate text-left mt-0.5"
                          >
                            {entry.fileName}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={
                              !canManageSettings || Boolean(busyFileName)
                            }
                            onClick={() => void handleRestoreSnapshot(entry)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-950 hover:bg-emerald-700 text-emerald-300 hover:text-white border border-emerald-800/70 disabled:opacity-40 font-bold transition"
                          >
                            {isBusy ? "..." : "استعادة"}
                          </button>
                          <button
                            type="button"
                            disabled={
                              !canManageSettings || Boolean(busyFileName)
                            }
                            onClick={() => void handleDeleteSnapshot(entry)}
                            title="حذف النسخة"
                            className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-800 disabled:opacity-40 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* بطاقة التصدير والاستعادة اليدوية */}
          <div className="bg-slate-900 border border-emerald-800/60 rounded-2xl p-6 space-y-5 shadow-lg">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <DatabaseBackup className="w-5 h-5 text-emerald-400" /> النسخ
                  الاحتياطي اليدوي والاستعادة (Manual JSON)
                </h3>
                <span className="bg-emerald-950 border border-emerald-800 text-emerald-300 text-[10px] px-2.5 py-0.5 rounded-full font-bold">
                  SQLite Snapshot
                </span>
              </div>

              <p className="text-slate-400 leading-relaxed">
                قم بتصدير نسخة احتياطية كاملة بصيغة{" "}
                <b className="font-mono text-white">.json</b> لحفظها على فلاشة
                خارجية أو نقل الصيدلية إلى جهاز آخر.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950 p-4 rounded-xl border border-slate-800">
                <div className="bg-slate-900 p-3 rounded-lg border border-slate-800/80">
                  <div className="text-slate-400 text-[11px]">
                    الأدوية المسجلة
                  </div>
                  <b className="font-mono text-white text-base mt-1 block">
                    {products.length}
                  </b>
                </div>
                <div className="bg-slate-900 p-3 rounded-lg border border-slate-800/80">
                  <div className="text-slate-400 text-[11px]">
                    فواتير البيع/المرتجع
                  </div>
                  <b className="font-mono text-emerald-400 text-base mt-1 block">
                    {invoices.length}
                  </b>
                </div>
                <div className="bg-slate-900 p-3 rounded-lg border border-slate-800/80">
                  <div className="text-slate-400 text-[11px]">
                    فواتير المشتريات
                  </div>
                  <b className="font-mono text-sky-400 text-base mt-1 block">
                    {purchaseInvoices.length}
                  </b>
                </div>
                <div className="bg-slate-900 p-3 rounded-lg border border-slate-800/80">
                  <div className="text-slate-400 text-[11px]">
                    الديون والورديات
                  </div>
                  <b className="font-mono text-amber-400 text-base mt-1 block">
                    {ledgerPayments.length + shifts.length}
                  </b>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={!canManageSettings}
                onClick={() => {
                  if (!canManageSettings) return;
                  exportDatabaseBackup();
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg transition"
              >
                <Download className="w-4 h-4" /> تصدير نسخة احتياطية (.json)
              </button>

              <input
                ref={backupFileInputRef}
                type="file"
                accept=".json"
                onChange={(e) => void handleBackupFileChange(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={!canManageSettings}
                onClick={() => {
                  if (!canManageSettings) return;
                  backupFileInputRef.current?.click();
                }}
                className="w-full bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg transition"
              >
                <Upload className="w-4 h-4" /> استعادة من ملف نسخة احتياطية
              </button>
            </div>
          </div>
        </div>

        {/* القسم الأيسر (5 أعمدة): المزامنة السحابية + الإعداد الأولي والصيانة */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <CloudUpload className="w-4 h-4 text-purple-400" /> طابور
                المزامنة السحابية
              </h3>
              <span className="font-mono text-xs text-purple-300 font-bold">
                بانتظار الرفع: {pendingSyncCount} حركة
              </span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              يتم تخزين جميع الحركات محلياً أولاً، ويمكنك دفع الحزمة المتراكمة
              إلى خادم PostgreSQL المركزي في أي وقت.
            </p>
            <button
              type="button"
              onClick={() => void syncPendingBatchToCloud()}
              className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition shadow-md"
            >
              <CloudUpload className="w-4 h-4" /> مزامنة الحركات المعلقة مع
              السحابة الآن
            </button>
          </div>

          <div className="bg-slate-900 border border-amber-800/50 rounded-2xl p-6 space-y-3 shadow-lg">
            <div className="font-bold text-amber-300 text-sm flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> معالج التهيئة
              الأولية للصيدلية
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              يمكنك إعادة تشغيل معالج الإعداد الأولي في أي وقت لضبط اسم
              الصيدلية، الطابعة الحرارية، وحساب المدير بخطوات مبسطة.
            </p>
            <button
              type="button"
              disabled={!canManageSettings}
              onClick={handleReopenOnboarding}
              className="w-full bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <Sparkles className="w-4 h-4" /> إعادة تشغيل معالج الإعداد الأولي
            </button>
          </div>

          <div className="bg-rose-950/20 border border-rose-900/60 rounded-2xl p-6 space-y-3">
            <div className="font-bold text-rose-300 text-sm flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-rose-400" /> منطقة الصيانة
              وإعادة ضبط المصنع
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              إعادة تهيئة قاعدة البيانات للبيانات الدوائية الافتراضية (Seed
              Data). احرص دائماً على تصدير نسخة احتياطية قبل استخدام هذا الخيار.
            </p>
            <button
              type="button"
              disabled={!canManageSettings}
              onClick={() => void handleGenerateBulkTestData(5000)}
              className="w-full bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition shadow-md"
            >
              ⚡ توليد 5,000 دواء تجريبي (اختبار الأداء والـ Pagination)
            </button>
            <button
              type="button"
              disabled={!canManageSettings}
              onClick={() => void handleFactoryReset()}
              className="w-full bg-rose-950 hover:bg-rose-900 disabled:opacity-40 border border-rose-800 text-rose-200 font-bold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <RotateCcw className="w-4 h-4" /> إعادة ضبط المصنع (Reset Demo
              Database)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
