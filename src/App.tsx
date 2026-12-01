import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  FileUp,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Settings,
  Table2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  AppDatabase,
  AppUser,
  AttendanceSymbol,
  Employee,
  HolidayItem,
  LeaveAccount,
  LeavePolicyConfig,
  LeaveRequest,
  MonthlyTimesheet,
  NavSectionId,
  SystemSettings,
} from './types/hr';
import { createInitialDatabase } from './data/seedData';
import { auth, signInWithGooglePopup, signOutFirebase } from './lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  bulkImportEmployeesToFirestore,
  commitExcelImportToFirestore,
  createLeaveRequestToFirestore,
  ensureUserAndWorkspaceBootstrap,
  markNotificationsReadInFirestore,
  replaceDatabaseInFirestore,
  saveEmployeeToFirestore,
  saveLeaveAccountsToFirestore,
  saveSettingsAndHolidaysToFirestore,
  saveSymbolToFirestore,
  saveTimesheetToFirestore,
  saveUsersToFirestore,
  subscribeToWorkspaceDatabase,
  UnauthorizedWorkspaceEmailError,
  updateAllowedEmailsInFirestore,
  updateLeaveRequestToFirestore,
} from './services/firestoreSyncService';
import { DashboardView } from './components/views/DashboardView';
import { EmployeesView } from './components/views/EmployeesView';
import { TimesheetView } from './components/views/TimesheetView';
import { MonthlyLeaveView } from './components/views/MonthlyLeaveView';
import { AnnualLeaveView } from './components/views/AnnualLeaveView';
import { LeaveRequestsView } from './components/views/LeaveRequestsView';
import { SummaryView } from './components/views/SummaryView';
import { SymbolsView } from './components/views/SymbolsView';
import { ExcelImportView } from './components/views/ExcelImportView';
import { ReportsView } from './components/views/ReportsView';
import { UsersView } from './components/views/UsersView';
import { SettingsView } from './components/views/SettingsView';

