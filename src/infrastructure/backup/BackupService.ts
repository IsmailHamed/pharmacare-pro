import { PharmacySettingsEntity } from "../../domain/entities";
import { CURRENT_BRANCH_ID, sqliteEngine } from "../db/database";
import { DEFAULT_ADMIN_USER } from "../db/seedData";
import { SettingsService } from "../config/SettingsService";
import {
  FullBackupPayload,
  parseAndValidateBackupJson,
} from "./backupValidator";
import { writeSnapshotToDesktopSQLite } from "./backupSqliteWriter";

export type { FullBackupPayload };

export interface BackupRestoreSummary {
  productsCount: number;
  invoicesCount: number;
  usersCount: number;
  suppliersCount: number;
  purchaseOrdersCount: number;
  exportedAt: string;
}

export class BackupService {
  /**
   * بناء كائن النسخة الاحتياطية الكامل بجميع الجداول التشغيلية والإعدادات
   */
  static buildBackupPayload(
    stateData: FullBackupPayload["data"],
    settings: PharmacySettingsEntity,
  ): FullBackupPayload {
    const now = new Date();

    const resolvedUsers =
      stateData.users && stateData.users.length > 0
        ? stateData.users
        : sqliteEngine.getSnapshot().users || [DEFAULT_ADMIN_USER];

    const resolvedSuppliers = Array.isArray(stateData.suppliers)
      ? stateData.suppliers
      : sqliteEngine.getSnapshot().suppliers || [];

    const resolvedPurchaseOrders = Array.isArray(stateData.purchaseOrders)
      ? stateData.purchaseOrders
      : sqliteEngine.getSnapshot().purchaseOrders || [];

    const resolvedPurchaseReturns = Array.isArray(stateData.purchaseReturns)
      ? stateData.purchaseReturns
      : sqliteEngine.getSnapshot().purchaseReturns || [];

    const resolvedStocktakeSessions = Array.isArray(stateData.stocktakeSessions)
      ? stateData.stocktakeSessions
      : sqliteEngine.getSnapshot().stocktakeSessions || [];

    return {
      meta: {
        app: "PharmaCare Pro",
        version: "1.0.0",
        branchId: CURRENT_BRANCH_ID,
        exportedAt: now.toISOString(),
      },
      settings,
      data: {
        ...stateData,
        users: resolvedUsers,
        suppliers: resolvedSuppliers,
        purchaseOrders: resolvedPurchaseOrders,
        purchaseReturns: resolvedPurchaseReturns,
        stocktakeSessions: resolvedStocktakeSessions,
      },
    };
  }

  /**
   * تصدير نسخة احتياطية كاملة كملف JSON وتحديث توقيت آخر نسخ يدوي
   */
  static exportBackupFile(
    stateData: FullBackupPayload["data"],
    settings: PharmacySettingsEntity,
  ): string {
    const now = new Date();
    const datePart = now.toISOString().slice(0, 10);
    const timePart = now.toTimeString().slice(0, 5).replace(":", "-");
    const fileName = `PharmaCare_Backup_${datePart}_${timePart}.json`;

    const backupObject = this.buildBackupPayload(stateData, settings);
    const jsonString = JSON.stringify(backupObject, null, 2);
    const blob = new Blob([jsonString], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    SettingsService.patchSettings({
      lastManualBackupAt: backupObject.meta.exportedAt,
    });

    return fileName;
  }

  /**
   * التحقق من نص JSON واستعادة كافة الجداول في SQLite (pharmacare.db) والذاكرة المحلية
   */
  static async restoreFromBackupJson(
    rawText: string,
  ): Promise<BackupRestoreSummary> {
    const {
      snapshot,
      settings,
      exportedAt,
      overwriteUsersTable,
      overwriteSuppliersTable,
      overwritePurchaseOrdersTable,
      overwritePurchaseReturnsTable,
      overwriteStocktakeSessionsTable,
    } = parseAndValidateBackupJson(rawText);

    // 1. تنفيذ الاستعادة أولاً داخل SQLite (pharmacare.db) في معاملة ذرية واحدة
    await writeSnapshotToDesktopSQLite(
      snapshot,
      overwriteUsersTable,
      overwriteSuppliersTable,
      overwritePurchaseOrdersTable,
      overwritePurchaseReturnsTable,
      overwriteStocktakeSessionsTable,
    );

    // 2. استعادة إعدادات الصيدلية إن وجدت مع اعتماد اكتمال الإعداد الأولي
    if (settings) {
      SettingsService.saveSettings({
        ...settings,
        onboardingCompleted: true,
      });
    } else {
      SettingsService.patchSettings({ onboardingCompleted: true });
    }

    // 3. تحديث المحرك المحلي (sqliteEngine) بعد نجاح الكتابة على سطح المكتب
    sqliteEngine.commit((draft) => {
      draft.products = snapshot.products;
      draft.invoices = snapshot.invoices;
      draft.purchaseInvoices = snapshot.purchaseInvoices;
      draft.controlledLogs = snapshot.controlledLogs;
      draft.expenses = snapshot.expenses;
      draft.shifts = snapshot.shifts;
      draft.syncQueue = snapshot.syncQueue;
      draft.ledgerPayments = snapshot.ledgerPayments;
      if (snapshot.users) {
        draft.users = snapshot.users;
      }
      if (snapshot.suppliers) {
        draft.suppliers = snapshot.suppliers;
      }
      if (snapshot.purchaseOrders) {
        draft.purchaseOrders = snapshot.purchaseOrders;
      }
      if (snapshot.purchaseReturns) {
        draft.purchaseReturns = snapshot.purchaseReturns;
      }
      if (snapshot.stocktakeSessions) {
        draft.stocktakeSessions = snapshot.stocktakeSessions;
      }
    });

    return {
      productsCount: snapshot.products.length,
      invoicesCount: snapshot.invoices.length,
      usersCount:
        snapshot.users?.length ?? sqliteEngine.getSnapshot().users?.length ?? 1,
      suppliersCount:
        snapshot.suppliers?.length ??
        sqliteEngine.getSnapshot().suppliers?.length ??
        0,
      purchaseOrdersCount:
        snapshot.purchaseOrders?.length ??
        sqliteEngine.getSnapshot().purchaseOrders?.length ??
        0,
      exportedAt,
    };
  }

  /**
   * قراءة ملف النسخة الاحتياطية (.json) واستعادته
   */
  static async restoreFromBackupFile(
    file: File,
  ): Promise<BackupRestoreSummary> {
    const rawText = await file.text();
    return this.restoreFromBackupJson(rawText);
  }

  /**
   * إعادة ضبط المصنع الكاملة
   */
  static async resetDatabaseToFactory(): Promise<void> {
    const freshSnapshot = sqliteEngine.resetToFactory();

    await writeSnapshotToDesktopSQLite(
      {
        products: freshSnapshot.products,
        invoices: freshSnapshot.invoices,
        purchaseInvoices: freshSnapshot.purchaseInvoices,
        purchaseReturns: freshSnapshot.purchaseReturns,
        purchaseOrders: freshSnapshot.purchaseOrders,
        stocktakeSessions: freshSnapshot.stocktakeSessions,
        controlledLogs: freshSnapshot.controlledLogs,
        expenses: freshSnapshot.expenses,
        shifts: freshSnapshot.shifts,
        syncQueue: freshSnapshot.syncQueue,
        ledgerPayments: freshSnapshot.ledgerPayments,
        users: freshSnapshot.users,
        suppliers: freshSnapshot.suppliers,
      },
      true,
      true,
      true,
      true,
      true,
    );
  }
}
