import React, { useEffect, useMemo, useState } from "react";
import { usePosStore } from "../../application/store/usePosStore";
import { PurchaseOrderEntity } from "../../domain/entities";
import {
  PackagePlus,
  ClipboardList,
  ClipboardCheck,
  FileText,
  Building2,
  Undo2,
} from "lucide-react";
import { SuppliersManagerModal } from "../components/purchases/SuppliersManagerModal";
import { PurchaseEntryTab } from "../components/purchases/PurchaseEntryTab";
import { PurchaseShortagesTab } from "../components/purchases/PurchaseShortagesTab";
import { PurchaseOrdersTab } from "../components/purchases/PurchaseOrdersTab";
import { PurchaseReturnsTab } from "../components/purchases/PurchaseReturnsTab";
import { PurchaseReportsTab } from "../components/purchases/PurchaseReportsTab";

export type PurchasesSubTab =
  | "entry"
  | "shortages"
  | "orders"
  | "returns"
  | "reports";

const PURCHASES_SUB_TAB_META: Record<
  PurchasesSubTab,
  { label: string; icon: React.ElementType; badgeCls: string }
> = {
  entry: {
    label: "إدخال فاتورة شراء وبونص",
    icon: PackagePlus,
    badgeCls: "bg-indigo-950/70 border-indigo-800/80 text-indigo-300",
  },
  shortages: {
    label: "دفتر النواقص والطلبيات",
    icon: ClipboardList,
    badgeCls: "bg-sky-950/70 border-sky-800/80 text-sky-300",
  },
  orders: {
    label: "أوامر الشراء (PO)",
    icon: ClipboardCheck,
    badgeCls: "bg-amber-950/70 border-amber-800/80 text-amber-300",
  },
  returns: {
    label: "مرتجع للمستودع",
    icon: Undo2,
    badgeCls: "bg-rose-950/70 border-rose-800/80 text-rose-300",
  },
  reports: {
    label: "تقارير وسجل فواتير الشراء",
    icon: FileText,
    badgeCls: "bg-emerald-950/70 border-emerald-800/80 text-emerald-300",
  },
};

