import { generateMonthlyExcelBuffer } from '../../server/excelExport';
import { createInitialDatabase } from '../../src/data/seedData';
import type {
  AttendanceSymbol,
  Employee,
  MonthlyTimesheet,
  SystemSettings,
} from '../../src/types/hr';

interface ServerlessRequest {
  method?: string;
  body?: unknown;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  send: (body: Buffer | string) => void;
}

export default async function handler(req: ServerlessRequest, res: ServerlessResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const rawBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const body = (rawBody || {}) as {
      year?: number;
      month?: number;
      employees?: Employee[];
      timesheet?: MonthlyTimesheet;
      symbols?: AttendanceSymbol[];
      settings?: SystemSettings;
      currentUserFullName?: string;
    };

    const defaults = createInitialDatabase();
    const year = Number(body.year) || defaults.settings.activeYear;
    const month = Number(body.month) || defaults.settings.activeMonth;
    const key = `${year}-${String(month).padStart(2, '0')}`;

    const buffer = await generateMonthlyExcelBuffer({
      year,
      month,
      employees: Array.isArray(body.employees) ? body.employees : defaults.employees,
      timesheet: body.timesheet ?? defaults.timesheets[key],
      symbols: Array.isArray(body.symbols) ? body.symbols : defaults.symbols,
      settings: body.settings ?? defaults.settings,
      currentUserFullName: body.currentUserFullName || '',
    });

    const filename = `BangChamCong_CLS_T${String(month).padStart(2, '0')}_${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  } catch (err) {
    console.error('Vercel monthly Excel export error:', err);
    res.status(500).json({ error: 'Không thể tạo file Excel bảng chấm công tháng' });
  }
}
