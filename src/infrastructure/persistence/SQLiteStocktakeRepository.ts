import { v4 as uuidv4 } from "uuid";
import {
  StocktakeItemEntity,
  StocktakeScopeType,
  StocktakeSessionEntity,
  StocktakeSessionStatus,
} from "../../domain/entities";
import { IStocktakeRepository } from "../../domain/repositories/IStocktakeRepository";
import { isTauriDesktop, sqliteRaw } from "../db/connection";
import { CURRENT_BRANCH_ID, sqliteEngine } from "../db/database";

const VALID_STATUSES: StocktakeSessionStatus[] = [
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

const VALID_SCOPES: StocktakeScopeType[] = [
  "ALL",
  "CATEGORY",
  "LOW_STOCK",
  "NEAR_EXPIRY",
  "CUSTOM",
];

const parseItemsJson = (raw: unknown): StocktakeItemEntity[] => {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StocktakeItemEntity[]) : [];
  } catch {
    return [];
  }
};

const mapRowToStocktakeSession = (
  row: Record<string, unknown>,
): StocktakeSessionEntity => {
  const rawStatus = String(
    row.status || "IN_PROGRESS",
  ) as StocktakeSessionStatus;
  const rawScope = String(row.scope_type || "ALL") as StocktakeScopeType;

  return {
    id: String(row.id),
    title: String(row.title || "جلسة جرد"),
    scopeType: VALID_SCOPES.includes(rawScope) ? rawScope : "ALL",
    scopeCategory: row.scope_category ? String(row.scope_category) : undefined,
    status: VALID_STATUSES.includes(rawStatus) ? rawStatus : "IN_PROGRESS",
    items: parseItemsJson(row.items_json),
    totalItemsCount: Number(row.total_items_count || 0),
    countedItemsCount: Number(row.counted_items_count || 0),
    discrepancyItemsCount: Number(row.discrepancy_items_count || 0),
    totalShortageValue: Number(row.total_shortage_value || 0),
    totalSurplusValue: Number(row.total_surplus_value || 0),
    netVarianceValue: Number(row.net_variance_value || 0),
    recordLossInFinance:
      row.record_loss_in_finance === true ||
      Number(row.record_loss_in_finance ?? 1) === 1,
    notes: row.notes ? String(row.notes) : undefined,
    createdByUserId: row.created_by_user_id
      ? String(row.created_by_user_id)
      : undefined,
    createdByName: row.created_by_name
      ? String(row.created_by_name)
      : undefined,
    completedByUserId: row.completed_by_user_id
      ? String(row.completed_by_user_id)
      : undefined,
    completedByName: row.completed_by_name
      ? String(row.completed_by_name)
      : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(
      row.updated_at || row.created_at || new Date().toISOString(),
    ),
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : undefined,
    branchId: String(row.branch_id || CURRENT_BRANCH_ID),
  };
};

