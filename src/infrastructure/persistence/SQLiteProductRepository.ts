import { eq } from "drizzle-orm";
import { IProductRepository } from "../../domain/repositories/IProductRepository";
import {
  ProductEntity,
  BatchEntity,
  SyncQueueItemEntity,
} from "../../domain/entities";
import { sqliteEngine, CURRENT_BRANCH_ID } from "../db/database";
import { db, isTauriDesktop, sqliteRaw } from "../db/connection";
import { productsTable } from "../db/schema";

type RawDbRow = Record<string, unknown>;

interface CountRow {
  cnt: number;
}

interface IdRow {
  id: string;
}

interface IdBarcodeRow {
  id: string;
  barcode: string;
}

interface BulkProductPlan {
  product: ProductEntity;
  replaceBatches: boolean;
}

export class SQLiteProductRepository implements IProductRepository {
  /**
   * مزامنة البيانات الأولية (Seed) داخل ملف pharmacare.db عند تشغيل Tauri لأول مرة
   */
  private async ensureDesktopSeed(): Promise<void> {
    if (!isTauriDesktop() || !sqliteRaw) return;
    const rows = await sqliteRaw.select<CountRow[]>(
      "SELECT COUNT(*) as cnt FROM products;",
    );
    const count = Number(rows[0]?.cnt ?? 0);
    if (count === 0) {
      const initialProducts = sqliteEngine.getSnapshot().products;
      for (const p of initialProducts) {
        await this.persistProductToDesktopSQLite(p);
      }
    }
  }

  /**
   * حفظ أو تحديث سجل دواء واحد مع دفعاته داخل جداول SQLite على سطح المكتب
   * مع التحقق المسبق من عدم تصادم الباركود مع صنف آخر
   */
  private async persistProductToDesktopSQLite(
    product: ProductEntity,
  ): Promise<void> {
    if (!isTauriDesktop() || !sqliteRaw) return;
    const now = product.updatedAt || new Date().toISOString();
    const cleanBarcode = (product.barcode ?? "").trim();

    // منع تصادم الباركود مع أي صنف آخر يحمل معرّفاً مختلفاً
    const duplicateBarcodeRows = await sqliteRaw.select<IdRow[]>(
      "SELECT id FROM products WHERE LOWER(TRIM(barcode)) = LOWER(TRIM($1)) AND id != $2 LIMIT 1;",
      [cleanBarcode, product.id],
    );
    if (duplicateBarcodeRows.length > 0) {
      throw new Error(
        `الباركود (${cleanBarcode}) مستخدم بالفعل لصنف آخر في المخزون.`,
      );
    }

    await sqliteRaw.execute(
      `INSERT INTO products (
        id, barcode, name, secondary_name, scientific_name, category, pack_price,
        weighted_cost_price, strips_per_pack, stock_packs, stock_loose_strips,
        min_limit, is_controlled, is_cold_chain, default_dosage,
        branch_id, updated_at, catalog_source_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      ON CONFLICT(id) DO UPDATE SET
        barcode = excluded.barcode,
        name = excluded.name,
        secondary_name = excluded.secondary_name,
        scientific_name = excluded.scientific_name,
        category = excluded.category,
        pack_price = excluded.pack_price,
        weighted_cost_price = excluded.weighted_cost_price,
        strips_per_pack = excluded.strips_per_pack,
        stock_packs = excluded.stock_packs,
        stock_loose_strips = excluded.stock_loose_strips,
        min_limit = excluded.min_limit,
        is_controlled = excluded.is_controlled,
        is_cold_chain = excluded.is_cold_chain,
        default_dosage = excluded.default_dosage,
        updated_at = excluded.updated_at,
        catalog_source_id = COALESCE(excluded.catalog_source_id, products.catalog_source_id);`,
      [
        product.id,
        cleanBarcode,
        product.name,
        product.secondaryName?.trim() || null,
        product.scientificName,
        product.category || "عام",
        product.packPrice,
        product.weightedCostPrice,
        product.stripsPerPack,
        product.stockPacks,
        product.stockLooseStrips,
        product.minLimit,
        product.isControlled ? 1 : 0,
        product.isColdChain ? 1 : 0,
        product.defaultDosage?.trim() || null,
        product.branchId || CURRENT_BRANCH_ID,
        now,
        product.catalogSourceId ?? null,
      ],
    );

    for (const b of product.batches || []) {
      await sqliteRaw.execute(
        `INSERT OR REPLACE INTO batches (
          id, product_id, batch_number, expiry_date, qty_packs, branch_id
        ) VALUES ($1, $2, $3, $4, $5, $6);`,
        [
          b.id,
          product.id,
          b.batchNumber,
          b.expiryDate,
          b.qtyPacks,
          b.branchId || CURRENT_BRANCH_ID,
        ],
      );
    }
  }

