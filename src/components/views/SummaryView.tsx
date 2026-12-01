import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { AppDatabase } from '../../types/hr';
import { getDaysInMonth, round2, summarizeEmployeeMonth } from '../../utils/attendanceEngine';
import {
  exportFullAnnualWorkbookToExcel,
  exportMonthlyTimesheetToExcel,
} from '../../utils/excelService';

interface SummaryViewProps {
  db: AppDatabase;
  year: number;
  month: number;
  currentUserFullName: string;
  onChangeYearMonth: (year: number, month: number) => void;
}

export const SummaryView: React.FC<SummaryViewProps> = ({
  db,
  year,
  month,
  currentUserFullName,
  onChangeYearMonth,
}) => {
  const [scope, setScope] = useState<'month' | 'year'>('month');
  const [roomFilter, setRoomFilter] = useState('Tất cả');

  const rooms = useMemo(() => {
    const set = new Set(db.settings.rooms);
    db.employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [db.settings.rooms, db.employees]);

  const rows = useMemo(() => {
    const filteredEmps = db.employees.filter(
      (e) => roomFilter === 'Tất cả' || e.room === roomFilter
    );

    return filteredEmps.map((emp) => {
      if (scope === 'month') {
        const key = `${year}-${String(month).padStart(2, '0')}`;
        const sheet = db.timesheets[key];
        const sum = summarizeEmployeeMonth(
          sheet?.rows[emp.id],
          getDaysInMonth(year, month),
          db.symbols
        );
        return { emp, sum };
      } else {
        const acc = {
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
          errorDays: [] as number[],
        };
        for (let m = 1; m <= 12; m++) {
          const key = `${year}-${String(m).padStart(2, '0')}`;
          const sheet = db.timesheets[key];
          if (!sheet) continue;
          const mSum = summarizeEmployeeMonth(
            sheet.rows[emp.id],
            getDaysInMonth(year, m),
            db.symbols
          );
          acc.workFullDays += mSum.workFullDays;
          acc.workHalfDays += mSum.workHalfDays;
          acc.totalWorkDays = round2(acc.totalWorkDays + mSum.totalWorkDays);
          acc.leaveFullDays += mSum.leaveFullDays;
          acc.leaveHalfDays += mSum.leaveHalfDays;
          acc.totalLeaveDays = round2(acc.totalLeaveDays + mSum.totalLeaveDays);
          acc.totalCompOffDays = round2(acc.totalCompOffDays + mSum.totalCompOffDays);
          acc.totalUnpaidDays = round2(acc.totalUnpaidDays + mSum.totalUnpaidDays);
          acc.totalHolidayDays = round2(acc.totalHolidayDays + mSum.totalHolidayDays);
          acc.totalBusinessTripDays = round2(acc.totalBusinessTripDays + mSum.totalBusinessTripDays);
          acc.totalStudyDays = round2(acc.totalStudyDays + mSum.totalStudyDays);
          acc.totalSickDays = round2(acc.totalSickDays + mSum.totalSickDays);
          acc.totalFieldTripDays = round2(acc.totalFieldTripDays + mSum.totalFieldTripDays);
          acc.totalPracticeDays = round2(acc.totalPracticeDays + mSum.totalPracticeDays);
          acc.totalOtherPaidDays = round2(acc.totalOtherPaidDays + mSum.totalOtherPaidDays);
          acc.totalPaidEquivalent = round2(acc.totalPaidEquivalent + mSum.totalPaidEquivalent);
          acc.filledDaysCount += mSum.filledDaysCount;
        }
        return { emp, sum: acc };
      }
    });
  }, [db, year, month, scope, roomFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                scope === 'month' ? 'bg-sky-900 text-white' : 'text-slate-600 hover:bg-white'
              }`}
            >
              Theo tháng
            </button>
            <button
              type="button"
              onClick={() => setScope('year')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                scope === 'year' ? 'bg-sky-900 text-white' : 'text-slate-600 hover:bg-white'
              }`}
            >
              Cả năm {year}
            </button>
          </div>

          <select
            value={year}
            onChange={(e) => onChangeYearMonth(Number(e.target.value), month)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
          >
            {[2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                Năm {y}
              </option>
            ))}
          </select>

          {scope === 'month' && (
            <select
              value={month}
              onChange={(e) => onChangeYearMonth(year, Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  Tháng {String(m).padStart(2, '0')}
                </option>
              ))}
            </select>
          )}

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

        <button
          type="button"
          onClick={() => {
            if (scope === 'month') {
              const key = `${year}-${String(month).padStart(2, '0')}`;
              void exportMonthlyTimesheetToExcel(
                year,
                month,
                rows.map((r) => r.emp),
                db.timesheets[key],
                db.symbols,
                db.settings,
                currentUserFullName
              );
            } else {
              void exportFullAnnualWorkbookToExcel(
                year,
                db.employees,
                db.timesheets,
                db.leaveAccounts,
                db.leaveRequests,
                db.symbols,
                db.settings,
                currentUserFullName
              );
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
        >
          <Download className="h-4 w-4" />
          Xuất bảng tổng hợp Excel
        </button>
      </div>

      <div className="grid-scroll overflow-auto rounded-xl border border-slate-300 bg-white shadow-xs">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-20 bg-[#0F3D73] text-white">
            <tr>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-center">STT</th>
              <th className="min-w-[190px] border-b border-r border-[#1E4F8A] px-3 py-3 text-left">
                Họ và tên
              </th>
              <th className="min-w-[135px] border-b border-r border-[#1E4F8A] px-3 py-3 text-left">
                Phòng
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Đi làm (X)
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Nửa ngày
              </th>
              <th className="border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2.5 py-3 text-right font-bold text-white">
                Tổng công làm
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Phép (P)</th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Phép 1/2
              </th>
              <th className="border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2.5 py-3 text-right font-bold text-white">
                Tổng phép
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Nghỉ bù
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Lễ tết</th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Công tác
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Học tập</th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Tuyến/TH
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Ốm/CĐ
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Không lương
              </th>
              <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Khác</th>
              <th className="border-b border-[#1E4F8A] bg-teal-700 px-3 py-3 text-right font-bold text-white">
                Công hưởng lương
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map(({ emp, sum }, idx) => (
              <tr
                key={emp.id}
                className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors"
              >
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-center font-medium text-slate-600 tabular-nums">
                  {idx + 1}
                </td>
                <td className="border-b border-r border-slate-300 px-3 py-2.5 font-semibold text-slate-900">
                  {emp.fullName}
                </td>
                <td className="border-b border-r border-slate-300 px-3 py-2.5 text-slate-700">
                  {emp.room.replace(/^Phòng\s+/i, '')}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.workFullDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.workHalfDays}
                </td>
                <td className="border-b border-r border-slate-300 bg-sky-50/50 px-2.5 py-2.5 text-right font-bold text-slate-900 tabular-nums">
                  {sum.totalWorkDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.leaveFullDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.leaveHalfDays}
                </td>
                <td className="border-b border-r border-slate-300 bg-sky-50/60 px-2.5 py-2.5 text-right font-bold text-sky-900 tabular-nums">
                  {sum.totalLeaveDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.totalCompOffDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.totalHolidayDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.totalBusinessTripDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.totalStudyDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {round2(sum.totalFieldTripDays + sum.totalPracticeDays)}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right text-orange-700 tabular-nums">
                  {sum.totalSickDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right text-rose-700 tabular-nums">
                  {sum.totalUnpaidDays}
                </td>
                <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                  {sum.totalOtherPaidDays}
                </td>
                <td className="border-b border-slate-300 bg-teal-50/60 px-3 py-2.5 text-right font-bold text-teal-900 tabular-nums">
                  {sum.totalPaidEquivalent}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
