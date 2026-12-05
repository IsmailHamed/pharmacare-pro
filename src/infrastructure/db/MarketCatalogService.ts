import { v4 as uuidv4 } from "uuid";
import {
  CatalogPackSizeUnit,
  MarketCatalogItemEntity,
  ProductEntity,
} from "../../domain/entities/Product";
import {
  CatalogDisplayLocale,
  formatCatalogItemDisplay,
} from "../../domain/utils/catalogDisplayFormatter";
import { CURRENT_BRANCH_ID } from "./database";
import { catalogSqliteRaw, isTauriDesktop } from "./connection";

interface RawCatalogRow {
  source_id: number;
  primary_barcode: string | null;
  secondary_barcode: string | null;
  trade_name: string;
  arabic_name: string;
  display_name: string;
  scientific_name: string;
  canonical_signature?: string | null;
  dosage_form: string;
  strength: string;
  pack_size_label: string;
  pack_size_value?: number | null;
  pack_size_unit?: string | null;
  units_per_pack: number | null;
  manufacturer_name: string;
  category: string;
  ref_cost_price: number;
  ref_sale_price: number;
  is_controlled: number;
  is_cold_chain?: number;
  needs_review: number;
}

const normalizePackSizeUnit = (raw?: string | null): CatalogPackSizeUnit => {
  const upper = (raw || "").trim().toUpperCase();
  if (
    upper === "COUNT" ||
    upper === "ML" ||
    upper === "G" ||
    upper === "UNKNOWN"
  ) {
    return upper;
  }
  return "";
};

const mapCatalogRow = (row: RawCatalogRow): MarketCatalogItemEntity => ({
  sourceId: Number(row.source_id),
  primaryBarcode: row.primary_barcode || null,
  secondaryBarcode: row.secondary_barcode || null,
  tradeName: row.trade_name,
  arabicName: row.arabic_name || "",
  displayName: row.display_name,
  scientificName: row.scientific_name || "",
  canonicalSignature: row.canonical_signature?.trim() || undefined,
  dosageForm: row.dosage_form || "",
  strength: row.strength || "",
  packSizeLabel: row.pack_size_label || "",
  packSizeValue:
    row.pack_size_value != null ? Number(row.pack_size_value) : null,
  packSizeUnit: normalizePackSizeUnit(row.pack_size_unit),
  unitsPerPack: row.units_per_pack != null ? Number(row.units_per_pack) : null,
  manufacturerName: row.manufacturer_name || "",
  category: row.category || "أدوية",
  refCostPrice: Number(row.ref_cost_price) || 0,
  refSalePrice: Number(row.ref_sale_price) || 0,
  isControlled: Boolean(row.is_controlled),
  isColdChain: Boolean(row.is_cold_chain),
  needsReview: Boolean(row.needs_review),
});

export const normalizeCatalogSearchQuery = (raw: string): string => {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/["'*^():-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
};

const buildFtsMatchExpression = (normalizedQuery: string): string => {
  const tokens = normalizedQuery
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 6);

  return tokens.map((t) => `"${t}"*`).join(" AND ");
};

export interface CatalogPromotionOverrides {
  id?: string;
  barcode?: string;
  packPrice?: number;
  weightedCostPrice?: number;
  stripsPerPack?: number;
  isColdChain?: boolean;
  defaultDosage?: string;
  locale?: CatalogDisplayLocale;
}