const NAV_ITEMS: Array<{
  id: NavSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'employees', label: 'Quản lý nhân viên', icon: Users },
  { id: 'timesheet', label: 'Chấm công', icon: Table2 },
  { id: 'monthly-leave', label: 'Chấm phép theo tháng', icon: CalendarCheck2 },
  { id: 'annual-leave', label: 'Quản lý phép năm', icon: CalendarRange },
  { id: 'leave-requests', label: 'Đăng ký nghỉ phép năm', icon: CalendarDays },
  { id: 'summary', label: 'Tổng hợp công và phép', icon: ClipboardList },
  { id: 'symbols', label: 'Danh mục ký hiệu', icon: BookOpen },
  { id: 'excel-import', label: 'Nhập dữ liệu Excel', icon: FileUp },
  { id: 'reports', label: 'Báo cáo và xuất Excel', icon: BarChart3 },
  { id: 'users', label: 'Quản lý người dùng', icon: UserCog },
  { id: 'settings', label: 'Cài đặt hệ thống', icon: Settings },
];

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [db, setDb] = useState<AppDatabase | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncMessage, setSyncMessage] = useState(
    'Đang tải Hệ thống Chấm công & Nghỉ phép Khoa Cận Lâm Sàng...'
  );
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavSectionId>('dashboard');
  const [workingYear, setWorkingYear] = useState<number>(2026);
  const [workingMonth, setWorkingMonth] = useState<number>(11);
  const [activeUserId, setActiveUserId] = useState<string>('usr-1');

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const periodInitializedRef = useRef(false);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setDb(null);
        setLoading(false);
        setUnauthorizedEmail(null);
        periodInitializedRef.current = false;
      }
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    let unsubDb: (() => void) | null = null;

    setLoading(true);
    setFatalError(null);
    setUnauthorizedEmail(null);
    setSyncMessage('Đang tải Hệ thống Chấm công & Nghỉ phép Khoa Cận Lâm Sàng...');

    (async () => {
      try {
        await ensureUserAndWorkspaceBootstrap(authUser, (msg) => {
          if (active) setSyncMessage(msg);
        });
        if (!active) return;
        unsubDb = subscribeToWorkspaceDatabase(
          authUser,
          (nextDb) => {
            if (!active) return;
            const userEmail = (authUser.email || '').toLowerCase();
            const allowed = nextDb.settings.allowedEmails || [BOOTSTRAPPED_ADMIN_EMAIL];
            if (userEmail !== BOOTSTRAPPED_ADMIN_EMAIL && !allowed.includes(userEmail)) {
              setUnauthorizedEmail(authUser.email || 'Google Account');
              setLoading(false);
              return;
            }
            setDb(nextDb);
            if (!periodInitializedRef.current) {
              periodInitializedRef.current = true;
              setWorkingYear(nextDb.settings.activeYear);
              setWorkingMonth(nextDb.settings.activeMonth);
              if (
                nextDb.users.length > 0 &&
                !nextDb.users.some((u) => u.id === activeUserId)
              ) {
                setActiveUserId(nextDb.users[0].id);
              }
            }
          },
          () => {
            if (active) setLoading(false);
          },
          (err) => {
            if (active) setFatalError(err);
          }
        );
      } catch (err) {
        if (active) {
          if (err instanceof UnauthorizedWorkspaceEmailError) {
            setUnauthorizedEmail(err.email);
            setLoading(false);
          } else {
            setFatalError(err instanceof Error ? err : new Error(String(err)));
          }
        }
      }
    })();

    return () => {
      active = false;
      if (unsubDb) unsubDb();
    };
  }, [authUser]);

  if (fatalError) {
    throw fatalError;
  }

  const activeUser = useMemo(() => {
    if (!db || db.users.length === 0) return null;
    return db.users.find((u) => u.id === activeUserId) || db.users[0];
  }, [db, activeUserId]);

  const unreadNotifsCount = useMemo(() => {
    if (!db) return 0;
    const baseUnread = db.notifications.filter((n) => !n.read).length;
    const pendingLeaves = db.leaveRequests.filter((r) => r.status === 'Chờ duyệt').length;
    return baseUnread + (pendingLeaves > 0 ? 1 : 0);
  }, [db]);

  const actorName = activeUser?.fullName || authUser?.displayName || authUser?.email || 'Quản trị viên';

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đăng nhập không thành công';
      if (msg.includes('unauthorized-domain')) {
        setAuthError(
          `Tên miền "${window.location.hostname}" chưa được cấp phép trong Firebase Authentication (Authorized domains). Hãy thêm tên miền này trong Firebase Console.`
        );
      } else if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Không thể đăng nhập bằng Google. Vui lòng thử lại.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutFirebase();
    setDb(null);
    periodInitializedRef.current = false;
  };

  // Firestore mutation handlers
  const handleSaveEmployee = async (emp: Employee, isNew: boolean) => {
    if (!db || !authUser) return;
    await saveEmployeeToFirestore(emp, isNew, db, authUser, actorName);
  };

  const handleBulkImportEmployees = async (emps: Employee[]) => {
    if (!db || !authUser) return;
    await bulkImportEmployeesToFirestore(emps, db, authUser, actorName);
  };

  const handleSaveTimesheet = async (year: number, month: number, sheet: MonthlyTimesheet) => {
    if (!db || !authUser) return;
    await saveTimesheetToFirestore(year, month, sheet, db, authUser, actorName);
  };

  const handleSaveLeaveAccounts = async (accounts: LeaveAccount[]) => {
    if (!db || !authUser) return;
    await saveLeaveAccountsToFirestore(accounts, db, authUser, actorName);
  };

  const handleSavePolicy = async (policy: LeavePolicyConfig) => {
    if (!db) return;
    const nextSettings: SystemSettings = { ...db.settings, leavePolicy: policy };
    await handleSaveSettings(nextSettings);
  };

  const handleSaveSettings = async (settings: SystemSettings) => {
    if (!db || !authUser) return;
    await saveSettingsAndHolidaysToFirestore(
      settings,
      db.holidays,
      authUser,
      actorName,
      'Cập nhật cấu hình hệ thống',
      `Năm ${settings.activeYear}, Tháng ${settings.activeMonth}`
    );
  };

  const handleCreateLeaveRequest = async (req: LeaveRequest) => {
    if (!authUser) return;
    await createLeaveRequestToFirestore(req, authUser, actorName);
  };

  const handleUpdateLeaveRequest = async (id: string, patch: Partial<LeaveRequest>) => {
    if (!authUser) return;
    await updateLeaveRequestToFirestore(id, patch, authUser, actorName);
  };

  const handleSyncRequestToTimesheet = async (
    req: LeaveRequest,
    updatedSheets: Record<string, MonthlyTimesheet>
  ) => {
    for (const sheet of Object.values(updatedSheets)) {
      await handleSaveTimesheet(sheet.year, sheet.month, sheet);
    }
    await handleUpdateLeaveRequest(req.id, { syncedToTimesheet: true });
  };

  const handleAddSymbol = async (sym: AttendanceSymbol) => {
    if (!authUser) return;
    await saveSymbolToFirestore(sym, true, authUser, actorName);
  };

  const handleUpdateSymbol = async (sym: AttendanceSymbol) => {
    if (!authUser) return;
    await saveSymbolToFirestore(sym, false, authUser, actorName);
  };

  const handleCommitExcelImport = async (payload: {
    employees?: Employee[];
    timesheets?: Record<string, MonthlyTimesheet>;
    leaveAccounts?: LeaveAccount[];
  }) => {
    if (!db || !authUser) return;
    await commitExcelImportToFirestore(payload, db, authUser, actorName);
  };

  const handleSaveUsers = async (users: AppUser[]) => {
    if (!db || !authUser) return;
    await saveUsersToFirestore(users, db, authUser, actorName);
  };

  const handleSaveAllowedEmails = async (emails: string[]) => {
    if (!db || !authUser) return;
    await updateAllowedEmailsInFirestore(emails, db, authUser, actorName);
  };

  const handleSaveHolidays = async (holidays: HolidayItem[]) => {
    if (!db || !authUser) return;
    await saveSettingsAndHolidaysToFirestore(
      db.settings,
      holidays,
      authUser,
      actorName,
      'Cập nhật ngày lễ',
      `Tổng ${holidays.length} ngày lễ trong lịch`
    );
  };

  const handleRestoreDb = async (nextDb: AppDatabase) => {
    if (!authUser) return;
    await replaceDatabaseInFirestore(
      nextDb,
      authUser,
      actorName,
      'Khôi phục dữ liệu từ file sao lưu JSON'
    );
  };

  const handleResetSample = async () => {
    if (!authUser) return;
    const sample = createInitialDatabase();
    await replaceDatabaseInFirestore(sample, authUser, actorName, 'Khôi phục dữ liệu mẫu mặc định');
  };

  const handleMarkNotificationsRead = async () => {
    if (!db) return;
    await markNotificationsReadInFirestore(db.notifications);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="rounded-xl border border-slate-200 bg-white px-8 py-6 text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-sky-900 border-t-transparent" />
          <div className="text-sm font-semibold text-slate-800">Đang kiểm tra phiên đăng nhập...</div>
        </div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#0B2D52] text-white">
            <Activity className="h-6 w-6 text-teal-400" />
          </div>
          <div className="text-center">
            <div className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Bệnh viện Đa khoa Sông Thương Bắc Giang
            </div>
            <h1 className="mt-1.5 text-lg font-bold text-slate-900">
              Hệ thống Chấm công &amp; Nghỉ phép năm
            </h1>
            <p className="mt-1 text-xs font-medium text-slate-500">Khoa Cận Lâm Sàng</p>
          </div>

          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
            Vui lòng đăng nhập bằng tài khoản Google để truy cập dữ liệu chấm công, hồ sơ nhân sự
            và quản lý phép năm của khoa.
          </div>

          {authError && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={authBusy}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B2D52] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0F3D73] disabled:opacity-60"
          >
            <LogIn className="h-4 w-4 text-teal-300" />
            {authBusy ? 'Đang mở cửa sổ đăng nhập...' : 'Đăng nhập bằng Google'}
          </button>
        </div>
      </div>
    );
  }

  if (unauthorizedEmail) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Activity className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Tài khoản chưa được cấp quyền</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Tài khoản Google <span className="font-mono font-semibold">{unauthorizedEmail}</span>{' '}
            chưa nằm trong danh sách được phép truy cập Hệ thống Chấm công Khoa Cận Lâm Sàng.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Vui lòng liên hệ Quản trị viên ({BOOTSTRAPPED_ADMIN_EMAIL}) để thêm email của bạn vào
            mục <strong>Quản lý người dùng</strong>.
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#0B2D52] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0F3D73]"
          >
            <LogOut className="h-4 w-4" />
            Đăng nhập bằng tài khoản khác
          </button>
        </div>
      </div>
    );
  }

  if (loading || !db) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="rounded-xl border border-slate-200 bg-white px-8 py-6 text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-sky-900 border-t-transparent" />
          <div className="text-sm font-semibold text-slate-800">{syncMessage}</div>
        </div>
      </div>
    );
  }

  const currentNavMeta = NAV_ITEMS.find((n) => n.id === activeNav) || NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-[264px] shrink-0 flex-col border-r border-slate-200 bg-[#0B2D52] text-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-500 text-white">
              <Activity className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">
                {db.settings.departmentName}
              </div>
              <div className="truncate text-[11px] text-sky-200/80">
                Quản lý Chấm công &amp; Phép
              </div>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            className="rounded p-1 text-sky-200 hover:bg-white/10 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveNav(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-teal-600 text-white font-semibold'
                    : 'text-sky-100/85 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {idx + 1}. {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 px-4 py-3 text-[11px] text-sky-200/80">
          <div className="font-semibold text-white">{db.settings.hospitalName}</div>
          <div className="mt-0.5">
            Kỳ hiện tại: Tháng {String(workingMonth).padStart(2, '0')}/{workingYear}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-xs font-medium text-slate-500">
                {db.settings.hospitalName} · {db.settings.departmentName}
              </div>
              <h1 className="text-base font-bold text-slate-900">{currentNavMeta.label}</h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {/* Active Year & Month Selector */}
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span>Năm:</span>
              <select
                value={workingYear}
                onChange={(e) => setWorkingYear(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-900"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <span>Tháng:</span>
              <select
                value={workingMonth}
                onChange={(e) => setWorkingMonth(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-900"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, '0')}
                  </option>
                ))}
              </select>
            </div>

            {/* Active User & Sign Out */}
            <div className="flex items-center gap-3 border-l border-slate-200 pl-3 text-xs">
              <div className="hidden text-right sm:block">
                <div className="font-semibold text-slate-900">
                  {activeUser?.fullName || authUser.displayName}
                </div>
                <div className="text-slate-500">
                  {activeUser?.role} · {authUser.email}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                title="Đăng xuất"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-rose-700"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>

            {/* System Notifications Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  if (!notifOpen) void handleMarkNotificationsRead();
                }}
                className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                title="Thông báo hệ thống"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifsCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white tabular-nums">
                    {unreadNotifsCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-xl z-50">
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-bold text-slate-900">Thông báo hệ thống</span>
                    <button
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2.5 overflow-y-auto text-xs">
                    {db.leaveRequests.filter((r) => r.status === 'Chờ duyệt').length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav('leave-requests');
                          setNotifOpen(false);
                        }}
                        className="w-full rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-left hover:bg-sky-100"
                      >
                        <div className="font-semibold text-sky-900">
                          Đơn nghỉ phép chờ duyệt (
                          {db.leaveRequests.filter((r) => r.status === 'Chờ duyệt').length})
                        </div>
                        <div className="mt-0.5 text-sky-800">
                          Nhấn để xem và phê duyệt đơn nghỉ phép.
                        </div>
                      </button>
                    )}
                    {db.notifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-2.5"
                      >
                        <div className="font-semibold text-slate-800">{n.title}</div>
                        <div className="mt-0.5 text-slate-600">{n.message}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="flex-1 p-6">
          {activeNav === 'dashboard' && (
            <DashboardView
              db={db}
              year={workingYear}
              month={workingMonth}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'employees' && (
            <EmployeesView
              employees={db.employees}
              settings={db.settings}
              onSaveEmployee={handleSaveEmployee}
              onBulkImportEmployees={handleBulkImportEmployees}
            />
          )}

          {activeNav === 'timesheet' && (
            <TimesheetView
              db={db}
              year={workingYear}
              month={workingMonth}
              currentUserFullName={actorName}
              onChangeYearMonth={(y, m) => {
                setWorkingYear(y);
                setWorkingMonth(m);
              }}
              onSaveTimesheet={handleSaveTimesheet}
              onNavigate={setActiveNav}
            />
          )}

          {activeNav === 'monthly-leave' && (
            <MonthlyLeaveView
              db={db}
              year={workingYear}
              month={workingMonth}
              currentUserFullName={actorName}
              onChangeYearMonth={(y, m) => {
                setWorkingYear(y);
                setWorkingMonth(m);
              }}
              onSaveTimesheet={handleSaveTimesheet}
            />
          )}

          {activeNav === 'annual-leave' && (
            <AnnualLeaveView
              db={db}
              year={workingYear}
              currentUserFullName={actorName}
              onChangeYear={setWorkingYear}
              onSaveLeaveAccounts={handleSaveLeaveAccounts}
              onSavePolicy={handleSavePolicy}
            />
          )}

          {activeNav === 'leave-requests' && (
            <LeaveRequestsView
              db={db}
              year={workingYear}
              currentUserFullName={actorName}
              onCreateRequest={handleCreateLeaveRequest}
              onUpdateRequest={handleUpdateLeaveRequest}
              onSyncRequestToTimesheet={handleSyncRequestToTimesheet}
            />
          )}

          {activeNav === 'summary' && (
            <SummaryView
              db={db}
              year={workingYear}
              month={workingMonth}
              currentUserFullName={actorName}
              onChangeYearMonth={(y, m) => {
                setWorkingYear(y);
                setWorkingMonth(m);
              }}
            />
          )}

          {activeNav === 'symbols' && (
            <SymbolsView
              symbols={db.symbols}
              onAddSymbol={handleAddSymbol}
              onUpdateSymbol={handleUpdateSymbol}
            />
          )}

          {activeNav === 'excel-import' && (
            <ExcelImportView
              db={db}
              currentUserFullName={actorName}
              onCommitImport={handleCommitExcelImport}
            />
          )}

          {activeNav === 'reports' && (
            <ReportsView
              db={db}
              year={workingYear}
              month={workingMonth}
              currentUserFullName={actorName}
            />
          )}

          {activeNav === 'users' && (
            <UsersView
              users={db.users}
              activeUserId={activeUser?.id || 'usr-1'}
              rooms={db.settings.rooms}
              allowedEmails={db.settings.allowedEmails || [BOOTSTRAPPED_ADMIN_EMAIL]}
              currentAuthEmail={authUser.email || ''}
              isWorkspaceAdmin={
                (authUser.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
              }
              onSwitchUser={setActiveUserId}
              onSaveUsers={handleSaveUsers}
              onSaveAllowedEmails={handleSaveAllowedEmails}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              db={db}
              onSaveSettings={handleSaveSettings}
              onSaveHolidays={handleSaveHolidays}
              onRestoreDatabase={handleRestoreDb}
              onResetSample={handleResetSample}
            />
          )}
        </main>
      </div>
    </div>
  );
}
