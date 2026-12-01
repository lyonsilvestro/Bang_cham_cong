import fs from 'fs';
import path from 'path';
import { createInitialDatabase } from '../src/data/seedData.ts';
import type {
  AppDatabase,
  DataAuditLogItem,
  StorageSnapshotInfo,
  StorageStatusResponse,
} from '../src/types/hr.ts';

const CURRENT_SCHEMA_VERSION = 2;
const MAX_SNAPSHOTS = 25;
const MAX_AUDIT_LOGS = 300;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const SNAPSHOTS_DIR = path.join(DATA_DIR, 'snapshots');
const DB_FILE = path.join(DATA_DIR, 'cls_db.json');

interface SnapshotFileEnvelope {
  id: string;
  createdAt: string;
  reason: string;
  db: AppDatabase;
}

let writeQueue: Promise<unknown> = Promise.resolve();

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(SNAPSHOTS_DIR)) {
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
  }
}

function normalizeDb(rawDb: AppDatabase): AppDatabase {
  return {
    ...rawDb,
    schemaVersion: rawDb.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    lastSavedAt: rawDb.lastSavedAt ?? new Date().toISOString(),
    auditLogs: Array.isArray(rawDb.auditLogs) ? rawDb.auditLogs.slice(0, MAX_AUDIT_LOGS) : [],
  };
}

