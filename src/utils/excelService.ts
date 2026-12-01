import * as XLSX from 'xlsx';
import {
  AttendanceSymbol,
  Employee,
  InvalidSymbolOccurrence,
  LeaveAccount,
  LeavePolicyConfig,
  LeaveRequest,
  MonthlyTimesheet,
  SystemSettings,
} from '../types/hr';
import {
  getDaysInMonth,
  resolveAttendanceSymbol,
} from './attendanceEngine';

export interface ParsedSheetPreview {
  sheetName: string;
  detectedType: 'monthly' | 'kh' | 'th_phep' | 'employees' | 'unknown';
  year: number;
  month?: number;
  rowCount: number;
  rows: Array<{
    stt: string;
    code?: string;
    fullName: string;
    room: string;
    days: Record<string, string>;
  }>;
  leaveAccountsPreview?: Array<{
    fullName: string;
    room: string;
    entitledDays: number;
    carryOverDays: number;
  }>;
  employeesPreview?: Employee[];
}

export interface WorkbookAnalysisResult {
  fileName: string;
  sheetPreviews: ParsedSheetPreview[];
  invalidOccurrences: InvalidSymbolOccurrence[];
  detectedEmployees: Employee[];
}

function normalizeHeaderText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function detectMonthFromSheetName(sheetName: string, defaultYear: number): { month?: number; year: number } {
  const s = sheetName.trim().toLowerCase();
  // Match T1..T12, Thang 1..12, 01.2026, 1-2026, etc.
  const yearMatch = s.match(/(20\d{2})/);
  const year = yearMatch ? Number(yearMatch[1]) : defaultYear;

  const tMatch = s.match(/(?:^|\b)(?:th[aá]ng|t)\s*0?(\d{1,2})(?:\b|[^0-9])/i);
  if (tMatch) {
    const m = Number(tMatch[1]);
    if (m >= 1 && m <= 12) return { month: m, year };
  }

  const numOnly = s.match(/^0?(\d{1,2})$/);
  if (numOnly) {
    const m = Number(numOnly[1]);
    if (m >= 1 && m <= 12) return { month: m, year };
  }

  const mmYyyy = s.match(/^0?(\d{1,2})[./-]20\d{2}$/);
  if (mmYyyy) {
    const m = Number(mmYyyy[1]);
    if (m >= 1 && m <= 12) return { month: m, year };
  }

  return { year };
}

