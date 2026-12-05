import React, {
  useState,
  useRef,
  useMemo,
  useCallback,
  useEffect,
} from "react";
import { usePosStore } from "../../application/store/usePosStore";
import {
  buildProductSearchIndex,
  searchProductsFuzzy,
} from "../../domain/utils/fuzzySearch";
import { SoundFeedbackService } from "../../infrastructure/audio/SoundFeedbackService";
import { ProductCatalog } from "../components/pos/ProductCatalog";
import { PosDropdownSearchBar } from "../components/pos/PosDropdownSearchBar";
import { CartView } from "../components/pos/CartView";
import { ControlledDrugModal } from "../components/pos/ControlledDrugModal";
import { AlternativesModal } from "../components/pos/AlternativesModal";
import { HeldInvoicesBar } from "../components/pos/HeldInvoicesBar";
import { ThermalReceiptModal } from "../components/pos/ThermalReceiptModal";
import { DosageLabelModal } from "../components/pos/DosageLabelModal";
import { InvoicesHistoryModal } from "../components/pos/InvoicesHistoryModal";
import { ShiftLockOverlay } from "../components/pos/ShiftLockOverlay";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { usePosZeroMouseShortcuts } from "../hooks/usePosZeroMouseShortcuts";
import { useHeldInvoicesShortcuts } from "../hooks/useHeldInvoicesShortcuts";
import {
  ProductEntity,
  DrugInteractionAlert,
  InvoiceEntity,
} from "../../domain/entities";
import {
  AlertTriangle,
  ShieldAlert,
  Inbox,
  ArrowRightLeft,
  Columns2,
  PanelTop,
  Tag,
  X,
} from "lucide-react";

// أوضاع عرض نقطة البيع: الوضع المقسوم الكلاسيكي (جدول + سلة) أو وضع البحث المنسدل (سلة موسّعة)
type PosLayoutMode = "split" | "dropdown";
const POS_LAYOUT_STORAGE_KEY = "pharmacare_pos_layout_mode";

// قراءة تفضيل وضع العرض المحفوظ محلياً مع اعتماد الإعداد الافتراضي من قاعدة البيانات عند أول تشغيل
const loadSavedPosLayoutMode = (
  fallbackMode: PosLayoutMode = "split",
): PosLayoutMode => {
  try {
    const saved = window.localStorage.getItem(POS_LAYOUT_STORAGE_KEY);
    if (saved === "dropdown" || saved === "split") return saved;
    return fallbackMode;
  } catch {
    return fallbackMode;
  }
};

/**
 * شاشة نقطة البيع الموحدة (POS)
 * طبقة Presentation خالصة: تعرض الحالة وتستدعي إجراءات الـ Store فقط.
 */
