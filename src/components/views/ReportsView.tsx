import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { AppDatabase } from '../../types/hr';
import {
  calculateAnnualLeaveForEmployee,
  getDaysInMonth,
  summarizeEmployeeMonth,
} from '../../utils/attendanceEngine';
import {
  exportEmployeesToExcel,
  exportFullAnnualWorkbookToExcel,
  exportMonthlyTimesheetToExcel,
} from '../../utils/excelService';

interface ReportsViewProps {
  db: AppDatabase;
  year: number;
  month: number;
  currentUserFullName: string;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  db,
  year,
  month,
  currentUserFullName,
}) => {
  const [selectedRoom, setSelectedRoom] = useState('Tất cả');

  const rooms = useMemo(() => {
    const set = new Set(db.settings.rooms);
    db.employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [db.settings.rooms, db.employees]);

  const filteredEmployees = useMemo(() => {
    return db.employees.filter((e) => selectedRoom === 'Tất cả' || e.room === selectedRoom);
  }, [db.employees, selectedRoom]);

  const activeKey = `${year}-${String(month).padStart(2, '0')}`;
  const activeSheet = db.timesheets[activeKey];
  const days = getDaysInMonth(year, month);

  return (
    <div className="space-y-6">
      {/* Export Actions Cards */}
      <div className="no-print grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-sky-900">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              Sổ chấm công tổng hợp cả năm {year}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Xuất đầy đủ các sheet: KH (ký hiệu), TH phép, và 12 sheet chấm công T1–T12 chuẩn mẫu
              Khoa Cận lâm sàng.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void exportFullAnnualWorkbookToExcel(
                year,
                db.employees,
                db.timesheets,
                db.leaveAccounts,
                db.leaveRequests,
                db.symbols,
                db.settings,
                currentUserFullName
              )
            }
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800"
          >
            <Download className="h-4 w-4" />
            Tải BangchamcongkhoaCLSnam{year}.xlsx
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 text-teal-800">
              <Download className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">
              Bảng chấm công Tháng {String(month).padStart(2, '0')}/{year}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Xuất file Excel riêng cho tháng đang làm việc kèm cột tổng hợp công và phép.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void exportMonthlyTimesheetToExcel(
                year,
                month,
                filteredEmployees,
                activeSheet,
                db.symbols,
                db.settings,
                currentUserFullName
              )
            }
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Download className="h-4 w-4" />
            Xuất Excel Tháng {String(month).padStart(2, '0')}
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Printer className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-slate-900">In báo cáo / Danh sách NV</h3>
            <p className="mt-1 text-xs text-slate-500">
              In bảng tổng hợp công & phép có khung ký duyệt lãnh đạo khoa và phòng TCCB.
            </p>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => exportEmployeesToExcel(filteredEmployees, db.settings)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Excel NV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              In báo cáo
            </button>
          </div>
        </div>
      </div>

      {/* Filter */}
      <div className="no-print flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="text-sm font-semibold text-slate-800">
          Xem trước báo cáo in (Tháng {String(month).padStart(2, '0')}/{year})
        </span>
        <select
          value={selectedRoom}
          onChange={(e) => setSelectedRoom(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
        >
          {rooms.map((r) => (
            <option key={r} value={r}>
              {r === 'Tất cả' ? 'Toàn khoa Cận lâm sàng' : r}
            </option>
          ))}
        </select>
      </div>

      {/* Printable Report Sheet */}
      <div className="rounded-xl border border-slate-200 bg-white p-8">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-bold uppercase text-slate-700">
              {db.settings.hospitalName}
            </div>
            <div className="text-sm font-bold uppercase text-sky-900">
              {db.settings.departmentName}
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div className="font-semibold">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
            <div>Độc lập - Tự do - Hạnh phúc</div>
          </div>
        </div>

        <div className="mb-6 text-center">
          <h2 className="text-lg font-bold uppercase text-slate-900">
            BÁO CÁO TỔNG HỢP CHẤM CÔNG VÀ NGHỈ PHÉP NĂM
          </h2>
          <p className="text-sm text-slate-600">
            Kỳ báo cáo: Tháng {String(month).padStart(2, '0')} năm {year} ·{' '}
            {selectedRoom === 'Tất cả' ? 'Toàn khoa' : selectedRoom}
          </p>
        </div>

        <table className="w-full border-collapse border border-slate-300 text-xs">
          <thead className="bg-[#0F3D73] font-semibold text-white">
            <tr>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-center">STT</th>
              <th className="border border-[#1E4F8A] px-3 py-2.5 text-left">Họ và tên</th>
              <th className="border border-[#1E4F8A] px-3 py-2.5 text-left">Phòng</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Công làm</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Phép tháng</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Nghỉ bù</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">CT/Học/Lễ</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Ốm/KL</th>
              <th className="border border-[#1E4F8A] bg-[#164C8C] px-2 py-2.5 text-right">
                Hưởng lương
              </th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Phép được cấp</th>
              <th className="border border-[#1E4F8A] px-2 py-2.5 text-right">Đã dùng năm</th>
              <th className="border border-[#1E4F8A] bg-teal-700 px-2 py-2.5 text-right">
                Phép còn lại
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredEmployees.map((emp, idx) => {
              const sum = summarizeEmployeeMonth(activeSheet?.rows[emp.id], days, db.symbols);
              const acc = db.leaveAccounts.find(
                (a) => a.employeeId === emp.id && a.year === year
              );
              const annual = calculateAnnualLeaveForEmployee(
                emp,
                acc,
                db.timesheets,
                db.leaveRequests,
                db.symbols,
                db.settings.leavePolicy,
                year
              );
              return (
                <tr key={emp.id} className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/80">
                  <td className="border border-slate-300 px-2 py-2 text-center font-medium text-slate-600 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="border border-slate-300 px-3 py-2 font-semibold text-slate-900">
                    {emp.fullName}
                  </td>
                  <td className="border border-slate-300 px-3 py-2 text-slate-700">
                    {emp.room.replace(/^Phòng\s+/i, '')}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {sum.totalWorkDays}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {sum.totalLeaveDays}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {sum.totalCompOffDays}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {sum.totalBusinessTripDays + sum.totalStudyDays + sum.totalHolidayDays}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {sum.totalSickDays + sum.totalUnpaidDays}
                  </td>
                  <td className="border border-slate-300 bg-sky-50/50 px-2 py-2 text-right font-bold tabular-nums">
                    {sum.totalPaidEquivalent}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {annual.allocatedTotal}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right tabular-nums">
                    {annual.totalUsedFromTimesheet}
                  </td>
                  <td className="border border-slate-300 bg-teal-50/60 px-2 py-2 text-right font-bold text-teal-900 tabular-nums">
                    {annual.remainingDays}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Signature Block */}
        <div className="mt-10 grid grid-cols-3 gap-6 text-center text-xs">
          <div>
            <div className="font-bold uppercase text-slate-800">Người lập biểu</div>
            <div className="mt-1 italic text-slate-500">(Ký, ghi rõ họ tên)</div>
            <div className="mt-14 font-semibold text-slate-800">{currentUserFullName}</div>
          </div>
          <div>
            <div className="font-bold uppercase text-slate-800">Trưởng khoa Cận lâm sàng</div>
            <div className="mt-1 italic text-slate-500">(Ký, ghi rõ họ tên)</div>
            <div className="mt-14 font-semibold text-slate-800">BSCKI. Nguyễn Văn Hùng</div>
          </div>
          <div>
            <div className="font-bold uppercase text-slate-800">Phòng Tổ chức cán bộ</div>
            <div className="mt-1 italic text-slate-500">(Xác nhận duyệt)</div>
            <div className="mt-14 font-semibold text-slate-800" />
          </div>
        </div>
      </div>
    </div>
  );
};
