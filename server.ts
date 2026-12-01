import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createInitialDatabase } from './src/data/seedData.ts';
import {
  generateAnnualExcelBuffer,
  generateMonthlyExcelBuffer,
} from './server/excelExport.ts';
import {
  createSnapshotSync,
  deleteSnapshot,
  getStorageStatus,
  mutateDb,
  readDb,
  readSnapshotEnvelope,
  restoreFromSnapshot,
} from './server/storageService.ts';
import type {
  AppDatabase,
  AttendanceSymbol,
  Employee,
  HolidayItem,
  LeaveAccount,
  LeaveRequest,
  MonthlyTimesheet,
  SystemSettings,
  AppUser,
} from './src/types/hr.ts';

const PORT = 3000;

function getActor(req: express.Request, fallback = 'Quản trị viên'): string {
  const raw = req.headers['x-actor-name'];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return decodeURIComponent(raw.trim());
    } catch {
      return raw.trim();
    }
  }
  return fallback;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Ensure DB exists on boot
  readDb();

  // Bootstrap endpoint
  app.get('/api/bootstrap', (_req, res) => {
    const db = readDb();
    res.json(db);
  });

  // Storage health, snapshots & audit logs
  app.get('/api/storage/status', (_req, res) => {
    res.json(getStorageStatus());
  });

  app.post('/api/storage/snapshots', (req, res) => {
    const body = req.body as { reason?: string };
    const actor = getActor(req);
    const reason = body?.reason?.trim() || `Sao lưu thủ công bởi ${actor}`;
    const snap = createSnapshotSync(reason);
    res.json({ snapshot: snap, status: getStorageStatus() });
  });

  app.post('/api/storage/snapshots/:id/restore', async (req, res) => {
    const actor = getActor(req);
    const restored = await restoreFromSnapshot(req.params.id, actor);
    if (!restored) {
      return res.status(404).json({ error: 'Không tìm thấy bản sao lưu hợp lệ' });
    }
    res.json({ db: restored, status: getStorageStatus() });
  });

  app.get('/api/storage/snapshots/:id/download', (req, res) => {
    const envelope = readSnapshotEnvelope(req.params.id);
    if (!envelope) {
      return res.status(404).json({ error: 'Không tìm thấy bản sao lưu' });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${envelope.id}.json"`);
    res.send(JSON.stringify(envelope.db, null, 2));
  });

  app.delete('/api/storage/snapshots/:id', (req, res) => {
    const ok = deleteSnapshot(req.params.id);
    if (!ok) {
      return res.status(404).json({ error: 'Không tìm thấy bản sao lưu' });
    }
    res.json(getStorageStatus());
  });

  // Update system settings & leave policy
  app.put('/api/settings', async (req, res) => {
    const nextSettings = req.body as SystemSettings;
    if (!nextSettings || !nextSettings.hospitalName) {
      return res.status(400).json({ error: 'Dữ liệu cài đặt không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        db.settings = nextSettings;
        return { result: db.settings };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật cài đặt',
        target: 'Hệ thống & Quy tắc phép',
        detail: `${nextSettings.hospitalName} - ${nextSettings.departmentName} (Năm ${nextSettings.activeYear})`,
      }
    );
    res.json(result);
  });

  // Symbols CRUD
  app.post('/api/symbols', async (req, res) => {
    const symbol = req.body as AttendanceSymbol;
    if (!symbol?.code || !symbol?.name) {
      return res.status(400).json({ error: 'Mã và tên ký hiệu là bắt buộc' });
    }
    const current = readDb();
    const exists = current.symbols.some(
      (s) => s.code.trim().toUpperCase() === symbol.code.trim().toUpperCase()
    );
    if (exists) {
      return res.status(409).json({ error: `Ký hiệu "${symbol.code}" đã tồn tại` });
    }
    const { result } = await mutateDb(
      (db) => {
        db.symbols.push(symbol);
        return { result: db.symbols };
      },
      {
        actor: getActor(req),
        action: 'Thêm ký hiệu chấm công',
        target: symbol.code,
        detail: symbol.name,
      }
    );
    res.json(result);
  });

  app.put('/api/symbols/:id', async (req, res) => {
    const { id } = req.params;
    const updated = req.body as AttendanceSymbol;
    const current = readDb();
    if (!current.symbols.some((s) => s.id === id)) {
      return res.status(404).json({ error: 'Không tìm thấy ký hiệu' });
    }
    const { result } = await mutateDb(
      (db) => {
        const idx = db.symbols.findIndex((s) => s.id === id);
        if (idx !== -1) {
          db.symbols[idx] = { ...db.symbols[idx], ...updated, id };
        }
        return { result: db.symbols };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật ký hiệu',
        target: updated.code || id,
        detail: updated.name || 'Cập nhật thông số ký hiệu',
      }
    );
    res.json(result);
  });

  app.put('/api/symbols', async (req, res) => {
    const list = req.body as AttendanceSymbol[];
    if (!Array.isArray(list)) {
      return res.status(400).json({ error: 'Danh sách ký hiệu không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        db.symbols = list;
        return { result: db.symbols };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật danh mục ký hiệu',
        target: 'KH',
        detail: `Tổng ${list.length} ký hiệu`,
      }
    );
    res.json(result);
  });

  // Employees CRUD + bulk import
  app.post('/api/employees', async (req, res) => {
    const emp = req.body as Employee;
    if (!emp?.fullName || !emp?.code) {
      return res.status(400).json({ error: 'Mã và họ tên nhân viên là bắt buộc' });
    }
    const current = readDb();
    const dup = current.employees.some(
      (e) => e.code.trim().toUpperCase() === emp.code.trim().toUpperCase()
    );
    if (dup) {
      return res.status(409).json({ error: `Mã nhân viên "${emp.code}" đã tồn tại` });
    }
    const { result } = await mutateDb(
      (db) => {
        db.employees.push(emp);
        if (emp.room && !db.settings.rooms.includes(emp.room)) {
          db.settings.rooms.push(emp.room);
        }
        const activeYear = db.settings.activeYear;
        if (!db.leaveAccounts.some((a) => a.employeeId === emp.id && a.year === activeYear)) {
          db.leaveAccounts.push({
            id: `la-${activeYear}-${emp.id}`,
            employeeId: emp.id,
            year: activeYear,
            leaveStartDate: emp.leaveStartDate || emp.hireDate,
            standardDays: db.settings.leavePolicy.standardAnnualDays,
            entitledDays: emp.entitledLeaveDays,
            carryOverFromPrevYear: emp.carryOverLeaveDays || 0,
            adjustmentIncrease: 0,
            adjustmentDecrease: 0,
          });
        }
        return {
          result: {
            employees: db.employees,
            leaveAccounts: db.leaveAccounts,
            settings: db.settings,
          },
        };
      },
      {
        actor: getActor(req),
        action: 'Thêm nhân viên',
        target: `${emp.code} - ${emp.fullName}`,
        detail: `${emp.room} · ${emp.position}`,
      }
    );
    res.json(result);
  });

  app.put('/api/employees/:id', async (req, res) => {
    const { id } = req.params;
    const updated = req.body as Employee;
    const current = readDb();
    if (!current.employees.some((e) => e.id === id)) {
      return res.status(404).json({ error: 'Không tìm thấy nhân viên' });
    }
    const { result } = await mutateDb(
      (db) => {
        const idx = db.employees.findIndex((e) => e.id === id);
        if (idx !== -1) {
          db.employees[idx] = { ...db.employees[idx], ...updated, id };
        }
        if (updated.room && !db.settings.rooms.includes(updated.room)) {
          db.settings.rooms.push(updated.room);
        }
        const activeYear = db.settings.activeYear;
        const accIdx = db.leaveAccounts.findIndex(
          (a) => a.employeeId === id && a.year === activeYear
        );
        if (accIdx !== -1) {
          db.leaveAccounts[accIdx] = {
            ...db.leaveAccounts[accIdx],
            entitledDays: updated.entitledLeaveDays,
            carryOverFromPrevYear: updated.carryOverLeaveDays,
            leaveStartDate: updated.leaveStartDate || updated.hireDate,
          };
        }
        return {
          result: {
            employees: db.employees,
            leaveAccounts: db.leaveAccounts,
            settings: db.settings,
          },
        };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật hồ sơ nhân viên',
        target: `${updated.code} - ${updated.fullName}`,
        detail: `Trạng thái: ${updated.status}, Phép năm: ${updated.entitledLeaveDays}`,
      }
    );
    res.json(result);
  });

  app.post('/api/employees/bulk', async (req, res) => {
    const { employees: incoming, replaceAll } = req.body as {
      employees: Employee[];
      replaceAll?: boolean;
    };
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Danh sách nhân viên không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        if (replaceAll) {
          db.employees = incoming;
        } else {
          for (const emp of incoming) {
            const existingIdx = db.employees.findIndex(
              (e) =>
                e.code.trim().toUpperCase() === emp.code.trim().toUpperCase() ||
                e.fullName.trim().toLowerCase() === emp.fullName.trim().toLowerCase()
            );
            if (existingIdx !== -1) {
              db.employees[existingIdx] = {
                ...db.employees[existingIdx],
                ...emp,
                id: db.employees[existingIdx].id,
              };
            } else {
              db.employees.push(emp);
            }
          }
        }
        for (const emp of db.employees) {
          if (emp.room && !db.settings.rooms.includes(emp.room)) {
            db.settings.rooms.push(emp.room);
          }
          const activeYear = db.settings.activeYear;
          if (!db.leaveAccounts.some((a) => a.employeeId === emp.id && a.year === activeYear)) {
            db.leaveAccounts.push({
              id: `la-${activeYear}-${emp.id}`,
              employeeId: emp.id,
              year: activeYear,
              leaveStartDate: emp.leaveStartDate || emp.hireDate,
              standardDays: db.settings.leavePolicy.standardAnnualDays,
              entitledDays: emp.entitledLeaveDays,
              carryOverFromPrevYear: emp.carryOverLeaveDays || 0,
              adjustmentIncrease: 0,
              adjustmentDecrease: 0,
            });
          }
        }
        return {
          result: {
            employees: db.employees,
            leaveAccounts: db.leaveAccounts,
            settings: db.settings,
          },
        };
      },
      {
        actor: getActor(req),
        action: 'Nhập hàng loạt nhân viên',
        target: 'Danh sách nhân viên',
        detail: `Cập nhật ${incoming.length} hồ sơ nhân viên`,
      },
      `Trước khi nhập ${incoming.length} nhân viên`
    );
    res.json(result);
  });

  // Save monthly timesheet
  app.put('/api/timesheets/:year/:month', async (req, res) => {
    const year = Number(req.params.year);
    const month = Number(req.params.month);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const sheet = req.body as MonthlyTimesheet;
    if (!sheet || typeof sheet.rows !== 'object') {
      return res.status(400).json({ error: 'Dữ liệu bảng chấm công không hợp lệ' });
    }
    const actor = getActor(req, sheet.updatedBy || 'Chấm công viên');
    const rowCount = Object.keys(sheet.rows).length;
    const { result } = await mutateDb(
      (db) => {
        db.timesheets[key] = {
          ...sheet,
          year,
          month,
          updatedBy: actor,
          updatedAt: new Date().toISOString(),
        };
        return { result: db.timesheets[key] };
      },
      {
        actor,
        action: 'Lưu bảng chấm công',
        target: `Tháng ${String(month).padStart(2, '0')}/${year}`,
        detail: `Đã ghi công cho ${rowCount} nhân viên`,
      }
    );
    res.json(result);
  });

  // Bulk Excel import commit
  app.post('/api/import-excel', async (req, res) => {
    const payload = req.body as {
      employees?: Employee[];
      timesheets?: Record<string, MonthlyTimesheet>;
      leaveAccounts?: LeaveAccount[];
      symbols?: AttendanceSymbol[];
      replaceExistingEmployees?: boolean;
    };

    const importedMonths = payload.timesheets ? Object.keys(payload.timesheets).join(', ') : '';
    const { db } = await mutateDb(
      (dbState) => {
        if (Array.isArray(payload.symbols) && payload.symbols.length > 0) {
          for (const sym of payload.symbols) {
            const idx = dbState.symbols.findIndex(
              (s) => s.code.trim().toUpperCase() === sym.code.trim().toUpperCase()
            );
            if (idx === -1) {
              dbState.symbols.push(sym);
            }
          }
        }

        if (Array.isArray(payload.employees) && payload.employees.length > 0) {
          if (payload.replaceExistingEmployees) {
            dbState.employees = payload.employees;
          } else {
            for (const emp of payload.employees) {
              const idx = dbState.employees.findIndex(
                (e) =>
                  e.id === emp.id ||
                  e.fullName.trim().toLowerCase() === emp.fullName.trim().toLowerCase()
              );
              if (idx !== -1) {
                dbState.employees[idx] = {
                  ...dbState.employees[idx],
                  ...emp,
                  id: dbState.employees[idx].id,
                };
              } else {
                dbState.employees.push(emp);
              }
            }
          }
          for (const emp of dbState.employees) {
            if (emp.room && !dbState.settings.rooms.includes(emp.room)) {
              dbState.settings.rooms.push(emp.room);
            }
          }
        }

        if (Array.isArray(payload.leaveAccounts) && payload.leaveAccounts.length > 0) {
          for (const acc of payload.leaveAccounts) {
            const idx = dbState.leaveAccounts.findIndex(
              (a) => a.employeeId === acc.employeeId && a.year === acc.year
            );
            if (idx !== -1) {
              dbState.leaveAccounts[idx] = {
                ...dbState.leaveAccounts[idx],
                ...acc,
                id: dbState.leaveAccounts[idx].id,
              };
            } else {
              dbState.leaveAccounts.push(acc);
            }
          }
        }

        if (payload.timesheets && typeof payload.timesheets === 'object') {
          for (const [key, sheet] of Object.entries(payload.timesheets)) {
            const existing = dbState.timesheets[key];
            if (existing) {
              dbState.timesheets[key] = {
                ...sheet,
                rows: { ...existing.rows, ...sheet.rows },
                updatedAt: new Date().toISOString(),
              };
            } else {
              dbState.timesheets[key] = {
                ...sheet,
                updatedAt: new Date().toISOString(),
              };
            }
          }
        }
        return { result: true };
      },
      {
        actor: getActor(req),
        action: 'Nhập dữ liệu Excel',
        target: importedMonths || 'Dữ liệu nhân sự / phép',
        detail: `NV: ${payload.employees?.length ?? 0}, Bảng công: ${
          payload.timesheets ? Object.keys(payload.timesheets).length : 0
        }, Phép: ${payload.leaveAccounts?.length ?? 0}`,
      },
      `Trước khi nhập Excel (${importedMonths || 'nhân sự'})`
    );

    res.json(db);
  });

  // Update leave accounts (single or bulk)
  app.put('/api/leave-accounts', async (req, res) => {
    const accounts = req.body as LeaveAccount[];
    if (!Array.isArray(accounts)) {
      return res.status(400).json({ error: 'Dữ liệu tài khoản phép không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        for (const acc of accounts) {
          const idx = db.leaveAccounts.findIndex(
            (a) => a.employeeId === acc.employeeId && a.year === acc.year
          );
          if (idx !== -1) {
            db.leaveAccounts[idx] = acc;
          } else {
            db.leaveAccounts.push(acc);
          }
        }
        return { result: db.leaveAccounts };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật quỹ phép năm',
        target: `${accounts.length} tài khoản phép`,
        detail: accounts[0]?.adjustmentReason || 'Điều chỉnh số ngày phép / chuyển tồn',
      }
    );
    res.json(result);
  });

  // Leave Requests CRUD + approval + sync
  app.post('/api/leave-requests', async (req, res) => {
    const requestItem = req.body as LeaveRequest;
    if (!requestItem?.employeeId || !requestItem?.startDate) {
      return res.status(400).json({ error: 'Thông tin đăng ký nghỉ phép không đầy đủ' });
    }
    const { result } = await mutateDb(
      (db) => {
        db.leaveRequests.unshift(requestItem);
        return { result: db.leaveRequests };
      },
      {
        actor: getActor(req),
        action: 'Tạo đơn nghỉ phép',
        target: `${requestItem.startDate} (${requestItem.symbolCode})`,
        detail: `${requestItem.daysCount} ngày · ${requestItem.reason || 'Nghỉ phép'}`,
      }
    );
    res.json(result);
  });

  app.put('/api/leave-requests/:id', async (req, res) => {
    const { id } = req.params;
    const updated = req.body as Partial<LeaveRequest>;
    const current = readDb();
    if (!current.leaveRequests.some((r) => r.id === id)) {
      return res.status(404).json({ error: 'Không tìm thấy đơn nghỉ phép' });
    }
    const { result } = await mutateDb(
      (db) => {
        const idx = db.leaveRequests.findIndex((r) => r.id === id);
        if (idx !== -1) {
          db.leaveRequests[idx] = { ...db.leaveRequests[idx], ...updated };
        }
        return { result: db.leaveRequests };
      },
      {
        actor: getActor(req, updated.reviewedBy || 'Trưởng khoa'),
        action: 'Cập nhật đơn nghỉ phép',
        target: id,
        detail: updated.status
          ? `Trạng thái: ${updated.status}`
          : updated.syncedToTimesheet
            ? 'Đồng bộ sang bảng chấm công'
            : 'Cập nhật thông tin đơn',
      }
    );
    res.json(result);
  });

  // Holidays CRUD
  app.put('/api/holidays', async (req, res) => {
    const holidays = req.body as HolidayItem[];
    if (!Array.isArray(holidays)) {
      return res.status(400).json({ error: 'Danh sách ngày lễ không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        db.holidays = holidays;
        return { result: db.holidays };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật lịch ngày lễ',
        target: 'Danh mục ngày lễ',
        detail: `Tổng ${holidays.length} ngày lễ trong hệ thống`,
      }
    );
    res.json(result);
  });

  // Users CRUD
  app.put('/api/users', async (req, res) => {
    const users = req.body as AppUser[];
    if (!Array.isArray(users)) {
      return res.status(400).json({ error: 'Danh sách người dùng không hợp lệ' });
    }
    const { result } = await mutateDb(
      (db) => {
        db.users = users;
        return { result: db.users };
      },
      {
        actor: getActor(req),
        action: 'Cập nhật tài khoản người dùng',
        target: 'Quản lý người dùng',
        detail: `Tổng ${users.length} tài khoản`,
      }
    );
    res.json(result);
  });

  // Notifications mark read
  app.put('/api/notifications/read-all', async (_req, res) => {
    const { result } = await mutateDb((db) => {
      db.notifications = db.notifications.map((n) => ({ ...n, read: true }));
      return { result: db.notifications };
    });
    res.json(result);
  });

  // Full DB restore / reset (both create automatic pre-change snapshot)
  app.post('/api/database/restore', async (req, res) => {
    const incoming = req.body as AppDatabase;
    if (!incoming || !incoming.settings || !Array.isArray(incoming.employees)) {
      return res.status(400).json({ error: 'File sao lưu cơ sở dữ liệu không hợp lệ' });
    }
    const { db } = await mutateDb(
      (current) => ({
        nextDb: {
          ...incoming,
          auditLogs: current.auditLogs || incoming.auditLogs || [],
        },
        result: true,
      }),
      {
        actor: getActor(req),
        action: 'Khôi phục dữ liệu từ file JSON',
        target: 'Toàn bộ CSDL',
        detail: `Khôi phục ${incoming.employees.length} nhân viên, ${Object.keys(incoming.timesheets || {}).length} bảng công`,
      },
      'Trước khi khôi phục từ file JSON'
    );
    res.json(db);
  });

  app.post('/api/database/reset-sample', async (req, res) => {
    const { db } = await mutateDb(
      (current) => ({
        nextDb: {
          ...createInitialDatabase(),
          auditLogs: current.auditLogs || [],
        },
        result: true,
      }),
      {
        actor: getActor(req),
        action: 'Khôi phục dữ liệu mẫu ban đầu',
        target: 'Toàn bộ CSDL',
        detail: 'Đặt lại cơ sở dữ liệu về trạng thái mẫu ban đầu',
      },
      'Trước khi khôi phục dữ liệu mẫu'
    );
    res.json(db);
  });

  // Styled Excel Exports (ExcelJS matching hospital template)
  app.post('/api/export/monthly-excel', async (req, res) => {
    try {
      const db = readDb();
      const body = req.body as {
        year?: number;
        month?: number;
        employees?: Employee[];
        timesheet?: MonthlyTimesheet;
        symbols?: AttendanceSymbol[];
        settings?: SystemSettings;
        currentUserFullName?: string;
      };
      const year = Number(body?.year) || db.settings.activeYear;
      const month = Number(body?.month) || db.settings.activeMonth;
      const key = `${year}-${String(month).padStart(2, '0')}`;

      const buffer = await generateMonthlyExcelBuffer({
        year,
        month,
        employees: Array.isArray(body?.employees) ? body.employees : db.employees,
        timesheet: body?.timesheet ?? db.timesheets[key],
        symbols: Array.isArray(body?.symbols) ? body.symbols : db.symbols,
        settings: body?.settings ?? db.settings,
        currentUserFullName: body?.currentUserFullName || '',
      });

      const filename = `BangChamCong_CLS_T${String(month).padStart(2, '0')}_${year}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      console.error('Monthly Excel export error:', err);
      res.status(500).json({ error: 'Không thể tạo file Excel bảng chấm công tháng' });
    }
  });

  app.post('/api/export/annual-excel', async (req, res) => {
    try {
      const db = readDb();
      const body = req.body as {
        year?: number;
        employees?: Employee[];
        timesheets?: Record<string, MonthlyTimesheet>;
        leaveAccounts?: LeaveAccount[];
        leaveRequests?: LeaveRequest[];
        symbols?: AttendanceSymbol[];
        settings?: SystemSettings;
        currentUserFullName?: string;
      };
      const year = Number(body?.year) || db.settings.activeYear;

      const buffer = await generateAnnualExcelBuffer({
        year,
        employees: Array.isArray(body?.employees) ? body.employees : db.employees,
        timesheets: body?.timesheets ?? db.timesheets,
        leaveAccounts: Array.isArray(body?.leaveAccounts) ? body.leaveAccounts : db.leaveAccounts,
        leaveRequests: Array.isArray(body?.leaveRequests) ? body.leaveRequests : db.leaveRequests,
        symbols: Array.isArray(body?.symbols) ? body.symbols : db.symbols,
        settings: body?.settings ?? db.settings,
        currentUserFullName: body?.currentUserFullName || '',
      });

      const filename = `BangchamcongkhoaCLSnam${year}.xlsx`;
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      console.error('Annual Excel export error:', err);
      res.status(500).json({ error: 'Không thể tạo sổ chấm công cả năm' });
    }
  });

  // Vite middleware or static serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CLS Attendance & Leave Server running at http://localhost:${PORT}`);
  });
}

startServer();