export const POSView: React.FC = () => {
  const store = usePosStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isDosageModalOpen, setIsDosageModalOpen] = useState(false);
  const [dosageModalInvoice, setDosageModalInvoice] =
    useState<InvoiceEntity | null>(null);
  const [isContraindicatedConfirmOpen, setIsContraindicatedConfirmOpen] =
    useState(false);

  const contraindicatedAlerts = useMemo(
    () =>
      store.interactionAlerts.filter((a) => a.severity === "CONTRAINDICATED"),
    [store.interactionAlerts],
  );

  useEffect(() => {
    if (contraindicatedAlerts.length === 0 && isContraindicatedConfirmOpen) {
      setIsContraindicatedConfirmOpen(false);
    }
  }, [contraindicatedAlerts.length, isContraindicatedConfirmOpen]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // حالة وضع عرض نقطة البيع (تعتمد الإعداد العام المحفوظ وتستجيب لزر التبديل السريع)
  const [layoutMode, setLayoutMode] = useState<PosLayoutMode>(() =>
    loadSavedPosLayoutMode(store.settings.defaultPosLayoutMode ?? "split"),
  );

  useEffect(() => {
    if (store.settings.defaultPosLayoutMode) {
      setLayoutMode(store.settings.defaultPosLayoutMode);
    }
  }, [store.settings.defaultPosLayoutMode]);

  // تتبّع الصنف المظلّل حالياً داخل القائمة المنسدلة لربطه باختصار البدائل العلمية (F4)
  const [highlightedDropdownProduct, setHighlightedDropdownProduct] =
    useState<ProductEntity | null>(null);

  // التبديل بين وضعي العرض وحفظ التفضيل في localStorage مع إعادة التركيز تلقائياً لخانة البحث
  const handleToggleLayoutMode = useCallback(() => {
    setLayoutMode((prev) => {
      const next: PosLayoutMode = prev === "split" ? "dropdown" : "split";
      try {
        window.localStorage.setItem(POS_LAYOUT_STORAGE_KEY, next);
      } catch {
        // تجاهل خطأ التخزين في حال كان الوصول إلى localStorage مقيّداً
      }
      return next;
    });
    setHighlightedDropdownProduct(null);
    window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 40);
  }, []);

  // التحقق من حالة الوردية المفتوحة وآخر وردية مغلقة لحساب العهدة المرحلة
  const openShift = useMemo(
    () => store.shifts.find((s) => s.status === "OPEN"),
    [store.shifts],
  );
  const lastClosedShift = useMemo(
    () => store.shifts.find((s) => s.status === "CLOSED"),
    [store.shifts],
  );

  const isShiftLocked = !openShift;

  // اكتشاف ما إذا كان المستخدم النشط يختلف عن صاحب عهدة الدرج المفتوحة حالياً
  const isDifferentShiftOwner = Boolean(
    openShift &&
    store.currentUser &&
    ((openShift.openedByUserId &&
      openShift.openedByUserId !== store.currentUser.id) ||
      (!openShift.openedByUserId &&
        openShift.pharmacistName.trim() !== store.currentUser.name.trim())),
  );

  // تعطيل قارئ الباركود واختصارات لوحة المفاتيح عند فتح أي نافذة منبثقة أو عند قفل الوردية
  const isAnyModalOpen =
    isShiftLocked ||
    isHistoryOpen ||
    isDosageModalOpen ||
    isContraindicatedConfirmOpen ||
    Boolean(store.pendingControlledItem) ||
    Boolean(store.selectedProductForAlternatives) ||
    Boolean(store.lastPrintedInvoice);

  // ربط قارئ الباركود الليزري وتنظيف حقل البحث بعد كل مسح ناجح
  useBarcodeScanner(!isAnyModalOpen, () => setSearchQuery(""));

  // اختصارات «صفر ماوس» (+ / - / Tab / Delete) للتحكم السريع بآخر صنف مضاف للسلة
  usePosZeroMouseShortcuts({
    enabled: !isAnyModalOpen,
    searchQuery,
    searchInputRef,
    activeCartItem: store.cart[0],
    scannerMaxIntervalMs: store.settings.scannerMaxIntervalMs || 45,
    onIncrementQty: store.updateCartQty,
    onToggleUnit: store.toggleCartItemUnit,
    onRemoveItem: store.removeFromCart,
  });

  // اختصارات التبديل السريع بين الفواتير المعلّقة (Alt + 1 .. Alt + 9)
  useHeldInvoicesShortcuts({
    enabled: !isAnyModalOpen,
    heldInvoices: store.heldInvoices,
    onResumeInvoice: store.resumeInvoice,
  });

  // بناء فهرس البحث الضبابي والصوتي مرة واحدة عند تغيّر قائمة الأدوية
  const productSearchIndex = useMemo(
    () => buildProductSearchIndex(store.products),
    [store.products],
  );

  const filteredProducts = useMemo(
    () => searchProductsFuzzy(productSearchIndex, searchQuery, 60),
    [productSearchIndex, searchQuery],
  );

  const cartSubtotal = useMemo(
    () => store.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0),
    [store.cart],
  );

  const cartNetTotal = useMemo(
    () => cartSubtotal - (cartSubtotal * store.discountPercent) / 100,
    [cartSubtotal, store.discountPercent],
  );

  // معالج الضغط على Enter داخل خانة البحث (مسح مباشر للباركود/الفاتورة أو إدراج أول مطابقة)
  const handleSearchEnter = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== "Enter" || isShiftLocked) return;
      const q = searchQuery.trim();
      if (!q) return;

      const isDirectScanQuery =
        q.toUpperCase().startsWith("INV-") ||
        q.toUpperCase().endsWith("-S") ||
        store.products.some((p) => p.barcode.toLowerCase() === q.toLowerCase());

      if (isDirectScanQuery) {
        const handled = store.handleBarcodeScan(q);
        if (handled) {
          setSearchQuery("");
        }
        return;
      }

      const firstMatch = filteredProducts[0];
      if (firstMatch) {
        store.requestAddToCart(firstMatch, "pack");
        setSearchQuery("");
      } else {
        SoundFeedbackService.playWarningBuzzer();
        store.setNotification({
          type: "warning",
          message: `لم يتم العثور على صنف دوائي مطابق لـ (${q})`,
        });
      }
    },
    [searchQuery, filteredProducts, store, isShiftLocked],
  );

  const handleAddToCart = useCallback(
    (product: ProductEntity, unit: "pack" | "strip") => {
      if (isShiftLocked) return;
      store.requestAddToCart(product, unit);
    },
    [store, isShiftLocked],
  );

  const handleCloseReceiptModal = useCallback(() => {
    const closedInvoice = store.lastPrintedInvoice;
    store.setLastPrintedInvoice(null);
    if (
      closedInvoice &&
      closedInvoice.type === "SALE" &&
      store.settings.autoOpenDosageLabelModal
    ) {
      setDosageModalInvoice(closedInvoice);
      setIsDosageModalOpen(true);
    }
  }, [store]);
  const handleOpenDosageLabelsFromReceipt = useCallback(
    (invoice: InvoiceEntity) => {
      store.setLastPrintedInvoice(null);
      setDosageModalInvoice(invoice);
      setIsDosageModalOpen(true);
    },
    [store],
  );

  const handleSaveDefaultDosage = useCallback(
    async (productId: string, dosageText: string) => {
      await store.updateProductDetails(productId, {
        defaultDosage: dosageText,
      });
    },
    [store],
  );
  const recentSaleInvoices = useMemo(
    () => store.invoices.filter((inv) => inv.type === "SALE").slice(0, 8),
    [store.invoices],
  );

  const handleRequestCheckout = useCallback(() => {
    if (isShiftLocked) return;
    if (store.invoiceMode === "SALE" && contraindicatedAlerts.length > 0) {
      SoundFeedbackService.playWarningBuzzer();
      setIsContraindicatedConfirmOpen(true);
      return;
    }
    void store.completeCheckout();
  }, [isShiftLocked, store, contraindicatedAlerts.length]);

  const handleConfirmContraindicatedCheckout = useCallback(() => {
    setIsContraindicatedConfirmOpen(false);
    void store.completeCheckout();
  }, [store]);

  // اختصارات الوظائف الأساسية لنقطة البيع (F1 إتمام البيع، F2 البحث، F4 البدائل، F5 تعليق، F6 مرتجع)
  useKeyboardShortcuts({
    onCheckout: handleRequestCheckout,
    onFocusSearch: () => {
      if (isShiftLocked) return;
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    },
    onAlternatives: () => {
      if (isShiftLocked) return;
      // أولوية لآخر صنف في السلة، ثم الصنف المظلّل في القائمة المنسدلة، ثم أول نتيجة بحث
      const target =
        store.cart[0]?.product ||
        highlightedDropdownProduct ||
        filteredProducts[0] ||
        null;
      if (target) store.setSelectedProductForAlternatives(target);
    },
    onHoldResume: () => {
      if (isShiftLocked) return;
      store.holdCurrentInvoice();
    },
    onReturn: () => {
      if (isShiftLocked) return;
      store.toggleReturnMode();
    },
  });

  // تركيز تلقائي على خانة البحث عند دخول شاشة نقطة البيع والوردية مفتوحة
  useEffect(() => {
    if (!isAnyModalOpen) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(timer);
    }
  }, [isAnyModalOpen]);

  // زر تبديل وضع العرض المدمج بمحاذاة خانة البحث في كلا الوضعين دون استهلاك ارتفاع إضافي
  const layoutToggleButton = (
    <div className="shrink-0 flex items-center gap-1.5">
      <button
        type="button"
        disabled={store.cart.length === 0 || isShiftLocked}
        onClick={() => {
          setDosageModalInvoice(null);
          setIsDosageModalOpen(true);
        }}
        title="تصميم وطباعة ملصقات الجرعات الحرارية لأصناف السلة"
        className="h-[42px] px-3 rounded-xl border border-sky-700/70 bg-sky-950/50 hover:bg-sky-900/70 disabled:opacity-40 disabled:cursor-not-allowed text-sky-200 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
      >
        <Tag className="w-4 h-4 text-sky-400" />
        <span className="hidden xl:inline">ملصقات الجرعات</span>
      </button>

      <button
        type="button"
        onClick={handleToggleLayoutMode}
        title={
          layoutMode === "split"
            ? "التبديل إلى وضع البحث المنسدل (إخفاء الجدول وتوسيع السلة على كامل الشاشة)"
            : "العودة إلى الوضع الكلاسيكي المقسوم (جدول الأدوية + السلة)"
        }
        className="h-[42px] px-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 hover:border-blue-500/70 text-slate-200 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
      >
        {layoutMode === "split" ? (
          <>
            <PanelTop className="w-4 h-4 text-sky-400" />
            <span className="hidden xl:inline">بحث منسدل</span>
          </>
        ) : (
          <>
            <Columns2 className="w-4 h-4 text-sky-400" />
            <span className="hidden xl:inline">عرض مقسوم</span>
          </>
        )}
      </button>
    </div>
  );

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden">
      {/* شريط تنبيه عند اختلاف المستخدم النشط عن صاحب عهدة الوردية المفتوحة */}
      {isDifferentShiftOwner && openShift && store.currentUser && (
        <div className="bg-amber-950/60 border-b border-amber-700/70 px-4 py-1.5 flex items-center justify-between gap-3 text-[11px] text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowRightLeft className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">
              عهدة الدرج المفتوحة باسم{" "}
              <b className="text-white">{openShift.pharmacistName}</b> •
              المستخدم النشط الآن:{" "}
              <b className="text-amber-300">{store.currentUser.name}</b>
            </span>
          </div>
          <span className="text-[10px] text-amber-300/80 shrink-0 hidden md:inline">
            تبقى الفواتير مرتبطة بالدرج المفتوح حتى إغلاق الوردية يدوياً
          </span>
        </div>
      )}

      {/* شريط تحذيرات التداخلات الدوائية الحرجة بين أصناف السلة */}
      {store.interactionAlerts.length > 0 && (
        <InteractionAlertBar alerts={store.interactionAlerts} />
      )}

      {/* شريط الفواتير المعلّقة وسجل الفواتير السريع */}
      <HeldInvoicesBar
        heldInvoices={store.heldInvoices}
        onResume={(id) => store.resumeInvoice(id)}
        activeCustomerName={store.customerName}
        activeCartCount={store.cart.length}
        activeCartTotal={cartNetTotal}
        onHoldCurrent={() => store.holdCurrentInvoice()}
        invoicesCount={store.invoices.length}
        onOpenHistory={() => setIsHistoryOpen(true)}
      />

      {/* تبديل التخطيط بين الوضع الكلاسيكي المقسوم (جدول + سلة) ووضع البحث المنسدل (سلة موسّعة) */}
      {layoutMode === "split" ? (
        <div className="flex-1 flex overflow-hidden">
          <ProductCatalog
            ref={searchInputRef}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSearchEnter={handleSearchEnter}
            products={filteredProducts}
            onAddToCart={handleAddToCart}
            onShowAlternatives={(p) =>
              store.setSelectedProductForAlternatives(p)
            }
            invoiceMode={store.invoiceMode}
            layoutToggle={layoutToggleButton}
          />

          <CartView
            cart={store.cart}
            subtotal={cartSubtotal}
            discountPercent={store.discountPercent}
            paymentMode={store.paymentMode}
            customerName={store.customerName}
            invoiceMode={store.invoiceMode}
            heldCount={store.heldInvoices.length}
            returnSourceInvoiceId={store.returnSourceInvoiceId}
            recentSaleInvoices={recentSaleInvoices}
            isShortcutsPaused={isAnyModalOpen}
            onLoadInvoiceForReturn={store.loadInvoiceForReturn}
            onSetDiscount={store.setDiscountPercent}
            onSetPaymentMode={store.setPaymentMode}
            onSetCustomerName={store.setCustomerName}
            updateQty={store.updateCartQty}
            onToggleUnit={store.toggleCartItemUnit}
            removeFromCart={store.removeFromCart}
            onCheckout={handleRequestCheckout}
            onToggleReturn={store.toggleReturnMode}
            onHold={() => store.holdCurrentInvoice()}
          />
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          <PosDropdownSearchBar
            ref={searchInputRef}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onDirectSearchEnter={handleSearchEnter}
            products={filteredProducts}
            allProducts={store.products}
            onAddToCart={handleAddToCart}
            onShowAlternatives={(p) =>
              store.setSelectedProductForAlternatives(p)
            }
            onHighlightedProductChange={setHighlightedDropdownProduct}
            invoiceMode={store.invoiceMode}
            layoutToggle={layoutToggleButton}
          />

          <CartView
            isExpanded
            cart={store.cart}
            subtotal={cartSubtotal}
            discountPercent={store.discountPercent}
            paymentMode={store.paymentMode}
            customerName={store.customerName}
            invoiceMode={store.invoiceMode}
            heldCount={store.heldInvoices.length}
            returnSourceInvoiceId={store.returnSourceInvoiceId}
            recentSaleInvoices={recentSaleInvoices}
            isShortcutsPaused={isAnyModalOpen}
            onLoadInvoiceForReturn={store.loadInvoiceForReturn}
            onSetDiscount={store.setDiscountPercent}
            onSetPaymentMode={store.setPaymentMode}
            onSetCustomerName={store.setCustomerName}
            updateQty={store.updateCartQty}
            onToggleUnit={store.toggleCartItemUnit}
            removeFromCart={store.removeFromCart}
            onCheckout={handleRequestCheckout}
            onToggleReturn={store.toggleReturnMode}
            onHold={() => store.holdCurrentInvoice()}
          />
        </div>
      )}

      {/* طبقة قفل نقطة البيع عند عدم وجود وردية مفتوحة */}
      {isShiftLocked && (
        <ShiftLockOverlay
          currentUser={store.currentUser}
          lastClosedShift={lastClosedShift}
          onOpenShift={store.openNewShift}
          onShiftOpenedFocus={() => searchInputRef.current?.focus()}
        />
      )}

      {/* نافذة توثيق صرف الأدوية المراقبة */}
      <ControlledDrugModal
        pendingItem={store.pendingControlledItem}
        onClose={() => store.setPendingControlledItem(null)}
        onConfirm={(product, unit, meta) =>
          store.addToCart(product, unit, meta)
        }
      />
      {/* نافذة البدائل العلمية المتوفرة (F4) */}
      <AlternativesModal
        product={store.selectedProductForAlternatives}
        onClose={() => store.setSelectedProductForAlternatives(null)}
      />

      {/* نافذة معاينة وطباعة الإيصال الحراري */}
      <ThermalReceiptModal
        invoice={store.lastPrintedInvoice}
        onClose={handleCloseReceiptModal}
        onOpenDosageLabels={handleOpenDosageLabelsFromReceipt}
      />

      {/* نافذة تصميم وطباعة ملصقات الجرعات الحرارية */}
      <DosageLabelModal
        isOpen={isDosageModalOpen}
        onClose={() => {
          setIsDosageModalOpen(false);
          setDosageModalInvoice(null);
        }}
        invoice={dosageModalInvoice}
        cart={dosageModalInvoice ? undefined : store.cart}
        customerName={store.customerName}
        onSaveDefaultDosage={handleSaveDefaultDosage}
      />

      {/* نافذة سجل فواتير المبيعات والمرتجعات */}
      <InvoicesHistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
      />
      {/* نافذة حاجز التأكيد الصيدلاني عند وجود مضاد استطباب قطعي (CONTRAINDICATED) */}
      {isContraindicatedConfirmOpen && contraindicatedAlerts.length > 0 && (
        <ContraindicatedConfirmModal
          alerts={contraindicatedAlerts}
          onCancel={() => setIsContraindicatedConfirmOpen(false)}
          onConfirmOverride={handleConfirmContraindicatedCheckout}
        />
      )}
    </div>
  );
};

