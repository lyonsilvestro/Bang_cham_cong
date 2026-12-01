import ExcelJS from 'exceljs';
import type {
  AttendanceSymbol,
  Employee,
  LeaveAccount,
  LeaveRequest,
  MonthlyTimesheet,
  SystemSettings,
} from '../src/types/hr.ts';
import {
  calculateAnnualLeaveForEmployee,
  getDaysInMonth,
  resolveAttendanceSymbol,
  round2,
} from '../src/utils/attendanceEngine.ts';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF333333' } },
  left: { style: 'thin', color: { argb: 'FF333333' } },
  bottom: { style: 'thin', color: { argb: 'FF333333' } },
  right: { style: 'thin', color: { argb: 'FF333333' } },
};

const FONT_BASE = 'Times New Roman';

interface MonthlyRowCounts {
  scDiLam: number;
  khamTuyen: number;
  khamThai: number;
  conOm: number;
  phep: number;
  nghiBu: number;
  leTet: number;
  nghiOm: number;
  hieuHi: number;
  congTac: number;
  hocHuong: number;
}

function computeDetailedRowCounts(
  cells: Record<string, string>,
  daysInMonth: number,
  symbols: AttendanceSymbol[]
): MonthlyRowCounts {
  const res: MonthlyRowCounts = {
    scDiLam: 0,
    khamTuyen: 0,
    khamThai: 0,
    conOm: 0,
    phep: 0,
    nghiBu: 0,
    leTet: 0,
    nghiOm: 0,
    hieuHi: 0,
    congTac: 0,
    hocHuong: 0,
  };

  for (let d = 1; d <= daysInMonth; d++) {
    const raw = (cells[String(d)] || '').trim();
    if (!raw) continue;
    const resolved = resolveAttendanceSymbol(raw, symbols, { allowInactiveForHistory: true });
    if (!resolved.isValid || !resolved.symbol) continue;

    const code = resolved.symbol.code.toUpperCase();
    const c = resolved.symbol.components;

    res.scDiLam += c.workDays;
    res.khamTuyen += c.fieldTripDays;
    res.phep += c.leaveDays;
    res.nghiBu += c.compOffDays;
    res.leTet += c.holidayDays;
    res.congTac += c.businessTripDays;
    res.hocHuong += c.studyDays + c.practiceDays;

    if (code === 'KT') {
      res.khamThai += 1;
    } else if (code === 'CÔ') {
      res.conOm += 1;
    } else if (code === 'X/2 + 1/2CÔ') {
      res.conOm += 0.5;
    } else if (c.sickDays > 0) {
      res.nghiOm += c.sickDays;
    }

    if (code === 'ĐH' || code === 'C') {
      res.hieuHi += 1;
    }
  }

  return {
    scDiLam: round2(res.scDiLam),
    khamTuyen: round2(res.khamTuyen),
    khamThai: round2(res.khamThai),
    conOm: round2(res.conOm),
    phep: round2(res.phep),
    nghiBu: round2(res.nghiBu),
    leTet: round2(res.leTet),
    nghiOm: round2(res.nghiOm),
    hieuHi: round2(res.hieuHi),
    congTac: round2(res.congTac),
    hocHuong: round2(res.hocHuong),
  };
}

function buildCountIfFormula(
  rowNum: number,
  lastDayLetter: string,
  terms: Array<[string, number]>
): string {
  const range = `D${rowNum}:${lastDayLetter}${rowNum}`;
  return terms
    .map(([code, weight]) =>
      weight === 1 ? `COUNTIF(${range},"${code}")` : `COUNTIF(${range},"${code}")*${weight}`
    )
    .join('+');
}

