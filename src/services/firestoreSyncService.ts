import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { createInitialDatabase } from '../data/seedData';
import { firestore, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AppDatabase,
  AppUser,
  AttendanceSymbol,
  DataAuditLogItem,
  Employee,
  HolidayItem,
  LeaveAccount,
  LeaveRequest,
  MonthlyTimesheet,
  SystemNotification,
  SystemSettings,
} from '../types/hr';

export const WORKSPACE_ID = 'cls-main';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'lyonsilvestro@gmail.com';

const COLLECTIONS = {
  users: 'users',
  admins: 'admins',
  config: 'department_config',
  symbols: 'attendance_symbols',
  employees: 'employees',
  timesheets: 'timesheets',
  leaveAccounts: 'leave_accounts',
  leaveRequests: 'leave_requests',
  appUsers: 'app_users',
  notifications: 'notifications',
  auditLogs: 'audit_logs',
} as const;

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

let currentWorkspaceEmails: string[] = [BOOTSTRAPPED_ADMIN_EMAIL];

export class UnauthorizedWorkspaceEmailError extends Error {
  email: string;
  constructor(email: string) {
    super(`Tài khoản ${email} chưa được cấp quyền truy cập hệ thống.`);
    this.name = 'UnauthorizedWorkspaceEmailError';
    this.email = email;
  }
}

export function normalizeAllowedEmails(emails: string[]): string[] {
  const set = new Set<string>([BOOTSTRAPPED_ADMIN_EMAIL]);
  for (const raw of emails) {
    const clean = raw.trim().toLowerCase();
    if (clean && clean.includes('@') && clean.length >= 3 && clean.length <= 200) {
      set.add(clean);
    }
  }
  return Array.from(set).slice(0, 50);
}

function buildMemberEmails(userEmail: string | null | undefined, extra?: string[]): string[] {
  const combined = [...currentWorkspaceEmails];
  if (userEmail) combined.push(userEmail);
  if (extra) combined.push(...extra);
  return normalizeAllowedEmails(combined);
}

