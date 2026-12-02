import Database from "@tauri-apps/plugin-sql";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";
import { resolveResource } from "@tauri-apps/api/path";
export let sqliteRaw: Database | null = null;
export let catalogSqliteRaw: Database | null = null;
// التحقق مما إذا كان التطبيق يعمل داخل نافذة سطح المكتب Tauri
export const isTauriDesktop = (): boolean => {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
};

// إنشاء الجداول تلقائياً وتفعيل WAL Mode عند الإقلاع بما يطابق schema.ts
const bootstrapSQLiteTables = async (db: Database) => {
  await db.execute("PRAGMA journal_mode = WAL;");
  await db.execute("PRAGMA busy_timeout = 5000;");
  await db.execute("PRAGMA synchronous = NORMAL;");
  await db.execute("PRAGMA foreign_keys = ON;");

  await db.execute(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY NOT NULL,
      barcode TEXT NOT NULL UNIQUE,
      catalog_source_id INTEGER,
      name TEXT NOT NULL,
      scientific_name TEXT NOT NULL,
      category TEXT DEFAULT 'عام' NOT NULL,
      pack_price REAL NOT NULL,
      weighted_cost_price REAL NOT NULL,
      strips_per_pack INTEGER DEFAULT 1 NOT NULL,
      stock_packs INTEGER DEFAULT 0 NOT NULL,
      stock_loose_strips INTEGER DEFAULT 0 NOT NULL,
      min_limit INTEGER DEFAULT 5 NOT NULL,
      is_controlled INTEGER DEFAULT 0 NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY NOT NULL,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      batch_number TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      qty_packs INTEGER NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS invoices (
     id TEXT PRIMARY KEY NOT NULL,
      type TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      subtotal REAL NOT NULL,
      discount_percent REAL DEFAULT 0 NOT NULL,
      total_amount REAL NOT NULL,
      cash_paid_amount REAL,
      credit_amount REAL,
      total_cost_amount REAL DEFAULT 0 NOT NULL,
      net_profit REAL DEFAULT 0 NOT NULL,
      items_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      shift_id TEXT,
      performed_by_user_id TEXT,
      performed_by_name TEXT,
      return_source_invoice_id TEXT,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS purchase_invoices (
      id TEXT PRIMARY KEY NOT NULL,
      supplier_name TEXT NOT NULL,
      supplier_invoice_number TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      total_amount REAL NOT NULL,
      total_bonus_value REAL DEFAULT 0 NOT NULL,
      items_json TEXT NOT NULL,
      purchase_order_id TEXT,
      created_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS purchase_returns (
      id TEXT PRIMARY KEY NOT NULL,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      source_purchase_invoice_id TEXT,
      settlement_mode TEXT NOT NULL,
      total_amount REAL NOT NULL,
      items_json TEXT NOT NULL,
      notes TEXT,
      shift_id TEXT,
      performed_by_user_id TEXT,
      performed_by_name TEXT,
      created_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS controlled_drug_logs (
      id TEXT PRIMARY KEY NOT NULL,
      invoice_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      scientific_name TEXT NOT NULL,
      barcode TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty INTEGER NOT NULL,
      batch_number TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      national_id TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      prescription_id TEXT NOT NULL,
      dispensed_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS cash_expenses (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      notes TEXT,
      shift_id TEXT NOT NULL,
      performed_by_user_id TEXT,
      performed_by_name TEXT,
      created_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS shifts (
      id TEXT PRIMARY KEY NOT NULL,
      pharmacist_name TEXT NOT NULL,
      opened_by_user_id TEXT,
      opened_at TEXT NOT NULL,
      closed_at TEXT,
      closed_by_user_id TEXT,
      closed_by_name TEXT,
      status TEXT NOT NULL,
      opening_balance REAL NOT NULL,
      cash_sales_total REAL NOT NULL DEFAULT 0,
      credit_sales_total REAL NOT NULL DEFAULT 0,
      returns_total REAL NOT NULL DEFAULT 0,
      credit_returns_total REAL NOT NULL DEFAULT 0,
      debt_collections_total REAL NOT NULL DEFAULT 0,
      supplier_payments_total REAL NOT NULL DEFAULT 0,
      supplier_refunds_total REAL NOT NULL DEFAULT 0,
      cash_purchases_total REAL NOT NULL DEFAULT 0,
      petty_cash_total REAL NOT NULL DEFAULT 0,
      expected_drawer_cash REAL NOT NULL DEFAULT 0,
      actual_drawer_cash REAL,
      variance REAL,
      safe_drop_amount REAL DEFAULT 0,
      next_shift_float REAL DEFAULT 0,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS sync_queue (
      id TEXT PRIMARY KEY NOT NULL,
      entity_type TEXT NOT NULL,
      operation TEXT NOT NULL,
      record_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL,
      status TEXT DEFAULT 'PENDING' NOT NULL,
      created_at TEXT NOT NULL,
      synced_at TEXT
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS ledger_payments (
      id TEXT PRIMARY KEY NOT NULL,
      party_type TEXT NOT NULL,
      party_name TEXT NOT NULL,
      amount REAL NOT NULL,
      notes TEXT,
      shift_id TEXT,
      performed_by_user_id TEXT,
      performed_by_name TEXT,
      created_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS pharmacy_settings (
      id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // جدول المستخدمين (نظام الصلاحيات RBAC)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      pin_code TEXT UNIQUE NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      permissions_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // جدول المستودعات والموردين (دليل المستودعات لطلبيات النواقص والمشتريات)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT UNIQUE NOT NULL,
      phone TEXT,
      sales_rep_name TEXT,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  // جدول أوامر الشراء (Purchase Orders) لتتبع الطلبيات من المسودة حتى الاستلام الجزئي والكلي
  await db.execute(`
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY NOT NULL,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      supplier_phone TEXT,
      sales_rep_name TEXT,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_ordered_packs INTEGER NOT NULL DEFAULT 0,
      total_received_packs INTEGER NOT NULL DEFAULT 0,
      estimated_total_amount REAL NOT NULL DEFAULT 0,
      notes TEXT,
      dispatch_channel TEXT,
      sent_at TEXT,
      completed_at TEXT,
      cancelled_at TEXT,
      linked_purchase_invoice_ids_json TEXT NOT NULL DEFAULT '[]',
      created_by_user_id TEXT,
      created_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  // جدول جلسات الجرد الفعلي المنظّم (Cycle Stocktake Sessions)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS stocktake_sessions (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      scope_type TEXT NOT NULL,
      scope_category TEXT,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_items_count INTEGER NOT NULL DEFAULT 0,
      counted_items_count INTEGER NOT NULL DEFAULT 0,
      discrepancy_items_count INTEGER NOT NULL DEFAULT 0,
      total_shortage_value REAL NOT NULL DEFAULT 0,
      total_surplus_value REAL NOT NULL DEFAULT 0,
      net_variance_value REAL NOT NULL DEFAULT 0,
      record_loss_in_finance INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_by_user_id TEXT,
      created_by_name TEXT,
      completed_by_user_id TEXT,
      completed_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      cancelled_at TEXT,
      branch_id TEXT DEFAULT 'MAIN_BRANCH' NOT NULL
    );
  `);

  // ترقية آمنة للأعمدة المضافة إذا كانت قاعدة البيانات منشأة من إصدار أقدم
  const safeAlterStatements = [
    // أعمدة ربط الوردية وتوثيق المنفّذ في جدول الفواتير (invoices)
    "ALTER TABLE invoices ADD COLUMN shift_id TEXT;",
    "ALTER TABLE invoices ADD COLUMN performed_by_user_id TEXT;",
    "ALTER TABLE invoices ADD COLUMN performed_by_name TEXT;",
    "ALTER TABLE invoices ADD COLUMN return_source_invoice_id TEXT;",
    "ALTER TABLE invoices ADD COLUMN cash_paid_amount REAL;",
    "ALTER TABLE invoices ADD COLUMN credit_amount REAL;",
    // أعمدة جدول الورديات (shifts)
    "ALTER TABLE shifts ADD COLUMN credit_returns_total REAL NOT NULL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN debt_collections_total REAL NOT NULL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN supplier_payments_total REAL NOT NULL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN cash_purchases_total REAL NOT NULL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN safe_drop_amount REAL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN next_shift_float REAL DEFAULT 0;",
    "ALTER TABLE shifts ADD COLUMN opened_by_user_id TEXT;",
    "ALTER TABLE shifts ADD COLUMN closed_by_user_id TEXT;",
    "ALTER TABLE shifts ADD COLUMN closed_by_name TEXT;",
    "ALTER TABLE shifts ADD COLUMN supplier_refunds_total REAL NOT NULL DEFAULT 0;",
    // أعمدة توثيق المنفّذ في جدول المصاريف النثرية (cash_expenses)
    "ALTER TABLE cash_expenses ADD COLUMN performed_by_user_id TEXT;",
    "ALTER TABLE cash_expenses ADD COLUMN performed_by_name TEXT;",
    // أعمدة ربط الوردية وتوثيق المنفّذ في جدول سندات الذمم (ledger_payments)
    "ALTER TABLE ledger_payments ADD COLUMN shift_id TEXT;",
    "ALTER TABLE ledger_payments ADD COLUMN performed_by_user_id TEXT;",
    "ALTER TABLE ledger_payments ADD COLUMN performed_by_name TEXT;",
    // عمود ربط فاتورة الشراء بأمر الشراء المصدر (purchase_invoices)
    "ALTER TABLE purchase_invoices ADD COLUMN purchase_order_id TEXT;",
    // عمود ربط الصنف النشط بمعرّفه المرجعي في كتالوج السوق
    "ALTER TABLE products ADD COLUMN catalog_source_id INTEGER;",
  ];
  for (const stmt of safeAlterStatements) {
    try {
      await db.execute(stmt);
    } catch {
      // العمود موجود مسبقاً
    }
  }

  // فهارس عالية الأداء لتسريع البحث بالباركود والاسم والمادة الفعالة وربط الدفعات عند وجود 10,000+ دواء
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_products_catalog_source ON products(catalog_source_id);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_products_scientific ON products(scientific_name);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_batches_product_id ON batches(product_id);",
  );

  // فهرس لتسريع البحث عن المستخدم بواسطة الرمز السري (PIN) أثناء تسجيل الدخول
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_users_pin_code ON users(pin_code);",
  );

  // فهارس لتسريع البحث وفلترة المستودعات النشطة
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_suppliers_is_active ON suppliers(is_active);",
  );

  // فهارس لربط وتسريع استعلامات الفواتير والمصاريف وسندات الذمم حسب الوردية
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_invoices_shift_id ON invoices(shift_id);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_invoices_return_source ON invoices(return_source_invoice_id);",
  );

  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_cash_expenses_shift_id ON cash_expenses(shift_id);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_ledger_payments_shift_id ON ledger_payments(shift_id);",
  );
  // فهارس لتسريع تصفية أوامر الشراء وربطها بفواتير الاستلام
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_orders_created_at ON purchase_orders(created_at);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_invoices_order_id ON purchase_invoices(purchase_order_id);",
  );

  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_returns_supplier ON purchase_returns(supplier_name);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_returns_shift_id ON purchase_returns(shift_id);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_purchase_returns_created_at ON purchase_returns(created_at);",
  );

  // فهارس لتسريع استعلام جلسات الجرد الفعلي حسب الحالة والتاريخ
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_stocktake_sessions_status ON stocktake_sessions(status);",
  );
  await db.execute(
    "CREATE INDEX IF NOT EXISTS idx_stocktake_sessions_created_at ON stocktake_sessions(created_at);",
  );
};

// جسر Drizzle ORM المتصل بـ Tauri SQL Plugin
export const db = drizzle(
  async (sql, params, method) => {
    if (!sqliteRaw) {
      return { rows: [] };
    }
    try {
      if (method === "run") {
        await sqliteRaw.execute(sql, params);
        return { rows: [] };
      }
      const rows = await sqliteRaw.select<Record<string, unknown>[]>(
        sql,
        params,
      );
      return {
        rows: rows.map((row) => Object.values(row)),
      };
    } catch (error) {
      console.error("SQLite Execution Error:", error);
      throw error;
    }
  },
  { schema },
);

const initMarketCatalogDb = async () => {
  try {
    const rawPath = await resolveResource("resources/syria_catalog.db");
    // إزالة بادئة \\?\ التي يُرجعها ويندوز أحياناً حتى يعمل رابط sqlx بدون أخطاء
    const cleanPath = rawPath.replace(/^\\\\\?\\/, "");
    catalogSqliteRaw = await Database.load(`sqlite:${cleanPath}`);
    console.log("📚 Market Catalog SQLite (syria_catalog.db) connected.");
  } catch (error) {
    catalogSqliteRaw = null;
    console.warn(
      "⚠️ تعذّر فتح قاعدة دليل السوق (سيستمر البحث في المخزون المحلي فقط):",
      error,
    );
  }
};

export const initDatabase = async () => {
  if (isTauriDesktop()) {
    console.log(
      "🚀 Tauri Desktop Mode: Connecting to local SQLite (pharmacare.db)...",
    );
    sqliteRaw = await Database.load("sqlite:pharmacare.db");
    await bootstrapSQLiteTables(sqliteRaw);
    await initMarketCatalogDb();
  } else {
    console.log(
      "🌐 Docker Browser Mode: Running with LocalStorage Persistence...",
    );
  }
  return db;
};

export const setDb = (_instance: unknown) => {};
