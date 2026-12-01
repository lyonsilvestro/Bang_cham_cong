import { DEFAULT_ATTENDANCE_SYMBOLS } from './defaultSymbols';
import {
  AppDatabase,
  Employee,
  HolidayItem,
  LeaveAccount,
  LeaveRequest,
  MonthlyTimesheet,
  SystemSettings,
  AppUser,
} from '../types/hr';
import { getDaysInMonth, isWeekendDay, findHolidayForDay } from '../utils/attendanceEngine';

const DEFAULT_ROOMS = [
  'Phòng Xét nghiệm',
  'Phòng Chẩn đoán hình ảnh',
  'Phòng Thăm dò chức năng',
  'Phòng Giải phẫu bệnh',
];

const DEFAULT_HOLIDAYS: HolidayItem[] = [
  { id: 'hol-1', date: '2026-01-01', name: 'Tết Dương lịch', isRecurring: true },
  { id: 'hol-2', date: '2026-02-16', name: 'Nghỉ Tết Nguyên đán Bính Ngọ', isRecurring: false },
  { id: 'hol-3', date: '2026-02-17', name: 'Mùng 1 Tết Nguyên đán', isRecurring: false },
  { id: 'hol-4', date: '2026-02-18', name: 'Mùng 2 Tết Nguyên đán', isRecurring: false },
  { id: 'hol-5', date: '2026-02-19', name: 'Mùng 3 Tết Nguyên đán', isRecurring: false },
  { id: 'hol-6', date: '2026-02-20', name: 'Nghỉ Tết Nguyên đán', isRecurring: false },
  { id: 'hol-7', date: '2026-04-26', name: 'Giỗ Tổ Hùng Vương (10/3 ÂL)', isRecurring: false },
  { id: 'hol-8', date: '2026-04-27', name: 'Nghỉ bù Giỗ Tổ Hùng Vương', isRecurring: false },
  { id: 'hol-9', date: '2026-04-30', name: 'Ngày Giải phóng miền Nam', isRecurring: true },
  { id: 'hol-10', date: '2026-05-01', name: 'Ngày Quốc tế Lao động', isRecurring: true },
  { id: 'hol-11', date: '2026-09-02', name: 'Ngày Quốc khánh 2/9', isRecurring: true },
  { id: 'hol-12', date: '2026-09-03', name: 'Nghỉ lễ Quốc khánh', isRecurring: false },
];

const DEFAULT_SETTINGS: SystemSettings = {
  hospitalName: 'Bệnh viện Đa khoa Sông Thương Bắc Giang',
  departmentName: 'Khoa Cận Lâm Sàng',
  activeYear: 2026,
  activeMonth: 11,
  rooms: DEFAULT_ROOMS,
  leavePolicy: {
    standardAnnualDays: 12,
    seniorityBonusEveryYears: 5,
    seniorityBonusDays: 1,
    accrualPrinciple: 'pro_rata_monthly',
    startCountRule: 'from_hire_date',
    roundingRule: 'half_day',
    allowCarryOver: true,
    maxCarryOverDays: 5,
    carryOverExpiryMonth: 3,
    carryOverExpiryDay: 31,
    newHireRule: 'full_month_if_before_15th',
    resignationRule: 'prorate_to_end_date',
    excludeWeekendsInLeaveCalc: true,
    excludeHolidaysInLeaveCalc: true,
    adminConfirmed: false,
  },
};