export function populateMonthlyWorksheet(
  ws: ExcelJS.Worksheet,
  year: number,
  month: number,
  employees: Employee[],
  timesheet: MonthlyTimesheet | undefined,
  symbols: AttendanceSymbol[],
  settings: SystemSettings,
  currentUserFullName: string
): void {
  const daysInMonth = getDaysInMonth(year, month);
  const lastDayCol = 3 + daysInMonth;
  const summaryStartCol = lastDayCol + 1;
  const totalCols = lastDayCol + 11;

  const lastDayLetter = ws.getColumn(lastDayCol).letter;
  const summaryStartLetter = ws.getColumn(summaryStartCol).letter;
  const lastColLetter = ws.getColumn(totalCols).letter;

  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 8 }];
  ws.pageSetup = {
    orientation: 'landscape',
    paperSize: 9, // A4
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.25,
      right: 0.25,
      top: 0.35,
      bottom: 0.35,
      header: 0.2,
      footer: 0.2,
    },
  };

  // Column widths: A=STT, B=Họ tên, C=Phòng, D..lastDay=1..daysInMonth, summaryStart..totalCols=11 summary cols
  ws.getColumn(1).width = 5;
  ws.getColumn(2).width = 24;
  ws.getColumn(3).width = 13;
  for (let c = 4; c <= lastDayCol; c++) {
    ws.getColumn(c).width = 5.2;
  }
  const summaryWidths = [8.5, 8.2, 7.8, 7.2, 7.2, 7.5, 7.5, 7.8, 7.8, 7.8, 8.5];
  summaryWidths.forEach((w, idx) => {
    ws.getColumn(summaryStartCol + idx).width = w;
  });

  // Top Header Banner (matching image_2f9f6023.png)
  ws.getRow(1).height = 18;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 18;
  ws.getRow(4).height = 18;
  ws.getRow(5).height = 18;

  ws.mergeCells('A1:F1');
  ws.getCell('A1').value = 'CÔNG TY TNHH BỆNH VIỆN';
  ws.getCell('A1').font = { name: FONT_BASE, size: 11, bold: true };
  ws.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('A2:F2');
  const hospitalLine2 = settings.hospitalName
    .replace(/^CÔNG TY TNHH BỆNH VIỆN\s*/i, '')
    .replace(/^BỆNH VIỆN\s*/i, 'ĐA KHOA ')
    .replace(/^ĐA KHOA\s+ĐA KHOA/i, 'ĐA KHOA')
    .toUpperCase();
  ws.getCell('A2').value = hospitalLine2.includes('SÔNG THƯƠNG')
    ? 'ĐA KHOA SÔNG THƯƠNG BẮC GIANG'
    : settings.hospitalName.toUpperCase();
  ws.getCell('A2').font = { name: FONT_BASE, size: 11, bold: true };
  ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(`G3:${lastDayLetter}3`);
  ws.getCell('G3').value = 'BẢNG CHẤM CÔNG';
  ws.getCell('G3').font = { name: FONT_BASE, size: 11, bold: true };
  ws.getCell('G3').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(`G4:${lastDayLetter}4`);
  ws.getCell('G4').value = `THÁNG ${String(month).padStart(2, '0')} NĂM ${year}`;
  ws.getCell('G4').font = { name: FONT_BASE, size: 11, bold: true };
  ws.getCell('G4').alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells('A5:F5');
  ws.getCell('A5').value = `KHOA: ${settings.departmentName.replace(/^Khoa\s+/i, '').toUpperCase()}`;
  ws.getCell('A5').font = { name: FONT_BASE, size: 10, bold: true };
  ws.getCell('A5').alignment = { horizontal: 'left', vertical: 'middle' };

  // Table Headers (Rows 6, 7, 8)
  ws.getRow(6).height = 20;
  ws.getRow(7).height = 18;
  ws.getRow(8).height = 18;

  ws.mergeCells('A6:A8');
  ws.mergeCells('B6:B8');
  ws.mergeCells('C6:C8');
  ws.mergeCells(`D6:${lastDayLetter}6`);
  ws.mergeCells(`${summaryStartLetter}6:${lastColLetter}6`);

  ws.getCell('A6').value = 'STT';
  ws.getCell('B6').value = 'Họ và tên';
  ws.getCell('C6').value = 'Phòng';
  ws.getCell('D6').value = 'Ngày trong tháng';
  ws.getCell(`${summaryStartLetter}6`).value = 'Cộng ngày công';

  for (let d = 1; d <= daysInMonth; d++) {
    const col = 3 + d;
    const colLetter = ws.getColumn(col).letter;
    ws.mergeCells(`${colLetter}7:${colLetter}8`);
    const cell = ws.getCell(7, col);
    cell.value = d;
    cell.font = {
      name: FONT_BASE,
      size: 10,
      bold: true,
      color: { argb: 'FF000000' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  const summaryHeaders = [
    'SC đi làm',
    'Khám tuyến',
    'Khám thai',
    'Con ốm',
    'Phép',
    'nghỉ bù',
    'Lễ tết',
    'Nghỉ ốm',
    'Hiếu, hỉ',
    'Công tác',
    'Học hưởng',
  ];

  summaryHeaders.forEach((title, idx) => {
    const col = summaryStartCol + idx;
    const colLetter = ws.getColumn(col).letter;
    ws.mergeCells(`${colLetter}7:${colLetter}8`);
    const cell = ws.getCell(7, col);
    cell.value = title;
    cell.font = { name: FONT_BASE, size: 9.5, bold: true };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });

  // Apply header borders & base white fill
  for (let r = 6; r <= 8; r++) {
    for (let c = 1; c <= totalCols; c++) {
      const cell = ws.getCell(r, c);
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      if (r === 6 || c <= 3) {
        cell.font = { name: FONT_BASE, size: 10, bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      }
    }
  }

  // Data Rows (starting Row 9)
  const startDataRow = 9;
  employees.forEach((emp, idx) => {
    const r = startDataRow + idx;
    const empCells = timesheet?.rows[emp.id] || {};
    const hasLongSymbol = Object.entries(empCells).some(([dKey, val]) => {
      const dNum = Number(dKey);
      return dNum >= 1 && dNum <= daysInMonth && String(val || '').trim().length > 4;
    });
    const rowObj = ws.getRow(r);
    rowObj.height = hasLongSymbol ? 25 : 20;

    const shortRoom = emp.room.replace(/^Phòng\s+/i, '');

    const cStt = ws.getCell(r, 1);
    cStt.value = idx + 1;
    cStt.font = { name: FONT_BASE, size: 10 };
    cStt.alignment = { horizontal: 'center', vertical: 'middle' };
    cStt.border = THIN_BORDER;

    const cName = ws.getCell(r, 2);
    cName.value = emp.fullName;
    cName.font = { name: FONT_BASE, size: 10 };
    cName.alignment = { horizontal: 'left', vertical: 'middle' };
    cName.border = THIN_BORDER;

    const cRoom = ws.getCell(r, 3);
    cRoom.value = shortRoom;
    cRoom.font = { name: FONT_BASE, size: 9.5 };
    cRoom.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cRoom.border = THIN_BORDER;

    // Day columns 1..daysInMonth only
    for (let d = 1; d <= daysInMonth; d++) {
      const cell = ws.getCell(r, 3 + d);
      cell.border = THIN_BORDER;
      cell.font = { name: FONT_BASE, size: 9.5 };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      const val = (empCells[String(d)] || '').trim();
      cell.value = val;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
    }

    // Summary columns with real Excel formulas + computed result
    const counts = computeDetailedRowCounts(empCells, daysInMonth, symbols);

    const summarySpecs: Array<{ formula: string; result: number }> = [
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['X', 1],
          ['X/2', 0.5],
          ['X/2 + 1/2P', 0.5],
          ['X/2 + 1/2NB', 0.5],
          ['X/2 + 1/2T', 0.5],
          ['X/2 + 1/2CT', 0.5],
          ['X/2 + 1/2H', 0.5],
          ['X/2 + 1/2TH', 0.5],
          ['X/2 + 1/2LT', 0.5],
          ['X/2 + 1/2CÔ', 0.5],
        ]),
        result: counts.scDiLam,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['T', 1],
          ['1/2T', 0.5],
          ['X/2 + 1/2T', 0.5],
          ['1/2T + 1/2TH', 0.5],
          ['1/2T + 1/2NB', 0.5],
          ['1/2T + 1/2P', 0.5],
        ]),
        result: counts.khamTuyen,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [['KT', 1]]),
        result: counts.khamThai,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['CÔ', 1],
          ['X/2 + 1/2CÔ', 0.5],
        ]),
        result: counts.conOm,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['P', 1],
          ['1/2P', 0.5],
          ['X/2 + 1/2P', 0.5],
          ['1/2P + 1/2NB', 0.5],
          ['1/2T + 1/2P', 0.5],
        ]),
        result: counts.phep,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['NB', 1],
          ['1/2NB', 0.5],
          ['X/2 + 1/2NB', 0.5],
          ['1/2P + 1/2NB', 0.5],
          ['1/2T + 1/2NB', 0.5],
        ]),
        result: counts.nghiBu,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['LT', 1],
          ['X/2 + 1/2LT', 0.5],
        ]),
        result: counts.leTet,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['Ô', 1],
          ['TS', 1],
          ['DS', 1],
          ['TN', 1],
          ['CL', 1],
          ['1/2CL', 0.5],
          ['VS', 1],
        ]),
        result: counts.nghiOm,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['ĐH', 1],
          ['C', 1],
        ]),
        result: counts.hieuHi,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['CT', 1],
          ['1/2CT', 0.5],
          ['X/2 + 1/2CT', 0.5],
        ]),
        result: counts.congTac,
      },
      {
        formula: buildCountIfFormula(r, lastDayLetter, [
          ['H', 1],
          ['1/2H', 0.5],
          ['X/2 + 1/2H', 0.5],
          ['TH', 1],
          ['1/2TH', 0.5],
          ['X/2 + 1/2TH', 0.5],
          ['1/2T + 1/2TH', 0.5],
        ]),
        result: counts.hocHuong,
      },
    ];

    summarySpecs.forEach((spec, sIdx) => {
      const cell = ws.getCell(r, summaryStartCol + sIdx);
      cell.value = { formula: spec.formula, result: spec.result };
      cell.numFmt = '0.0;-0.0;"-"';
      cell.font = { name: FONT_BASE, size: 10, bold: spec.result > 0 };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = THIN_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE4D6' } };
    });
  });

  // AutoFilter on Họ và tên & Phòng (row 8) matching hospital template
  ws.autoFilter = {
    from: { row: 8, column: 2 },
    to: { row: 8, column: 3 },
  };

  // Footer Signature Block scaled cleanly to totalCols
  const footerStart = startDataRow + employees.length + 1;
  const dateStartCol = Math.max(1, totalCols - 13);
  const dateStartLetter = ws.getColumn(dateStartCol).letter;

  ws.mergeCells(`${dateStartLetter}${footerStart}:${lastColLetter}${footerStart}`);
  const dateCell = ws.getCell(`${dateStartLetter}${footerStart}`);
  dateCell.value = `Bắc Giang, ngày ${daysInMonth} tháng ${String(month).padStart(2, '0')} năm ${year}`;
  dateCell.font = { name: FONT_BASE, size: 10.5, italic: true };
  dateCell.alignment = { horizontal: 'center', vertical: 'middle' };

  const titleRow = footerStart + 1;
  ws.getRow(titleRow).height = 20;

  const deptHeadName =
    employees.find((e) => e.position.toLowerCase().includes('trưởng khoa'))?.fullName ||
    'BSCKI. Nguyễn Văn Hùng';

  const b1End = Math.floor(totalCols * 0.2);
  const b2End = Math.floor(totalCols * 0.48);
  const b3End = Math.floor(totalCols * 0.74);

  const signatureBlocks: Array<{ range: [string, string]; title: string; name: string }> = [
    {
      range: [ws.getColumn(1).letter, ws.getColumn(b1End).letter],
      title: 'Người chấm công',
      name: currentUserFullName || '',
    },
    {
      range: [ws.getColumn(b1End + 1).letter, ws.getColumn(b2End).letter],
      title: 'Trưởng khoa/phòng',
      name: deptHeadName,
    },
    {
      range: [ws.getColumn(b2End + 1).letter, ws.getColumn(b3End).letter],
      title: 'Bộ phận nhân sự',
      name: '',
    },
    {
      range: [ws.getColumn(b3End + 1).letter, lastColLetter],
      title: 'Giám đốc',
      name: '',
    },
  ];

  const nameRow = titleRow + 5;
  ws.getRow(nameRow).height = 20;

  for (const sig of signatureBlocks) {
    ws.mergeCells(`${sig.range[0]}${titleRow}:${sig.range[1]}${titleRow}`);
    const tCell = ws.getCell(`${sig.range[0]}${titleRow}`);
    tCell.value = sig.title;
    tCell.font = { name: FONT_BASE, size: 11, bold: true };
    tCell.alignment = { horizontal: 'center', vertical: 'middle' };

    ws.mergeCells(`${sig.range[0]}${nameRow}:${sig.range[1]}${nameRow}`);
    const nCell = ws.getCell(`${sig.range[0]}${nameRow}`);
    nCell.value = sig.name;
    nCell.font = { name: FONT_BASE, size: 11, bold: true };
    nCell.alignment = { horizontal: 'center', vertical: 'middle' };
  }
}