  /**
   * حفظ عنصر طابور المزامنة داخل جدول sync_queue في ملف pharmacare.db على سطح المكتب
   * لضمان عدم فقدان حركات الأدوية المعلقة بعد إغلاق التطبيق وإعادة فتحه
   */
  private async persistSyncItemToDesktopSQLite(
    item: SyncQueueItemEntity,
  ): Promise<void> {
    if (!isTauriDesktop() || !sqliteRaw) return;
    await sqliteRaw.execute(
      `INSERT OR REPLACE INTO sync_queue (
        id, entity_type, operation, record_id, payload, branch_id, status, created_at, synced_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        item.id,
        item.entityType,
        item.operation,
        item.recordId,
        item.payload,
        item.branchId,
        item.status,
        item.createdAt,
        item.syncedAt || null,
      ],
    );
  }

  async getAllProducts(): Promise<ProductEntity[]> {
    if (isTauriDesktop() && sqliteRaw) {
      try {
        await this.ensureDesktopSeed();
        const prodRows = await sqliteRaw.select<RawDbRow[]>(
          "SELECT * FROM products ORDER BY name ASC;",
        );
        const batchRows = await sqliteRaw.select<RawDbRow[]>(
          "SELECT * FROM batches ORDER BY expiry_date ASC;",
        );

        const batchesByProduct = new Map<string, BatchEntity[]>();
        for (const b of batchRows) {
          const pid = String(b.product_id);
          const list = batchesByProduct.get(pid) || [];
          list.push({
            id: String(b.id),
            productId: pid,
            batchNumber: String(b.batch_number),
            expiryDate: String(b.expiry_date),
            qtyPacks: Number(b.qty_packs),
            branchId: String(b.branch_id || CURRENT_BRANCH_ID),
          });
          batchesByProduct.set(pid, list);
        }

        const mapped: ProductEntity[] = prodRows.map((r) => {
          const id = String(r.id);
          const rawSecondary =
            r.secondary_name != null ? String(r.secondary_name).trim() : "";
          const rawDosage =
            r.default_dosage != null ? String(r.default_dosage).trim() : "";

          return {
            id,
            barcode: String(r.barcode),
            catalogSourceId:
              r.catalog_source_id != null
                ? Number(r.catalog_source_id)
                : undefined,
            name: String(r.name),
            secondaryName: rawSecondary || undefined,
            scientificName: String(r.scientific_name),
            category: String(r.category || "عام"),
            packPrice: Number(r.pack_price),
            weightedCostPrice: Number(r.weighted_cost_price),
            stripsPerPack: Number(r.strips_per_pack),
            stockPacks: Number(r.stock_packs),
            stockLooseStrips: Number(r.stock_loose_strips),
            minLimit: Number(r.min_limit),
            isControlled: Boolean(r.is_controlled),
            isColdChain: Boolean(r.is_cold_chain),
            defaultDosage: rawDosage || undefined,
            branchId: String(r.branch_id || CURRENT_BRANCH_ID),
            updatedAt: String(r.updated_at),
            batches: (batchesByProduct.get(id) || []).sort((a, b) =>
              a.expiryDate.localeCompare(b.expiryDate),
            ),
          };
        });

        sqliteEngine.commit((draft) => {
          draft.products = mapped;
        });
        return mapped;
      } catch (err) {
        console.warn("SQLite read fallback to local engine:", err);
      }
    }

    const snapshot = sqliteEngine.getSnapshot();
    return snapshot.products.map((product) => ({
      ...product,
      batches: [...product.batches].sort((a, b) =>
        a.expiryDate.localeCompare(b.expiryDate),
      ),
    }));
  }

  async getProductByBarcode(barcode: string): Promise<ProductEntity | null> {
    const cleanKey = barcode.trim().toLowerCase();
    if (!cleanKey) return null;
    const products = await this.getAllProducts();
    const product = products.find(
      (p) => (p.barcode ?? "").trim().toLowerCase() === cleanKey,
    );
    return product || null;
  }

  async upsertProduct(product: ProductEntity): Promise<void> {
    const now = new Date().toISOString();
    const cleanBarcode = (product.barcode ?? "").trim();
    if (!cleanBarcode) {
      throw new Error("يجب إدخال باركود صالح للصنف.");
    }
    const cleanKey = cleanBarcode.toLowerCase();

    const snapshot = sqliteEngine.getSnapshot();
    const existingById = snapshot.products.find((p) => p.id === product.id);
    const existingByBarcode = snapshot.products.find(
      (p) => (p.barcode ?? "").trim().toLowerCase() === cleanKey,
    );

    // منع تعديل باركود صنف قائم إلى باركود مستخدم بالفعل لصنف آخر
    if (
      existingById &&
      existingByBarcode &&
      existingById.id !== existingByBarcode.id
    ) {
      throw new Error(
        `الباركود (${cleanBarcode}) مستخدم بالفعل لصنف آخر (${existingByBarcode.name}).`,
      );
    }

    const matchedExisting = existingById ?? existingByBarcode;
    const resolvedId = matchedExisting ? matchedExisting.id : product.id;
    const syncOperation: SyncQueueItemEntity["operation"] = matchedExisting
      ? "UPDATE"
      : "INSERT";

    const normalized: ProductEntity = {
      ...product,
      id: resolvedId,
      barcode: cleanBarcode,
      secondaryName: product.secondaryName?.trim() || undefined,
      isColdChain: Boolean(product.isColdChain),
      defaultDosage: product.defaultDosage?.trim() || undefined,
      batches: (product.batches || []).map((b) => ({
        ...b,
        productId: resolvedId,
        branchId: b.branchId || CURRENT_BRANCH_ID,
      })),
      branchId: product.branchId || CURRENT_BRANCH_ID,
      updatedAt: now,
    };

    // الحفظ والتحقق في SQLite أولاً حتى لا تتلوث الذاكرة عند حدوث تضارب أو خطأ
    if (isTauriDesktop() && sqliteRaw) {
      await this.persistProductToDesktopSQLite(normalized);
    }

    sqliteEngine.commit((draft) => {
      const idx = draft.products.findIndex((p) => p.id === normalized.id);
      if (idx >= 0) {
        draft.products[idx] = normalized;
      } else {
        draft.products.unshift(normalized);
      }
    });

    // إدراج الحركة في طابور المزامنة وحفظها في جدول sync_queue على سطح المكتب
    const syncItem = sqliteEngine.enqueueSync(
      "PRODUCT",
      syncOperation,
      normalized.id,
      normalized,
    );
    await this.persistSyncItemToDesktopSQLite(syncItem);
  }

  /**
   * إدخال أو تحديث آلاف الأدوية دفعة واحدة (Bulk Upsert Transaction)
   * يطابق الأصناف بالباركود ثم المعرّف، ويُنفّذ معاملة SQLite قبل اعتماد الذاكرة لمنع تضارب الحالة
   */
  private bulkImportQueue: Promise<void> = Promise.resolve();

  async upsertProductsBulk(importedProducts: ProductEntity[]): Promise<void> {
    // تسلسل العمليات الجماعية لمنع التداخل المتزامن على قفل قاعدة SQLite
    const runTask = this.bulkImportQueue.then(() =>
      this.executeUpsertProductsBulk(importedProducts),
    );

    // إبقاء الطابور حياً حتى لو فشل استيراد سابق
    this.bulkImportQueue = runTask.catch(() => {});
    return runTask;
  }

  private async executeUpsertProductsBulk(
    importedProducts: ProductEntity[],
  ): Promise<void> {
    if (!importedProducts || importedProducts.length === 0) return;

    const now = new Date().toISOString();

    // 1. إزالة التكرار داخل دفعة الاستيراد حسب الباركود النظيف غير الحساس لحالة الأحرف (الاحتفاظ بآخر سطر)
    const dedupedByBarcode = new Map<string, ProductEntity>();
    for (const raw of importedProducts) {
      const cleanBarcode = (raw.barcode ?? "").trim();
      if (!cleanBarcode) continue;

      dedupedByBarcode.set(cleanBarcode.toLowerCase(), {
        ...raw,
        barcode: cleanBarcode,
        secondaryName: raw.secondaryName?.trim() || undefined,
        isColdChain: Boolean(raw.isColdChain),
        defaultDosage: raw.defaultDosage?.trim() || undefined,
        branchId: raw.branchId || CURRENT_BRANCH_ID,
        updatedAt: raw.updatedAt || now,
      });
    }

    const normalizedList = Array.from(dedupedByBarcode.values());
    if (normalizedList.length === 0) return;

    // 2. تجهيز خطة الدمج من اللقطة الحالية دون تعديل الذاكرة قبل نجاح معاملة SQLite
    const snapshot = sqliteEngine.getSnapshot();
    const existingById = new Map<string, ProductEntity>();
    const existingByBarcode = new Map<string, ProductEntity>();

    for (const p of snapshot.products) {
      existingById.set(p.id, p);
      const bKey = (p.barcode ?? "").trim().toLowerCase();
      if (bKey) existingByBarcode.set(bKey, p);
    }

    const plannedItems: BulkProductPlan[] = [];
    for (const incoming of normalizedList) {
      const incomingKey = incoming.barcode.toLowerCase();
      const matched =
        existingByBarcode.get(incomingKey) ?? existingById.get(incoming.id);
      const hasIncomingBatches =
        Array.isArray(incoming.batches) && incoming.batches.length > 0;

      if (matched) {
        const resolvedId = matched.id;
        const resolvedBatches = hasIncomingBatches
          ? incoming.batches.map((b) => ({
              ...b,
              productId: resolvedId,
              branchId: b.branchId || CURRENT_BRANCH_ID,
            }))
          : matched.batches;

        const merged: ProductEntity = {
          ...incoming,
          id: resolvedId,
          secondaryName: incoming.secondaryName ?? matched.secondaryName,
          isColdChain: Boolean(incoming.isColdChain || matched.isColdChain),
          defaultDosage: incoming.defaultDosage ?? matched.defaultDosage,
          batches: resolvedBatches,
        };

        plannedItems.push({
          product: merged,
          replaceBatches: hasIncomingBatches,
        });
      } else {
        const prepared: ProductEntity = {
          ...incoming,
          batches: (incoming.batches || []).map((b) => ({
            ...b,
            productId: incoming.id,
            branchId: b.branchId || CURRENT_BRANCH_ID,
          })),
        };

        plannedItems.push({
          product: prepared,
          replaceBatches: prepared.batches.length > 0,
        });
      }
    }

    const finalizedProducts: ProductEntity[] = [];

    // 3. التنفيذ في SQLite عبر Tauri مع خريطة موحّدة (barcode -> id) وفحص تضارب دقيق باستخدام effectiveProductId
    if (isTauriDesktop() && sqliteRaw) {
      let inTx = false;

      try {
        const existingRows = await sqliteRaw.select<IdBarcodeRow[]>(
          "SELECT id, barcode FROM products WHERE barcode IS NOT NULL AND TRIM(barcode) != '';",
        );

        const dbIdByBarcode = new Map<string, string>();
        for (const row of existingRows) {
          const cleanKey = (row.barcode ?? "").trim().toLowerCase();
          if (cleanKey && row.id) {
            dbIdByBarcode.set(cleanKey, row.id);
          }
        }

        await sqliteRaw.execute("BEGIN IMMEDIATE;");
        inTx = true;

        for (const { product, replaceBatches } of plannedItems) {
          const cleanKey = product.barcode.trim().toLowerCase();

          // استخدام المعرّف الموجود في قاعدة البيانات إذا كان الباركود مسجلاً مسبقاً
          const effectiveProductId = dbIdByBarcode.get(cleanKey) ?? product.id;

          // منع تصادم الباركود مع صنف آخر يحمل معرّفاً مختلفاً عن effectiveProductId
          const duplicateBarcodeRows = await sqliteRaw.select<IdRow[]>(
            "SELECT id FROM products WHERE LOWER(TRIM(barcode)) = LOWER(TRIM($1)) AND id != $2 LIMIT 1;",
            [product.barcode, effectiveProductId],
          );
          if (duplicateBarcodeRows.length > 0) {
            throw new Error(
              `الباركود (${product.barcode}) مستخدم بالفعل لصنف آخر في المخزون.`,
            );
          }

          await sqliteRaw.execute(
            `INSERT INTO products (
              id, barcode, name, secondary_name, scientific_name, category,
              pack_price, weighted_cost_price, strips_per_pack,
              stock_packs, stock_loose_strips, min_limit,
              is_controlled, is_cold_chain, default_dosage,
              branch_id, updated_at, catalog_source_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
            ON CONFLICT(id) DO UPDATE SET
              barcode = excluded.barcode,
              name = excluded.name,
              secondary_name = COALESCE(excluded.secondary_name, products.secondary_name),
              scientific_name = excluded.scientific_name,
              category = excluded.category,
              pack_price = excluded.pack_price,
              weighted_cost_price = excluded.weighted_cost_price,
              strips_per_pack = excluded.strips_per_pack,
              stock_packs = excluded.stock_packs,
              stock_loose_strips = excluded.stock_loose_strips,
              min_limit = excluded.min_limit,
              is_controlled = excluded.is_controlled,
              is_cold_chain = MAX(excluded.is_cold_chain, products.is_cold_chain),
              default_dosage = COALESCE(excluded.default_dosage, products.default_dosage),
              updated_at = excluded.updated_at,
              catalog_source_id = COALESCE(excluded.catalog_source_id, products.catalog_source_id);`,
            [
              effectiveProductId,
              product.barcode,
              product.name,
              product.secondaryName?.trim() || null,
              product.scientificName,
              product.category || "عام",
              product.packPrice,
              product.weightedCostPrice,
              product.stripsPerPack,
              product.stockPacks,
              product.stockLooseStrips,
              product.minLimit,
              product.isControlled ? 1 : 0,
              product.isColdChain ? 1 : 0,
              product.defaultDosage?.trim() || null,
              product.branchId || CURRENT_BRANCH_ID,
              product.updatedAt || now,
              product.catalogSourceId ?? null,
            ],
          );

          // تحديث الخريطة محلياً في حال إضافة صنف جديد بنفس الدفعة
          dbIdByBarcode.set(cleanKey, effectiveProductId);

          const normalizedBatches = (product.batches || []).map((b) => ({
            ...b,
            productId: effectiveProductId,
            branchId: b.branchId || CURRENT_BRANCH_ID,
          }));

          if (replaceBatches) {
            await sqliteRaw.execute(
              "DELETE FROM batches WHERE product_id = $1;",
              [effectiveProductId],
            );

            for (const b of normalizedBatches) {
              await sqliteRaw.execute(
                `INSERT OR REPLACE INTO batches (
                  id, product_id, batch_number, expiry_date, qty_packs, branch_id
                ) VALUES ($1, $2, $3, $4, $5, $6);`,
                [
                  b.id,
                  effectiveProductId,
                  b.batchNumber,
                  b.expiryDate,
                  b.qtyPacks,
                  b.branchId,
                ],
              );
            }
          }

          finalizedProducts.push({
            ...product,
            id: effectiveProductId,
            batches: normalizedBatches,
          });
        }

        await sqliteRaw.execute("COMMIT;");
        inTx = false;
      } catch (err) {
        if (inTx) {
          try {
            await sqliteRaw.execute("ROLLBACK;");
          } catch {
            // تجاهل أخطاء التراجع الثانوية بعد فشل المعاملة
          }
        }
        throw err;
      }
    } else {
      for (const { product } of plannedItems) {
        finalizedProducts.push(product);
      }
    }

    // 4. اعتماد التعديلات في المحرك المحلي بعد نجاح معاملة SQLite بالكامل
    sqliteEngine.commit((draft) => {
      const idxById = new Map<string, number>();
      const idxByBarcode = new Map<string, number>();

      draft.products.forEach((p, idx) => {
        idxById.set(p.id, idx);
        const bKey = (p.barcode ?? "").trim().toLowerCase();
        if (bKey) idxByBarcode.set(bKey, idx);
      });

      for (const prod of finalizedProducts) {
        const bKey = prod.barcode.trim().toLowerCase();
        const existingIdx = idxById.get(prod.id) ?? idxByBarcode.get(bKey);

        if (existingIdx !== undefined) {
          draft.products[existingIdx] = prod;
          idxById.set(prod.id, existingIdx);
          idxByBarcode.set(bKey, existingIdx);
        } else {
          draft.products.push(prod);
          const newIdx = draft.products.length - 1;
          idxById.set(prod.id, newIdx);
          idxByBarcode.set(bKey, newIdx);
        }
      }
    });

    // 5. تسجيل عنصر مزامنة مجمع واحد في جدول sync_queue
    const syncItem = sqliteEngine.enqueueSync(
      "PRODUCT",
      "UPDATE",
      `BULK-IMPORT-${Date.now()}`,
      {
        count: finalizedProducts.length,
      },
    );
    await this.persistSyncItemToDesktopSQLite(syncItem);
  }

  async updateStock(
    productId: string,
    newPacks: number,
    newLooseStrips: number,
  ): Promise<void> {
    const now = new Date().toISOString();
    const safePacks = Math.max(0, newPacks);
    const safeStrips = Math.max(0, newLooseStrips);

    if (isTauriDesktop() && sqliteRaw) {
      await db
        .update(productsTable)
        .set({
          stockPacks: safePacks,
          stockLooseStrips: safeStrips,
          updatedAt: now,
        })
        .where(eq(productsTable.id, productId))
        .run();
    }

    sqliteEngine.commit((draft) => {
      const product = draft.products.find((p) => p.id === productId);
      if (product) {
        product.stockPacks = safePacks;
        product.stockLooseStrips = safeStrips;
        product.updatedAt = now;
      }
    });

    // إدراج تحديث الرصيد في طابور المزامنة وحفظه في SQLite
    const syncItem = sqliteEngine.enqueueSync("PRODUCT", "UPDATE", productId, {
      productId,
      newPacks: safePacks,
      newLooseStrips: safeStrips,
      updatedAt: now,
    });
    await this.persistSyncItemToDesktopSQLite(syncItem);
  }

  async updatePurchaseStockAndPricing(
    productId: string,
    newPacks: number,
    newWeightedCostPrice: number,
    newPackPrice: number,
  ): Promise<void> {
    const now = new Date().toISOString();
    const safePacks = Math.max(0, newPacks);
    const safeCost = Number(newWeightedCostPrice.toFixed(2));
    const safePrice = Number(newPackPrice.toFixed(2));

    if (isTauriDesktop() && sqliteRaw) {
      await db
        .update(productsTable)
        .set({
          stockPacks: safePacks,
          weightedCostPrice: safeCost,
          packPrice: safePrice,
          updatedAt: now,
        })
        .where(eq(productsTable.id, productId))
        .run();
    }

    sqliteEngine.commit((draft) => {
      const product = draft.products.find((p) => p.id === productId);
      if (product) {
        product.stockPacks = safePacks;
        product.weightedCostPrice = safeCost;
        product.packPrice = safePrice;
        product.updatedAt = now;
      }
    });

    // إدراج تحديث المشتريات والتكلفة المرجحة في طابور المزامنة وحفظه في SQLite
    const syncItem = sqliteEngine.enqueueSync("PRODUCT", "UPDATE", productId, {
      productId,
      newPacks: safePacks,
      newWeightedCostPrice: safeCost,
      newPackPrice: safePrice,
      updatedAt: now,
    });
    await this.persistSyncItemToDesktopSQLite(syncItem);
  }

  async applyBulkPriceAdjustment(
    percentChange: number,
    categoryFilter?: string,
  ): Promise<ProductEntity[]> {
    const now = new Date().toISOString();
    const factor = 1 + percentChange / 100;
    const affectedProducts: ProductEntity[] = [];

    sqliteEngine.commit((draft) => {
      draft.products.forEach((product) => {
        const matchesCategory =
          !categoryFilter ||
          categoryFilter === "ALL" ||
          product.category === categoryFilter;

        if (matchesCategory) {
          product.packPrice = Number(
            Math.max(0.5, product.packPrice * factor).toFixed(2),
          );
          product.updatedAt = now;
          affectedProducts.push({ ...product });
        }
      });
    });

    if (isTauriDesktop() && sqliteRaw) {
      for (const prod of affectedProducts) {
        await db
          .update(productsTable)
          .set({ packPrice: prod.packPrice, updatedAt: now })
          .where(eq(productsTable.id, prod.id))
          .run();
      }
    }

    // إدراج عملية التسعير الجماعي في طابور المزامنة وحفظها في SQLite
    const syncItem = sqliteEngine.enqueueSync(
      "BULK_PRICING",
      "UPDATE",
      `BULK-${Date.now()}`,
      {
        percentChange,
        categoryFilter: categoryFilter || "ALL",
        affectedCount: affectedProducts.length,
        updatedAt: now,
      },
    );
    await this.persistSyncItemToDesktopSQLite(syncItem);

    return this.getAllProducts();
  }
}