const SEED_EMPLOYEES: Employee[] = [
  {
    id: 'emp-01',
    code: 'CLS001',
    fullName: 'BSCKI. Nguyễn Văn Hùng',
    room: 'Phòng Chẩn đoán hình ảnh',
    position: 'Trưởng khoa Cận lâm sàng',
    hireDate: '2015-03-10',
    leaveStartDate: '2015-03-10',
    status: 'Đang làm việc',
    entitledLeaveDays: 14,
    carryOverLeaveDays: 2,
    notes: 'Thâm niên trên 10 năm (+2 ngày phép)',
  },
  {
    id: 'emp-02',
    code: 'CLS002',
    fullName: 'CN. Trần Thị Thu Hà',
    room: 'Phòng Xét nghiệm',
    position: 'Kỹ thuật viên trưởng',
    hireDate: '2016-06-01',
    leaveStartDate: '2016-06-01',
    status: 'Đang làm việc',
    entitledLeaveDays: 14,
    carryOverLeaveDays: 1.5,
    notes: 'Phụ trách chấm công khoa',
  },
  {
    id: 'emp-03',
    code: 'CLS003',
    fullName: 'BS. Lê Minh Tuấn',
    room: 'Phòng Chẩn đoán hình ảnh',
    position: 'Bác sĩ CĐHA',
    hireDate: '2019-08-15',
    leaveStartDate: '2019-08-15',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 1,
    notes: '',
  },
  {
    id: 'emp-04',
    code: 'CLS004',
    fullName: 'KTV. Phạm Thị Lan Anh',
    room: 'Phòng Xét nghiệm',
    position: 'Kỹ thuật viên Xét nghiệm',
    hireDate: '2020-02-10',
    leaveStartDate: '2020-02-10',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 0,
    notes: '',
  },
  {
    id: 'emp-05',
    code: 'CLS005',
    fullName: 'KTV. Hoàng Văn Nam',
    room: 'Phòng Chẩn đoán hình ảnh',
    position: 'Kỹ thuật viên X-Quang / CT',
    hireDate: '2021-05-04',
    leaveStartDate: '2021-05-04',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 2.5,
    notes: 'Độc hại chuyên ngành X-Quang',
  },
  {
    id: 'emp-06',
    code: 'CLS006',
    fullName: 'ĐD. Ngô Thị Mai Hương',
    room: 'Phòng Thăm dò chức năng',
    position: 'Điều dưỡng Nội soi',
    hireDate: '2018-11-01',
    leaveStartDate: '2018-11-01',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 1,
    notes: '',
  },
  {
    id: 'emp-07',
    code: 'CLS007',
    fullName: 'BS. Vũ Đức Thắng',
    room: 'Phòng Thăm dò chức năng',
    position: 'Bác sĩ Nội soi tiêu hóa',
    hireDate: '2022-01-12',
    leaveStartDate: '2022-01-12',
    status: 'Đang làm việc',
    entitledLeaveDays: 12,
    carryOverLeaveDays: 0,
    notes: '',
  },
  {
    id: 'emp-08',
    code: 'CLS008',
    fullName: 'KTV. Đỗ Thị Bích Ngọc',
    room: 'Phòng Xét nghiệm',
    position: 'Kỹ thuật viên Sinh hóa',
    hireDate: '2023-04-03',
    leaveStartDate: '2023-04-03',
    status: 'Đang làm việc',
    entitledLeaveDays: 12,
    carryOverLeaveDays: 1,
    notes: '',
  },
  {
    id: 'emp-09',
    code: 'CLS009',
    fullName: 'KTV. Bùi Quang Huy',
    room: 'Phòng Xét nghiệm',
    position: 'Kỹ thuật viên Huyết học',
    hireDate: '2024-07-01',
    leaveStartDate: '2024-07-01',
    status: 'Đang làm việc',
    entitledLeaveDays: 12,
    carryOverLeaveDays: 0.5,
    notes: '',
  },
  {
    id: 'emp-10',
    code: 'CLS010',
    fullName: 'KTV. Nguyễn Thị Thanh Thảo',
    room: 'Phòng Giải phẫu bệnh',
    position: 'Kỹ thuật viên Giải phẫu bệnh',
    hireDate: '2019-09-20',
    leaveStartDate: '2019-09-20',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 3,
    notes: 'Phép tồn năm trước 3 ngày',
  },
  {
    id: 'emp-11',
    code: 'CLS011',
    fullName: 'BS. Dương Thị Minh Châu',
    room: 'Phòng Giải phẫu bệnh',
    position: 'Bác sĩ Giải phẫu bệnh',
    hireDate: '2021-10-05',
    leaveStartDate: '2021-10-05',
    status: 'Đang làm việc',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 0,
    notes: '',
  },
  {
    id: 'emp-12',
    code: 'CLS012',
    fullName: 'KTV. Lương Văn Kiên',
    room: 'Phòng Chẩn đoán hình ảnh',
    position: 'Kỹ thuật viên Siêu âm',
    hireDate: '2026-03-02',
    leaveStartDate: '2026-03-02',
    status: 'Đang làm việc',
    entitledLeaveDays: 10,
    carryOverLeaveDays: 0,
    notes: 'Nhân viên mới tuyển 03/2026',
  },
  {
    id: 'emp-13',
    code: 'CLS013',
    fullName: 'ĐD. Trịnh Thị Yến',
    room: 'Phòng Thăm dò chức năng',
    position: 'Điều dưỡng Điện tim - Đo CNHH',
    hireDate: '2020-12-01',
    leaveStartDate: '2020-12-01',
    status: 'Tạm nghỉ',
    entitledLeaveDays: 13,
    carryOverLeaveDays: 0,
    notes: 'Nghỉ chế độ thai sản từ T10/2026',
  },
  {
    id: 'emp-14',
    code: 'CLS014',
    fullName: 'KTV. Nguyễn Văn Dũng',
    room: 'Phòng Xét nghiệm',
    position: 'Kỹ thuật viên Vi sinh',
    hireDate: '2022-05-16',
    leaveStartDate: '2022-05-16',
    status: 'Nghỉ việc',
    endDate: '2026-08-31',
    entitledLeaveDays: 8,
    carryOverLeaveDays: 0,
    notes: 'Đã nghỉ việc từ 01/09/2026 - Bảo lưu dữ liệu lịch sử',
  },
];

