import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  Check,
  Copy,
  Download,
  Eraser,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  AppDatabase,
  DailyCellMap,
  MonthlyTimesheet,
  NavSectionId,
} from '../../types/hr';
import {
  findHolidayForDay,
  getDaysInMonth,
  isWeekendDay,
} from '../../utils/attendanceEngine';
import { exportMonthlyTimesheetToExcel } from '../../utils/excelService';
import { SpreadsheetGrid } from '../SpreadsheetGrid';

interface TimesheetViewProps {
  db: AppDatabase;
  year: number;
  month: number;
  currentUserFullName: string;
  onChangeYearMonth: (year: number, month: number) => void;
  onSaveTimesheet: (year: number, month: number, sheet: MonthlyTimesheet) => Promise<void>;
  onNavigate: (section: NavSectionId) => void;
}

export const TimesheetView: React.FC<TimesheetViewProps> = ({
  db,
  year,
  month,
  currentUserFullName,
  onChangeYearMonth,
  onSaveTimesheet,
  onNavigate,
}) => {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const daysInMonth = getDaysInMonth(year, month);

  const [roomFilter, setRoomFilter] = useState('Tất cả');
  const [employeeFilter, setEmployeeFilter] = useState('Tất cả');
  const [draftRows, setDraftRows] = useState<Record<string, DailyCellMap> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [batchSymbol, setBatchSymbol] = useState('X');

  const gridActionRef = useRef<{
    undo: () => void;
    redo: () => void;
    fillSelection: (value: string) => void;
    clearSelection: () => void;
    copySelection: () => void;
    getSelectionInfo: () => { count: number; rangeLabel: string };
  } | null>(null);

  const storedSheet = db.timesheets[key];
  const currentRows = draftRows ?? storedSheet?.rows ?? {};
  const draftStorageKey = `cls_ts_draft_${key}`;
  const [recoveredDraftAt, setRecoveredDraftAt] = useState<string | null>(null);

  // Restore unsaved local draft if browser reloaded before saving
  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt: string; rows: Record<string, DailyCellMap> };
        if (parsed?.rows && typeof parsed.rows === 'object') {
          setDraftRows(parsed.rows);
          setDirty(true);
          setRecoveredDraftAt(parsed.savedAt || null);
          return;
        }
      }
    } catch {
      // ignore corrupted draft
    }
    setDraftRows(null);
    setDirty(false);
    setRecoveredDraftAt(null);
  }, [draftStorageKey]);

  // Persist unsaved edits locally as safety net
  useEffect(() => {
    if (!dirty || !draftRows) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ savedAt: new Date().toISOString(), rows: draftRows })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [dirty, draftRows, draftStorageKey]);

  // Warn user if closing tab with unsaved timesheet edits
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const clearLocalDraft = () => {
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // ignore
    }
    setDraftRows(null);
    setDirty(false);
    setRecoveredDraftAt(null);
  };

  const handleSelectPeriod = (nextYear: number, nextMonth: number) => {
    setSaveNotice(null);
    onChangeYearMonth(nextYear, nextMonth);
  };

  const rooms = useMemo(() => {
    const set = new Set(db.settings.rooms);
    db.employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [db.settings.rooms, db.employees]);

  const visibleEmployees = useMemo(() => {
    return db.employees.filter((e) => {
      if (roomFilter !== 'Tất cả' && e.room !== roomFilter) return false;
      if (employeeFilter !== 'Tất cả' && e.id !== employeeFilter) return false;
      // Show active employees, or inactive employees who have historical data in this month
      if (e.status === 'Nghỉ việc') {
        const hasHistory = currentRows[e.id] && Object.keys(currentRows[e.id]).length > 0;
        if (!hasHistory && e.endDate) {
          const endY = Number(e.endDate.split('-')[0]);
          const endM = Number(e.endDate.split('-')[1]);
          if (year > endY || (year === endY && month > endM)) return false;
        }
      }
      return true;
    });
  }, [db.employees, roomFilter, employeeFilter, currentRows, year, month]);

  const handleCreateOrPrefillMonth = () => {
    const nextRows: Record<string, DailyCellMap> = { ...currentRows };
    for (const emp of visibleEmployees) {
      if (emp.status === 'Nghỉ việc') continue;
      const existing = { ...(nextRows[emp.id] || {}) };
      for (let d = 1; d <= daysInMonth; d++) {
        if (existing[String(d)]) continue;
        const hol = findHolidayForDay(year, month, d, db.holidays);
        if (hol) {
          existing[String(d)] = 'LT';
        } else if (!isWeekendDay(year, month, d)) {
          existing[String(d)] = 'X';
        }
      }
      nextRows[emp.id] = existing;
    }
    setDraftRows(nextRows);
    setDirty(true);
    setSaveNotice(
      `Đã tạo khung chấm công tự động tháng ${month}/${year} (Ngày thường = X, Ngày lễ = LT). Hãy nhấn "Lưu bảng" để ghi dữ liệu.`
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sheetPayload: MonthlyTimesheet = {
        year,
        month,
        isConfirmed: storedSheet?.isConfirmed ?? false,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUserFullName,
        rows: currentRows,
      };
      await onSaveTimesheet(year, month, sheetPayload);
      clearLocalDraft();
      setSaveNotice(`Đã lưu bảng chấm công Tháng ${String(month).padStart(2, '0')}/${year} thành công.`);
    } finally {
      setSaving(false);
    }
  };

  const activeSymbols = useMemo(() => db.symbols.filter((s) => s.isActive), [db.symbols]);
  const quickSymbols = useMemo(
    () => activeSymbols.filter((s) => ['X', 'X/2', 'P', '1/2P', 'X/2 + 1/2P', 'NB', 'LT', 'CT', 'H', 'Ô', 'KL'].includes(s.code)),
    [activeSymbols]
  );

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={year}
              onChange={(e) => handleSelectPeriod(Number(e.target.value), month)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  Năm {y}
                </option>
              ))}
            </select>

            <select
              value={month}
              onChange={(e) => handleSelectPeriod(year, Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  Tháng {String(m).padStart(2, '0')} ({getDaysInMonth(year, m)} ngày)
                </option>
              ))}
            </select>

            <select
              value={roomFilter}
              onChange={(e) => {
                setRoomFilter(e.target.value);
                setEmployeeFilter('Tất cả');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              {rooms.map((r) => (
                <option key={r} value={r}>
                  {r === 'Tất cả' ? 'Tất cả phòng' : r}
                </option>
              ))}
            </select>

            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="max-w-[210px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
            >
              <option value="Tất cả">Tất cả nhân viên</option>
              {db.employees
                .filter((e) => roomFilter === 'Tất cả' || e.room === roomFilter)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName}
                  </option>
                ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCreateOrPrefillMonth}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-600 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" />
              Tạo bảng chấm công
            </button>

            <button
              type="button"
              onClick={() => onNavigate('excel-import')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Upload className="h-4 w-4 text-sky-700" />
              Nhập Excel
            </button>

            <button
              type="button"
              onClick={() =>
                void exportMonthlyTimesheetToExcel(
                  year,
                  month,
                  visibleEmployees,
                  {
                    year,
                    month,
                    isConfirmed: storedSheet?.isConfirmed ?? false,
                    updatedAt: storedSheet?.updatedAt ?? '',
                    updatedBy: currentUserFullName,
                    rows: currentRows,
                  },
                  db.symbols,
                  db.settings,
                  currentUserFullName
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-4 w-4 text-teal-700" />
              Xuất Excel
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-4 w-4 text-slate-600" />
              In bảng
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap ${
                dirty ? 'bg-sky-900 hover:bg-sky-800' : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <Save className="h-4 w-4" />
              {saving ? 'Đang lưu...' : dirty ? 'Lưu thay đổi' : 'Lưu bảng'}
            </button>
          </div>
        </div>

        {/* Spreadsheet Action Strip (Undo/Redo, Batch Fill, Clipboard Shortcuts) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => gridActionRef.current?.undo()}
              disabled={!canUndo}
              title="Hoàn tác (Ctrl+Z)"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo
            </button>
            <button
              type="button"
              onClick={() => gridActionRef.current?.redo()}
              disabled={!canRedo}
              title="Làm lại (Ctrl+Y)"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5" />
              Redo
            </button>
            <button
              type="button"
              onClick={() => gridActionRef.current?.copySelection()}
              title="Sao chép vùng chọn (Ctrl+C)"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
            <button
              type="button"
              onClick={() => gridActionRef.current?.clearSelection()}
              title="Xóa vùng chọn (Delete)"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              <Eraser className="h-3.5 w-3.5" />
              Xóa ô chọn
            </button>

            <span className="mx-1 h-4 w-px bg-slate-200" />

            {/* Batch Fill */}
            <div className="flex items-center gap-1.5">
              <select
                value={batchSymbol}
                onChange={(e) => setBatchSymbol(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
              >
                {activeSymbols.map((s) => (
                  <option key={s.id} value={s.code}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => gridActionRef.current?.fillSelection(batchSymbol)}
                className="rounded-md bg-sky-800 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-900 whitespace-nowrap"
              >
                Điền vùng chọn
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            <span>Hỗ trợ kéo chọn, Ctrl+C / Ctrl+V từ Excel & Google Sheets, Ctrl+Z/Y, phím mũi tên/Tab/Enter.</span>
          </div>
        </div>

        {/* Quick Symbol Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
          <span className="mr-1 text-xs font-semibold text-slate-500">Điền nhanh:</span>
          {quickSymbols.map((sym) => (
            <button
              key={sym.id}
              type="button"
              onClick={() => gridActionRef.current?.fillSelection(sym.code)}
              title={`${sym.code}: ${sym.name}`}
              className="font-mono-tabular rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 hover:border-sky-400 hover:bg-sky-50 hover:text-sky-900"
            >
              {sym.code}
            </button>
          ))}
        </div>
      </div>

      {dirty && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          <span>
            {recoveredDraftAt
              ? `Đã khôi phục bản nháp chưa lưu trên trình duyệt (${new Date(recoveredDraftAt).toLocaleString('vi-VN')}). Nhấn "Lưu thay đổi" để lưu lên hệ thống.`
              : 'Có thay đổi chưa lưu lên máy chủ (đã tự động lưu nháp an toàn trên trình duyệt).'}
          </span>
          <button
            type="button"
            onClick={clearLocalDraft}
            className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Hủy nháp, lấy bản đã lưu
          </button>
        </div>
      )}

      {saveNotice && (
        <div className="no-print flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <Check className="h-4 w-4 text-teal-700" />
          {saveNotice}
        </div>
      )}

      {/* Print Header */}
      <div className="hidden print-only mb-4 text-center">
        <div className="text-xs font-semibold uppercase">{db.settings.hospitalName}</div>
        <div className="text-base font-bold uppercase">
          BẢNG CHẤM CÔNG THÁNG {String(month).padStart(2, '0')} NĂM {year} -{' '}
          {db.settings.departmentName.toUpperCase()}
        </div>
      </div>

      {/* Main Spreadsheet Grid */}
      <SpreadsheetGrid
        year={year}
        month={month}
        daysInMonth={daysInMonth}
        employees={visibleEmployees}
        rows={currentRows}
        symbols={db.symbols}
        holidays={db.holidays}
        externalActionRef={gridActionRef}
        onUndoRedoStateChange={(u, r) => {
          setCanUndo(u);
          setCanRedo(r);
        }}
        onChangeRows={(nextRows) => {
          setDraftRows(nextRows);
          setDirty(true);
          setSaveNotice(null);
        }}
      />
    </div>
  );
};