export class SQLiteStocktakeRepository implements IStocktakeRepository {
  async getAllStocktakeSessions(): Promise<StocktakeSessionEntity[]> {
    if (isTauriDesktop() && sqliteRaw) {
      const rows = await sqliteRaw.select<Record<string, unknown>[]>(
        "SELECT * FROM stocktake_sessions ORDER BY created_at DESC;",
      );
      return rows.map(mapRowToStocktakeSession);
    }

    const sessions = sqliteEngine.getSnapshot().stocktakeSessions || [];
    return [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getStocktakeSessionById(
    id: string,
  ): Promise<StocktakeSessionEntity | null> {
    if (isTauriDesktop() && sqliteRaw) {
      const rows = await sqliteRaw.select<Record<string, unknown>[]>(
        "SELECT * FROM stocktake_sessions WHERE id = $1 LIMIT 1;",
        [id],
      );
      if (rows.length === 0) return null;
      return mapRowToStocktakeSession(rows[0]);
    }

    const found = (sqliteEngine.getSnapshot().stocktakeSessions || []).find(
      (s) => s.id === id,
    );
    return found || null;
  }

  async upsertStocktakeSession(session: StocktakeSessionEntity): Promise<void> {
    const branchId = session.branchId || CURRENT_BRANCH_ID;
    const normalized: StocktakeSessionEntity = {
      ...session,
      title: session.title.trim() || "جلسة جرد",
      notes: session.notes?.trim() || undefined,
      updatedAt: session.updatedAt || new Date().toISOString(),
      branchId,
    };

    if (isTauriDesktop() && sqliteRaw) {
      const existing = await sqliteRaw.select<{ id: string }[]>(
        "SELECT id FROM stocktake_sessions WHERE id = $1 LIMIT 1;",
        [normalized.id],
      );
      const operation: "INSERT" | "UPDATE" =
        existing.length > 0 ? "UPDATE" : "INSERT";

      await sqliteRaw.execute(
        `INSERT OR REPLACE INTO stocktake_sessions (
          id, title, scope_type, scope_category, status, items_json,
          total_items_count, counted_items_count, discrepancy_items_count,
          total_shortage_value, total_surplus_value, net_variance_value,
          record_loss_in_finance, notes,
          created_by_user_id, created_by_name,
          completed_by_user_id, completed_by_name,
          created_at, updated_at, completed_at, cancelled_at, branch_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9,
          $10, $11, $12,
          $13, $14,
          $15, $16,
          $17, $18,
          $19, $20, $21, $22, $23
        );`,
        [
          normalized.id,
          normalized.title,
          normalized.scopeType,
          normalized.scopeCategory || null,
          normalized.status,
          JSON.stringify(normalized.items || []),
          normalized.totalItemsCount,
          normalized.countedItemsCount,
          normalized.discrepancyItemsCount,
          normalized.totalShortageValue,
          normalized.totalSurplusValue,
          normalized.netVarianceValue,
          normalized.recordLossInFinance ? 1 : 0,
          normalized.notes || null,
          normalized.createdByUserId || null,
          normalized.createdByName || null,
          normalized.completedByUserId || null,
          normalized.completedByName || null,
          normalized.createdAt,
          normalized.updatedAt,
          normalized.completedAt || null,
          normalized.cancelledAt || null,
          branchId,
        ],
      );

      await sqliteRaw.execute(
        `INSERT INTO sync_queue (
          id, entity_type, operation, record_id, payload, branch_id, status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7);`,
        [
          uuidv4(),
          "STOCKTAKE",
          operation,
          normalized.id,
          JSON.stringify(normalized),
          branchId,
          new Date().toISOString(),
        ],
      );
      return;
    }

    let operation: "INSERT" | "UPDATE" = "INSERT";
    sqliteEngine.commit((draft) => {
      const list = draft.stocktakeSessions || [];
      const idx = list.findIndex((s) => s.id === normalized.id);
      if (idx >= 0) {
        operation = "UPDATE";
        list[idx] = normalized;
      } else {
        list.unshift(normalized);
      }
      draft.stocktakeSessions = list;
    });

    sqliteEngine.enqueueSync("STOCKTAKE", operation, normalized.id, normalized);
  }

  async deleteStocktakeSession(id: string): Promise<void> {
    if (isTauriDesktop() && sqliteRaw) {
      const rows = await sqliteRaw.select<{ status: string }[]>(
        "SELECT status FROM stocktake_sessions WHERE id = $1 LIMIT 1;",
        [id],
      );
      if (rows.length === 0) return;
      if (rows[0].status === "COMPLETED") {
        throw new Error(
          "لا يمكن حذف جلسة جرد معتمدة ومُرحّلة حفاظاً على سجل التدقيق.",
        );
      }

      await sqliteRaw.execute("DELETE FROM stocktake_sessions WHERE id = $1;", [
        id,
      ]);

      await sqliteRaw.execute(
        `INSERT INTO sync_queue (
          id, entity_type, operation, record_id, payload, branch_id, status, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7);`,
        [
          uuidv4(),
          "STOCKTAKE",
          "DELETE",
          id,
          JSON.stringify({ id }),
          CURRENT_BRANCH_ID,
          new Date().toISOString(),
        ],
      );
      return;
    }

    const existing = (sqliteEngine.getSnapshot().stocktakeSessions || []).find(
      (s) => s.id === id,
    );
    if (!existing) return;
    if (existing.status === "COMPLETED") {
      throw new Error(
        "لا يمكن حذف جلسة جرد معتمدة ومُرحّلة حفاظاً على سجل التدقيق.",
      );
    }

    sqliteEngine.commit((draft) => {
      draft.stocktakeSessions = (draft.stocktakeSessions || []).filter(
        (s) => s.id !== id,
      );
    });

    sqliteEngine.enqueueSync("STOCKTAKE", "DELETE", id, { id });
  }
}