function buildSeedTimesheets(): Record<string, MonthlyTimesheet> {
  const result: Record<string, MonthlyTimesheet> = {};

  // Generate realistic monthly timesheets for 2026 months 1..11
  for (let month = 1; month <= 11; month++) {
    const key = `2026-${String(month).padStart(2, '0')}`;
    const days = getDaysInMonth(2026, month);
    const rows: Record<string, Record<string, string>> = {};

    SEED_EMPLOYEES.forEach((emp, empIdx) => {
      // If resigned before this month, leave empty
      if (emp.status === 'Nghỉ việc' && emp.endDate) {
        const endMonth = Number(emp.endDate.split('-')[1]);
        if (month > endMonth) {
          rows[emp.id] = {};
          return;
        }
      }
      // If hired after this month, leave empty
      const hireParts = emp.hireDate.split('-');
      if (Number(hireParts[0]) === 2026 && month < Number(hireParts[1])) {
        rows[emp.id] = {};
        return;
      }

      const cellMap: Record<string, string> = {};
      for (let d = 1; d <= days; d++) {
        // Leave partial incomplete days in Nov 2026 for realistic "Chưa hoàn thiện" dashboard metric
        if (month === 11 && d > 25 && empIdx % 4 === 0) {
          continue;
        }

        const hol = findHolidayForDay(2026, month, d, DEFAULT_HOLIDAYS);
        if (hol) {
          cellMap[String(d)] = 'LT';
          continue;
        }

        if (emp.id === 'emp-13' && month >= 10) {
          if (!isWeekendDay(2026, month, d)) {
            cellMap[String(d)] = 'TS';
          }
          continue;
        }

        if (isWeekendDay(2026, month, d)) {
          // Occasional weekend duty for diagnostic imaging or lab
          if (d % 14 === (empIdx % 5) && empIdx < 6) {
            cellMap[String(d)] = 'X';
          }
          continue;
        }

        // Deterministic realistic leave / activity patterns per employee/month
        if ((empIdx + month) % 5 === 0 && d === 12) {
          cellMap[String(d)] = 'P';
        } else if ((empIdx + month) % 4 === 1 && d === 18) {
          cellMap[String(d)] = 'X/2 + 1/2P';
        } else if (empIdx === 4 && month === 11 && d === 10) {
          cellMap[String(d)] = '1/2P';
        } else if (empIdx === 2 && month === 11 && d === 5) {
          cellMap[String(d)] = 'CT';
        } else if (empIdx === 0 && month === 11 && d === 19) {
          cellMap[String(d)] = 'H';
        } else if (empIdx === 5 && month === 11 && d === 14) {
          cellMap[String(d)] = 'NB';
        } else if (empIdx === 6 && month === 11 && d === 20) {
          cellMap[String(d)] = 'X/2 + 1/2T';
        } else if (empIdx === 9 && month === 7 && (d === 15 || d === 16)) {
          cellMap[String(d)] = 'P';
        } else if (empIdx === 10 && month === 9 && d === 22) {
          cellMap[String(d)] = 'Ô';
        } else {
          cellMap[String(d)] = 'X';
        }
      }
      rows[emp.id] = cellMap;
    });

    result[key] = {
      year: 2026,
      month,
      isConfirmed: month < 11,
      updatedAt: '2026-11-28T09:30:00.000Z',
      updatedBy: 'CN. Trần Thị Thu Hà',
      rows,
    };
  }

  return result;
}

const SEED_LEAVE_ACCOUNTS: LeaveAccount[] = SEED_EMPLOYEES.map((emp) => ({
  id: `la-2026-${emp.id}`,
  employeeId: emp.id,
  year: 2026,
  leaveStartDate: emp.leaveStartDate,
  standardDays: 12,
  entitledDays: emp.entitledLeaveDays,
  carryOverFromPrevYear: emp.carryOverLeaveDays,
  adjustmentIncrease: emp.id === 'emp-05' ? 1 : 0,
  adjustmentDecrease: 0,
  adjustmentReason: emp.id === 'emp-05' ? 'Thưởng phép trực cấp cứu Tết' : '',
}));

