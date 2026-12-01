import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  Search,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AppDatabase,
  Employee,
  LeaveAccount,
  LeavePolicyConfig,
  RoundingRule,
} from '../../types/hr';
import {
  calculateAnnualLeaveForEmployee,
  calculateSuggestedEntitlement,
  formatViDate,
} from '../../utils/attendanceEngine';
import { exportFullAnnualWorkbookToExcel } from '../../utils/excelService';

interface AnnualLeaveViewProps {
  db: AppDatabase;
  year: number;
  currentUserFullName: string;
  onChangeYear: (year: number) => void;
  onSaveLeaveAccounts: (accounts: LeaveAccount[]) => Promise<void>;
  onSavePolicy: (policy: LeavePolicyConfig) => Promise<void>;
}

export const AnnualLeaveView: React.FC<AnnualLeaveViewProps> = ({
  db,
  year,
  currentUserFullName,
  onChangeYear,
  onSaveLeaveAccounts,
  onSavePolicy,
}) => {
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('Tất cả');
  const [selectedDetail, setSelectedDetail] = useState<{
    emp: Employee;
    account: LeaveAccount;
  } | null>(null);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<LeavePolicyConfig>(db.settings.leavePolicy);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const rooms = useMemo(() => {
    const set = new Set(db.settings.rooms);
    db.employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [db.settings.rooms, db.employees]);

  const rows = useMemo(() => {
    return db.employees
      .filter((emp) => {
        if (roomFilter !== 'Tất cả' && emp.room !== roomFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return emp.fullName.toLowerCase().includes(q) || emp.code.toLowerCase().includes(q);
        }
        return true;
      })
      .map((emp) => {
        const account = db.leaveAccounts.find(
          (a) => a.employeeId === emp.id && a.year === year
        ) || {
          id: `la-${year}-${emp.id}`,
          employeeId: emp.id,
          year,
          leaveStartDate: emp.leaveStartDate || emp.hireDate,
          standardDays: db.settings.leavePolicy.standardAnnualDays,
          entitledDays: emp.entitledLeaveDays,
          carryOverFromPrevYear: emp.carryOverLeaveDays,
          adjustmentIncrease: 0,
          adjustmentDecrease: 0,
        };
        const calc = calculateAnnualLeaveForEmployee(
          emp,
          account,
          db.timesheets,
          db.leaveRequests,
          db.symbols,
          db.settings.leavePolicy,
          year
        );
        return { emp, account, calc };
      });
  }, [db, year, roomFilter, search]);

  const totals = useMemo(() => {
    const monthlyTotals = Array(12).fill(0);
    let allocated = 0;
    let used = 0;
    let remaining = 0;
    for (const r of rows) {
      allocated += r.calc.allocatedTotal;
      used += r.calc.totalUsedFromTimesheet;
      remaining += r.calc.remainingDays;
      r.calc.monthlyUsed.forEach((v, i) => {
        monthlyTotals[i] += v;
      });
    }
    return {
      allocated: Math.round(allocated * 100) / 100,
      used: Math.round(used * 100) / 100,
      remaining: Math.round(remaining * 100) / 100,
      monthlyTotals: monthlyTotals.map((v) => Math.round(v * 100) / 100),
    };
  }, [rows]);

  const handleSaveDetailAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail) return;
    setSaving(true);
    try {
      await onSaveLeaveAccounts([selectedDetail.account]);
      setNotice(`Đã cập nhật tài khoản phép năm ${year} của ${selectedDetail.emp.fullName}.`);
      setSelectedDetail(null);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAndRecalculatePolicy = async (applyRecalc: boolean) => {
    setSaving(true);
    try {
      const confirmedPolicy: LeavePolicyConfig = {
        ...policyDraft,
        adminConfirmed: true,
        adminConfirmedAt: new Date().toISOString(),
        adminConfirmedBy: currentUserFullName,
      };
      await onSavePolicy(confirmedPolicy);

      if (applyRecalc) {
        const updatedAccounts: LeaveAccount[] = db.employees.map((emp) => {
          const existing = db.leaveAccounts.find(
            (a) => a.employeeId === emp.id && a.year === year
          );
          const suggested = calculateSuggestedEntitlement(emp, year, confirmedPolicy);
          return {
            id: existing?.id || `la-${year}-${emp.id}`,
            employeeId: emp.id,
            year,
            leaveStartDate: existing?.leaveStartDate || emp.leaveStartDate || emp.hireDate,
            standardDays: confirmedPolicy.standardAnnualDays,
            entitledDays: suggested,
            carryOverFromPrevYear: existing?.carryOverFromPrevYear ?? emp.carryOverLeaveDays ?? 0,
            adjustmentIncrease: existing?.adjustmentIncrease ?? 0,
            adjustmentDecrease: existing?.adjustmentDecrease ?? 0,
            adjustmentReason: existing?.adjustmentReason,
          };
        });
        await onSaveLeaveAccounts(updatedAccounts);
        setNotice(
          `Đã xác nhận quy tắc phép năm và tính lại số phép được hưởng năm ${year} cho ${updatedAccounts.length} nhân viên.`
        );
      } else {
        setNotice('Đã xác nhận và lưu chính sách tính phép năm.');
      }
      setShowPolicyModal(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Policy Confirmation Callout */}
      {!db.settings.leavePolicy.adminConfirmed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/90 px-5 py-3.5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="text-sm text-amber-950">
              <div className="font-semibold">
                Chính sách tính phép năm {year} chưa được quản trị viên xác nhận chính thức
              </div>
              <div className="text-xs text-amber-800">
                Hiện hệ thống dùng cấu hình mặc định (12 ngày chuẩn, +1 ngày/5 năm thâm niên, làm
                tròn 0.5 ngày). Vui lòng kiểm tra và xác nhận theo quy định của Bệnh viện.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setPolicyDraft(db.settings.leavePolicy);
              setShowPolicyModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap"
          >
            <ShieldCheck className="h-4 w-4" />
            Cấu hình & Xác nhận quy tắc
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/60 px-5 py-3 text-xs text-teal-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-700" />
            <span>
              Quy tắc phép năm đã xác nhận bởi{' '}
              <strong>{db.settings.leavePolicy.adminConfirmedBy}</strong> · Chuẩn{' '}
              {db.settings.leavePolicy.standardAnnualDays} ngày/năm · Chuyển tồn tối đa{' '}
              {db.settings.leavePolicy.maxCarryOverDays} ngày (hết hạn{' '}
              {db.settings.leavePolicy.carryOverExpiryDay}/
              {db.settings.leavePolicy.carryOverExpiryMonth}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setPolicyDraft(db.settings.leavePolicy);
              setShowPolicyModal(true);
            }}
            className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Chỉnh sửa quy tắc
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={year}
            onChange={(e) => onChangeYear(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
          >
            {[2025, 2026, 2027, 2028].map((y) => (
              <option key={y} value={y}>
                Năm phép {y}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhân viên..."
              className="w-56 rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-sky-600 focus:outline-none"
            />
          </div>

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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPolicyDraft(db.settings.leavePolicy);
              setShowPolicyModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-4 w-4 text-sky-800" />
            Quy tắc tính phép
          </button>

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
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
          >
            <Download className="h-4 w-4" />
            Xuất Excel (TH phép)
          </button>
        </div>
      </div>

      {/* TH phép Table */}
      <div className="grid-scroll overflow-auto rounded-xl border border-slate-300 bg-white shadow-xs">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky top-0 z-20 bg-[#0F3D73] text-white">
            <tr>
              <th className="sticky left-0 z-30 border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-2.5 py-3 text-center">
                STT
              </th>
              <th className="sticky left-[42px] z-30 min-w-[195px] border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-3 py-3 text-left">
                Họ và tên
              </th>
              <th className="min-w-[140px] border-b border-r border-[#1E4F8A] px-3 py-3 text-left">
                Phòng
              </th>
              <th
                className="min-w-[88px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2.5 py-3 text-right font-bold text-white"
                title="Phép được hưởng + Chuyển năm trước + ĐC tăng - ĐC giảm"
              >
                Phép được cấp
              </th>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <th
                  key={m}
                  className="min-w-[44px] border-b border-r border-[#1E4F8A] px-2 py-3 text-right font-semibold tabular-nums"
                >
                  T{m}
                </th>
              ))}
              <th className="min-w-[74px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2.5 py-3 text-right font-bold text-white">
                Đã dùng
              </th>
              <th className="min-w-[74px] border-b border-r border-[#1E4F8A] bg-teal-700 px-2.5 py-3 text-right font-bold text-white">
                Còn lại
              </th>
              <th className="min-w-[90px] border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">
                Đơn đã duyệt
              </th>
              <th className="min-w-[68px] border-b border-[#1E4F8A] px-2 py-3 text-center">
                Chi tiết
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.map(({ emp, account, calc }, idx) => {
              const stripeBg = idx % 2 === 1 ? 'bg-slate-100/75' : 'bg-white';
              return (
                <tr key={emp.id} className={`group ${stripeBg} hover:bg-sky-50/90 transition-colors`}>
                  <td
                    className={`sticky left-0 z-10 border-b border-r border-slate-300 ${stripeBg} px-2.5 py-2.5 text-center font-medium text-slate-600 tabular-nums group-hover:bg-sky-50`}
                  >
                    {idx + 1}
                  </td>
                  <td
                    className={`sticky left-[42px] z-10 border-b border-r border-slate-300 ${stripeBg} px-3 py-2.5 font-semibold text-slate-900 group-hover:bg-sky-50`}
                  >
                    <div>{emp.fullName}</div>
                    {calc.isExpiringCarryOverWarning && (
                      <div className="text-[10px] font-medium text-amber-700">
                        Còn {calc.carryOverFromPrevYear} ngày phép chuyển chưa dùng hết
                      </div>
                    )}
                    {calc.isOverUsedWarning && (
                      <div className="text-[10px] font-semibold text-rose-700">
                        Vượt quỹ phép ({calc.remainingDays} ngày)
                      </div>
                    )}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-2.5 text-slate-700">
                    {emp.room.replace(/^Phòng\s+/i, '')}
                  </td>
                  <td className="border-b border-r border-slate-300 bg-sky-50/60 px-2.5 py-2.5 text-right font-bold text-sky-900 tabular-nums">
                    {calc.allocatedTotal}
                  </td>
                  {calc.monthlyUsed.map((val, mIdx) => (
                    <td
                      key={mIdx}
                      className={`border-b border-r border-slate-300 px-2 py-2.5 text-right tabular-nums ${
                        val > 0 ? 'bg-sky-50 font-bold text-sky-900' : 'text-slate-400'
                      }`}
                    >
                      {val > 0 ? val : '0'}
                    </td>
                  ))}
                  <td className="border-b border-r border-slate-300 bg-indigo-50/60 px-2.5 py-2.5 text-right font-bold text-indigo-900 tabular-nums">
                    {calc.totalUsedFromTimesheet}
                  </td>
                  <td
                    className={`border-b border-r border-slate-300 px-2.5 py-2.5 text-right font-bold tabular-nums ${
                      calc.remainingDays < 0
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-teal-50/70 text-teal-800'
                    }`}
                  >
                    {calc.remainingDays}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right text-amber-700 tabular-nums">
                    {calc.approvedPendingSyncDays > 0 ? `${calc.approvedPendingSyncDays} (chờ CC)` : '0'}
                  </td>
                  <td className="border-b border-slate-300 px-2 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() => setSelectedDetail({ emp, account: { ...account } })}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
                    >
                      <Edit3 className="h-3 w-3" />
                      Điều chỉnh
                    </button>
                  </td>
                </tr>
              );
            })}

            {/* Totals Row */}
            <tr className="bg-slate-200/80 font-bold text-slate-900">
              <td colSpan={3} className="border-r border-slate-300 px-3 py-3 text-right">
                TỔNG CỘNG TOÀN KHOA ({rows.length} nhân viên):
              </td>
              <td className="border-r border-slate-300 bg-sky-100 px-2.5 py-3 text-right text-sky-950 tabular-nums">
                {totals.allocated}
              </td>
              {totals.monthlyTotals.map((t, idx) => (
                <td key={idx} className="border-r border-slate-300 px-2 py-3 text-right tabular-nums">
                  {t}
                </td>
              ))}
              <td className="border-r border-slate-300 bg-indigo-100 px-2.5 py-3 text-right text-indigo-950 tabular-nums">
                {totals.used}
              </td>
              <td className="border-r border-slate-300 bg-teal-100 px-2.5 py-3 text-right text-teal-950 tabular-nums">
                {totals.remaining}
              </td>
              <td colSpan={2} className="px-2 py-3" />
            </tr>
          </tbody>
        </table>
      </div>

      {/* Employee Leave Account Detail & Adjustment Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSaveDetailAccount}
            className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Tài khoản phép năm {year} · {selectedDetail.emp.fullName}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedDetail.emp.code} · {selectedDetail.emp.room} · Bắt đầu tính phép:{' '}
                  {formatViDate(selectedDetail.account.leaveStartDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 p-6">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phép tiêu chuẩn
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={selectedDetail.account.standardDays}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: {
                        ...selectedDetail.account,
                        standardDays: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Số phép năm được hưởng
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={selectedDetail.account.entitledDays}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: {
                        ...selectedDetail.account,
                        entitledDays: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phép chuyển từ năm trước
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={selectedDetail.account.carryOverFromPrevYear}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: {
                        ...selectedDetail.account,
                        carryOverFromPrevYear: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Ngày bắt đầu tính phép
                </label>
                <input
                  type="date"
                  value={selectedDetail.account.leaveStartDate}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: { ...selectedDetail.account, leaveStartDate: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-teal-800">
                  Điều chỉnh tăng (+)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={selectedDetail.account.adjustmentIncrease}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: {
                        ...selectedDetail.account,
                        adjustmentIncrease: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-teal-300 bg-teal-50/40 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-rose-800">
                  Điều chỉnh giảm (-)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={selectedDetail.account.adjustmentDecrease}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: {
                        ...selectedDetail.account,
                        adjustmentDecrease: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="w-full rounded-lg border border-rose-300 bg-rose-50/40 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Lý do điều chỉnh
                </label>
                <input
                  type="text"
                  value={selectedDetail.account.adjustmentReason || ''}
                  onChange={(e) =>
                    setSelectedDetail({
                      ...selectedDetail,
                      account: { ...selectedDetail.account, adjustmentReason: e.target.value },
                    })
                  }
                  placeholder="Ví dụ: Thưởng phép trực lễ, điều chỉnh tồn năm trước..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="col-span-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-950">
                Tổng phép được cấp sau điều chỉnh:{' '}
                <strong className="text-sm tabular-nums">
                  {selectedDetail.account.entitledDays +
                    selectedDetail.account.carryOverFromPrevYear +
                    selectedDetail.account.adjustmentIncrease -
                    selectedDetail.account.adjustmentDecrease}{' '}
                  ngày
                </strong>
                <div className="mt-1 text-sky-800">
                  Lưu ý: Phép thực tế đã sử dụng chỉ được trừ dựa trên dữ liệu chấm công (P, 1/2P,
                  X/2 + 1/2P, 1/2P + 1/2NB, 1/2T + 1/2P).
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                Lưu tài khoản phép
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Leave Policy Config Modal */}
      {showPolicyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">
                Cấu hình quy tắc tính phép năm ({year})
              </h3>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 overflow-y-auto p-6 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Số ngày phép tiêu chuẩn / năm
                </label>
                <input
                  type="number"
                  value={policyDraft.standardAnnualDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      standardAnnualDays: Number(e.target.value) || 12,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Thâm niên cộng thêm (+ngày mỗi chu kỳ năm)
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={policyDraft.seniorityBonusDays}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        seniorityBonusDays: Number(e.target.value) || 0,
                      })
                    }
                    className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    title="Số ngày cộng"
                  />
                  <input
                    type="number"
                    value={policyDraft.seniorityBonusEveryYears}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        seniorityBonusEveryYears: Number(e.target.value) || 5,
                      })
                    }
                    className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                    title="Chu kỳ số năm"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nguyên tắc tính phép
                </label>
                <select
                  value={policyDraft.accrualPrinciple}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      accrualPrinciple: e.target.value as LeavePolicyConfig['accrualPrinciple'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="pro_rata_monthly">Tính tỷ lệ theo số tháng làm việc</option>
                  <option value="full_year_start">Cấp đủ ngay từ đầu năm</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Quy tắc làm tròn phép
                </label>
                <select
                  value={policyDraft.roundingRule}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      roundingRule: e.target.value as RoundingRule,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="half_day">Làm tròn 0.5 ngày</option>
                  <option value="floor_half">Làm tròn xuống 0.5 ngày</option>
                  <option value="nearest_int">Làm tròn số nguyên gần nhất</option>
                  <option value="none">Giữ nguyên số thập phân</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nhân viên mới trong năm
                </label>
                <select
                  value={policyDraft.newHireRule}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      newHireRule: e.target.value as LeavePolicyConfig['newHireRule'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="full_month_if_before_15th">
                    Tính tháng đó nếu vào làm từ ngày 15 trở về trước
                  </option>
                  <option value="exact_months">Tính đủ mọi tháng có làm việc</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nhân viên nghỉ việc trong năm
                </label>
                <select
                  value={policyDraft.resignationRule}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      resignationRule: e.target.value as LeavePolicyConfig['resignationRule'],
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="prorate_to_end_date">Tính phép tỷ lệ đến ngày nghỉ việc</option>
                  <option value="forfeit_unused">Không chuyển tiếp phép chưa dùng</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Số phép tối đa được chuyển năm sau
                </label>
                <input
                  type="number"
                  value={policyDraft.maxCarryOverDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      maxCarryOverDays: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Hạn sử dụng phép chuyển tiếp (Ngày / Tháng)
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={policyDraft.carryOverExpiryDay}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        carryOverExpiryDay: Number(e.target.value) || 31,
                      })
                    }
                    className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={policyDraft.carryOverExpiryMonth}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        carryOverExpiryMonth: Number(e.target.value) || 3,
                      })
                    }
                    className="w-1/2 rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleConfirmAndRecalculatePolicy(false)}
                className="rounded-lg border border-sky-700 bg-white px-4 py-2 text-sm font-semibold text-sky-900 hover:bg-sky-50"
              >
                Xác nhận quy tắc (giữ số phép hiện tại)
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleConfirmAndRecalculatePolicy(true)}
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                Xác nhận & Tính lại phép năm {year}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