export const MarketCatalogService = {
  isAvailable(): boolean {
    return isTauriDesktop() && catalogSqliteRaw !== null;
  },

  /**
   * بحث فوري في جدول الباركودات المتعددة (bc و bc2)
   * يعيد مصفوفة لأن بعض الباركودات في السوق قد تتطابق مع أكثر من صنف
   */
  async findByBarcode(barcode: string): Promise<MarketCatalogItemEntity[]> {
    const clean = barcode.trim();
    if (!clean || !catalogSqliteRaw || !isTauriDesktop()) return [];

    const rows = await catalogSqliteRaw.select<RawCatalogRow[]>(
      `
      SELECT c.*
      FROM market_catalog_barcodes b
      INNER JOIN market_catalog c ON c.source_id = b.catalog_source_id
      WHERE b.barcode = ?
      ORDER BY b.is_primary DESC, c.quality_score DESC, c.source_id ASC
      LIMIT 15
      `,
      [clean],
    );

    return rows.map(mapCatalogRow);
  },

  /**
   * بحث هجين فائق السرعة (<10ms) في syria_catalog.db
   */
  async search(query: string, limit = 15): Promise<MarketCatalogItemEntity[]> {
    const trimmed = query.trim();
    if (!trimmed || !catalogSqliteRaw || !isTauriDesktop()) return [];

    if (/^\d{8,}$/.test(trimmed)) {
      const byBarcode = await this.findByBarcode(trimmed);
      if (byBarcode.length > 0) return byBarcode;
    }

    const normalized = normalizeCatalogSearchQuery(trimmed);
    const ftsExpr = buildFtsMatchExpression(normalized);
    if (!ftsExpr) return [];

    const rows = await catalogSqliteRaw.select<RawCatalogRow[]>(
      `
      SELECT c.*
      FROM market_catalog_fts f
      INNER JOIN market_catalog c ON c.source_id = f.rowid
      WHERE market_catalog_fts MATCH ?
      ORDER BY (bm25(market_catalog_fts) - (c.quality_score * 0.02))
      LIMIT ?
      `,
      [ftsExpr, Math.max(1, Math.min(50, limit))],
    );

    return rows.map(mapCatalogRow);
  },
  /**
   * جلب البصمة المعيارية المحفوظة مسبقاً لصنف محدد عبر source_id في syria_catalog.db
   */
  async getCanonicalSignatureBySourceId(
    sourceId: number,
  ): Promise<string | null> {
    if (!sourceId || !catalogSqliteRaw || !isTauriDesktop()) return null;
    try {
      const rows = await catalogSqliteRaw.select<
        { canonical_signature?: string | null }[]
      >(
        `
        SELECT canonical_signature
        FROM market_catalog
        WHERE source_id = ?
        LIMIT 1
        `,
        [sourceId],
      );
      const sig = rows[0]?.canonical_signature?.trim() || "";
      return sig.length > 0 ? sig : null;
    } catch {
      return null;
    }
  },

  /**
   * بحث مفهرس فوري (<2ms) عن البدائل العلمية المطابقة تماماً عبر عمود canonical_signature
   */
  async findByCanonicalSignature(
    signature: string,
    options?: {
      excludeSourceId?: number;
      excludeBarcode?: string;
      limit?: number;
    },
  ): Promise<MarketCatalogItemEntity[]> {
    const cleanSig = signature.trim();
    if (!cleanSig || !catalogSqliteRaw || !isTauriDesktop()) return [];

    const safeLimit = Math.max(1, Math.min(50, options?.limit ?? 18));
    const conditions: string[] = [
      "canonical_signature = ?",
      "category = 'أدوية'",
    ];
    const params: (string | number)[] = [cleanSig];

    if (typeof options?.excludeSourceId === "number") {
      conditions.push("source_id != ?");
      params.push(options.excludeSourceId);
    }

    const cleanBc = options?.excludeBarcode?.trim();
    if (cleanBc) {
      conditions.push("(primary_barcode IS NULL OR primary_barcode != ?)");
      params.push(cleanBc);
    }

    params.push(safeLimit);

    try {
      const rows = await catalogSqliteRaw.select<RawCatalogRow[]>(
        `
        SELECT *
        FROM market_catalog
        WHERE ${conditions.join(" AND ")}
        ORDER BY quality_score DESC, ref_sale_price ASC, source_id ASC
        LIMIT ?
        `,
        params,
      );
      return rows.map(mapCatalogRow);
    } catch {
      return [];
    }
  },
  /**
   * بناء كيان ProductEntity من عنصر الكتالوج المرجعي (يُستخدم للمسودة ثم للترقية عند الاعتماد)
   */
  toNewProductEntity(
    item: MarketCatalogItemEntity,
    overrides?: CatalogPromotionOverrides,
  ): ProductEntity {
    const resolvedBarcode = (
      overrides?.barcode ||
      item.primaryBarcode ||
      `CAT-${item.sourceId}`
    ).trim();

    const safeCost =
      overrides?.weightedCostPrice != null && overrides.weightedCostPrice > 0
        ? Number(overrides.weightedCostPrice.toFixed(2))
        : item.refCostPrice > 0
          ? Number(item.refCostPrice.toFixed(2))
          : 0;

    // حماية ضد الحالات التي يكون فيها سعر النشرة أقل من التكلفة المرجعية
    const fallbackSale =
      item.refSalePrice > 0
        ? Math.max(item.refSalePrice, safeCost)
        : safeCost > 0
          ? Number((safeCost * 1.25).toFixed(2))
          : 0;

    const safeSale =
      overrides?.packPrice != null && overrides.packPrice > 0
        ? Number(overrides.packPrice.toFixed(2))
        : fallbackSale;

    const formatted = formatCatalogItemDisplay(item, overrides?.locale ?? "ar");
    const resolvedName = formatted.fullFormattedName || item.displayName;
    const resolvedSecondary =
      formatted.secondaryTitle &&
      formatted.secondaryTitle.toLowerCase() !== resolvedName.toLowerCase()
        ? formatted.secondaryTitle
        : undefined;

    return {
      id: overrides?.id || uuidv4(),
      barcode: resolvedBarcode,
      catalogSourceId: item.sourceId,
      name: resolvedName,
      secondaryName: resolvedSecondary,
      scientificName: item.scientificName || item.arabicName || item.tradeName,
      category: item.category || "أدوية",
      packPrice: safeSale,
      weightedCostPrice: safeCost,
      stripsPerPack: overrides?.stripsPerPack ?? 1,
      stockPacks: 0,
      stockLooseStrips: 0,
      minLimit: 5,
      isControlled: item.isControlled,
      isColdChain: overrides?.isColdChain ?? formatted.isColdChain,
      defaultDosage: overrides?.defaultDosage?.trim() || undefined,
      batches: [],
      branchId: CURRENT_BRANCH_ID,
      updatedAt: new Date().toISOString(),
    };
  },
};
