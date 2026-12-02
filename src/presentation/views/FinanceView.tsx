import React, { useCallback, useEffect, useMemo, useState } from "react";
import { usePosStore } from "../../application/store/usePosStore";
import { useCurrency } from "../hooks/useCurrency";
import { PartyAccountSummary } from "../../domain/entities";
import { resolveInvoicePaymentBreakdown } from "../../domain/entities/Invoice";
import { ShiftZReportCard } from "../components/finance/ShiftZReportCard";
import { CashExpensesPanel } from "../components/finance/CashExpensesPanel";
import { LedgerAccountsSection } from "../components/finance/LedgerAccountsSection";
import { ClosedShiftsTable } from "../components/finance/ClosedShiftsTable";
import { InvoicesHistoryTab } from "../components/finance/InvoicesHistoryTab";
import {
  IncomeStatementSummary,
  IncomeStatementTab,
} from "../components/finance/IncomeStatementTab";
import {
  Wallet,
  Lock,
  Users,
  History,
  FileText,
  TrendingUp,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

export type FinanceSubTab =
  | "shift"
  | "ledger"
  | "archive"
  | "invoices"
  | "income";

const FINANCE_SUB_TAB_META: Record<
  FinanceSubTab,
  { label: string; icon: React.ElementType; badgeCls: string }
> = {
  shift: {
    label: "الوردية والمصروفات اليومية",
    icon: Lock,
    badgeCls: "bg-purple-950/70 border-purple-800/80 text-purple-300",
  },
  ledger: {
    label: "الذمم والآجل",
    icon: Users,
    badgeCls: "bg-sky-950/70 border-sky-800/80 text-sky-300",
  },
  archive: {
    label: "أرشيف الورديات (Z-Reports)",
    icon: History,
    badgeCls: "bg-indigo-950/70 border-indigo-800/80 text-indigo-300",
  },
  invoices: {
    label: "سجل فواتير المبيعات والمرتجعات",
    icon: FileText,
    badgeCls: "bg-teal-950/70 border-teal-800/80 text-teal-300",
  },
  income: {
    label: "قائمة الدخل والأرباح",
    icon: TrendingUp,
    badgeCls: "bg-emerald-950/70 border-emerald-800/80 text-emerald-300",
  },
};

interface FinanceViewProps {
  activeSubTab?: FinanceSubTab;
  onChangeSubTab?: (tab: FinanceSubTab) => void;
}
export const FinanceView: React.FC<FinanceViewProps> = ({
  activeSubTab: controlledSubTab,
  onChangeSubTab,
}) => {
  const { format } = useCurrency();
  // التحقق من صلاحية المستخدم الحالي للاطلاع على التكلفة وصافي الربح (القيمة الافتراضية الآمنة: false)
  const canViewCostAndProfit = usePosStore(
    (s) => s.currentUser?.permissions.canViewCostAndProfit ?? false,
  );
  const {
    invoices,
    purchaseInvoices,
    purchaseReturns,
    expenses,
    shifts,
    ledgerPayments,
    addCashExpense,
    closeCurrentShift,
    openNewShift,
    recordLedgerPayment,
  } = usePosStore();

  const [internalSubTab, setInternalSubTab] = useState<FinanceSubTab>("shift");
  const activeSubTab = controlledSubTab ?? internalSubTab;
  const setActiveSubTab = useCallback(
    (tab: FinanceSubTab) => {
      setInternalSubTab(tab);
      onChangeSubTab?.(tab);
    },
    [onChangeSubTab],
  );
  // إغلاق آمن: العودة تلقائياً لتبويب الوردية عند تبديل المستخدم لحساب لا يملك صلاحية رؤية التكلفة والأرباح
  useEffect(() => {
    if (!canViewCostAndProfit && activeSubTab === "income") {
      setActiveSubTab("shift");
    }
  }, [canViewCostAndProfit, activeSubTab, setActiveSubTab]);

  const openShift = useMemo(
    () => shifts.find((s) => s.status === "OPEN"),
    [shifts],
  );
  const closedShifts = useMemo(
    () => shifts.filter((s) => s.status === "CLOSED"),
    [shifts],
  );

  // 1. حسابات قائمة الدخل المحاسبية (صافي المبيعات، تكلفة البضاعة المباعة COGS، وصافي الربح)
  const incomeStatement = useMemo<IncomeStatementSummary>(() => {
    let grossSales = 0;
    let totalReturns = 0;
    let netCogs = 0;

    invoices.forEach((inv) => {
      const cost = inv.totalCostAmount || 0;
      if (inv.type === "SALE") {
        grossSales += inv.totalAmount;
        netCogs += cost;
      } else if (inv.type === "RETURN") {
        totalReturns += inv.totalAmount;
        netCogs -= cost;
      }
    });

    const netRevenue = grossSales - totalReturns;
    const grossProfit = netRevenue - netCogs;
    const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
    const netOperatingProfit = grossProfit - totalExpenses;

    return {
      grossSales,
      totalReturns,
      netRevenue,
      netCogs,
      grossProfit,
      totalExpenses,
      netOperatingProfit,
    };
  }, [invoices, expenses]);

  // 2. تجميع حسابات ذمم العملاء (Accounts Receivable) شاملةً الفواتير الآجلة والجزء الآجل من المختلطة
  const customerAccounts = useMemo<PartyAccountSummary[]>(() => {
    const map = new Map<string, PartyAccountSummary>();

    invoices.forEach((inv) => {
      const { creditAmount } = resolveInvoicePaymentBreakdown(inv);
      if (creditAmount <= 0) return;

      const name = inv.customerName.trim() || "عميل آجل عام";
      const current = map.get(name) || {
        partyName: name,
        partyType: "CUSTOMER",
        totalCreditAmount: 0,
        totalPaidAmount: 0,
        remainingBalance: 0,
        lastTransactionAt: inv.createdAt,
      };

      if (inv.type === "SALE") {
        current.totalCreditAmount = Number(
          (current.totalCreditAmount + creditAmount).toFixed(2),
        );
      } else if (inv.type === "RETURN") {
        current.totalCreditAmount = Number(
          Math.max(0, current.totalCreditAmount - creditAmount).toFixed(2),
        );
      }
      if (inv.createdAt > current.lastTransactionAt) {
        current.lastTransactionAt = inv.createdAt;
      }
      map.set(name, current);
    });

    (ledgerPayments || [])
      .filter((p) => p.partyType === "CUSTOMER")
      .forEach((p) => {
        const name = p.partyName.trim();
        const current = map.get(name) || {
          partyName: name,
          partyType: "CUSTOMER",
          totalCreditAmount: 0,
          totalPaidAmount: 0,
          remainingBalance: 0,
          lastTransactionAt: p.createdAt,
        };
        current.totalPaidAmount = Number(
          (current.totalPaidAmount + p.amount).toFixed(2),
        );
        map.set(name, current);
      });

    return Array.from(map.values()).map((acc) => ({
      ...acc,
      remainingBalance: Number(
        Math.max(0, acc.totalCreditAmount - acc.totalPaidAmount).toFixed(2),
      ),
    }));
  }, [invoices, ledgerPayments]);

  // 3. تجميع حسابات ذمم المستودعات والموردين (Accounts Payable) مع خصم إشعارات الدائن لمرتجعات المشتريات
  const supplierAccounts = useMemo<PartyAccountSummary[]>(() => {
    const map = new Map<string, PartyAccountSummary>();

    purchaseInvoices
      .filter((pur) => pur.paymentMode === "CREDIT")
      .forEach((pur) => {
        const name = pur.supplierName.trim() || "مستودع عام";
        const current = map.get(name) || {
          partyName: name,
          partyType: "SUPPLIER",
          totalCreditAmount: 0,
          totalPaidAmount: 0,
          remainingBalance: 0,
          lastTransactionAt: pur.createdAt,
        };
        current.totalCreditAmount = Number(
          (current.totalCreditAmount + pur.totalAmount).toFixed(2),
        );
        if (pur.createdAt > current.lastTransactionAt) {
          current.lastTransactionAt = pur.createdAt;
        }
        map.set(name, current);
      });

    (purchaseReturns || [])
      .filter((ret) => ret.settlementMode === "CREDIT_NOTE")
      .forEach((ret) => {
        const name = ret.supplierName.trim() || "مستودع عام";
        const current = map.get(name) || {
          partyName: name,
          partyType: "SUPPLIER",
          totalCreditAmount: 0,
          totalPaidAmount: 0,
          remainingBalance: 0,
          lastTransactionAt: ret.createdAt,
        };
        current.totalCreditAmount = Number(
          Math.max(0, current.totalCreditAmount - ret.totalAmount).toFixed(2),
        );
        if (ret.createdAt > current.lastTransactionAt) {
          current.lastTransactionAt = ret.createdAt;
        }
        map.set(name, current);
      });

    (ledgerPayments || [])
      .filter((p) => p.partyType === "SUPPLIER")
      .forEach((p) => {
        const name = p.partyName.trim();
        const current = map.get(name) || {
          partyName: name,
          partyType: "SUPPLIER",
          totalCreditAmount: 0,
          totalPaidAmount: 0,
          remainingBalance: 0,
          lastTransactionAt: p.createdAt,
        };
        current.totalPaidAmount = Number(
          (current.totalPaidAmount + p.amount).toFixed(2),
        );
        map.set(name, current);
      });

    return Array.from(map.values()).map((acc) => ({
      ...acc,
      remainingBalance: Number(
        Math.max(0, acc.totalCreditAmount - acc.totalPaidAmount).toFixed(2),
      ),
    }));
  }, [purchaseInvoices, purchaseReturns, ledgerPayments]);

  const activeMeta = FINANCE_SUB_TAB_META[activeSubTab];
  const ActiveSubIcon = activeMeta.icon;
  return (
    <div className="flex-1 p-6 overflow-y-auto bg-slate-950 text-slate-200 text-xs">
      {/* الترويسة المدمجة + شارة حالة الوردية النشطة */}
      <div className="mb-5 flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2 flex-wrap">
            <Wallet className="w-5 h-5 text-purple-400" />
            <span>الصندوق</span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-lg border ${activeMeta.badgeCls}`}
            >
              <ActiveSubIcon className="w-3.5 h-3.5" />
              {activeMeta.label}
            </span>
          </h2>
          <p className="text-slate-400 mt-0.5">
            إدارة عهدة الدرج والمصروفات النثرية، سندات القبض والصرف، وأرشيف
            تقارير Z-Report.
          </p>
        </div>

        {openShift ? (
          <div className="bg-emerald-950/35 border border-emerald-800/80 rounded-xl px-3.5 py-2 flex items-center gap-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="leading-tight">
              <div className="text-[10px] text-emerald-300/80 font-bold">
                وردية مفتوحة • {openShift.pharmacistName}
              </div>
              <div className="text-xs text-white mt-0.5">
                النقد المتوقع بالدرج:{" "}
                <b className="font-mono text-amber-400">
                  {format(openShift.expectedDrawerCash)}
                </b>
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-amber-950/35 border border-amber-800/80 rounded-xl px-3.5 py-2 flex items-center gap-2 text-amber-300 font-bold">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>الوردية مغلقة حالياً — افتح وردية لاستلام العهدة</span>
          </div>
        )}
      </div>

      {/* التبويب الأول: الوردية وجرد الدرج + المصروفات النثرية اليومية */}
      {activeSubTab === "shift" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <ShiftZReportCard
            openShift={openShift}
            lastClosedShift={closedShifts[0]}
            onCloseShift={closeCurrentShift}
            onOpenShift={openNewShift}
          />

          <CashExpensesPanel
            expenses={expenses}
            onAddExpense={addCashExpense}
            canViewCostAndProfit={canViewCostAndProfit}
            activeShiftId={openShift?.id}
          />
        </div>
      )}

      {/* التبويب الثاني: الذمم والآجل بنظام القائمة + كشف الحساب التفاعلي وسجل السندات */}
      {activeSubTab === "ledger" && (
        <LedgerAccountsSection
          customerAccounts={customerAccounts}
          supplierAccounts={supplierAccounts}
          onRecordPayment={recordLedgerPayment}
          invoices={invoices}
          purchaseInvoices={purchaseInvoices}
          ledgerPayments={ledgerPayments || []}
          openShift={openShift}
          canViewSuppliers={canViewCostAndProfit}
        />
      )}

      {/* التبويب الثالث: أرشيف الورديات المغلقة */}
      {activeSubTab === "archive" && (
        <ClosedShiftsTable closedShifts={closedShifts} />
      )}

      {/* التبويب الرابع: سجل فواتير المبيعات والمرتجعات بجدول كامل العرض قابل للتوسيع */}
      {activeSubTab === "invoices" && (
        <InvoicesHistoryTab invoices={invoices} />
      )}

      {/* التبويب الخامس: قائمة الدخل والأرباح المحاسبية (محمي بصلاحية canViewCostAndProfit) */}
      {canViewCostAndProfit && activeSubTab === "income" && (
        <IncomeStatementTab
          incomeStatement={incomeStatement}
          expenses={expenses}
        />
      )}
    </div>
  );
};