interface PurchasesViewProps {
  activeSubTab?: PurchasesSubTab;
  onChangeSubTab?: (tab: PurchasesSubTab) => void;
  openSuppliersSignal?: number;
}

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  activeSubTab: controlledSubTab,
  onChangeSubTab,
  openSuppliersSignal = 0,
}) => {
  const canManagePurchases = usePosStore(
    (s) => s.currentUser?.permissions.canManagePurchases ?? false,
  );
  const canViewCost = usePosStore(
    (s) => s.currentUser?.permissions.canViewCostAndProfit ?? false,
  );
  const {
    products,
    purchaseInvoices,
    purchaseReturns,
    purchaseOrders,
    pendingOrderForInvoice,
    setPendingOrderForInvoice,
    suppliers,
    createPurchaseWithBonus,
    createPurchaseReturn,
  } = usePosStore();

  const [internalSubTab, setInternalSubTab] =
    useState<PurchasesSubTab>("entry");
  const activeSubTab = controlledSubTab ?? internalSubTab;
  const setActiveSubTab = (tab: PurchasesSubTab) => {
    setInternalSubTab(tab);
    onChangeSubTab?.(tab);
  };

  const [showSuppliersModal, setShowSuppliersModal] = useState(false);
  const [draftLinesCount, setDraftLinesCount] = useState(0);

  useEffect(() => {
    if (openSuppliersSignal > 0) {
      setShowSuppliersModal(true);
    }
  }, [openSuppliersSignal]);

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.isActive),
    [suppliers],
  );

  const shortageProducts = useMemo(
    () =>
      products
        .filter((p) => p.stockPacks <= p.minLimit)
        .sort((a, b) => a.stockPacks - b.stockPacks),
    [products],
  );

  const handleReceiveOrder = (order: PurchaseOrderEntity) => {
    setPendingOrderForInvoice(order);
    setActiveSubTab("entry");
  };

  if (!canManagePurchases) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 p-6">
        <div className="p-8 bg-rose-950/20 border border-rose-900/60 rounded-2xl text-rose-300 text-center max-w-md">
          <h3 className="font-bold text-sm">
            غير مصرح لك بالوصول لقسم المشتريات
          </h3>
          <p className="text-xs text-rose-400/80 mt-1">
            يرجى التبديل إلى حساب صيدلي أو مدير نظام يمتلك صلاحية إدارة
            المشتريات.
          </p>
        </div>
      </div>
    );
  }

  const isEntryScannerActive = activeSubTab === "entry" && !showSuppliersModal;
  const activeMeta = PURCHASES_SUB_TAB_META[activeSubTab];
  const ActiveSubIcon = activeMeta.icon;

  return (
    <div className="flex-1 p-6 overflow-y-auto bg-slate-950 text-slate-200 text-xs">
      <div className="mb-5 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2 flex-wrap">
            <PackagePlus className="w-5 h-5 text-indigo-400" />
            <span>المشتريات والبونص</span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-lg border ${activeMeta.badgeCls}`}
            >
              <ActiveSubIcon className="w-3.5 h-3.5" />
              {activeMeta.label}
              {activeSubTab === "entry" && draftLinesCount > 0 && (
                <span className="font-mono text-[10px] bg-black/25 px-1.5 py-0.2 rounded-full">
                  {draftLinesCount}
                </span>
              )}
            </span>
          </h2>
          <p className="text-slate-400 mt-0.5">
            إدخال فواتير الشراء بالباركود والتكلفة المرجحة، توزيع طلبيات
            النواقص، متابعة أوامر الشراء، ومرتجعات المستودعات.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSuppliersModal(true)}
          className="bg-slate-900 hover:bg-slate-800 border border-slate-700 text-indigo-300 hover:text-white font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 shadow transition"
        >
          <Building2 className="w-4 h-4 text-indigo-400" />
          <span>إدارة دليل المستودعات</span>
          <span className="font-mono text-[10px] bg-indigo-950 border border-indigo-800 text-indigo-200 px-2 py-0.5 rounded-full">
            {activeSuppliers.length}
          </span>
        </button>
      </div>

      {activeSubTab === "entry" && (
        <PurchaseEntryTab
          products={products}
          activeSuppliers={activeSuppliers}
          canViewCost={canViewCost}
          isScannerActive={isEntryScannerActive}
          pendingOrder={pendingOrderForInvoice}
          onClearPendingOrder={() => setPendingOrderForInvoice(null)}
          onOpenSuppliersModal={() => setShowSuppliersModal(true)}
          onLinesCountChange={setDraftLinesCount}
          onSubmitPurchase={createPurchaseWithBonus}
        />
      )}

      {activeSubTab === "shortages" && (
        <PurchaseShortagesTab
          shortageProducts={shortageProducts}
          canViewCost={canViewCost}
          onOpenSuppliersModal={() => setShowSuppliersModal(true)}
        />
      )}

      {activeSubTab === "orders" && (
        <PurchaseOrdersTab
          purchaseOrders={purchaseOrders}
          canViewCost={canViewCost}
          onReceiveOrder={handleReceiveOrder}
          onGoToShortages={() => setActiveSubTab("shortages")}
        />
      )}

      {activeSubTab === "returns" && (
        <PurchaseReturnsTab
          products={products}
          activeSuppliers={activeSuppliers}
          purchaseInvoices={purchaseInvoices}
          purchaseReturns={purchaseReturns}
          onCreatePurchaseReturn={createPurchaseReturn}
        />
      )}

      {activeSubTab === "reports" && (
        <PurchaseReportsTab purchaseInvoices={purchaseInvoices} />
      )}

      <SuppliersManagerModal
        isOpen={showSuppliersModal}
        onClose={() => setShowSuppliersModal(false)}
      />
    </div>
  );
};
