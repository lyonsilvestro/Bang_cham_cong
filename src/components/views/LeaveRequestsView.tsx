import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Plus,
  RefreshCw,
  X,
  XCircle,
} from 'lucide-react';
import {
  AppDatabase,
  LeaveRequest,
  LeaveRequestStatus,
  MonthlyTimesheet,
} from '../../types/hr';
import {
  calculateAnnualLeaveForEmployee,
  calculateLeaveRequestDays,
  findHolidayForDay,
  formatViDate,
  isWeekendDay,
} from '../../utils/attendanceEngine';

interface LeaveRequestsViewProps {
  db: AppDatabase;
  year: number;
  currentUserFullName: string;
  onCreateRequest: (req: LeaveRequest) => Promise<void>;
  onUpdateRequest: (id: string, patch: Partial<LeaveRequest>) => Promise<void>;
  onSyncRequestToTimesheet: (
    req: LeaveRequest,
    updatedSheets: Record<string, MonthlyTimesheet>
  ) => Promise<void>;
}

export const LeaveRequestsView: React.FC<LeaveRequestsViewProps> = ({
  db,
  year,
  currentUserFullName,
  onCreateRequest,
  onUpdateRequest,
  onSyncRequestToTimesheet,
}) => {
  const [statusFilter, setStatusFilter] = useState<'Tất cả' | LeaveRequestStatus>('Tất cả');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const activeEmployees = useMemo(
    () => db.employees.filter((e) => e.status === 'Đang làm việc'),
    [db.employees]
  );

  const [formEmpId, setFormEmpId] = useState(activeEmployees[0]?.id || '');
  const [formSymbol, setFormSymbol] = useState('P');
  const [formStart, setFormStart] = useState(`${year}-12-01`);
  const [formEnd, setFormEnd] = useState(`${year}-12-01`);
  const [formReason, setFormReason] = useState('');

  const computedDays = useMemo(() => {
    return calculateLeaveRequestDays(
      formStart,
      formEnd,
      formSymbol,
      db.symbols,
      db.holidays,
      db.settings.leavePolicy.excludeWeekendsInLeaveCalc,
      db.settings.leavePolicy.excludeHolidaysInLeaveCalc
    );
  }, [
    formStart,
    formEnd,
    formSymbol,
    db.symbols,
    db.holidays,
    db.settings.leavePolicy.excludeWeekendsInLeaveCalc,
    db.settings.leavePolicy.excludeHolidaysInLeaveCalc,
  ]);

  const leaveSymbols = useMemo(
    () =>
      db.symbols.filter(
        (s) =>
          s.isActive &&
          (s.components.leaveDays > 0 ||
            s.components.compOffDays > 0 ||
            s.components.otherPaidDays > 0 ||
            s.components.unpaidDays > 0 ||
            s.components.sickDays > 0)
      ),
    [db.symbols]
  );

  const filteredRequests = useMemo(() => {
    return db.leaveRequests.filter((r) => {
      if (statusFilter !== 'Tất cả' && r.status !== statusFilter) return false;
      return true;
    });
  }, [db.leaveRequests, statusFilter]);

  const selectedEmpCalc = useMemo(() => {
    const emp = db.employees.find((e) => e.id === formEmpId);
    if (!emp) return null;
    const acc = db.leaveAccounts.find((a) => a.employeeId === emp.id && a.year === year);
    return calculateAnnualLeaveForEmployee(
      emp,
      acc,
      db.timesheets,
      db.leaveRequests,
      db.symbols,
      db.settings.leavePolicy,
      year
    );
  }, [formEmpId, db, year]);

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formEmpId || computedDays <= 0) return;
    const newReq: LeaveRequest = {
      id: `lr-${Date.now()}`,
      employeeId: formEmpId,
      year: Number(formStart.slice(0, 4)) || year,
      startDate: formStart,
      endDate: formEnd,
      symbolCode: formSymbol,
      daysCount: computedDays,
      reason: formReason.trim() || 'Đăng ký nghỉ phép',
      status: 'Chờ duyệt',
      syncedToTimesheet: false,
      createdAt: new Date().toISOString(),
    };
    await onCreateRequest(newReq);
    setShowCreateModal(false);
    setFormReason('');
    setNotice('Đã tạo đơn đăng ký nghỉ phép mới.');
  };

  const handleSyncToTimesheet = async (req: LeaveRequest) => {
    if (req.syncedToTimesheet) {
      setNotice('Đơn này đã được đồng bộ vào bảng chấm công trước đó (không trừ phép lần 2).');
      return;
    }
    const start = new Date(req.startDate + 'T00:00:00');
    const end = new Date(req.endDate + 'T00:00:00');
    const updatedSheets: Record<string, MonthlyTimesheet> = {};

    const cur = new Date(start);
    let safety = 0;
    while (cur <= end && safety < 100) {
      safety++;
      const y = cur.getFullYear();
      const m = cur.getMonth() + 1;
      const d = cur.getDate();
      const weekend = isWeekendDay(y, m, d);
      const holiday = Boolean(findHolidayForDay(y, m, d, db.holidays));

      if (
        (!db.settings.leavePolicy.excludeWeekendsInLeaveCalc || !weekend) &&
        (!db.settings.leavePolicy.excludeHolidaysInLeaveCalc || !holiday)
      ) {
        const key = `${y}-${String(m).padStart(2, '0')}`;
        const baseSheet =
          updatedSheets[key] ||
          db.timesheets[key] || {
            year: y,
            month: m,
            isConfirmed: false,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUserFullName,
            rows: {},
          };
        const empRow = { ...(baseSheet.rows[req.employeeId] || {}) };
        empRow[String(d)] = req.symbolCode;
        updatedSheets[key] = {
          ...baseSheet,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUserFullName,
          rows: { ...baseSheet.rows, [req.employeeId]: empRow },
        };
      }
      cur.setDate(cur.getDate() + 1);
    }

    await onSyncRequestToTimesheet(req, updatedSheets);
    setNotice(
      `Đã đồng bộ đơn nghỉ phép vào bảng chấm công và đánh dấu đã đồng bộ (chống trừ phép hai lần).`
    );
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter & Create Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
          {(['Tất cả', 'Chờ duyệt', 'Đã duyệt', 'Từ chối'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === st
                  ? 'bg-sky-900 text-white'
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
        >
          <Plus className="h-4 w-4" />
          Đăng ký nghỉ phép
        </button>
      </div>

      {/* Requests Table */}
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
              <tr>
                <th className="border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Nhân viên
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Phòng
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Từ ngày – Đến ngày
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Ký hiệu
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 text-right whitespace-nowrap">
                  Số ngày
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Lý do
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Trạng thái
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Đồng bộ chấm công
                </th>
                <th className="border-b border-[#1E4F8A] px-4 py-3 text-right whitespace-nowrap">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.map((req) => {
                const emp = db.employees.find((e) => e.id === req.employeeId);
                return (
                  <tr
                    key={req.id}
                    className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors"
                  >
                    <td className="border-b border-r border-slate-300 px-4 py-3 font-semibold text-slate-900">
                      {emp?.fullName || req.employeeId}
                    </td>
                    <td className="border-b border-r border-slate-300 px-4 py-3 text-slate-700">
                      {emp?.room.replace(/^Phòng\s+/i, '') || '-'}
                    </td>
                    <td className="border-b border-r border-slate-300 px-3 py-3 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatViDate(req.startDate)} – {formatViDate(req.endDate)}
                    </td>
                    <td className="font-mono-tabular border-b border-r border-slate-300 px-3 py-3 font-bold text-sky-900">
                      {req.symbolCode}
                    </td>
                    <td className="border-b border-r border-slate-300 px-3 py-3 text-right font-bold text-slate-900 tabular-nums">
                      {req.daysCount}
                    </td>
                    <td className="border-b border-r border-slate-300 px-4 py-3 text-slate-700">
                      {req.reason}
                    </td>
                    <td className="border-b border-r border-slate-300 px-3 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-bold ${
                          req.status === 'Đã duyệt'
                            ? 'text-teal-700'
                            : req.status === 'Chờ duyệt'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                    <td className="border-b border-r border-slate-300 px-3 py-3 text-xs whitespace-nowrap">
                      {req.syncedToTimesheet ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-teal-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Đã đồng bộ
                        </span>
                      ) : req.status === 'Đã duyệt' ? (
                        <span className="font-semibold text-amber-700">Chưa đồng bộ</span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="border-b border-slate-300 px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {req.status === 'Chờ duyệt' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateRequest(req.id, {
                                  status: 'Đã duyệt',
                                  reviewedBy: currentUserFullName,
                                  reviewedAt: new Date().toISOString(),
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Duyệt
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateRequest(req.id, {
                                  status: 'Từ chối',
                                  reviewedBy: currentUserFullName,
                                  reviewedAt: new Date().toISOString(),
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Từ chối
                            </button>
                          </>
                        )}
                        {req.status === 'Đã duyệt' && !req.syncedToTimesheet && (
                          <button
                            type="button"
                            onClick={() => handleSyncToTimesheet(req)}
                            className="inline-flex items-center gap-1 rounded-md bg-sky-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-800"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Đồng bộ chấm công
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Request Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmitNew}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">Đăng ký nghỉ phép năm / chế độ</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nhân viên *
                </label>
                <select
                  required
                  value={formEmpId}
                  onChange={(e) => setFormEmpId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.room.replace(/^Phòng\s+/i, '')})
                    </option>
                  ))}
                </select>
                {selectedEmpCalc && (
                  <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
                    Quỹ phép năm {year}: Được cấp{' '}
                    <strong>{selectedEmpCalc.allocatedTotal}</strong> · Đã dùng{' '}
                    <strong>{selectedEmpCalc.totalUsedFromTimesheet}</strong> · Còn lại{' '}
                    <strong className="text-teal-700">{selectedEmpCalc.remainingDays} ngày</strong>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Loại nghỉ / Ký hiệu *
                </label>
                <select
                  value={formSymbol}
                  onChange={(e) => setFormSymbol(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {leaveSymbols.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Từ ngày *
                  </label>
                  <input
                    required
                    type="date"
                    value={formStart}
                    onChange={(e) => {
                      setFormStart(e.target.value);
                      if (e.target.value > formEnd) setFormEnd(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Đến ngày *
                  </label>
                  <input
                    required
                    type="date"
                    value={formEnd}
                    min={formStart}
                    onChange={(e) => setFormEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
                Số ngày dự kiến (tự động trừ cuối tuần & ngày lễ theo cấu hình):{' '}
                <strong className="text-sm tabular-nums">{computedDays} ngày</strong>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Lý do nghỉ</label>
                <textarea
                  rows={2}
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder="Nhập lý do đăng ký nghỉ..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={computedDays <= 0}
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                Gửi đăng ký
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