const getSeverityMeta = (severity: DrugInteractionAlert["severity"]) => {
  if (severity === "CONTRAINDICATED") {
    return {
      label: "مضاد استطباب قطعي",
      badgeClass: "bg-red-600 text-white border border-red-400 shadow-sm",
      titleClass: "text-red-200",
      bodyClass: "text-red-100/95",
      recClass: "text-amber-200",
    };
  }
  if (severity === "HIGH") {
    return {
      label: "تداخل خطير",
      badgeClass: "bg-rose-900/90 text-rose-200 border border-rose-600",
      titleClass: "text-rose-200",
      bodyClass: "text-rose-100/90",
      recClass: "text-amber-200/95",
    };
  }
  return {
    label: "تنبيه متوسط",
    badgeClass: "bg-amber-900/80 text-amber-200 border border-amber-600/80",
    titleClass: "text-amber-200",
    bodyClass: "text-amber-100/90",
    recClass: "text-sky-200/90",
  };
};

const getAlertTypeLabel = (alertType?: DrugInteractionAlert["alertType"]) => {
  if (alertType === "DUPLICATE_INGREDIENT") return "تكرار مادة فعالة";
  if (alertType === "THERAPEUTIC_DUPLICATION") return "ازدواجية علاجية";
  return null;
};