const SEED_LEAVE_REQUESTS: LeaveRequest[] = [
  {
    id: 'lr-001',
    employeeId: 'emp-04',
    year: 2026,
    startDate: '2026-12-07',
    endDate: '2026-12-08',
    symbolCode: 'P',
    daysCount: 2,
    reason: 'Nghỉ phép việc gia đình',
    status: 'Chờ duyệt',
    syncedToTimesheet: false,
    createdAt: '2026-11-28T08:15:00.000Z',
  },
  {
    id: 'lr-002',
    employeeId: 'emp-08',
    year: 2026,
    startDate: '2026-12-10',
    endDate: '2026-12-10',
    symbolCode: 'X/2 + 1/2P',
    daysCount: 1,
    reason: 'Xin nghỉ phép buổi chiều khám sức khỏe cho bố',
    status: 'Đã duyệt',
    syncedToTimesheet: false,
    createdAt: '2026-11-25T14:20:00.000Z',
    reviewedBy: 'BSCKI. Nguyễn Văn Hùng',
    reviewedAt: '2026-11-26T09:00:00.000Z',
  },
  {
    id: 'lr-003',
    employeeId: 'emp-03',
    year: 2026,
    startDate: '2026-11-12',
    endDate: '2026-11-12',
    symbolCode: 'P',
    daysCount: 1,
    reason: 'Nghỉ phép năm',
    status: 'Đã duyệt',
    syncedToTimesheet: true,
    createdAt: '2026-11-05T10:00:00.000Z',
    reviewedBy: 'BSCKI. Nguyễn Văn Hùng',
    reviewedAt: '2026-11-06T08:30:00.000Z',
  },
];

const SEED_USERS: AppUser[] = [
  {
    id: 'usr-1',
    username: 'ha.tran',
    fullName: 'CN. Trần Thị Thu Hà',
    role: 'Chấm công viên',
    roomScope: 'Tất cả',
    isActive: true,
    lastActiveAt: '2026-11-30T08:00:00.000Z',
  },
  {
    id: 'usr-2',
    username: 'hung.nguyen',
    fullName: 'BSCKI. Nguyễn Văn Hùng',
    role: 'Trưởng khoa',
    roomScope: 'Tất cả',
    isActive: true,
    lastActiveAt: '2026-11-30T07:45:00.000Z',
  },
  {
    id: 'usr-3',
    username: 'admin.tccb',
    fullName: 'Quản trị Phòng TCCB',
    role: 'Quản trị viên',
    roomScope: 'Tất cả',
    isActive: true,
    lastActiveAt: '2026-11-29T16:10:00.000Z',
  },
  {
    id: 'usr-4',
    username: 'anh.pham',
    fullName: 'KTV. Phạm Thị Lan Anh',
    role: 'Nhân viên',
    roomScope: 'Phòng Xét nghiệm',
    isActive: true,
    lastActiveAt: '2026-11-28T11:20:00.000Z',
  },
];

export function createInitialDatabase(): AppDatabase {
  return {
    settings: DEFAULT_SETTINGS,
    symbols: DEFAULT_ATTENDANCE_SYMBOLS,
    employees: SEED_EMPLOYEES,
    timesheets: buildSeedTimesheets(),
    leaveAccounts: SEED_LEAVE_ACCOUNTS,
    leaveRequests: SEED_LEAVE_REQUESTS,
    holidays: DEFAULT_HOLIDAYS,
    users: SEED_USERS,
    notifications: [
      {
        id: 'notif-1',
        type: 'warning',
        title: 'Chính sách tính phép năm cần xác nhận',
        message:
          'Vui lòng kiểm tra và xác nhận quy tắc tính phép năm tại mục Quản lý phép năm hoặc Cài đặt trước khi chốt công cuối năm.',
        createdAt: '2026-11-30T07:00:00.000Z',
        read: false,
      },
      {
        id: 'notif-2',
        type: 'info',
        title: 'Đơn nghỉ phép chờ duyệt',
        message: 'Có 1 đơn đăng ký nghỉ phép tháng 12/2026 đang chờ Trưởng khoa phê duyệt.',
        createdAt: '2026-11-28T08:15:00.000Z',
        read: false,
      },
    ],
  };
}
