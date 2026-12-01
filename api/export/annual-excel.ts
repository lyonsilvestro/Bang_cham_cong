import { generateAnnualExcelBuffer } from '../../server/excelExport';
import { createInitialDatabase } from '../../src/data/seedData';
import type {
  AttendanceSymbol,
  Employee,
  LeaveAccount,
  LeaveRequest,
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
      employees?: Employee[];
      timesheets?: Record<string, MonthlyTimesheet>;
      leaveAccounts?: LeaveAccount[];
      leaveRequests?: LeaveRequest[];
      symbols?: AttendanceSymbol[];
      settings?: SystemSettings;
      currentUserFullName?: string;
    };

    const defaults = createInitialDatabase();
    const year = Number(body.year) || defaults.settings.activeYear;

    const buffer = await generateAnnualExcelBuffer({
      year,
      employees: Array.isArray(body.employees) ? body.employees : defaults.employees,
      timesheets: body.timesheets ?? defaults.timesheets,
      leaveAccounts: Array.isArray(body.leaveAccounts)
        ? body.leaveAccounts
        : defaults.leaveAccounts,
      leaveRequests: Array.isArray(body.leaveRequests)
        ? body.leaveRequests
        : defaults.leaveRequests,
      symbols: Array.isArray(body.symbols) ? body.symbols : defaults.symbols,
      settings: body.settings ?? defaults.settings,
      currentUserFullName: body.currentUserFullName || '',
    });

    const filename = `BangchamcongkhoaCLSnam${year}.xlsx`;
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  } catch (err) {
    console.error('Vercel annual Excel export error:', err);
    res.status(500).json({ error: 'Không thể tạo sổ chấm công cả năm' });
  }
}