function makeAuditId(): string {
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeTsIso(val: unknown): string {
  if (typeof val === 'string' && val) return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export async function ensureUserAndWorkspaceBootstrap(
  user: User,
  onStatus?: (msg: string) => void
): Promise<void> {
  const email = user.email || '';
  const isBootstrapAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

  // 1. Ensure /users/{uid}
  const userRef = doc(firestore, COLLECTIONS.users, user.uid);
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email,
        displayName: user.displayName || email.split('@')[0] || 'Cán bộ CLS',
        role: isBootstrapAdmin ? 'Quản trị viên' : 'Nhân viên',
        roomScope: 'Tất cả',
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: user.displayName || snap.data().displayName || 'Cán bộ CLS',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${COLLECTIONS.users}/${user.uid}`);
  }

  // 2. Ensure /admins/{uid} if bootstrapped admin
  if (isBootstrapAdmin) {
    const adminRef = doc(firestore, COLLECTIONS.admins, user.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          email,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${COLLECTIONS.admins}/${user.uid}`);
    }
  }

  // 3. Check if department_config/main exists; if not, seed from current /api/bootstrap (or initial seed)
  const configRef = doc(firestore, COLLECTIONS.config, 'main');
  let configExists = false;
  let existingMemberEmails: string[] = [BOOTSTRAPPED_ADMIN_EMAIL];
  try {
    const cfgSnap = await getDoc(configRef);
    configExists = cfgSnap.exists();
    if (configExists) {
      const cfgData = cfgSnap.data();
      const rawMembers = Array.isArray(cfgData?.memberEmails)
        ? (cfgData.memberEmails as string[])
        : [];
      const rawSettingsAllowed = Array.isArray(cfgData?.settings?.allowedEmails)
        ? (cfgData.settings.allowedEmails as string[])
        : [];
      existingMemberEmails = normalizeAllowedEmails([...rawMembers, ...rawSettingsAllowed]);
      currentWorkspaceEmails = existingMemberEmails;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${COLLECTIONS.config}/main`);
  }

  if (configExists && !isBootstrapAdmin) {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !existingMemberEmails.includes(normalizedEmail)) {
      throw new UnauthorizedWorkspaceEmailError(email || 'Google Account');
    }
  }

  if (!configExists) {
    onStatus?.('Đang khởi tạo và đồng bộ dữ liệu lên Cloud Firestore...');
    let seedDb: AppDatabase;
    try {
      const res = await fetch('/api/bootstrap');
      const ct = res.headers.get('content-type') || '';
      seedDb =
        res.ok && ct.includes('application/json')
          ? ((await res.json()) as AppDatabase)
          : createInitialDatabase();
    } catch {
      seedDb = createInitialDatabase();
    }

    const memberEmails = buildMemberEmails(email);
    currentWorkspaceEmails = memberEmails;
    seedDb.settings = {
      ...seedDb.settings,
      allowedEmails: memberEmails,
    };
    await writeEntireDatabaseToFirestore(
      seedDb,
      user,
      memberEmails,
      user.displayName || email || 'Quản trị viên',
      'Khởi tạo cơ sở dữ liệu Cloud Firestore'
    );
  }
}

async function commitOperationsInBatches(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  pathContext: string
): Promise<void> {
  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(firestore);
    for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
      apply(batch);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, pathContext);
    }
  }
}

export async function writeEntireDatabaseToFirestore(
  targetDb: AppDatabase,
  user: User,
  memberEmails: string[],
  actorName: string,
  auditReason: string
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const baseMeta = {
    workspaceId: WORKSPACE_ID,
    ownerUid: user.uid,
    memberEmails,
  };

  ops.push((b) =>
    b.set(doc(firestore, COLLECTIONS.config, 'main'), {
      ...baseMeta,
      settings: targetDb.settings,
      holidays: targetDb.holidays || [],
      updatedAt: serverTimestamp(),
      updatedBy: actorName,
    })
  );

  for (const sym of targetDb.symbols) {
    ops.push((b) =>
      b.set(
        doc(firestore, COLLECTIONS.symbols, sym.id),
        stripUndefined({
          ...baseMeta,
          id: sym.id,
          code: sym.code,
          name: sym.name,
          category: sym.category,
          isCombined: Boolean(sym.isCombined),
          isActive: Boolean(sym.isActive),
          colorHex: sym.colorHex || '#64748b',
          aliases: sym.aliases,
          components: sym.components,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  for (const emp of targetDb.employees) {
    ops.push((b) =>
      b.set(
        doc(firestore, COLLECTIONS.employees, emp.id),
        stripUndefined({
          ...baseMeta,
          id: emp.id,
          code: emp.code,
          fullName: emp.fullName,
          room: emp.room,
          position: emp.position,
          hireDate: emp.hireDate,
          leaveStartDate: emp.leaveStartDate,
          endDate: emp.endDate,
          status: emp.status,
          entitledLeaveDays: Number(emp.entitledLeaveDays) || 0,
          carryOverLeaveDays: Number(emp.carryOverLeaveDays) || 0,
          notes: emp.notes,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  for (const [periodKey, sheet] of Object.entries(targetDb.timesheets || {})) {
    ops.push((b) =>
      b.set(doc(firestore, COLLECTIONS.timesheets, periodKey), {
        ...baseMeta,
        year: Number(sheet.year),
        month: Number(sheet.month),
        isConfirmed: Boolean(sheet.isConfirmed),
        updatedBy: sheet.updatedBy || actorName,
        rows: sheet.rows || {},
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const acc of targetDb.leaveAccounts || []) {
    ops.push((b) =>
      b.set(
        doc(firestore, COLLECTIONS.leaveAccounts, acc.id),
        stripUndefined({
          ...baseMeta,
          id: acc.id,
          employeeId: acc.employeeId,
          year: Number(acc.year),
          leaveStartDate: acc.leaveStartDate,
          standardDays: Number(acc.standardDays) || 12,
          entitledDays: Number(acc.entitledDays) || 12,
          carryOverFromPrevYear: Number(acc.carryOverFromPrevYear) || 0,
          adjustmentIncrease: Number(acc.adjustmentIncrease) || 0,
          adjustmentDecrease: Number(acc.adjustmentDecrease) || 0,
          adjustmentReason: acc.adjustmentReason,
          carryOverEligibleNextYear: acc.carryOverEligibleNextYear,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  for (const req of targetDb.leaveRequests || []) {
    ops.push((b) =>
      b.set(
        doc(firestore, COLLECTIONS.leaveRequests, req.id),
        stripUndefined({
          ...baseMeta,
          id: req.id,
          employeeId: req.employeeId,
          year: Number(req.year),
          startDate: req.startDate,
          endDate: req.endDate,
          symbolCode: req.symbolCode,
          daysCount: Number(req.daysCount) || 0,
          reason: req.reason || '',
          status: req.status,
          syncedToTimesheet: Boolean(req.syncedToTimesheet),
          createdAt: req.createdAt || new Date().toISOString(),
          reviewedBy: req.reviewedBy,
          reviewedAt: req.reviewedAt,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  for (const u of targetDb.users || []) {
    ops.push((b) =>
      b.set(
        doc(firestore, COLLECTIONS.appUsers, u.id),
        stripUndefined({
          ...baseMeta,
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          role: u.role,
          roomScope: u.roomScope,
          isActive: Boolean(u.isActive),
          lastActiveAt: u.lastActiveAt,
          updatedAt: serverTimestamp(),
        })
      )
    );
  }

  for (const n of targetDb.notifications || []) {
    ops.push((b) =>
      b.set(doc(firestore, COLLECTIONS.notifications, n.id), {
        ...baseMeta,
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        createdAt: n.createdAt || new Date().toISOString(),
        read: Boolean(n.read),
        updatedAt: serverTimestamp(),
      })
    );
  }

  const auditId = makeAuditId();
  ops.push((b) =>
    b.set(doc(firestore, COLLECTIONS.auditLogs, auditId), {
      ...baseMeta,
      id: auditId,
      timestamp: new Date().toISOString(),
      actor: actorName,
      action: auditReason,
      target: 'Cloud Firestore',
      detail: `${targetDb.employees.length} nhân viên · ${Object.keys(targetDb.timesheets || {}).length} bảng công`,
      createdAt: serverTimestamp(),
    })
  );

  await commitOperationsInBatches(ops, 'writeEntireDatabaseToFirestore');
}

export function subscribeToWorkspaceDatabase(
  user: User,
  onDatabaseUpdate: (db: AppDatabase) => void,
  onReady: () => void,
  onError?: (err: Error) => void
): () => void {
  const email = user.email || '';
  const state: {
    settings: SystemSettings | null;
    holidays: HolidayItem[];
    symbols: AttendanceSymbol[];
    employees: Employee[];
    timesheets: Record<string, MonthlyTimesheet>;
    leaveAccounts: LeaveAccount[];
    leaveRequests: LeaveRequest[];
    users: AppUser[];
    notifications: SystemNotification[];
    auditLogs: DataAuditLogItem[];
    lastSavedAt: string;
  } = {
    settings: null,
    holidays: [],
    symbols: [],
    employees: [],
    timesheets: {},
    leaveAccounts: [],
    leaveRequests: [],
    users: [],
    notifications: [],
    auditLogs: [],
    lastSavedAt: new Date().toISOString(),
  };

  const loaded = new Set<string>();
  const totalStreams = 9;
  let readyFired = false;

  const emitIfReady = () => {
    if (!state.settings) return;
    if (loaded.size >= totalStreams && !readyFired) {
      readyFired = true;
      onReady();
    }
    if (readyFired) {
      onDatabaseUpdate({
        schemaVersion: 3,
        lastSavedAt: state.lastSavedAt,
        settings: state.settings,
        holidays: state.holidays,
        symbols: state.symbols,
        employees: state.employees,
        timesheets: state.timesheets,
        leaveAccounts: state.leaveAccounts,
        leaveRequests: state.leaveRequests,
        users: state.users,
        notifications: state.notifications,
        auditLogs: state.auditLogs,
      });
    }
  };

  const unsubs: Unsubscribe[] = [];

  const reportSubError = (err: unknown, op: OperationType, path: string) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      if (onError && wrapped instanceof Error) {
        onError(wrapped);
      }
    }
  };

  // 1. department_config/main
  unsubs.push(
    onSnapshot(
      doc(firestore, COLLECTIONS.config, 'main'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const settings = data.settings as SystemSettings;
          const syncedMembers = normalizeAllowedEmails([
            ...((data.memberEmails as string[]) || []),
            ...(settings.allowedEmails || []),
          ]);
          currentWorkspaceEmails = syncedMembers;
          state.settings = {
            ...settings,
            allowedEmails: syncedMembers,
          };
          state.holidays = (data.holidays as HolidayItem[]) || [];
          state.lastSavedAt = normalizeTsIso(data.updatedAt);
        }
        loaded.add('config');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.GET, `${COLLECTIONS.config}/main`)
    )
  );

  // 2. attendance_symbols
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.symbols), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.symbols = snap.docs.map((d) => {
          const x = d.data();
          return {
            id: x.id,
            code: x.code,
            name: x.name,
            category: x.category,
            isCombined: Boolean(x.isCombined),
            isActive: Boolean(x.isActive),
            colorHex: x.colorHex,
            aliases: x.aliases,
            components: x.components,
          } as AttendanceSymbol;
        });
        loaded.add('symbols');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.symbols)
    )
  );

  // 3. employees
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.employees), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.employees = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: x.id,
              code: x.code,
              fullName: x.fullName,
              room: x.room,
              position: x.position,
              hireDate: x.hireDate,
              leaveStartDate: x.leaveStartDate,
              endDate: x.endDate,
              status: x.status,
              entitledLeaveDays: x.entitledLeaveDays,
              carryOverLeaveDays: x.carryOverLeaveDays,
              notes: x.notes,
            } as Employee;
          })
          .sort((a, b) => a.code.localeCompare(b.code));
        loaded.add('employees');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.employees)
    )
  );

  // 4. timesheets
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.timesheets), where('memberEmails', 'array-contains', email)),
      (snap) => {
        const map: Record<string, MonthlyTimesheet> = {};
        snap.docs.forEach((d) => {
          const x = d.data();
          map[d.id] = {
            year: x.year,
            month: x.month,
            isConfirmed: Boolean(x.isConfirmed),
            updatedAt: normalizeTsIso(x.updatedAt),
            updatedBy: x.updatedBy,
            rows: x.rows || {},
          };
        });
        state.timesheets = map;
        loaded.add('timesheets');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.timesheets)
    )
  );

  // 5. leave_accounts
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.leaveAccounts), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.leaveAccounts = snap.docs.map((d) => {
          const x = d.data();
          return {
            id: x.id,
            employeeId: x.employeeId,
            year: x.year,
            leaveStartDate: x.leaveStartDate,
            standardDays: x.standardDays,
            entitledDays: x.entitledDays,
            carryOverFromPrevYear: x.carryOverFromPrevYear,
            adjustmentIncrease: x.adjustmentIncrease,
            adjustmentDecrease: x.adjustmentDecrease,
            adjustmentReason: x.adjustmentReason,
            carryOverEligibleNextYear: x.carryOverEligibleNextYear,
          } as LeaveAccount;
        });
        loaded.add('leave_accounts');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.leaveAccounts)
    )
  );

  // 6. leave_requests
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.leaveRequests), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.leaveRequests = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: x.id,
              employeeId: x.employeeId,
              year: x.year,
              startDate: x.startDate,
              endDate: x.endDate,
              symbolCode: x.symbolCode,
              daysCount: x.daysCount,
              reason: x.reason,
              status: x.status,
              syncedToTimesheet: Boolean(x.syncedToTimesheet),
              createdAt: x.createdAt,
              reviewedBy: x.reviewedBy,
              reviewedAt: x.reviewedAt,
            } as LeaveRequest;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        loaded.add('leave_requests');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.leaveRequests)
    )
  );

  // 7. app_users
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.appUsers), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.users = snap.docs.map((d) => {
          const x = d.data();
          return {
            id: x.id,
            username: x.username,
            fullName: x.fullName,
            role: x.role,
            roomScope: x.roomScope,
            isActive: Boolean(x.isActive),
            lastActiveAt: x.lastActiveAt,
          } as AppUser;
        });
        loaded.add('app_users');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.appUsers)
    )
  );

  // 8. notifications
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.notifications), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.notifications = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: x.id,
              type: x.type,
              title: x.title,
              message: x.message,
              createdAt: x.createdAt,
              read: Boolean(x.read),
            } as SystemNotification;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        loaded.add('notifications');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.notifications)
    )
  );

  // 9. audit_logs
  unsubs.push(
    onSnapshot(
      query(collection(firestore, COLLECTIONS.auditLogs), where('memberEmails', 'array-contains', email)),
      (snap) => {
        state.auditLogs = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: x.id,
              timestamp: x.timestamp,
              actor: x.actor,
              action: x.action,
              target: x.target,
              detail: x.detail,
            } as DataAuditLogItem;
          })
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
          .slice(0, 100);
        loaded.add('audit_logs');
        emitIfReady();
      },
      (error) => reportSubError(error, OperationType.LIST, COLLECTIONS.auditLogs)
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

async function appendAuditLog(
  user: User,
  memberEmails: string[],
  actor: string,
  action: string,
  target: string,
  detail: string
): Promise<void> {
  const id = makeAuditId();
  const path = `${COLLECTIONS.auditLogs}/${id}`;
  try {
    await setDoc(doc(firestore, COLLECTIONS.auditLogs, id), {
      workspaceId: WORKSPACE_ID,
      ownerUid: user.uid,
      memberEmails,
      id,
      timestamp: new Date().toISOString(),
      actor,
      action,
      target,
      detail: detail.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveEmployeeToFirestore(
  emp: Employee,
  isNew: boolean,
  db: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const path = `${COLLECTIONS.employees}/${emp.id}`;
  const safeHireDate = emp.hireDate && emp.hireDate.length >= 8 ? emp.hireDate : '2026-01-01';
  const safeLeaveStart =
    emp.leaveStartDate && emp.leaveStartDate.length >= 8 ? emp.leaveStartDate : safeHireDate;
  const empPayload = stripUndefined({
    code: emp.code?.trim() || emp.id,
    fullName: emp.fullName?.trim() || 'Nhân viên',
    room: emp.room?.trim() || 'Phòng Xét nghiệm',
    position: emp.position?.trim() || 'Nhân viên',
    hireDate: safeHireDate,
    leaveStartDate: safeLeaveStart,
    endDate: emp.endDate || undefined,
    status: emp.status,
    entitledLeaveDays: Number(emp.entitledLeaveDays) || 0,
    carryOverLeaveDays: Number(emp.carryOverLeaveDays) || 0,
    notes: emp.notes,
    memberEmails,
    updatedAt: serverTimestamp(),
  });

  try {
    if (isNew) {
      await setDoc(doc(firestore, COLLECTIONS.employees, emp.id), {
        workspaceId: WORKSPACE_ID,
        ownerUid: user.uid,
        id: emp.id,
        ...empPayload,
      });
    } else {
      await updateDoc(doc(firestore, COLLECTIONS.employees, emp.id), empPayload);
    }

    if (emp.room && !db.settings.rooms.includes(emp.room)) {
      await updateDoc(doc(firestore, COLLECTIONS.config, 'main'), {
        settings: { ...db.settings, rooms: [...db.settings.rooms, emp.room] },
        updatedAt: serverTimestamp(),
        updatedBy: actorName,
      });
    }

    const activeYear = db.settings.activeYear;
    const existingAcc = db.leaveAccounts.find(
      (a) => a.employeeId === emp.id && a.year === activeYear
    );
    if (!existingAcc) {
      const accId = `la-${activeYear}-${emp.id}`;
      await setDoc(doc(firestore, COLLECTIONS.leaveAccounts, accId), {
        workspaceId: WORKSPACE_ID,
        ownerUid: user.uid,
        memberEmails,
        id: accId,
        employeeId: emp.id,
        year: activeYear,
        leaveStartDate: emp.leaveStartDate || emp.hireDate,
        standardDays: db.settings.leavePolicy.standardAnnualDays,
        entitledDays: Number(emp.entitledLeaveDays) || 0,
        carryOverFromPrevYear: Number(emp.carryOverLeaveDays) || 0,
        adjustmentIncrease: 0,
        adjustmentDecrease: 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(firestore, COLLECTIONS.leaveAccounts, existingAcc.id), {
        entitledDays: Number(emp.entitledLeaveDays) || 0,
        carryOverFromPrevYear: Number(emp.carryOverLeaveDays) || 0,
        leaveStartDate: emp.leaveStartDate || emp.hireDate,
        updatedAt: serverTimestamp(),
      });
    }

    await appendAuditLog(
      user,
      memberEmails,
      actorName,
      isNew ? 'Thêm nhân viên' : 'Cập nhật hồ sơ nhân viên',
      `${emp.code} - ${emp.fullName}`,
      `${emp.room} · ${emp.status}`
    );
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function bulkImportEmployeesToFirestore(
  incoming: Employee[],
  db: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const nextRooms = [...db.settings.rooms];

  for (const emp of incoming) {
    const existing = db.employees.find(
      (e) =>
        e.code.trim().toUpperCase() === emp.code.trim().toUpperCase() ||
        e.fullName.trim().toLowerCase() === emp.fullName.trim().toLowerCase()
    );
    const id = existing ? existing.id : emp.id;
    const safeHireDate = emp.hireDate && emp.hireDate.length >= 8 ? emp.hireDate : '2026-01-01';
    const safeLeaveStart =
      emp.leaveStartDate && emp.leaveStartDate.length >= 8 ? emp.leaveStartDate : safeHireDate;
    const payload = stripUndefined({
      code: emp.code?.trim() || id,
      fullName: emp.fullName?.trim() || 'Nhân viên',
      room: emp.room?.trim() || 'Phòng Xét nghiệm',
      position: emp.position?.trim() || 'Nhân viên',
      hireDate: safeHireDate,
      leaveStartDate: safeLeaveStart,
      endDate: emp.endDate || undefined,
      status: emp.status,
      entitledLeaveDays: Number(emp.entitledLeaveDays) || 0,
      carryOverLeaveDays: Number(emp.carryOverLeaveDays) || 0,
      notes: emp.notes,
      memberEmails,
      updatedAt: serverTimestamp(),
    });
    if (existing) {
      ops.push((b) => b.update(doc(firestore, COLLECTIONS.employees, id), payload));
    } else {
      ops.push((b) =>
        b.set(doc(firestore, COLLECTIONS.employees, id), {
          workspaceId: WORKSPACE_ID,
          ownerUid: user.uid,
          id,
          ...payload,
        })
      );
      const activeYear = db.settings.activeYear;
      const accId = `la-${activeYear}-${id}`;
      ops.push((b) =>
        b.set(doc(firestore, COLLECTIONS.leaveAccounts, accId), {
          workspaceId: WORKSPACE_ID,
          ownerUid: user.uid,
          memberEmails,
          id: accId,
          employeeId: id,
          year: activeYear,
          leaveStartDate: emp.leaveStartDate || emp.hireDate,
          standardDays: db.settings.leavePolicy.standardAnnualDays,
          entitledDays: Number(emp.entitledLeaveDays) || 0,
          carryOverFromPrevYear: Number(emp.carryOverLeaveDays) || 0,
          adjustmentIncrease: 0,
          adjustmentDecrease: 0,
          updatedAt: serverTimestamp(),
        })
      );
    }
    if (emp.room && !nextRooms.includes(emp.room)) {
      nextRooms.push(emp.room);
    }
  }

  if (nextRooms.length !== db.settings.rooms.length) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.config, 'main'), {
        settings: { ...db.settings, rooms: nextRooms },
        updatedAt: serverTimestamp(),
        updatedBy: actorName,
      })
    );
  }

  await commitOperationsInBatches(ops, COLLECTIONS.employees);
  await appendAuditLog(
    user,
    memberEmails,
    actorName,
    'Nhập hàng loạt nhân viên',
    'Danh sách nhân viên',
    `Đã cập nhật ${incoming.length} hồ sơ nhân viên`
  );
}

export async function saveTimesheetToFirestore(
  year: number,
  month: number,
  sheet: MonthlyTimesheet,
  db: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const periodKey = `${year}-${String(month).padStart(2, '0')}`;
  const path = `${COLLECTIONS.timesheets}/${periodKey}`;
  const exists = Boolean(db.timesheets[periodKey]);

  try {
    if (exists) {
      await updateDoc(doc(firestore, COLLECTIONS.timesheets, periodKey), {
        memberEmails,
        isConfirmed: Boolean(sheet.isConfirmed),
        updatedBy: actorName,
        rows: sheet.rows || {},
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(firestore, COLLECTIONS.timesheets, periodKey), {
        workspaceId: WORKSPACE_ID,
        ownerUid: user.uid,
        memberEmails,
        year,
        month,
        isConfirmed: Boolean(sheet.isConfirmed),
        updatedBy: actorName,
        rows: sheet.rows || {},
        updatedAt: serverTimestamp(),
      });
    }
    await appendAuditLog(
      user,
      memberEmails,
      actorName,
      'Lưu bảng chấm công',
      `Tháng ${String(month).padStart(2, '0')}/${year}`,
      `Đã lưu công cho ${Object.keys(sheet.rows || {}).length} nhân viên`
    );
  } catch (err) {
    handleFirestoreError(err, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function saveLeaveAccountsToFirestore(
  accounts: LeaveAccount[],
  db: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const acc of accounts) {
    const exists = db.leaveAccounts.some((a) => a.id === acc.id);
    const payload = stripUndefined({
      memberEmails,
      leaveStartDate: acc.leaveStartDate,
      standardDays: Number(acc.standardDays) || 12,
      entitledDays: Number(acc.entitledDays) || 12,
      carryOverFromPrevYear: Number(acc.carryOverFromPrevYear) || 0,
      adjustmentIncrease: Number(acc.adjustmentIncrease) || 0,
      adjustmentDecrease: Number(acc.adjustmentDecrease) || 0,
      adjustmentReason: acc.adjustmentReason,
      carryOverEligibleNextYear: acc.carryOverEligibleNextYear,
      updatedAt: serverTimestamp(),
    });
    if (exists) {
      ops.push((b) => b.update(doc(firestore, COLLECTIONS.leaveAccounts, acc.id), payload));
    } else {
      ops.push((b) =>
        b.set(doc(firestore, COLLECTIONS.leaveAccounts, acc.id), {
          workspaceId: WORKSPACE_ID,
          ownerUid: user.uid,
          id: acc.id,
          employeeId: acc.employeeId,
          year: Number(acc.year),
          ...payload,
        })
      );
    }
  }

  await commitOperationsInBatches(ops, COLLECTIONS.leaveAccounts);
  await appendAuditLog(
    user,
    memberEmails,
    actorName,
    'Cập nhật quỹ phép năm',
    `${accounts.length} tài khoản phép`,
    accounts[0]?.adjustmentReason || 'Điều chỉnh số ngày phép / chuyển tồn'
  );
}

export async function saveSettingsAndHolidaysToFirestore(
  settings: SystemSettings,
  holidays: HolidayItem[],
  user: User,
  actorName: string,
  actionTitle: string,
  detail: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const path = `${COLLECTIONS.config}/main`;
  try {
    await updateDoc(doc(firestore, COLLECTIONS.config, 'main'), {
      memberEmails,
      settings,
      holidays,
      updatedBy: actorName,
      updatedAt: serverTimestamp(),
    });
    await appendAuditLog(user, memberEmails, actorName, actionTitle, 'Cấu hình hệ thống', detail);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createLeaveRequestToFirestore(
  req: LeaveRequest,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const path = `${COLLECTIONS.leaveRequests}/${req.id}`;
  try {
    await setDoc(
      doc(firestore, COLLECTIONS.leaveRequests, req.id),
      stripUndefined({
        workspaceId: WORKSPACE_ID,
        ownerUid: user.uid,
        memberEmails,
        id: req.id,
        employeeId: req.employeeId,
        year: Number(req.year),
        startDate: req.startDate,
        endDate: req.endDate,
        symbolCode: req.symbolCode,
        daysCount: Number(req.daysCount) || 0,
        reason: req.reason || '',
        status: req.status,
        syncedToTimesheet: Boolean(req.syncedToTimesheet),
        createdAt: req.createdAt || new Date().toISOString(),
        reviewedBy: req.reviewedBy,
        reviewedAt: req.reviewedAt,
        updatedAt: serverTimestamp(),
      })
    );
    await appendAuditLog(
      user,
      memberEmails,
      actorName,
      'Tạo đơn nghỉ phép',
      `${req.startDate} (${req.symbolCode})`,
      `${req.daysCount} ngày · ${req.reason || 'Nghỉ phép'}`
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateLeaveRequestToFirestore(
  id: string,
  patch: Partial<LeaveRequest>,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const path = `${COLLECTIONS.leaveRequests}/${id}`;
  try {
    await updateDoc(
      doc(firestore, COLLECTIONS.leaveRequests, id),
      stripUndefined({
        ...patch,
        updatedAt: serverTimestamp(),
      })
    );
    await appendAuditLog(
      user,
      memberEmails,
      actorName,
      'Cập nhật đơn nghỉ phép',
      id,
      patch.status
        ? `Trạng thái: ${patch.status}`
        : patch.syncedToTimesheet
          ? 'Đồng bộ sang bảng chấm công'
          : 'Cập nhật đơn nghỉ phép'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveSymbolToFirestore(
  sym: AttendanceSymbol,
  isNew: boolean,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const path = `${COLLECTIONS.symbols}/${sym.id}`;
  const payload = stripUndefined({
    memberEmails,
    code: sym.code,
    name: sym.name,
    category: sym.category,
    isCombined: Boolean(sym.isCombined),
    isActive: Boolean(sym.isActive),
    colorHex: sym.colorHex || '#64748b',
    aliases: sym.aliases,
    components: sym.components,
    updatedAt: serverTimestamp(),
  });
  try {
    if (isNew) {
      await setDoc(doc(firestore, COLLECTIONS.symbols, sym.id), {
        workspaceId: WORKSPACE_ID,
        ownerUid: user.uid,
        id: sym.id,
        ...payload,
      });
    } else {
      await updateDoc(doc(firestore, COLLECTIONS.symbols, sym.id), payload);
    }
    await appendAuditLog(
      user,
      memberEmails,
      actorName,
      isNew ? 'Thêm ký hiệu chấm công' : 'Cập nhật ký hiệu',
      sym.code,
      sym.name
    );
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function saveUsersToFirestore(
  nextUsers: AppUser[],
  currentDb: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const u of nextUsers) {
    const exists = currentDb.users.some((x) => x.id === u.id);
    const payload = stripUndefined({
      memberEmails,
      username: u.username,
      fullName: u.fullName,
      role: u.role,
      roomScope: u.roomScope,
      isActive: Boolean(u.isActive),
      lastActiveAt: u.lastActiveAt,
      updatedAt: serverTimestamp(),
    });
    if (exists) {
      ops.push((b) => b.update(doc(firestore, COLLECTIONS.appUsers, u.id), payload));
    } else {
      ops.push((b) =>
        b.set(doc(firestore, COLLECTIONS.appUsers, u.id), {
          workspaceId: WORKSPACE_ID,
          ownerUid: user.uid,
          id: u.id,
          ...payload,
        })
      );
    }
  }

  await commitOperationsInBatches(ops, COLLECTIONS.appUsers);
  await appendAuditLog(
    user,
    memberEmails,
    actorName,
    'Cập nhật danh sách người dùng',
    'Quản lý người dùng',
    `Tổng ${nextUsers.length} tài khoản`
  );
}

export async function markNotificationsReadInFirestore(
  notifications: SystemNotification[]
): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  const ops = unread.map(
    (n) => (b: ReturnType<typeof writeBatch>) =>
      b.update(doc(firestore, COLLECTIONS.notifications, n.id), {
        read: true,
        updatedAt: serverTimestamp(),
      })
  );
  await commitOperationsInBatches(ops, COLLECTIONS.notifications);
}

export async function commitExcelImportToFirestore(
  payload: {
    employees?: Employee[];
    timesheets?: Record<string, MonthlyTimesheet>;
    leaveAccounts?: LeaveAccount[];
  },
  currentDb: AppDatabase,
  user: User,
  actorName: string
): Promise<void> {
  const memberEmails = buildMemberEmails(user.email);
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const nextRooms = [...currentDb.settings.rooms];

  if (payload.employees && payload.employees.length > 0) {
    for (const emp of payload.employees) {
      const existing = currentDb.employees.find(
        (e) =>
          e.id === emp.id ||
          e.fullName.trim().toLowerCase() === emp.fullName.trim().toLowerCase()
      );
      const id = existing ? existing.id : emp.id;
      const safeHireDate = emp.hireDate && emp.hireDate.length >= 8 ? emp.hireDate : '2026-01-01';
      const safeLeaveStart =
        emp.leaveStartDate && emp.leaveStartDate.length >= 8 ? emp.leaveStartDate : safeHireDate;
      const empData = stripUndefined({
        memberEmails,
        code: emp.code?.trim() || id,
        fullName: emp.fullName?.trim() || 'Nhân viên',
        room: emp.room?.trim() || 'Phòng Xét nghiệm',
        position: emp.position?.trim() || 'Nhân viên',
        hireDate: safeHireDate,
        leaveStartDate: safeLeaveStart,
        endDate: emp.endDate || undefined,
        status: emp.status,
        entitledLeaveDays: Number(emp.entitledLeaveDays) || 0,
        carryOverLeaveDays: Number(emp.carryOverLeaveDays) || 0,
        notes: emp.notes,
        updatedAt: serverTimestamp(),
      });
      if (existing) {
        ops.push((b) => b.update(doc(firestore, COLLECTIONS.employees, id), empData));
      } else {
        ops.push((b) =>
          b.set(doc(firestore, COLLECTIONS.employees, id), {
            workspaceId: WORKSPACE_ID,
            ownerUid: user.uid,
            id,
            ...empData,
          })
        );
      }
      if (emp.room && !nextRooms.includes(emp.room)) {
        nextRooms.push(emp.room);
      }
    }
  }

  if (nextRooms.length !== currentDb.settings.rooms.length) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.config, 'main'), {
        settings: { ...currentDb.settings, rooms: nextRooms },
        updatedBy: actorName,
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (payload.leaveAccounts && payload.leaveAccounts.length > 0) {
    for (const acc of payload.leaveAccounts) {
      const existingAcc = currentDb.leaveAccounts.find(
        (a) => a.employeeId === acc.employeeId && a.year === acc.year
      );
      const id = existingAcc ? existingAcc.id : acc.id;
      const accData = stripUndefined({
        memberEmails,
        leaveStartDate: acc.leaveStartDate,
        standardDays: Number(acc.standardDays) || 12,
        entitledDays: Number(acc.entitledDays) || 12,
        carryOverFromPrevYear: Number(acc.carryOverFromPrevYear) || 0,
        adjustmentIncrease: Number(acc.adjustmentIncrease) || 0,
        adjustmentDecrease: Number(acc.adjustmentDecrease) || 0,
        adjustmentReason: acc.adjustmentReason,
        carryOverEligibleNextYear: acc.carryOverEligibleNextYear,
        updatedAt: serverTimestamp(),
      });
      if (existingAcc) {
        ops.push((b) => b.update(doc(firestore, COLLECTIONS.leaveAccounts, id), accData));
      } else {
        ops.push((b) =>
          b.set(doc(firestore, COLLECTIONS.leaveAccounts, id), {
            workspaceId: WORKSPACE_ID,
            ownerUid: user.uid,
            id,
            employeeId: acc.employeeId,
            year: Number(acc.year),
            ...accData,
          })
        );
      }
    }
  }

  if (payload.timesheets) {
    for (const [periodKey, sheet] of Object.entries(payload.timesheets)) {
      const existing = currentDb.timesheets[periodKey];
      const mergedRows = existing ? { ...existing.rows, ...sheet.rows } : sheet.rows;
      if (existing) {
        ops.push((b) =>
          b.update(doc(firestore, COLLECTIONS.timesheets, periodKey), {
            memberEmails,
            isConfirmed: Boolean(sheet.isConfirmed),
            updatedBy: actorName,
            rows: mergedRows,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        ops.push((b) =>
          b.set(doc(firestore, COLLECTIONS.timesheets, periodKey), {
            workspaceId: WORKSPACE_ID,
            ownerUid: user.uid,
            memberEmails,
            year: Number(sheet.year),
            month: Number(sheet.month),
            isConfirmed: Boolean(sheet.isConfirmed),
            updatedBy: actorName,
            rows: mergedRows,
            updatedAt: serverTimestamp(),
          })
        );
      }
    }
  }

  await commitOperationsInBatches(ops, 'commitExcelImportToFirestore');
  const months = payload.timesheets ? Object.keys(payload.timesheets).join(', ') : '';
  await appendAuditLog(
    user,
    memberEmails,
    actorName,
    'Nhập dữ liệu Excel',
    months || 'Nhân sự / Phép',
    `NV: ${payload.employees?.length ?? 0}, Bảng công: ${
      payload.timesheets ? Object.keys(payload.timesheets).length : 0
    }`
  );
}

export async function replaceDatabaseInFirestore(
  nextDb: AppDatabase,
  user: User,
  actorName: string,
  reason: string
): Promise<void> {
  const email = user.email || '';
  const memberEmails = buildMemberEmails(email);

  // Clean up records in collections that are not present in nextDb (admin operation)
  const deleteTargets: Array<{ col: string; keepIds: Set<string> }> = [
    { col: COLLECTIONS.employees, keepIds: new Set(nextDb.employees.map((e) => e.id)) },
    { col: COLLECTIONS.symbols, keepIds: new Set(nextDb.symbols.map((s) => s.id)) },
    { col: COLLECTIONS.timesheets, keepIds: new Set(Object.keys(nextDb.timesheets || {})) },
    { col: COLLECTIONS.leaveAccounts, keepIds: new Set((nextDb.leaveAccounts || []).map((a) => a.id)) },
    { col: COLLECTIONS.leaveRequests, keepIds: new Set((nextDb.leaveRequests || []).map((r) => r.id)) },
    { col: COLLECTIONS.appUsers, keepIds: new Set((nextDb.users || []).map((u) => u.id)) },
    { col: COLLECTIONS.notifications, keepIds: new Set((nextDb.notifications || []).map((n) => n.id)) },
  ];

  for (const target of deleteTargets) {
    try {
      const snap = await getDocs(
        query(collection(firestore, target.col), where('memberEmails', 'array-contains', email))
      );
      for (const d of snap.docs) {
        if (!target.keepIds.has(d.id)) {
          await deleteDoc(doc(firestore, target.col, d.id));
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, target.col);
    }
  }

  await writeEntireDatabaseToFirestore(nextDb, user, memberEmails, actorName, reason);
}

export async function updateAllowedEmailsInFirestore(
  emails: string[],
  currentDb: AppDatabase,
  user: User,
  actorName: string
): Promise<string[]> {
  const normalized = normalizeAllowedEmails(emails);
  currentWorkspaceEmails = normalized;
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  ops.push((b) =>
    b.update(doc(firestore, COLLECTIONS.config, 'main'), {
      memberEmails: normalized,
      settings: {
        ...currentDb.settings,
        allowedEmails: normalized,
      },
      updatedBy: actorName,
      updatedAt: serverTimestamp(),
    })
  );

  for (const sym of currentDb.symbols) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.symbols, sym.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const emp of currentDb.employees) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.employees, emp.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const periodKey of Object.keys(currentDb.timesheets || {})) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.timesheets, periodKey), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const acc of currentDb.leaveAccounts || []) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.leaveAccounts, acc.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const req of currentDb.leaveRequests || []) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.leaveRequests, req.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const u of currentDb.users || []) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.appUsers, u.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const n of currentDb.notifications || []) {
    ops.push((b) =>
      b.update(doc(firestore, COLLECTIONS.notifications, n.id), {
        memberEmails: normalized,
        updatedAt: serverTimestamp(),
      })
    );
  }

  await commitOperationsInBatches(ops, 'updateAllowedEmailsInFirestore');
  await appendAuditLog(
    user,
    normalized,
    actorName,
    'Cập nhật quyền truy cập Google',
    `${normalized.length} email`,
    normalized.join(', ')
  );

  return normalized;
}
