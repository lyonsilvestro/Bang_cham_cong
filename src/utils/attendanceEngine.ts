import {
  AttendanceSymbol,
  DailyCellMap,
  Employee,
  HolidayItem,
  LeaveAccount,
  LeavePolicyConfig,
  LeaveRequest,
  MonthlyTimesheet,
  RoundingRule,
} from '../types/hr';

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getWeekdayIndex(year: number, month: number, day: number): number {
  // 0 = Sunday, 6 = Saturday
  return new Date(year, month - 1, day).getDay();
}

export function getWeekdayShortVi(year: number, month: number, day: number): string {
  const dow = getWeekdayIndex(year, month, day);
  if (dow === 0) return 'CN';
  return `T${dow + 1}`;
}

export function isWeekendDay(year: number, month: number, day: number): boolean {
  const dow = getWeekdayIndex(year, month, day);
  return dow === 0 || dow === 6;
}

export function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatViDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function findHolidayForDay(
  year: number,
  month: number,
  day: number,
  holidays: HolidayItem[]
): HolidayItem | undefined {
  const iso = formatIsoDate(year, month, day);
  const mmdd = iso.slice(5);
  return holidays.find((h) => h.date === iso || (h.isRecurring && h.date.slice(5) === mmdd));
}

function compactToken(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .split(/[\n+]+/)
    .map((part) => part.trim().replace(/\s+/g, '').toUpperCase())
    .filter(Boolean)
    .sort()
    .join('+');
}

