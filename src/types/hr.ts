export type EmployeeStatus = 'Đang làm việc' | 'Tạm nghỉ' | 'Nghỉ việc';

export interface Employee {
  id: string;
  code: string;
  fullName: string;
  room: string;
  position: string;
  hireDate: string; // YYYY-MM-DD
  leaveStartDate: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  status: EmployeeStatus;
  entitledLeaveDays: number;
  carryOverLeaveDays: number;
  notes?: string;
}

export interface SymbolComponents {
  workDays: number;        // X (1) or X/2 (0.5)
  leaveDays: number;       // P (1) or 1/2P (0.5)
  compOffDays: number;     // NB (1) or 1/2NB (0.5)
  unpaidDays: number;      // KL (1)
  holidayDays: number;     // LT (1) or 1/2LT (0.5)
  businessTripDays: number;// CT (1) or 1/2CT (0.5)
  studyDays: number;       // H (1) or 1/2H (0.5)
  sickDays: number;        // Ô, CÔ, TS, KT, DS, VS, TN, CL (1 or 0.5)
  fieldTripDays: number;   // T (1) or 1/2T (0.5)
  practiceDays: number;    // TH (1) or 1/2TH (0.5)
  otherPaidDays: number;   // O, ĐH, C, NV (1 or 0.5)
}

export type SymbolCategory =
  | 'Đi làm'
  | 'Nghỉ phép'
  | 'Nghỉ bù'
  | 'Nghỉ chế độ / Ốm'
  | 'Công tác / Học / Tuyến'
  | 'Lễ tết'
  | 'Nghỉ khác / Không lương'
  | 'Kết hợp';

export interface AttendanceSymbol {
  id: string;
  code: string;
  name: string;
  category: SymbolCategory;
  isCombined: boolean;
  isActive: boolean;
  colorHex: string;
  aliases?: string[];
  components: SymbolComponents;
}

export type DailyCellMap = Record<string, string>; // key: "1".."31" -> symbol code (or invalid raw string before resolution)

export interface MonthlyTimesheet {
  year: number;
  month: number; // 1..12
  isConfirmed: boolean;
  updatedAt: string;
  updatedBy: string;
  rows: Record<string, DailyCellMap>; // employeeId -> { "1": "X", "2": "X/2 + 1/2P", ... }
}

export interface LeaveAccount {
  id: string;
  employeeId: string;
  year: number;
  leaveStartDate: string;
  standardDays: number;
  entitledDays: number;
  carryOverFromPrevYear: number;
  adjustmentIncrease: number;
  adjustmentDecrease: number;
  adjustmentReason?: string;
  carryOverEligibleNextYear?: number;
}

export type LeaveRequestStatus = 'Chờ duyệt' | 'Đã duyệt' | 'Từ chối' | 'Đã hủy';

export interface LeaveRequest {
  id: string;
  employeeId: string;
  year: number;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  symbolCode: string; // e.g., 'P', '1/2P', 'X/2 + 1/2P', 'O', 'NB'
  daysCount: number;
  reason: string;
  status: LeaveRequestStatus;
  syncedToTimesheet: boolean;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface HolidayItem {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  isRecurring?: boolean;
}

export type RoundingRule = 'none' | 'half_day' | 'nearest_int' | 'floor_half';

export interface LeavePolicyConfig {
  standardAnnualDays: number;
  seniorityBonusEveryYears: number;
  seniorityBonusDays: number;
  accrualPrinciple: 'pro_rata_monthly' | 'full_year_start';
  startCountRule: 'from_hire_date' | 'after_probation' | 'custom_date';
  roundingRule: RoundingRule;
  allowCarryOver: boolean;
  maxCarryOverDays: number;
  carryOverExpiryMonth: number; // e.g. 3 (March)
  carryOverExpiryDay: number;   // e.g. 31
  newHireRule: 'full_month_if_before_15th' | 'exact_months';
  resignationRule: 'prorate_to_end_date' | 'forfeit_unused';
  excludeWeekendsInLeaveCalc: boolean;
  excludeHolidaysInLeaveCalc: boolean;
  adminConfirmed: boolean;
  adminConfirmedAt?: string;
  adminConfirmedBy?: string;
}

export type UserRole = 'Quản trị viên' | 'Trưởng khoa' | 'Chấm công viên' | 'Nhân viên';

export interface AppUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  roomScope: string; // 'Tất cả' or specific room
  isActive: boolean;
  lastActiveAt?: string;
}

export interface SystemSettings {
  hospitalName: string;
  departmentName: string;
  activeYear: number;
  activeMonth: number;
  rooms: string[];
  leavePolicy: LeavePolicyConfig;
  allowedEmails?: string[];
}

export interface SystemNotification {
  id: string;
  type: 'info' | 'warning' | 'error';
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface InvalidSymbolOccurrence {
  rowIndex: number;
  colIndex: number;
  employeeId: string;
  employeeName: string;
  day: number;
  dateStr: string;
  rawValue: string;
}

export type NavSectionId =
  | 'dashboard'
  | 'employees'
  | 'timesheet'
  | 'monthly-leave'
  | 'annual-leave'
  | 'leave-requests'
  | 'summary'
  | 'symbols'
  | 'excel-import'
  | 'reports'
  | 'users'
  | 'settings';

export interface DataAuditLogItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  detail: string;
}

export interface StorageSnapshotInfo {
  id: string;
  fileName: string;
  createdAt: string;
  reason: string;
  sizeBytes: number;
  employeeCount: number;
  timesheetCount: number;
}

export interface StorageStatusResponse {
  schemaVersion: number;
  lastSavedAt: string;
  dbSizeBytes: number;
  employeeCount: number;
  timesheetCount: number;
  leaveRequestCount: number;
  snapshotCount: number;
  snapshots: StorageSnapshotInfo[];
  auditLogs: DataAuditLogItem[];
}

export interface AppDatabase {
  schemaVersion?: number;
  lastSavedAt?: string;
  settings: SystemSettings;
  symbols: AttendanceSymbol[];
  employees: Employee[];
  timesheets: Record<string, MonthlyTimesheet>; // key: "YYYY-MM"
  leaveAccounts: LeaveAccount[];
  leaveRequests: LeaveRequest[];
  holidays: HolidayItem[];
  users: AppUser[];
  notifications: SystemNotification[];
  auditLogs?: DataAuditLogItem[];
}
