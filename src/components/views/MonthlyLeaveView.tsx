import React, { useMemo, useState } from 'react';
import { CalendarCheck, Check, Info, Save } from 'lucide-react';
import { AppDatabase, DailyCellMap, MonthlyTimesheet } from '../../types/hr';
import {
  findHolidayForDay,
  getDaysInMonth,
  getWeekdayShortVi,
  isWeekendDay,
  resolveAttendanceSymbol,
  summarizeEmployeeMonth,
} from '../../utils/attendanceEngine';

interface MonthlyLeaveViewProps {
  db: AppDatabase;
  year: number;
  month: number;
  currentUserFullName: string;
  onChangeYearMonth: (year: number, month: number) => void;
  onSaveTimesheet: (year: number, month: number, sheet: MonthlyTimesheet) => Promise<void>;
}

const LEAVE_SYMBOLS = ['P', '1/2P', 'X/2 + 1/2P', '1/2P + 1/2NB', '1/2T + 1/2P'];

export const MonthlyLeaveView: React.FC<MonthlyLeaveViewProps> = ({
  db,
  year,
  month,
  currentUserFullName,
  onChangeYearMonth,
  onSaveTimesheet,
}) => {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  const daysInMonth = getDaysInMonth(year, month);
  const storedSheet = db.timesheets[key];

  const [roomFilter, setRoomFilter] = useState('Tất cả');
  const [selectedBrush, setSelectedBrush] = useState<string>('P');
  const [draftRows, setDraftRows] = useState<Record<string, DailyCellMap> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const currentRows = draftRows ?? storedSheet?.rows ?? {};

  const rooms = useMemo(() => {
    const set = new Set(db.settings.rooms);
    db.employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [db.settings.rooms, db.employees]);

  const visibleEmployees = useMemo(() => {
    return db.employees.filter((e) => {
      if (roomFilter !== 'Tất cả' && e.room !== roomFilter) return false;
      if (e.status === 'Nghỉ việc') {
        const hasHistory = currentRows[e.id] && Object.keys(currentRows[e.id]).length > 0;
        if (!hasHistory) return false;
      }
      return true;
    });
  }, [db.employees, roomFilter, currentRows]);

  const handleToggleDayLeave = (empId: string, day: number) => {
    const empRow = { ...(currentRows[empId] || {}) };
    const existing = empRow[String(day)] || '';
    const resolved = resolveAttendanceSymbol(existing, db.symbols, { allowInactiveForHistory: true });
    const hasLeave = resolved.symbol && resolved.symbol.components.leaveDays > 0;

    if (selectedBrush === 'CLEAR') {
      // Restore to 'X' on weekdays or clear on weekends
      if (isWeekendDay(year, month, day)) {
        delete empRow[String(day)];
      } else {
        empRow[String(day)] = 'X';
      }
    } else if (hasLeave && existing === selectedBrush) {
      // Toggle off back to X / empty
      if (isWeekendDay(year, month, day)) {
        delete empRow[String(day)];
      } else {
        empRow[String(day)] = 'X';
      }
    } else {
      empRow[String(day)] = selectedBrush;
    }

    setDraftRows({ ...currentRows, [empId]: empRow });
    setDirty(true);
    setNotice(null);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTimesheet(year, month, {
        year,
        month,
        isConfirmed: storedSheet?.isConfirmed ?? false,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUserFullName,
        rows: currentRows,
      });
      setDraftRows(null);
      setDirty(false);
      setNotice(`Đã lưu & đồng bộ chấm phép tháng ${String(month).padStart(2, '0')}/${year} vào bảng chấm công.`);
    } finally {
      setSaving(false);
    }
  };

  const totalLeaveInMonth = useMemo(() => {
    return visibleEmployees.reduce((acc, emp) => {
      const sum = summarizeEmployeeMonth(currentRows[emp.id], daysInMonth, db.symbols);
      return acc + sum.totalLeaveDays;
    }, 0);
  }, [visibleEmployees, currentRows, daysInMonth, db.symbols]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={year}
            onChange={(e) => {
              setDraftRows(null);
              setDirty(false);
              onChangeYearMonth(Number(e.target.value), month);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
          >
            {[2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                Năm {y}
              </option>
            ))}
          </select>

          <select
            value={month}
            onChange={(e) => {
              setDraftRows(null);
              setDirty(false);
              onChangeYearMonth(year, Number(e.target.value));
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>

          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            {rooms.map((r) => (
              <option key={r} value={r}>
                {r === 'Tất cả' ? 'Tất cả phòng' : r}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-slate-600">
            Tổng phép tháng {month}:{' '}
            <strong className="text-sm text-sky-900 tabular-nums">
              {Math.round(totalLeaveInMonth * 100) / 100} ngày
            </strong>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !dirty}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Đang lưu...' : 'Lưu chấm phép'}
          </button>
        </div>
      </div>

      {/* Brush Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600">Chọn ký hiệu chấm phép nhanh:</span>
          {LEAVE_SYMBOLS.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedBrush(code)}
              className={`font-mono-tabular rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedBrush === code
                  ? 'border-sky-800 bg-sky-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {code}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setSelectedBrush('CLEAR')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedBrush === 'CLEAR'
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Trả về đi làm (X)
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <Info className="h-3.5 w-3.5 text-sky-700" />
          Nhấn trực tiếp vào ô ngày để chấm/gỡ ký hiệu phép (tự động đồng bộ bảng chấm công).
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900">
          <Check className="h-4 w-4 text-teal-700" />
          {notice}
        </div>
      )}

      {/* Grid focused on Leave Days */}
      <div className="grid-scroll max-h-[620px] overflow-auto rounded-xl border border-slate-300 bg-white shadow-xs">
        <table className="border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-30 bg-[#0F3D73] text-white">
            <tr>
              <th className="sticky left-0 z-40 w-[44px] min-w-[44px] border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-2 py-2.5 text-center">
                STT
              </th>
              <th className="sticky left-[44px] z-40 w-[200px] min-w-[200px] border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-3 py-2.5 text-left">
                Họ và tên
              </th>
              <th className="sticky left-[244px] z-40 w-[150px] min-w-[150px] border-b border-r-2 border-[#1E4F8A] bg-[#0F3D73] px-3 py-2.5 text-left">
                Phòng
              </th>
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                const dow = getWeekdayShortVi(year, month, d);
                const hol = findHolidayForDay(year, month, d, db.holidays);
                return (
                  <th
                    key={d}
                    className={`w-[48px] min-w-[48px] border-b border-r border-[#1E4F8A] px-1 py-1.5 text-center ${
                      hol
                        ? 'bg-amber-600 text-white'
                        : dow === 'CN'
                          ? 'bg-rose-700 text-white'
                          : dow === 'T7'
                            ? 'bg-amber-700 text-white'
                            : 'bg-[#164C8C] text-white'
                    }`}
                  >
                    <div className="text-[10px] font-normal opacity-85">{dow}</div>
                    <div className="font-bold tabular-nums">{d}</div>
                  </th>
                );
              })}
              <th className="min-w-[82px] border-b border-l-2 border-[#1E4F8A] bg-teal-700 px-3 py-2 text-right font-semibold text-white">
                Tổng phép
              </th>
            </tr>
          </thead>

          <tbody>
            {visibleEmployees.map((emp, idx) => {
              const cells = currentRows[emp.id] || {};
              const sum = summarizeEmployeeMonth(cells, daysInMonth, db.symbols);
              const stripeBg = idx % 2 === 1 ? 'bg-slate-100/75' : 'bg-white';
              return (
                <tr key={emp.id} className="group hover:bg-sky-50/80">
                  <td
                    className={`sticky left-0 z-20 border-b border-r border-slate-300 ${stripeBg} px-2 py-2 text-center font-medium text-slate-600 tabular-nums group-hover:bg-sky-50`}
                  >
                    {idx + 1}
                  </td>
                  <td
                    className={`sticky left-[44px] z-20 border-b border-r border-slate-300 ${stripeBg} px-3 py-2 font-semibold text-slate-900 group-hover:bg-sky-50`}
                  >
                    <div className="truncate max-w-[180px]">{emp.fullName}</div>
                  </td>
                  <td
                    className={`sticky left-[244px] z-20 border-b border-r-2 border-slate-300 ${stripeBg} px-3 py-2 text-slate-700 group-hover:bg-sky-50`}
                  >
                    <div className="truncate max-w-[135px]">
                      {emp.room.replace(/^Phòng\s+/i, '')}
                    </div>
                  </td>
                  {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                    const raw = cells[String(d)] || '';
                    const res = resolveAttendanceSymbol(raw, db.symbols, {
                      allowInactiveForHistory: true,
                    });
                    const leaveWeight = res.symbol?.components.leaveDays ?? 0;
                    const isLeave = leaveWeight > 0;
                    const dow = getWeekdayShortVi(year, month, d);

                    return (
                      <td
                        key={d}
                        onClick={() => handleToggleDayLeave(emp.id, d)}
                        title={
                          raw
                            ? `${raw} (${res.symbol?.name || 'Ký hiệu'}) — Nhấn để cập nhật`
                            : 'Nhấn để chấm phép'
                        }
                        className={`font-mono-tabular h-[38px] cursor-pointer border-b border-r border-slate-300 px-0.5 text-center text-[11px] transition-colors ${
                          isLeave
                            ? 'bg-sky-100 font-bold text-sky-900 ring-1 ring-inset ring-sky-500'
                            : dow === 'CN'
                              ? 'bg-rose-50/60 text-slate-400'
                              : dow === 'T7'
                                ? 'bg-amber-50/45 text-slate-400'
                                : `${stripeBg} text-slate-400 hover:bg-sky-50`
                        }`}
                      >
                        {isLeave ? raw : raw ? '·' : ''}
                      </td>
                    );
                  })}
                  <td className="border-b border-l-2 border-slate-300 bg-sky-50/80 px-3 py-2 text-right font-bold text-sky-900 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      {sum.totalLeaveDays > 0 && <CalendarCheck className="h-3.5 w-3.5 text-sky-700" />}
                      {sum.totalLeaveDays}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
