import React, { useCallback, useEffect, useMemo, useState } from "react";
import { usePosStore } from "../../application/store/usePosStore";
import { ProductEntity } from "../../domain/entities";
import { BarcodeLabelModal } from "../components/BarcodeLabelModal";
import { AddProductModal } from "../components/inventory/AddProductModal";
import { StockAdjustmentModal } from "../components/inventory/StockAdjustmentModal";
import { InventoryHeaderActions } from "../components/inventory/InventoryHeaderActions";
import { InventoryStockTab } from "../components/inventory/InventoryStockTab";
import { InventoryLossesTab } from "../components/inventory/InventoryLossesTab";
import { StocktakeSessionsTab } from "../components/inventory/StocktakeSessionsTab";
import { ClipboardCheck, ClipboardList, Package } from "lucide-react";

export type InventorySubTab = "stock" | "stocktake" | "losses";

const INVENTORY_SUB_TAB_META: Record<
  InventorySubTab,
  { label: string; icon: React.ElementType; badgeCls: string }
> = {
  stock: {
    label: "المخزون ورادار الصلاحيات",
    icon: Package,
    badgeCls: "bg-amber-950/60 border-amber-800/80 text-amber-300",
  },
  stocktake: {
    label: "جلسات الجرد الفعلي",
    icon: ClipboardList,
    badgeCls: "bg-emerald-950/60 border-emerald-800/80 text-emerald-300",
  },
  losses: {
    label: "سجل التوالف والكسور والفروقات الجردية",
    icon: ClipboardCheck,
    badgeCls: "bg-rose-950/60 border-rose-800/80 text-rose-300",
  },
};

interface InventoryViewProps {
  activeSubTab?: InventorySubTab;
  onChangeSubTab?: (tab: InventorySubTab) => void;
}

interface AdjustmentTarget {
  product: ProductEntity;
  batchId?: string;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  activeSubTab: controlledSubTab,
  onChangeSubTab,
}) => {
  const {
    products,
    invoices,
    expenses,
    applyBulkPricing,
    addNewProduct,
    importProductsBatch,
  } = usePosStore();

  const canBulkPricing = usePosStore(
    (s) => s.currentUser?.permissions.canBulkPricing ?? false,
  );
  const canViewCost = usePosStore(
    (s) => s.currentUser?.permissions.canViewCostAndProfit ?? false,
  );

  const [internalSubTab, setInternalSubTab] =
    useState<InventorySubTab>("stock");
  const activeSubTab = controlledSubTab ?? internalSubTab;
  const setActiveSubTab = useCallback(
    (tab: InventorySubTab) => {
      setInternalSubTab(tab);
      onChangeSubTab?.(tab);
    },
    [onChangeSubTab],
  );

  const [showAddModal, setShowAddModal] = useState(false);
  const [barcodeProduct, setBarcodeProduct] = useState<ProductEntity | null>(
    null,
  );
  const [adjustmentTarget, setAdjustmentTarget] =
    useState<AdjustmentTarget | null>(null);

  // إغلاق آمن: العودة تلقائياً لتبويب المخزون إذا تم تبديل المستخدم لحساب لا يملك صلاحية عرض التكلفة والخسائر
  useEffect(() => {
    if (!canViewCost && activeSubTab === "losses") {
      setActiveSubTab("stock");
    }
  }, [canViewCost, activeSubTab, setActiveSubTab]);

  // سجل التوالف والفروقات الجردية المقيدة مالياً
  const inventoryLossLogs = useMemo(
    () => expenses.filter((e) => e.shiftId === "INVENTORY-LOSS"),
    [expenses],
  );

  const isExternalModalOpen =
    showAddModal || Boolean(barcodeProduct) || Boolean(adjustmentTarget);

  const activeMeta = INVENTORY_SUB_TAB_META[activeSubTab];
  const ActiveSubIcon = activeMeta.icon;
  return (
    <div className="flex-1 p-6 overflow-y-auto bg-slate-950 text-slate-200 text-xs">
      {/* الترويسة العليا المدمجة: زر إضافة رئيسي + قائمة أدوات المخزون المنسدلة */}
      <InventoryHeaderActions
        products={products}
        canBulkPricing={canBulkPricing}
        onOpenAddModal={() => setShowAddModal(true)}
        onImportProductsBatch={async (imported) => {
          await importProductsBatch(imported);
        }}
        onApplyBulkPricing={applyBulkPricing}
      />
      {/* مؤشر القسم الفرعي النشط بدلاً من شريط التبويبات المكرر */}
      <div className="mb-4 flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-lg border ${activeMeta.badgeCls}`}
        >
          <ActiveSubIcon className="w-3.5 h-3.5" />
          {activeMeta.label}
        </span>
      </div>
      {/* التبويب الأول: المخزون ورادار الصلاحيات بالجدول الكامل ونافذة التفاصيل */}
      {activeSubTab === "stock" && (
        <InventoryStockTab
          products={products}
          invoices={invoices}
          isExternalModalOpen={isExternalModalOpen}
          onPrintBarcode={setBarcodeProduct}
          onAdjustStock={(product, batchId) =>
            setAdjustmentTarget({ product, batchId })
          }
        />
      )}

      {/* التبويب الثاني: جلسات الجرد الفعلي المنظّم (Cycle Stocktake) */}
      {activeSubTab === "stocktake" && <StocktakeSessionsTab />}

      {/* التبويب الثالث: سجل التوالف والكسور والفروقات الجردية المقيدة مالياً */}
      {canViewCost && activeSubTab === "losses" && (
        <InventoryLossesTab logs={inventoryLossLogs} />
      )}

      {/* النوافذ المنبثقة */}
      <BarcodeLabelModal
        product={barcodeProduct}
        onClose={() => setBarcodeProduct(null)}
      />

      <StockAdjustmentModal
        product={adjustmentTarget?.product ?? null}
        initialBatchId={adjustmentTarget?.batchId}
        onClose={() => setAdjustmentTarget(null)}
      />

      <AddProductModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        onAddProduct={addNewProduct}
      />
    </div>
  );
};