function writeDbAtomic(db: AppDatabase): AppDatabase {
  ensureDirectories();
  const normalized = normalizeDb({
    ...db,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    lastSavedAt: new Date().toISOString(),
  });
  const tmpFile = `${DB_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(normalized, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
  return normalized;
}

export function readDb(): AppDatabase {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const initial = normalizeDb(createInitialDatabase());
    return writeDbAtomic(initial);
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as AppDatabase;
    return normalizeDb(parsed);
  } catch {
    const initial = normalizeDb(createInitialDatabase());
    return writeDbAtomic(initial);
  }
}

function pruneOldSnapshots(): void {
  ensureDirectories();
  const files = fs
    .readdirSync(SNAPSHOTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  if (files.length > MAX_SNAPSHOTS) {
    for (const oldFile of files.slice(MAX_SNAPSHOTS)) {
      try {
        fs.unlinkSync(path.join(SNAPSHOTS_DIR, oldFile));
      } catch {
        // ignore cleanup failure
      }
    }
  }
}

export function createSnapshotSync(reason: string, dbSnapshot?: AppDatabase): StorageSnapshotInfo {
  ensureDirectories();
  const currentDb = dbSnapshot ? normalizeDb(dbSnapshot) : readDb();
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const id = `snap-${stamp}`;
  const fileName = `${id}.json`;
  const filePath = path.join(SNAPSHOTS_DIR, fileName);

  const envelope: SnapshotFileEnvelope = {
    id,
    createdAt: now.toISOString(),
    reason: reason || 'Sao lưu tự động',
    db: currentDb,
  };

  const payload = JSON.stringify(envelope, null, 2);
  fs.writeFileSync(filePath, payload, 'utf-8');
  pruneOldSnapshots();

  return {
    id,
    fileName,
    createdAt: envelope.createdAt,
    reason: envelope.reason,
    sizeBytes: Buffer.byteLength(payload, 'utf-8'),
    employeeCount: currentDb.employees.length,
    timesheetCount: Object.keys(currentDb.timesheets || {}).length,
  };
}

export function listSnapshots(): StorageSnapshotInfo[] {
  ensureDirectories();
  const files = fs
    .readdirSync(SNAPSHOTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  const items: StorageSnapshotInfo[] = [];
  for (const fileName of files) {
    const fullPath = path.join(SNAPSHOTS_DIR, fileName);
    try {
      const stat = fs.statSync(fullPath);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as SnapshotFileEnvelope;
      items.push({
        id: parsed.id || fileName.replace(/\.json$/, ''),
        fileName,
        createdAt: parsed.createdAt || stat.mtime.toISOString(),
        reason: parsed.reason || 'Bản sao lưu',
        sizeBytes: stat.size,
        employeeCount: parsed.db?.employees?.length ?? 0,
        timesheetCount: Object.keys(parsed.db?.timesheets || {}).length,
      });
    } catch {
      // skip corrupted snapshot file
    }
  }
  return items;
}

function isSafeSnapshotId(id: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(id);
}

export function readSnapshotEnvelope(id: string): SnapshotFileEnvelope | null {
  if (!isSafeSnapshotId(id)) return null;
  const fileName = id.endsWith('.json') ? id : `${id}.json`;
  const fullPath = path.join(SNAPSHOTS_DIR, fileName);
  if (!fs.existsSync(fullPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as SnapshotFileEnvelope;
  } catch {
    return null;
  }
}

export async function mutateDb<T>(
  mutator: (db: AppDatabase) => { nextDb?: AppDatabase; result: T } | T,
  audit?: { actor: string; action: string; target: string; detail: string },
  autoSnapshotReason?: string
): Promise<{ db: AppDatabase; result: T }> {
  const run = async (): Promise<{ db: AppDatabase; result: T }> => {
    const current = readDb();
    if (autoSnapshotReason) {
      createSnapshotSync(autoSnapshotReason, current);
    }

    const out = mutator(current);
    let updatedDb: AppDatabase;
    let result: T;

    if (
      out &&
      typeof out === 'object' &&
      'result' in out &&
      ('nextDb' in out || Object.keys(out).length <= 2)
    ) {
      const wrapped = out as { nextDb?: AppDatabase; result: T };
      updatedDb = wrapped.nextDb ?? current;
      result = wrapped.result;
    } else {
      updatedDb = current;
      result = out as T;
    }

    if (audit) {
      const logItem: DataAuditLogItem = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actor: audit.actor || 'Hệ thống',
        action: audit.action,
        target: audit.target,
        detail: audit.detail,
      };
      const existingLogs = Array.isArray(updatedDb.auditLogs) ? updatedDb.auditLogs : [];
      updatedDb.auditLogs = [logItem, ...existingLogs].slice(0, MAX_AUDIT_LOGS);
    }

    const saved = writeDbAtomic(updatedDb);
    return { db: saved, result };
  };

  const nextTask = writeQueue.then(run, run);
  writeQueue = nextTask.catch(() => undefined);
  return nextTask;
}

export async function restoreFromSnapshot(
  id: string,
  actor: string
): Promise<AppDatabase | null> {
  const envelope = readSnapshotEnvelope(id);
  if (!envelope || !envelope.db) return null;

  const { db } = await mutateDb(
    () => ({
      nextDb: {
        ...envelope.db,
        auditLogs: readDb().auditLogs || [],
      },
      result: true,
    }),
    {
      actor,
      action: 'Khôi phục Snapshot',
      target: envelope.id,
      detail: `Khôi phục dữ liệu về mốc "${envelope.reason}" (${envelope.createdAt})`,
    },
    'Tự động sao lưu trước khi khôi phục Snapshot'
  );
  return db;
}

export function deleteSnapshot(id: string): boolean {
  if (!isSafeSnapshotId(id)) return false;
  const fileName = id.endsWith('.json') ? id : `${id}.json`;
  const fullPath = path.join(SNAPSHOTS_DIR, fileName);
  if (!fs.existsSync(fullPath)) return false;
  fs.unlinkSync(fullPath);
  return true;
}

export function getStorageStatus(): StorageStatusResponse {
  const db = readDb();
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_FILE).size;
  } catch {
    dbSizeBytes = 0;
  }
  const snapshots = listSnapshots();
  return {
    schemaVersion: db.schemaVersion ?? CURRENT_SCHEMA_VERSION,
    lastSavedAt: db.lastSavedAt ?? new Date().toISOString(),
    dbSizeBytes,
    employeeCount: db.employees.length,
    timesheetCount: Object.keys(db.timesheets || {}).length,
    leaveRequestCount: db.leaveRequests.length,
    snapshotCount: snapshots.length,
    snapshots,
    auditLogs: (db.auditLogs || []).slice(0, 100),
  };
}