function directNormalize(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' + ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Matches user/Excel cell text against the active/known symbol catalog.
 * Handles multi-line Excel combined cells (e.g. "X/2\n1/2P"), no-space variants ("X/2+1/2P"),
 * and reversed order ("1/2P + X/2").
 */
export function resolveAttendanceSymbol(
  rawValue: string,
  symbols: AttendanceSymbol[],
  options: { allowInactiveForHistory?: boolean } = {}
): { isValid: boolean; symbol?: AttendanceSymbol; canonicalCode: string } {
  const trimmed = (rawValue ?? '').trim();
  if (!trimmed) {
    return { isValid: true, canonicalCode: '' };
  }

  const candidatePool = options.allowInactiveForHistory
    ? symbols
    : symbols.filter((s) => s.isActive);

  const normalizedDirect = directNormalize(trimmed);
  const normalizedCompact = compactToken(trimmed);

  // 1. Exact code match (case-insensitive, normalized whitespace/newlines)
  for (const sym of candidatePool) {
    if (directNormalize(sym.code) === normalizedDirect) {
      return { isValid: true, symbol: sym, canonicalCode: sym.code };
    }
  }

  // 2. Alias match
  for (const sym of candidatePool) {
    if (sym.aliases) {
      for (const alias of sym.aliases) {
        if (directNormalize(alias) === normalizedDirect) {
          return { isValid: true, symbol: sym, canonicalCode: sym.code };
        }
      }
    }
  }

  // 3. Order-insensitive / no-space multi-part match (e.g. "X/2\n1/2P" -> "X/2 + 1/2P")
  for (const sym of candidatePool) {
    if (compactToken(sym.code) === normalizedCompact) {
      return { isValid: true, symbol: sym, canonicalCode: sym.code };
    }
  }

  // 4. Fallback check against inactive symbols if allowed (for historical read-only rendering)
  if (options.allowInactiveForHistory) {
    for (const sym of symbols) {
      if (compactToken(sym.code) === normalizedCompact) {
        return { isValid: true, symbol: sym, canonicalCode: sym.code };
      }
    }
  }

  return { isValid: false, canonicalCode: trimmed };
}

export interface MonthlyEmployeeSummary {
  workFullDays: number;     // count of X
  workHalfDays: number;     // count of X/2 components
  totalWorkDays: number;    // decimal e.g. 21.5
  leaveFullDays: number;    // count of P
  leaveHalfDays: number;    // count of 1/2P components
  totalLeaveDays: number;   // decimal e.g. 1.5
  totalCompOffDays: number; // NB
  totalUnpaidDays: number;  // KL
  totalHolidayDays: number; // LT
  totalBusinessTripDays: number; // CT
  totalStudyDays: number;   // H
  totalSickDays: number;    // Ô, CÔ, TS, KT, DS, VS, TN, CL
  totalFieldTripDays: number; // T
  totalPracticeDays: number; // TH
  totalOtherPaidDays: number; // O, ĐH, C, NV
  totalPaidEquivalent: number; // Công hưởng lương (Work + Leave + CompOff + Holiday + CT + H + T + TH + OtherPaid)
  filledDaysCount: number;
  errorDays: number[];
}

export function summarizeEmployeeMonth(
  cells: DailyCellMap | undefined,
  daysInMonth: number,
  symbols: AttendanceSymbol[]
): MonthlyEmployeeSummary {
  const summary: MonthlyEmployeeSummary = {
    workFullDays: 0,
    workHalfDays: 0,
    totalWorkDays: 0,
    leaveFullDays: 0,
    leaveHalfDays: 0,
    totalLeaveDays: 0,
    totalCompOffDays: 0,
    totalUnpaidDays: 0,
    totalHolidayDays: 0,
    totalBusinessTripDays: 0,
    totalStudyDays: 0,
    totalSickDays: 0,
    totalFieldTripDays: 0,
    totalPracticeDays: 0,
    totalOtherPaidDays: 0,
    totalPaidEquivalent: 0,
    filledDaysCount: 0,
    errorDays: [],
  };

  if (!cells) return summary;

  for (let day = 1; day <= daysInMonth; day++) {
    const raw = cells[String(day)];
    if (!raw || !raw.trim()) continue;
    summary.filledDaysCount++;

    const resolved = resolveAttendanceSymbol(raw, symbols, { allowInactiveForHistory: true });
    if (!resolved.isValid || !resolved.symbol) {
      summary.errorDays.push(day);
      continue;
    }

    const c = resolved.symbol.components;
    if (c.workDays === 1) summary.workFullDays += 1;
    else if (c.workDays === 0.5) summary.workHalfDays += 1;
    summary.totalWorkDays += c.workDays;

    if (c.leaveDays === 1) summary.leaveFullDays += 1;
    else if (c.leaveDays === 0.5) summary.leaveHalfDays += 1;
    summary.totalLeaveDays += c.leaveDays;

    summary.totalCompOffDays += c.compOffDays;
    summary.totalUnpaidDays += c.unpaidDays;
    summary.totalHolidayDays += c.holidayDays;
    summary.totalBusinessTripDays += c.businessTripDays;
    summary.totalStudyDays += c.studyDays;
    summary.totalSickDays += c.sickDays;
    summary.totalFieldTripDays += c.fieldTripDays;
    summary.totalPracticeDays += c.practiceDays;
    summary.totalOtherPaidDays += c.otherPaidDays;
  }

  summary.totalPaidEquivalent = round2(
    summary.totalWorkDays +
      summary.totalLeaveDays +
      summary.totalCompOffDays +
      summary.totalHolidayDays +
      summary.totalBusinessTripDays +
      summary.totalStudyDays +
      summary.totalFieldTripDays +
      summary.totalPracticeDays +
      summary.totalOtherPaidDays
  );

  // Clean floating point noise
  summary.totalWorkDays = round2(summary.totalWorkDays);
  summary.totalLeaveDays = round2(summary.totalLeaveDays);
  summary.totalCompOffDays = round2(summary.totalCompOffDays);
  summary.totalUnpaidDays = round2(summary.totalUnpaidDays);
  summary.totalHolidayDays = round2(summary.totalHolidayDays);
  summary.totalBusinessTripDays = round2(summary.totalBusinessTripDays);
  summary.totalStudyDays = round2(summary.totalStudyDays);
  summary.totalSickDays = round2(summary.totalSickDays);
  summary.totalFieldTripDays = round2(summary.totalFieldTripDays);
  summary.totalPracticeDays = round2(summary.totalPracticeDays);
  summary.totalOtherPaidDays = round2(summary.totalOtherPaidDays);

  return summary;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function applyLeaveRounding(val: number, rule: RoundingRule): number {
  if (rule === 'half_day') {
    return Math.round(val * 2) / 2;
  }
  if (rule === 'floor_half') {
    return Math.floor(val * 2) / 2;
  }
  if (rule === 'nearest_int') {
    return Math.round(val);
  }
  return round2(val);
}

/**
 * Computes suggested entitled annual leave days for an employee under configurable hospital policy.
 */
export function calculateSuggestedEntitlement(
  employee: Employee,
  year: number,
  policy: LeavePolicyConfig
): number {
  const startStr = employee.leaveStartDate || employee.hireDate;
  if (!startStr) return policy.standardAnnualDays;

  const start = new Date(startStr);
  if (isNaN(start.getTime())) return policy.standardAnnualDays;

  const startYear = start.getFullYear();
  if (startYear > year) return 0;

  let base = policy.standardAnnualDays;

  // Seniority bonus
  if (policy.seniorityBonusEveryYears > 0 && policy.seniorityBonusDays > 0) {
    const yearsWorked = Math.max(0, year - startYear);
    base += Math.floor(yearsWorked / policy.seniorityBonusEveryYears) * policy.seniorityBonusDays;
  }

  let effectiveMonths = 12;

  if (startYear === year) {
    const startMonth = start.getMonth() + 1;
    const startDay = start.getDate();
    if (policy.newHireRule === 'full_month_if_before_15th') {
      effectiveMonths = 12 - startMonth + (startDay <= 15 ? 1 : 0);
    } else {
      effectiveMonths = Math.max(0, 12 - startMonth + 1);
    }
  }

  if (employee.status === 'Nghỉ việc' && employee.endDate) {
    const end = new Date(employee.endDate);
    if (!isNaN(end.getTime()) && end.getFullYear() === year) {
      if (policy.resignationRule === 'forfeit_unused') {
        // Still allow counting worked months up to end month
        const endMonth = end.getMonth() + 1;
        effectiveMonths = Math.min(effectiveMonths, endMonth);
      } else {
        const endMonth = end.getMonth() + 1;
        const endDay = end.getDate();
        const capped = endDay >= 15 ? endMonth : Math.max(0, endMonth - 1);
        effectiveMonths = Math.min(effectiveMonths, capped);
      }
    }
  }

  const raw =
    policy.accrualPrinciple === 'full_year_start' && startYear < year && employee.status !== 'Nghỉ việc'
      ? base
      : (base * Math.max(0, Math.min(12, effectiveMonths))) / 12;

  return applyLeaveRounding(raw, policy.roundingRule);
}

export interface AnnualLeaveCalculation {
  employeeId: string;
  year: number;
  standardDays: number;
  entitledDays: number;
  carryOverFromPrevYear: number;
  adjustmentIncrease: number;
  adjustmentDecrease: number;
  allocatedTotal: number;      // Tổng phép được cấp
  monthlyUsed: number[];       // Index 0..11 for Tháng 1..12 (từ chấm công)
  totalUsedFromTimesheet: number; // Phép thực tế đã sử dụng (chỉ tính từ chấm công)
  registeredDays: number;      // Phép đã đăng ký (chưa đồng bộ vào chấm công)
  approvedPendingSyncDays: number; // Đã duyệt nhưng chưa đồng bộ vào chấm công
  remainingDays: number;       // Còn lại = Tổng được cấp - Đã sử dụng thực tế
  projectedRemainingAfterApproved: number;
  eligibleCarryOverNextYear: number;
  isExpiringCarryOverWarning: boolean;
  isOverUsedWarning: boolean;
}

export function calculateAnnualLeaveForEmployee(
  employee: Employee,
  account: LeaveAccount | undefined,
  timesheets: Record<string, MonthlyTimesheet>,
  leaveRequests: LeaveRequest[],
  symbols: AttendanceSymbol[],
  policy: LeavePolicyConfig,
  year: number,
  referenceDate: Date = new Date()
): AnnualLeaveCalculation {
  const standardDays = account?.standardDays ?? policy.standardAnnualDays;
  const entitledDays = account?.entitledDays ?? employee.entitledLeaveDays ?? policy.standardAnnualDays;
  const carryOverFromPrevYear = account?.carryOverFromPrevYear ?? employee.carryOverLeaveDays ?? 0;
  const adjustmentIncrease = account?.adjustmentIncrease ?? 0;
  const adjustmentDecrease = account?.adjustmentDecrease ?? 0;

  const allocatedTotal = round2(
    entitledDays + carryOverFromPrevYear + adjustmentIncrease - adjustmentDecrease
  );

  const monthlyUsed: number[] = Array(12).fill(0);
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, '0')}`;
    const sheet = timesheets[key];
    if (!sheet) continue;
    const cells = sheet.rows[employee.id];
    if (!cells) continue;
    const summary = summarizeEmployeeMonth(cells, getDaysInMonth(year, m), symbols);
    monthlyUsed[m - 1] = summary.totalLeaveDays;
  }

  const totalUsedFromTimesheet = round2(monthlyUsed.reduce((acc, v) => acc + v, 0));

  // Only count leave requests that are NOT yet synced to timesheet so we NEVER double-deduct!
  const empRequests = leaveRequests.filter(
    (r) => r.employeeId === employee.id && r.year === year && !r.syncedToTimesheet
  );

  // Check if symbol uses leave days
  const getLeaveWeight = (code: string) => {
    const res = resolveAttendanceSymbol(code, symbols, { allowInactiveForHistory: true });
    return res.symbol ? res.symbol.components.leaveDays : 0;
  };

  let registeredDays = 0;
  let approvedPendingSyncDays = 0;

  for (const req of empRequests) {
    const w = getLeaveWeight(req.symbolCode);
    if (w <= 0) continue;
    const leaveEquiv = round2(req.daysCount * w);
    if (req.status === 'Chờ duyệt') {
      registeredDays += leaveEquiv;
    } else if (req.status === 'Đã duyệt') {
      approvedPendingSyncDays += leaveEquiv;
    }
  }

  registeredDays = round2(registeredDays);
  approvedPendingSyncDays = round2(approvedPendingSyncDays);

  const remainingDays = round2(allocatedTotal - totalUsedFromTimesheet);
  const projectedRemainingAfterApproved = round2(remainingDays - approvedPendingSyncDays);

  // Carry-over expiry warning check (e.g. if carryOver > 0 and Q1 not yet used before expiry)
  const usedInQ1 = round2((monthlyUsed[0] || 0) + (monthlyUsed[1] || 0) + (monthlyUsed[2] || 0));
  const refMonth = referenceDate.getMonth() + 1;
  const isExpiringCarryOverWarning =
    carryOverFromPrevYear > 0 &&
    usedInQ1 < carryOverFromPrevYear &&
    refMonth <= policy.carryOverExpiryMonth &&
    employee.status === 'Đang làm việc';

  const isOverUsedWarning = remainingDays < 0;

  const eligibleCarryOverNextYear =
    employee.status === 'Đang làm việc' && policy.allowCarryOver && remainingDays > 0
      ? Math.min(remainingDays, policy.maxCarryOverDays)
      : 0;

  return {
    employeeId: employee.id,
    year,
    standardDays,
    entitledDays,
    carryOverFromPrevYear,
    adjustmentIncrease,
    adjustmentDecrease,
    allocatedTotal,
    monthlyUsed,
    totalUsedFromTimesheet,
    registeredDays,
    approvedPendingSyncDays,
    remainingDays,
    projectedRemainingAfterApproved,
    eligibleCarryOverNextYear: round2(eligibleCarryOverNextYear),
    isExpiringCarryOverWarning,
    isOverUsedWarning,
  };
}

/**
 * Counts working days between two ISO dates for a leave request, respecting weekend/holiday rules and half-day codes.
 */
export function calculateLeaveRequestDays(
  startDateIso: string,
  endDateIso: string,
  symbolCode: string,
  symbols: AttendanceSymbol[],
  holidays: HolidayItem[],
  excludeWeekends: boolean,
  excludeHolidays: boolean
): number {
  if (!startDateIso || !endDateIso) return 0;
  const start = new Date(startDateIso + 'T00:00:00');
  const end = new Date(endDateIso + 'T00:00:00');
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) return 0;

  let dayCount = 0;
  const cur = new Date(start);
  let safety = 0;
  while (cur <= end && safety < 366) {
    safety++;
    const y = cur.getFullYear();
    const m = cur.getMonth() + 1;
    const d = cur.getDate();
    const weekend = isWeekendDay(y, m, d);
    const holiday = Boolean(findHolidayForDay(y, m, d, holidays));
    if ((!excludeWeekends || !weekend) && (!excludeHolidays || !holiday)) {
      dayCount += 1;
    }
    cur.setDate(cur.getDate() + 1);
  }

  const resolved = resolveAttendanceSymbol(symbolCode, symbols);
  if (resolved.symbol) {
    const c = resolved.symbol.components;
    const totalDayWeight =
      c.leaveDays + c.compOffDays + c.otherPaidDays + c.sickDays + c.unpaidDays;
    // If symbol is half-day only (like 1/2P or 1/2NB) and not combined with X/2, wait: if combined X/2 + 1/2P, calendar days = dayCount, leave weight handled separately
    if (totalDayWeight > 0 && totalDayWeight <= 0.5 && c.workDays === 0) {
      return round2(dayCount * 0.5);
    }
  }
  return dayCount;
}

/**
 * Parse TSV/CSV clipboard text from Excel or Google Sheets, respecting RFC-4180 double-quoted multi-line cells.
 */
export function parseExcelClipboardText(rawText: string): string[][] {
  if (!rawText) return [];
  const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Strip a single trailing newline that Excel appends when copying ranges
  const trimmedEnd = text.endsWith('\n') ? text.slice(0, -1) : text;
  if (!trimmedEnd) return [];

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmedEnd.length; i++) {
    const ch = trimmedEnd[i];
    const next = trimmedEnd[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"' && currentCell === '') {
        inQuotes = true;
      } else if (ch === '\t') {
        currentRow.push(currentCell);
        currentCell = '';
      } else if (ch === '\n') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  currentRow.push(currentCell);
  rows.push(currentRow);
  return rows;
}
