import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { POSView } from "./presentation/views/POSView";
import {
  PurchasesView,
  PurchasesSubTab,
} from "./presentation/views/PurchasesView";
import {
  InventoryView,
  InventorySubTab,
} from "./presentation/views/InventoryView";
import { FinanceView } from "./presentation/views/FinanceView";
import { ControlledRegistryView } from "./presentation/views/ControlledRegistryView";
import {
  SettingsView,
  SettingsSubTab,
} from "./presentation/views/SettingsView";
import { UserSwitchModal } from "./presentation/components/auth/UserSwitchModal";
import { OnboardingWizardModal } from "./presentation/components/onboarding/OnboardingWizardModal";
import { StatusBar } from "./presentation/components/StatusBar";
import {
  TopNavBar,
  NavTabId,
} from "./presentation/components/layout/TopNavBar";
import {
  ClinicalThemeMode,
  ClinicalThemeService,
} from "./infrastructure/config/ClinicalThemeService";
import { SoundFeedbackService } from "./infrastructure/audio/SoundFeedbackService";
import { AutoBackupService } from "./infrastructure/backup/AutoBackupService";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import {
  usePosStore,
  selectPendingSyncCount,
} from "./application/store/usePosStore";

const TOPBAR_AUTOHIDE_KEY = "PHARMACARE_TOPBAR_AUTOHIDE";
const AUTO_BACKUP_POLL_INTERVAL_MS = 30 * 60 * 1000;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTabId>("pos");
  const [purchasesSubTab, setPurchasesSubTab] =
    useState<PurchasesSubTab>("entry");
  const [inventorySubTab, setInventorySubTab] =
    useState<InventorySubTab>("stock");
  const [settingsSubTab, setSettingsSubTab] =
    useState<SettingsSubTab>("identity");
  const [openSuppliersSignal, setOpenSuppliersSignal] = useState(0);

  const [showUserModal, setShowUserModal] = useState(false);
  const [isInitialDataLoaded, setIsInitialDataLoaded] = useState(false);
  const [, setBackupHealthTick] = useState(0);
  const [clinicalMode, setClinicalMode] = useState<ClinicalThemeMode>(() =>
    ClinicalThemeService.getMode(),
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() =>
    SoundFeedbackService.isEnabled(),
  );

  // حالة الإخفاء التلقائي للشريطين العلوي والسفلي (وضع التركيز)
  const [isBarsAutoHide, setIsBarsAutoHide] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(TOPBAR_AUTOHIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [isTopBarRevealed, setIsTopBarRevealed] = useState(false);
  const [isBottomBarRevealed, setIsBottomBarRevealed] = useState(false);
  const topHideTimerRef = useRef<number | null>(null);
  const bottomHideTimerRef = useRef<number | null>(null);

  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );

  const pendingSyncCount = usePosStore(selectPendingSyncCount);
  const {
    syncPendingBatchToCloud,
    checkAndRunScheduledAutoBackup,
    notification,
    setNotification,
    loadInitialData,
    currentUser,
    settings,
    products,
    purchaseInvoices,
    expenses,
    suppliers,
  } = usePosStore();

  const shortageCount = useMemo(
    () => products.filter((p) => p.stockPacks <= p.minLimit).length,
    [products],
  );
  const activeSuppliersCount = useMemo(
    () => suppliers.filter((s) => s.isActive).length,
    [suppliers],
  );
  const inventoryLossCount = useMemo(
    () => expenses.filter((e) => e.shiftId === "INVENTORY-LOSS").length,
    [expenses],
  );

  // تقييم الحالة الصحية للنسخ الاحتياطي لعرضها وتحديثها باستمرار في الشريط السفلي
  const backupHealth = AutoBackupService.getBackupHealthStatus(settings);

  const clearTopHideTimer = () => {
    if (topHideTimerRef.current !== null) {
      window.clearTimeout(topHideTimerRef.current);
      topHideTimerRef.current = null;
    }
  };

  const clearBottomHideTimer = () => {
    if (bottomHideTimerRef.current !== null) {
      window.clearTimeout(bottomHideTimerRef.current);
      bottomHideTimerRef.current = null;
    }
  };

  const handleToggleBarsAutoHide = useCallback(() => {
    clearTopHideTimer();
    clearBottomHideTimer();
    setIsBarsAutoHide((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TOPBAR_AUTOHIDE_KEY, next ? "1" : "0");
      } catch {
        // تجاهل في حال تقييد التخزين
      }
      setIsTopBarRevealed(false);
      setIsBottomBarRevealed(false);
      return next;
    });
  }, []);

  const handleRevealTopBar = () => {
    clearTopHideTimer();
    setIsTopBarRevealed(true);
  };

  const handleScheduleHideTopBar = () => {
    clearTopHideTimer();
    topHideTimerRef.current = window.setTimeout(() => {
      setIsTopBarRevealed(false);
    }, 240);
  };

  const handleRevealBottomBar = () => {
    clearBottomHideTimer();
    setIsBottomBarRevealed(true);
  };

  const handleScheduleHideBottomBar = () => {
    clearBottomHideTimer();
    bottomHideTimerRef.current = window.setTimeout(() => {
      setIsBottomBarRevealed(false);
    }, 240);
  };

  useEffect(() => {
    return () => {
      clearTopHideTimer();
      clearBottomHideTimer();
    };
  }, []);

  // اختصار Alt + M لتبديل وضع الإخفاء التلقائي للشريطين العلوي والسفلي
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "m" || e.key === "M" || e.code === "KeyM")) {
        e.preventDefault();
        handleToggleBarsAutoHide();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleToggleBarsAutoHide]);

  useEffect(() => {
    setClinicalMode(ClinicalThemeService.init());
  }, []);

  // تحميل البيانات الأولية ومزامنة إعدادات SQLite قبل عرض معالج الإعداد الأولي أو النسخ التلقائي
  useEffect(() => {
    let mounted = true;
    void loadInitialData().finally(() => {
      if (mounted) {
        setIsInitialDataLoaded(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, [loadInitialData]);

  // فحص وتنفيذ النسخ الاحتياطي التلقائي المجدول وتحديث مؤشر حالته بعد الإقلاع وكل 30 دقيقة
  useEffect(() => {
    if (!isInitialDataLoaded || !settings.onboardingCompleted) return;

    void checkAndRunScheduledAutoBackup();
    const intervalId = window.setInterval(() => {
      void checkAndRunScheduledAutoBackup();
      setBackupHealthTick((prev) => prev + 1);
    }, AUTO_BACKUP_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    isInitialDataLoaded,
    settings.onboardingCompleted,
    settings.autoBackupEnabled,
    settings.autoBackupIntervalHours,
    checkAndRunScheduledAutoBackup,
  ]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (
      activeTab === "purchases" &&
      !currentUser?.permissions.canManagePurchases
    ) {
      setActiveTab("pos");
    }
  }, [activeTab, currentUser]);

  const handleToggleClinicalMode = () => {
    const nextMode = ClinicalThemeService.toggle();
    setClinicalMode(nextMode);
    setNotification({
      type: "info",
      message:
        nextMode === "clinical-night"
          ? "تم تفعيل الوضع الليلي السريري (تخفيف الوهج والضوء الأزرق للمناوبة الليلية)."
          : "تمت العودة إلى الوضع القياسي للشاشة.",
    });
  };

  const handleToggleSound = () => {
    const nextEnabled = SoundFeedbackService.toggle();
    setSoundEnabled(nextEnabled);
    setNotification({
      type: "info",
      message: nextEnabled
        ? "تم تفعيل النغمات الصوتية لنقطة البيع."
        : "تم كتم النغمات الصوتية لنقطة البيع.",
    });
  };

  const topNavElement = (
    <TopNavBar
      activeTab={activeTab}
      onSelectTab={(tab) => {
        setActiveTab(tab);
        if (isBarsAutoHide) setIsTopBarRevealed(false);
      }}
      currentUser={currentUser}
      onOpenUserModal={() => setShowUserModal(true)}
      purchasesSubTab={purchasesSubTab}
      onSelectPurchasesSubTab={setPurchasesSubTab}
      onTriggerOpenSuppliersModal={() =>
        setOpenSuppliersSignal((prev) => prev + 1)
      }
      inventorySubTab={inventorySubTab}
      onSelectInventorySubTab={setInventorySubTab}
      shortageCount={shortageCount}
      purchaseInvoicesCount={purchaseInvoices.length}
      activeSuppliersCount={activeSuppliersCount}
      productsCount={products.length}
      inventoryLossCount={inventoryLossCount}
      isAutoHide={isBarsAutoHide}
      onToggleAutoHide={handleToggleBarsAutoHide}
    />
  );

  const statusBarElement = (
    <StatusBar
      isOffline={isOffline}
      pendingSyncCount={pendingSyncCount}
      onSyncNow={() => void syncPendingBatchToCloud()}
      printerName={settings.thermalPrinterName}
      pharmacyName={settings.pharmacyName}
      clinicalMode={clinicalMode}
      onToggleClinicalMode={handleToggleClinicalMode}
      onOpenSettings={() => {
        setSettingsSubTab("hardware");
        setActiveTab("settings");
        if (isBarsAutoHide) setIsBottomBarRevealed(false);
      }}
      onOpenBackupSettings={() => {
        setSettingsSubTab("backup");
        setActiveTab("settings");
        if (isBarsAutoHide) setIsBottomBarRevealed(false);
      }}
      backupHealth={backupHealth}
      soundEnabled={soundEnabled}
      onToggleSound={handleToggleSound}
    />
  );

  const showOnboardingWizard =
    isInitialDataLoaded && !settings.onboardingCompleted;

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100 select-none overflow-hidden relative">
      {/* الوضع القياسي: الشريط العلوي ثابت بحجمه الكامل */}
      {!isBarsAutoHide && topNavElement}

      {/* وضع التركيز (Auto-Hide): منطقة استشعار أعلى الشاشة + شريط علوي عائم */}
      {isBarsAutoHide && (
        <>
          <div
            onMouseEnter={handleRevealTopBar}
            onClick={handleRevealTopBar}
            title="مرّر المؤشر أو اضغط لإظهار القائمة العلوية (Alt+M للتثبيت)"
            className="fixed top-0 inset-x-0 h-2.5 z-40 flex justify-center cursor-pointer group"
          >
            <div className="px-3 h-3.5 bg-slate-800/90 group-hover:bg-amber-600 border-x border-b border-slate-700 group-hover:border-amber-500 rounded-b-lg flex items-center justify-center shadow transition">
              <ChevronDown className="w-3 h-3 text-slate-300 group-hover:text-white" />
            </div>
          </div>

          <div
            onMouseEnter={handleRevealTopBar}
            onMouseLeave={handleScheduleHideTopBar}
            className={`fixed top-0 inset-x-0 z-50 transition-transform duration-200 ease-out ${
              isTopBarRevealed
                ? "translate-y-0"
                : "-translate-y-full pointer-events-none"
            }`}
          >
            {topNavElement}
          </div>
        </>
      )}

      {notification && (
        <div
          className={`px-5 py-2 text-xs font-bold flex items-center justify-between ${
            notification.type === "success"
              ? "bg-emerald-900/70 text-emerald-200"
              : notification.type === "error"
                ? "bg-rose-900/70 text-rose-200"
                : notification.type === "warning"
                  ? "bg-amber-900/70 text-amber-200"
                  : "bg-sky-900/70 text-sky-200"
          }`}
        >
          <span>{notification.message}</span>
          <button type="button" onClick={() => setNotification(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <main className="flex-1 flex overflow-hidden">
        {activeTab === "pos" && <POSView />}
        {activeTab === "purchases" && (
          <PurchasesView
            activeSubTab={purchasesSubTab}
            onChangeSubTab={setPurchasesSubTab}
            openSuppliersSignal={openSuppliersSignal}
          />
        )}
        {activeTab === "inventory" && (
          <InventoryView
            activeSubTab={inventorySubTab}
            onChangeSubTab={setInventorySubTab}
          />
        )}
        {activeTab === "finance" && <FinanceView />}
        {activeTab === "controlled" && <ControlledRegistryView />}
        {activeTab === "settings" && (
          <SettingsView
            activeSubTab={settingsSubTab}
            onChangeSubTab={setSettingsSubTab}
          />
        )}
      </main>

      {/* الوضع القياسي: الشريط السفلي ثابت بحجمه الكامل */}
      {!isBarsAutoHide && statusBarElement}

      {/* وضع التركيز (Auto-Hide): منطقة استشعار أسفل الشاشة + شريط سفلي عائم */}
      {isBarsAutoHide && (
        <>
          <div
            onMouseEnter={handleRevealBottomBar}
            onClick={handleRevealBottomBar}
            title="مرّر المؤشر أو اضغط لإظهار الشريط السفلي (Alt+M للتثبيت)"
            className="fixed bottom-0 inset-x-0 h-2.5 z-40 flex justify-center items-end cursor-pointer group"
          >
            <div className="px-3 h-3.5 bg-slate-800/90 group-hover:bg-amber-600 border-x border-t border-slate-700 group-hover:border-amber-500 rounded-t-lg flex items-center justify-center shadow transition">
              <ChevronUp className="w-3 h-3 text-slate-300 group-hover:text-white" />
            </div>
          </div>

          <div
            onMouseEnter={handleRevealBottomBar}
            onMouseLeave={handleScheduleHideBottomBar}
            className={`fixed bottom-0 inset-x-0 z-50 transition-transform duration-200 ease-out shadow-[0_-8px_24px_rgba(0,0,0,0.45)] ${
              isBottomBarRevealed
                ? "translate-y-0"
                : "translate-y-full pointer-events-none"
            }`}
          >
            {statusBarElement}
          </div>
        </>
      )}

      {showUserModal && (
        <UserSwitchModal onClose={() => setShowUserModal(false)} />
      )}

      {/* معالج الإعداد الأولي عند تشغيل الصيدلية لأول مرة أو عند إعادة تشغيله من الإعدادات */}
      {showOnboardingWizard && (
        <OnboardingWizardModal
          onComplete={() => {
            void checkAndRunScheduledAutoBackup();
          }}
        />
      )}
    </div>
  );
}