export async function generateMonthlyExcelBuffer(params: {
  year: number;
  month: number;
  employees: Employee[];
  timesheet: MonthlyTimesheet | undefined;
  symbols: AttendanceSymbol[];
  settings: SystemSettings;
  currentUserFullName: string;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = params.settings.departmentName;
  wb.created = new Date();

  const ws = wb.addWorksheet(`T${params.month}`);
  populateMonthlyWorksheet(
    ws,
    params.year,
    params.month,
    params.employees,
    params.timesheet,
    params.symbols,
    params.settings,
    params.currentUserFullName
  );

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateAnnualExcelBuffer(params: {
  year: number;
  employees: Employee[];
  timesheets: Record<string, MonthlyTimesheet>;
  leaveAccounts: LeaveAccount[];
  leaveRequests: LeaveRequest[];
  symbols: AttendanceSymbol[];
  settings: SystemSettings;
  currentUserFullName: string;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = params.settings.departmentName;
  wb.created = new Date();

  // 1. Sheet KH
  const wsKh = wb.addWorksheet('KH');
  wsKh.getColumn(1).width = 6;
  wsKh.getColumn(2).width = 18;
  wsKh.getColumn(3).width = 38;
  wsKh.getColumn(4).width = 24;
  wsKh.getColumn(5).width = 14;
  for (let c = 6; c <= 13; c++) wsKh.getColumn(c).width = 11;

  wsKh.mergeCells('A1:M1');
  wsKh.getCell('A1').value = `DANH MỤC KÝ HIỆU CHẤM CÔNG - ${params.settings.departmentName.toUpperCase()}`;
  wsKh.getCell('A1').font = { name: FONT_BASE, size: 12, bold: true };
  wsKh.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

  const khHeaders = [
    'STT',
    'Ký hiệu',
    'Nội dung',
    'Nhóm',
    'Trạng thái',
    'Đi làm',
    'Phép',
    'Nghỉ bù',
    'Không lương',
    'Lễ tết',
    'Công tác',
    'Học',
    'Ốm/Chế độ',
  ];
  khHeaders.forEach((h, i) => {
    const cell = wsKh.getCell(3, i + 1);
    cell.value = h;
    cell.font = { name: FONT_BASE, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D73' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  params.symbols.forEach((s, idx) => {
    const r = 4 + idx;
    const vals = [
      idx + 1,
      s.code,
      s.name,
      s.category,
      s.isActive ? 'Đang dùng' : 'Ngừng dùng',
      s.components.workDays,
      s.components.leaveDays,
      s.components.compOffDays,
      s.components.unpaidDays,
      s.components.holidayDays,
      s.components.businessTripDays,
      s.components.studyDays,
      s.components.sickDays,
    ];
    vals.forEach((v, cIdx) => {
      const cell = wsKh.getCell(r, cIdx + 1);
      cell.value = v;
      cell.font = { name: FONT_BASE, size: 10, bold: cIdx === 1 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        horizontal: cIdx === 0 || cIdx === 1 || cIdx >= 5 ? 'center' : 'left',
        vertical: 'middle',
      };
    });
  });

  // 2. Sheet TH phép
  const wsTh = wb.addWorksheet('TH phép');
  wsTh.getColumn(1).width = 6;
  wsTh.getColumn(2).width = 11;
  wsTh.getColumn(3).width = 25;
  wsTh.getColumn(4).width = 20;
  for (let c = 5; c <= 23; c++) wsTh.getColumn(c).width = 8;

  wsTh.mergeCells('A1:W1');
  wsTh.getCell('A1').value = params.settings.hospitalName.toUpperCase();
  wsTh.getCell('A1').font = { name: FONT_BASE, size: 11, bold: true };
  wsTh.getCell('A1').alignment = { horizontal: 'center' };

  wsTh.mergeCells('A2:W2');
  wsTh.getCell('A2').value = `BẢNG TỔNG HỢP PHÉP NĂM ${params.year} - ${params.settings.departmentName.toUpperCase()}`;
  wsTh.getCell('A2').font = { name: FONT_BASE, size: 12, bold: true };
  wsTh.getCell('A2').alignment = { horizontal: 'center' };

  const thHeaders = [
    'STT',
    'Mã NV',
    'Họ và tên',
    'Phòng',
    'Phép hưởng',
    'Phép chuyển',
    'ĐC Tăng',
    'ĐC Giảm',
    'Được cấp',
    'T1',
    'T2',
    'T3',
    'T4',
    'T5',
    'T6',
    'T7',
    'T8',
    'T9',
    'T10',
    'T11',
    'T12',
    'Đã dùng',
    'Còn lại',
  ];
  thHeaders.forEach((h, i) => {
    const cell = wsTh.getCell(4, i + 1);
    cell.value = h;
    cell.font = { name: FONT_BASE, size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3D73' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });

  params.employees.forEach((emp, idx) => {
    const r = 5 + idx;
    const acc = params.leaveAccounts.find(
      (a) => a.employeeId === emp.id && a.year === params.year
    );
    const calc = calculateAnnualLeaveForEmployee(
      emp,
      acc,
      params.timesheets,
      params.leaveRequests,
      params.symbols,
      params.settings.leavePolicy,
      params.year
    );
    const vals = [
      idx + 1,
      emp.code,
      emp.fullName,
      emp.room.replace(/^Phòng\s+/i, ''),
      calc.entitledDays,
      calc.carryOverFromPrevYear,
      calc.adjustmentIncrease,
      calc.adjustmentDecrease,
      calc.allocatedTotal,
      ...calc.monthlyUsed,
      calc.totalUsedFromTimesheet,
      calc.remainingDays,
    ];
    vals.forEach((v, cIdx) => {
      const cell = wsTh.getCell(r, cIdx + 1);
      cell.value = v;
      cell.font = { name: FONT_BASE, size: 10, bold: cIdx === 8 || cIdx >= 21 };
      cell.border = THIN_BORDER;
      cell.alignment = {
        horizontal: cIdx === 2 || cIdx === 3 ? 'left' : 'center',
        vertical: 'middle',
      };
      if (cIdx >= 4) {
        cell.numFmt = '0.0;-0.0;"-"';
      }
    });
  });

  // 3. Monthly Sheets T1..T12 with identical styled format
  for (let m = 1; m <= 12; m++) {
    const key = `${params.year}-${String(m).padStart(2, '0')}`;
    const wsMonth = wb.addWorksheet(`T${m}`);
    populateMonthlyWorksheet(
      wsMonth,
      params.year,
      m,
      params.employees,
      params.timesheets[key],
      params.symbols,
      params.settings,
      params.currentUserFullName
    );
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