export function analyzeExcelWorkbook(
  buffer: ArrayBuffer,
  fileName: string,
  symbols: AttendanceSymbol[],
  existingEmployees: Employee[],
  defaultYear: number,
  defaultRoom: string
): WorkbookAnalysisResult {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetPreviews: ParsedSheetPreview[] = [];
  const invalidOccurrences: InvalidSymbolOccurrence[] = [];
  const employeeMap = new Map<string, Employee>();

  for (const emp of existingEmployees) {
    employeeMap.set(emp.fullName.trim().toLowerCase(), emp);
  }

  let empSeq = existingEmployees.length + 1;

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (!matrix || matrix.length === 0) continue;

    const lowerName = sheetName.trim().toLowerCase();

    // 1. Check if KH sheet
    if (lowerName === 'kh' || lowerName.includes('ký hiệu') || lowerName.includes('ky hieu')) {
      sheetPreviews.push({
        sheetName,
        detectedType: 'kh',
        year: defaultYear,
        rowCount: matrix.length,
        rows: [],
      });
      continue;
    }

    // 2. Check if TH phép sheet
    if (lowerName.includes('th phép') || lowerName.includes('th phep') || lowerName.includes('tổng hợp phép')) {
      let headerRowIdx = -1;
      let nameCol = -1;
      let roomCol = -1;
      let entitledCol = -1;
      let carryCol = -1;

      for (let r = 0; r < Math.min(20, matrix.length); r++) {
        const row = matrix[r] || [];
        for (let c = 0; c < row.length; c++) {
          const txt = normalizeHeaderText(row[c]);
          if (txt.includes('họ tên') || txt.includes('họ và tên')) {
            headerRowIdx = r;
            nameCol = c;
          }
          if (txt.includes('phòng') || txt.includes('bộ phận')) roomCol = c;
          if (txt.includes('được hưởng') || txt.includes('phép năm') || txt.includes('phép được cấp')) {
            entitledCol = c;
          }
          if (txt.includes('chuyển') || txt.includes('tồn')) carryCol = c;
        }
        if (headerRowIdx !== -1) break;
      }

      const leaveAccountsPreview: Array<{
        fullName: string;
        room: string;
        entitledDays: number;
        carryOverDays: number;
      }> = [];

      if (headerRowIdx !== -1 && nameCol !== -1) {
        for (let r = headerRowIdx + 1; r < matrix.length; r++) {
          const row = matrix[r] || [];
          const fullName = String(row[nameCol] ?? '').trim();
          if (!fullName || fullName.toLowerCase().includes('tổng')) continue;
          const room = roomCol !== -1 ? String(row[roomCol] ?? '').trim() || defaultRoom : defaultRoom;
          const entitledDays = entitledCol !== -1 ? Number(row[entitledCol]) || 12 : 12;
          const carryOverDays = carryCol !== -1 ? Number(row[carryCol]) || 0 : 0;
          leaveAccountsPreview.push({ fullName, room, entitledDays, carryOverDays });
        }
      }

      sheetPreviews.push({
        sheetName,
        detectedType: 'th_phep',
        year: defaultYear,
        rowCount: leaveAccountsPreview.length,
        rows: [],
        leaveAccountsPreview,
      });
      continue;
    }

    // 3. Scan for monthly timesheet header row (contains Họ tên / Họ và tên + numbered day columns 1..28/31)
    let headerRowIdx = -1;
    let nameCol = -1;
    let sttCol = -1;
    let roomCol = -1;
    let codeCol = -1;
    const dayColMap = new Map<number, number>(); // day (1..31) -> colIndex

    for (let r = 0; r < Math.min(25, matrix.length); r++) {
      const row = matrix[r] || [];
      let foundName = -1;
      const foundDays = new Map<number, number>();

      for (let c = 0; c < row.length; c++) {
        const rawCell = String(row[c] ?? '').trim();
        const txt = normalizeHeaderText(rawCell);
        if (txt === 'stt' || txt === 'tt') sttCol = c;
        if (txt.includes('mã nv') || txt.includes('mã nhân viên')) codeCol = c;
        if (txt.includes('họ và tên') || txt.includes('họ tên') || txt === 'tên') {
          foundName = c;
        }
        if (txt === 'phòng' || txt.includes('phòng chuyên môn') || txt.includes('bộ phận')) {
          roomCol = c;
        }
        // Day column can be "1", "01", "Ngày 1", or numeric 1..31
        const dayMatch = rawCell.match(/^(?:ng[aà]y\s*)?0?(\d{1,2})$/i);
        if (dayMatch) {
          const d = Number(dayMatch[1]);
          if (d >= 1 && d <= 31 && !foundDays.has(d)) {
            foundDays.set(d, c);
          }
        }
      }

      if (foundName !== -1 && foundDays.size >= 15) {
        headerRowIdx = r;
        nameCol = foundName;
        foundDays.forEach((colIdx, d) => dayColMap.set(d, colIdx));
        break;
      }
    }

    if (headerRowIdx !== -1 && nameCol !== -1) {
      const { month, year } = detectMonthFromSheetName(sheetName, defaultYear);
      const targetMonth = month ?? 1;
      const daysInTarget = getDaysInMonth(year, targetMonth);
      const parsedRows: ParsedSheetPreview['rows'] = [];

      let currentSectionRoom = defaultRoom;

      for (let r = headerRowIdx + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        const rawName = String(row[nameCol] ?? '').trim();
        const rawStt = sttCol !== -1 ? String(row[sttCol] ?? '').trim() : '';

        if (!rawName) continue;
        const lowerRowName = rawName.toLowerCase();
        if (
          lowerRowName.startsWith('tổng') ||
          lowerRowName.startsWith('cộng') ||
          lowerRowName.includes('người lập') ||
          lowerRowName.includes('trưởng khoa') ||
          lowerRowName.includes('ký tên')
        ) {
          break;
        }

        // Check if this row is a department/room subheader row (no day entries and no STT number)
        let hasAnyDayVal = false;
        dayColMap.forEach((colIdx) => {
          if (String(row[colIdx] ?? '').trim() !== '') hasAnyDayVal = true;
        });

        if (!hasAnyDayVal && !rawStt && (lowerRowName.includes('phòng') || lowerRowName.includes('tổ'))) {
          currentSectionRoom = rawName;
          continue;
        }

        const room =
          roomCol !== -1 && String(row[roomCol] ?? '').trim()
            ? String(row[roomCol]).trim()
            : currentSectionRoom;
        const code = codeCol !== -1 ? String(row[codeCol] ?? '').trim() : '';

        const keyName = rawName.toLowerCase();
        let emp = employeeMap.get(keyName);
        if (!emp) {
          emp = {
            id: `emp-imp-${Date.now()}-${empSeq}`,
            code: code || `CLS${String(empSeq).padStart(3, '0')}`,
            fullName: rawName,
            room,
            position: 'Nhân viên Khoa CLS',
            hireDate: `${year}-01-01`,
            leaveStartDate: `${year}-01-01`,
            status: 'Đang làm việc',
            entitledLeaveDays: 12,
            carryOverLeaveDays: 0,
            notes: `Nhập từ Excel (${sheetName})`,
          };
          empSeq++;
          employeeMap.set(keyName, emp);
        }

        const days: Record<string, string> = {};
        for (let d = 1; d <= daysInTarget; d++) {
          const colIdx = dayColMap.get(d);
          if (colIdx === undefined) continue;
          const rawCell = String(row[colIdx] ?? '').trim();
          if (!rawCell) continue;

          const resolved = resolveAttendanceSymbol(rawCell, symbols);
          if (resolved.isValid) {
            days[String(d)] = resolved.canonicalCode;
          } else {
            days[String(d)] = rawCell;
            invalidOccurrences.push({
              rowIndex: parsedRows.length,
              colIndex: d - 1,
              employeeId: emp.id,
              employeeName: emp.fullName,
              day: d,
              dateStr: `${String(d).padStart(2, '0')}/${String(targetMonth).padStart(2, '0')}/${year}`,
              rawValue: rawCell,
            });
          }
        }

        parsedRows.push({
          stt: rawStt || String(parsedRows.length + 1),
          code: emp.code,
          fullName: emp.fullName,
          room,
          days,
        });
      }

      sheetPreviews.push({
        sheetName,
        detectedType: 'monthly',
        year,
        month: targetMonth,
        rowCount: parsedRows.length,
        rows: parsedRows,
      });
      continue;
    }

    // 4. Check if standalone Employee list sheet
    let empHeaderIdx = -1;
    let empNameCol = -1;
    let empCodeCol = -1;
    let empRoomCol = -1;
    let empPosCol = -1;
    let empHireCol = -1;
    let empEntitledCol = -1;
    let empCarryCol = -1;

    for (let r = 0; r < Math.min(15, matrix.length); r++) {
      const row = matrix[r] || [];
      for (let c = 0; c < row.length; c++) {
        const txt = normalizeHeaderText(row[c]);
        if (txt.includes('họ và tên') || txt.includes('họ tên')) {
          empHeaderIdx = r;
          empNameCol = c;
        }
        if (txt.includes('mã nv') || txt.includes('mã nhân viên')) empCodeCol = c;
        if (txt.includes('phòng') || txt.includes('bộ phận')) empRoomCol = c;
        if (txt.includes('chức danh') || txt.includes('chức vụ')) empPosCol = c;
        if (txt.includes('ngày vào')) empHireCol = c;
        if (txt.includes('phép năm') || txt.includes('được hưởng')) empEntitledCol = c;
        if (txt.includes('phép chuyển') || txt.includes('tồn')) empCarryCol = c;
      }
      if (empHeaderIdx !== -1) break;
    }

    if (empHeaderIdx !== -1 && empNameCol !== -1) {
      const employeesPreview: Employee[] = [];
      for (let r = empHeaderIdx + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        const fullName = String(row[empNameCol] ?? '').trim();
        if (!fullName || fullName.toLowerCase().includes('tổng')) continue;
        const code =
          empCodeCol !== -1 && String(row[empCodeCol] ?? '').trim()
            ? String(row[empCodeCol]).trim()
            : `CLS${String(empSeq++).padStart(3, '0')}`;
        const room =
          empRoomCol !== -1 && String(row[empRoomCol] ?? '').trim()
            ? String(row[empRoomCol]).trim()
            : defaultRoom;
        const position =
          empPosCol !== -1 && String(row[empPosCol] ?? '').trim()
            ? String(row[empPosCol]).trim()
            : 'Nhân viên';
        const hireRaw = empHireCol !== -1 ? String(row[empHireCol] ?? '').trim() : '';
        const hireDate = /^\d{4}-\d{2}-\d{2}$/.test(hireRaw) ? hireRaw : `${defaultYear}-01-01`;
        const entitledLeaveDays = empEntitledCol !== -1 ? Number(row[empEntitledCol]) || 12 : 12;
        const carryOverLeaveDays = empCarryCol !== -1 ? Number(row[empCarryCol]) || 0 : 0;

        const existing = employeeMap.get(fullName.toLowerCase());
        const empObj: Employee = existing
          ? {
              ...existing,
              code: code || existing.code,
              room,
              position,
              entitledLeaveDays,
              carryOverLeaveDays,
            }
          : {
              id: `emp-imp-${Date.now()}-${empSeq}`,
              code,
              fullName,
              room,
              position,
              hireDate,
              leaveStartDate: hireDate,
              status: 'Đang làm việc',
              entitledLeaveDays,
              carryOverLeaveDays,
            };
        employeeMap.set(fullName.toLowerCase(), empObj);
        employeesPreview.push(empObj);
      }

      sheetPreviews.push({
        sheetName,
        detectedType: 'employees',
        year: defaultYear,
        rowCount: employeesPreview.length,
        rows: [],
        employeesPreview,
      });
    } else {
      sheetPreviews.push({
        sheetName,
        detectedType: 'unknown',
        year: defaultYear,
        rowCount: matrix.length,
        rows: [],
      });
    }
  }

  return {
    fileName,
    sheetPreviews,
    invalidOccurrences,
    detectedEmployees: Array.from(employeeMap.values()),
  };
}