const InteractionAlertBar: React.FC<{ alerts: DrugInteractionAlert[] }> = ({
  alerts,
}) => {
  const hasContraindicated = alerts.some(
    (a) => a.severity === "CONTRAINDICATED",
  );
  const hasHigh = alerts.some((a) => a.severity === "HIGH");

  const containerClass = hasContraindicated
    ? "bg-red-950/95 border-b-2 border-red-500"
    : hasHigh
      ? "bg-rose-950/95 border-b-2 border-rose-600"
      : "bg-amber-950/90 border-b border-amber-600/80";

  return (
    <div
      className={`${containerClass} px-4 py-2 flex items-start gap-3 max-h-40 overflow-y-auto`}
    >
      {hasContraindicated ? (
        <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5 animate-pulse" />
      ) : (
        <AlertTriangle
          className={`w-5 h-5 shrink-0 mt-0.5 ${
            hasHigh ? "text-rose-400" : "text-amber-400"
          }`}
        />
      )}

      <div className="flex-1 space-y-1.5 min-w-0">
        {alerts.map((a) => {
          const sev = getSeverityMeta(a.severity);
          const typeLabel = getAlertTypeLabel(a.alertType);
          return (
            <div
              key={a.id}
              className="text-xs leading-relaxed border-b border-white/10 last:border-b-0 pb-1 last:pb-0"
            >
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-extrabold ${sev.badgeClass}`}
                >
                  {sev.label}
                </span>
                {typeLabel && (
                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-900/70 border border-white/15 text-slate-200">
                    {typeLabel}
                  </span>
                )}
                <span className={`font-extrabold ${sev.titleClass}`}>
                  {a.drugAName} + {a.drugBName}
                </span>
                <span className={sev.bodyClass}>— {a.description}</span>
              </div>

              {a.recommendation && (
                <div className={`text-[11px] mt-0.5 ${sev.recClass}`}>
                  <b>التصرف الصيدلاني:</b> {a.recommendation}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ContraindicatedConfirmModal: React.FC<{
  alerts: DrugInteractionAlert[];
  onCancel: () => void;
  onConfirmOverride: () => void;
}> = ({ alerts, onCancel, onConfirmOverride }) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-2xl bg-slate-900 border-2 border-red-600 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-red-950/90 border-b border-red-700/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-6 h-6 text-red-400 shrink-0 animate-pulse" />
            <div>
              <h3 className="text-sm font-extrabold text-white">
                توقف — يوجد مضاد استطباب قطعي (CONTRAINDICATED) في السلة
              </h3>
              <p className="text-[11px] text-red-200 mt-0.5">
                لا يُنصح بصرف هذه الأصناف معاً إلا بعد مراجعة الطبيب المعالج
                وتوثيق الاستثناء.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg bg-red-900/60 hover:bg-red-800 text-red-200 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {alerts.map((a) => (
            <div
              key={a.id}
              className="p-3.5 rounded-xl bg-red-950/40 border border-red-700/70 space-y-1.5 text-xs"
            >
              <div className="font-extrabold text-red-200">
                ⛔ {a.drugAName} + {a.drugBName}
              </div>
              {a.mechanism && (
                <div className="text-[11px] text-slate-300">
                  <b>الآلية:</b> {a.mechanism}
                </div>
              )}
              <div className="text-red-100 leading-relaxed">
                {a.description}
              </div>
              {a.recommendation && (
                <div className="text-[11.5px] text-amber-200 bg-slate-950/60 border border-amber-700/50 rounded-lg px-3 py-2 mt-1">
                  <b>التوصية الصيدلانية:</b> {a.recommendation}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="px-5 py-3.5 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs transition"
          >
            إلغاء ومراجعة السلة (موصى به)
          </button>

          <button
            type="button"
            onClick={onConfirmOverride}
            className="px-4 py-2 rounded-xl bg-red-950 hover:bg-red-700 border border-red-600 text-red-200 hover:text-white font-bold text-xs transition"
          >
            تجاوز وإتمام الصرف على مسؤولية الصيدلي
          </button>
        </div>
      </div>
    </div>
  );
};

export const EmptyCatalogHint: React.FC = () => (
  <div className="flex-1 flex items-center justify-center text-slate-600 text-xs gap-2">
    <Inbox className="w-5 h-5" /> لا توجد نتائج مطابقة للبحث
  </div>
);
