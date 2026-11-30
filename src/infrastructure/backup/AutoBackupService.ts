import { invoke } from "@tauri-apps/api/core";
import { PharmacySettingsEntity } from "../../domain/entities";
import { isTauriDesktop } from "../db/connection";
import { SettingsService } from "../config/SettingsService";
import {
  BackupRestoreSummary,
  BackupService,
  FullBackupPayload,
} from "./BackupService";

export type AutoBackupTrigger = "DAILY" | "SHIFT_CLOSE" | "MANUAL_SNAPSHOT";

export interface AutoBackupEntry {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAt: string;
  trigger: AutoBackupTrigger;
  storage: "DESKTOP_FS" | "WEB_INDEXEDDB";
}

export interface BackupHealthStatus {
  level: "OK" | "WARNING" | "CRITICAL";
  lastBackupAt: string | null;
  hoursSinceLastBackup: number | null;
}

interface StoredWebBackupRecord {
  fileName: string;
  content: string;
  sizeBytes: number;
  createdAt: string;
  trigger: AutoBackupTrigger;
}

const WEB_DB_NAME = "pharmacare_autobackups_v1";
const WEB_STORE_NAME = "snapshots";

const TRIGGER_TAGS: Record<AutoBackupTrigger, string> = {
  DAILY: "daily",
  SHIFT_CLOSE: "shift",
  MANUAL_SNAPSHOT: "manual",
};

const inferTriggerFromFileName = (fileName: string): AutoBackupTrigger => {
  if (fileName.includes("_shift.json")) return "SHIFT_CLOSE";
  if (fileName.includes("_manual.json")) return "MANUAL_SNAPSHOT";
  return "DAILY";
};

const openWebBackupDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = window.indexedDB.open(WEB_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WEB_STORE_NAME)) {
        db.createObjectStore(WEB_STORE_NAME, { keyPath: "fileName" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const webSaveRecord = async (
  record: StoredWebBackupRecord,
  retentionCount: number,
): Promise<void> => {
  const db = await openWebBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(WEB_STORE_NAME, "readwrite");
    tx.objectStore(WEB_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  // تدوير النسخ وحذف الأقدم
  const all = await webListRecords();
  const toDelete = all.slice(Math.max(1, retentionCount));
  if (toDelete.length > 0) {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WEB_STORE_NAME, "readwrite");
      const store = tx.objectStore(WEB_STORE_NAME);
      for (const old of toDelete) {
        store.delete(old.fileName);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  db.close();
};

const webListRecords = async (): Promise<StoredWebBackupRecord[]> => {
  if (typeof window === "undefined" || !("indexedDB" in window)) return [];
  const db = await openWebBackupDb();
  const rows = await new Promise<StoredWebBackupRecord[]>((resolve, reject) => {
    const tx = db.transaction(WEB_STORE_NAME, "readonly");
    const req = tx.objectStore(WEB_STORE_NAME).getAll();
    req.onsuccess = () =>
      resolve((req.result || []) as StoredWebBackupRecord[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

const webReadRecord = async (
  fileName: string,
): Promise<StoredWebBackupRecord | null> => {
  const db = await openWebBackupDb();
  const rec = await new Promise<StoredWebBackupRecord | null>(
    (resolve, reject) => {
      const tx = db.transaction(WEB_STORE_NAME, "readonly");
      const req = tx.objectStore(WEB_STORE_NAME).get(fileName);
      req.onsuccess = () =>
        resolve((req.result as StoredWebBackupRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    },
  );
  db.close();
  return rec;
};

const webDeleteRecord = async (fileName: string): Promise<void> => {
  const db = await openWebBackupDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(WEB_STORE_NAME, "readwrite");
    tx.objectStore(WEB_STORE_NAME).delete(fileName);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
};

export class AutoBackupService {
  static async getResolvedBackupDir(customDir?: string): Promise<string> {
    if (!isTauriDesktop()) {
      return "تخزين المتصفح المحلي (IndexedDB)";
    }
    const trimmed = (customDir || "").trim();
    if (trimmed) return trimmed;
    try {
      return await invoke<string>("get_default_auto_backup_dir");
    } catch {
      return "AppData\\AutoBackups";
    }
  }

  static async pickBackupFolder(): Promise<string | null> {
    if (!isTauriDesktop()) return null;
    return invoke<string | null>("pick_backup_folder");
  }

  static async openBackupFolder(customDir?: string): Promise<void> {
    if (!isTauriDesktop()) return;
    await invoke("open_backup_folder", {
      backupDir: (customDir || "").trim(),
    });
  }

  /**
   * التحقق مما إذا كان قد حان موعد النسخة الاحتياطية الدورية
   */
  static isAutoBackupDue(settings: PharmacySettingsEntity): boolean {
    if (settings.autoBackupEnabled === false) return false;
    const intervalHours = Math.max(1, settings.autoBackupIntervalHours || 24);
    if (!settings.lastAutoBackupAt) return true;

    const lastMs = new Date(settings.lastAutoBackupAt).getTime();
    if (Number.isNaN(lastMs)) return true;

    return Date.now() - lastMs >= intervalHours * 60 * 60 * 1000;
  }

  /**
   * تقييم الحالة الصحية للنسخ الاحتياطي (تحذير عند التأخر لأكثر من 24 أو 72 ساعة)
   */
  static getBackupHealthStatus(
    settings: PharmacySettingsEntity,
  ): BackupHealthStatus {
    const timestamps = [settings.lastAutoBackupAt, settings.lastManualBackupAt]
      .filter((v): v is string => Boolean(v))
      .map((iso) => ({ iso, ms: new Date(iso).getTime() }))
      .filter((x) => !Number.isNaN(x.ms))
      .sort((a, b) => b.ms - a.ms);

    if (timestamps.length === 0) {
      return {
        level: "CRITICAL",
        lastBackupAt: null,
        hoursSinceLastBackup: null,
      };
    }

    const latest = timestamps[0];
    const hours = Math.max(0, (Date.now() - latest.ms) / (1000 * 60 * 60));

    if (hours >= 72) {
      return {
        level: "CRITICAL",
        lastBackupAt: latest.iso,
        hoursSinceLastBackup: hours,
      };
    }
    if (hours >= 24) {
      return {
        level: "WARNING",
        lastBackupAt: latest.iso,
        hoursSinceLastBackup: hours,
      };
    }
    return {
      level: "OK",
      lastBackupAt: latest.iso,
      hoursSinceLastBackup: hours,
    };
  }

  /**
   * إنشاء وحفظ نسخة احتياطية تلقائية محلية مع تدوير النسخ الأقدم
   */
  static async createAutoBackup(
    stateData: FullBackupPayload["data"],
    settings: PharmacySettingsEntity,
    trigger: AutoBackupTrigger,
  ): Promise<AutoBackupEntry> {
    const now = new Date();
    const datePart = now.toISOString().slice(0, 10);
    const timePart = now.toTimeString().slice(0, 8).replace(/:/g, "-");
    const fileName = `PharmaCare_AutoBackup_${datePart}_${timePart}_${TRIGGER_TAGS[trigger]}.json`;

    const payload = BackupService.buildBackupPayload(stateData, settings);
    const jsonString = JSON.stringify(payload);
    const sizeBytes = new Blob([jsonString]).size;
    const retentionCount = Math.max(3, settings.autoBackupRetentionCount || 10);

    let entry: AutoBackupEntry;

    if (isTauriDesktop()) {
      const savedPath = await invoke<string>("save_auto_backup", {
        backupDir: (settings.autoBackupDir || "").trim(),
        fileName,
        content: jsonString,
        retentionCount,
      });

      entry = {
        fileName,
        filePath: savedPath,
        sizeBytes,
        createdAt: payload.meta.exportedAt,
        trigger,
        storage: "DESKTOP_FS",
      };
    } else {
      await webSaveRecord(
        {
          fileName,
          content: jsonString,
          sizeBytes,
          createdAt: payload.meta.exportedAt,
          trigger,
        },
        retentionCount,
      );

      entry = {
        fileName,
        filePath: `IndexedDB/${fileName}`,
        sizeBytes,
        createdAt: payload.meta.exportedAt,
        trigger,
        storage: "WEB_INDEXEDDB",
      };
    }

    SettingsService.patchSettings({
      lastAutoBackupAt: payload.meta.exportedAt,
    });

    return entry;
  }

  static async listAutoBackups(customDir?: string): Promise<AutoBackupEntry[]> {
    if (isTauriDesktop()) {
      const rows = await invoke<string[][]>("list_auto_backups", {
        backupDir: (customDir || "").trim(),
      });
      return rows.map(([fileName, filePath, sizeStr, modifiedMsStr]) => {
        const ms = Number(modifiedMsStr) || Date.now();
        return {
          fileName,
          filePath,
          sizeBytes: Number(sizeStr) || 0,
          createdAt: new Date(ms).toISOString(),
          trigger: inferTriggerFromFileName(fileName),
          storage: "DESKTOP_FS",
        };
      });
    }

    const records = await webListRecords();
    return records.map((r) => ({
      fileName: r.fileName,
      filePath: `IndexedDB/${r.fileName}`,
      sizeBytes: r.sizeBytes,
      createdAt: r.createdAt,
      trigger: r.trigger,
      storage: "WEB_INDEXEDDB",
    }));
  }

  static async restoreAutoBackup(
    fileName: string,
    customDir?: string,
  ): Promise<BackupRestoreSummary> {
    let rawText: string;

    if (isTauriDesktop()) {
      rawText = await invoke<string>("read_auto_backup", {
        backupDir: (customDir || "").trim(),
        fileName,
      });
    } else {
      const rec = await webReadRecord(fileName);
      if (!rec) {
        throw new Error("تعذر العثور على النسخة الاحتياطية المطلوبة.");
      }
      rawText = rec.content;
    }

    return BackupService.restoreFromBackupJson(rawText);
  }

  static async deleteAutoBackup(
    fileName: string,
    customDir?: string,
  ): Promise<void> {
    if (isTauriDesktop()) {
      await invoke("delete_auto_backup", {
        backupDir: (customDir || "").trim(),
        fileName,
      });
      return;
    }
    await webDeleteRecord(fileName);
  }
}