export function exportEmployeesToExcel(employees: Employee[], settings: SystemSettings): void {
  const header = [
    'STT',
    'Mã nhân viên',
    'Họ và tên',
    'Phòng chuyên môn',
    'Chức danh',
    'Ngày vào làm',
    'Ngày bắt đầu tính phép',
    'Ngày kết thúc',
    'Trạng thái',
    'Phép năm được hưởng',
    'Phép chuyển năm trước',
    'Ghi chú',
  ];

  const data = employees.map((e, idx) => [
    idx + 1,
    e.code,
    e.fullName,
    e.room,
    e.position,
    e.hireDate,
    e.leaveStartDate,
    e.endDate || '',
    e.status,
    e.entitledLeaveDays,
    e.carryOverLeaveDays,
    e.notes || '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet([
    [settings.hospitalName.toUpperCase()],
    [`DANH SÁCH NHÂN VIÊN - ${settings.departmentName.toUpperCase()}`],
    [],
    header,
    ...data,
  ]);

  ws['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 28 },
    { wch: 26 },
    { wch: 24 },
    { wch: 14 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 28 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'NhanVienCLS');
  XLSX.writeFile(wb, `DanhSachNhanVien_${settings.departmentName.replace(/\s+/g, '')}.xlsx`);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportMonthlyTimesheetToExcel(
  year: number,
  month: number,
  employees: Employee[],
  timesheet: MonthlyTimesheet | undefined,
  symbols: AttendanceSymbol[],
  settings: SystemSettings,
  currentUserFullName = ''
): Promise<void> {
  const res = await fetch('/api/export/monthly-excel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      year,
      month,
      employees,
      timesheet,
      symbols,
      settings,
      currentUserFullName,
    }),
  });
  if (!res.ok) {
    throw new Error('Không thể xuất file Excel bảng chấm công tháng');
  }
  const blob = await res.blob();
  triggerBlobDownload(
    blob,
    `BangChamCong_CLS_T${String(month).padStart(2, '0')}_${year}.xlsx`
  );
}

export async function exportFullAnnualWorkbookToExcel(
  year: number,
  employees: Employee[],
  timesheets: Record<string, MonthlyTimesheet>,
  leaveAccounts: LeaveAccount[],
  leaveRequests: LeaveRequest[],
  symbols: AttendanceSymbol[],
  settings: SystemSettings,
  currentUserFullName = ''
): Promise<void> {
  const res = await fetch('/api/export/annual-excel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      year,
      employees,
      timesheets,
      leaveAccounts,
      leaveRequests,
      symbols,
      settings,
      currentUserFullName,
    }),
  });
  if (!res.ok) {
    throw new Error('Không thể xuất sổ chấm công cả năm');
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `BangchamcongkhoaCLSnam${year}.xlsx`);
}
