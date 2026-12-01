import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  Download,
  History,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AppDatabase,
  HolidayItem,
  SystemSettings,
} from '../../types/hr';
import { formatViDate } from '../../utils/attendanceEngine';

interface SettingsViewProps {
  db: AppDatabase;
  onSaveSettings: (settings: SystemSettings) => Promise<void>;
  onSaveHolidays: (holidays: HolidayItem[]) => Promise<void>;
  onRestoreDatabase: (nextDb: AppDatabase) => Promise<void>;
  onResetSample: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  db,
  onSaveSettings,
  onSaveHolidays,
  onRestoreDatabase,
  onResetSample,
}) => {
  const [settingsDraft, setSettingsDraft] = useState<SystemSettings>(db.settings);
  const [newRoom, setNewRoom] = useState('');
  const [newHolDate, setNewHolDate] = useState(`${db.settings.activeYear}-01-01`);
  const [newHolName, setNewHolName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);

  useEffect(() => {
    setSettingsDraft(db.settings);
  }, [db.settings]);

  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(settingsDraft);
    setNotice('Đã lưu cấu hình hệ thống.');
  };

  const handleAddRoom = async () => {
    const trimmed = newRoom.trim();
    if (!trimmed || settingsDraft.rooms.includes(trimmed)) return;
    const next = { ...settingsDraft, rooms: [...settingsDraft.rooms, trimmed] };
    setSettingsDraft(next);
    setNewRoom('');
    await onSaveSettings(next);
    setNotice(`Đã thêm "${trimmed}" vào danh sách phòng chuyên môn.`);
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolDate || !newHolName.trim()) return;
    const next = [
      ...db.holidays,
      { id: `hol-${Date.now()}`, date: newHolDate, name: newHolName.trim(), isRecurring: false },
    ].sort((a, b) => a.date.localeCompare(b.date));
    await onSaveHolidays(next);
    setNewHolName('');
    setNotice('Đã thêm ngày lễ vào lịch năm.');
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SaoLuu_ChamCongCLS_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStorageBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AppDatabase;
      await onRestoreDatabase(parsed);
      setSettingsDraft(parsed.settings);
      setNotice('Đã khôi phục toàn bộ dữ liệu từ file sao lưu.');
    } catch {
      setNotice('File sao lưu JSON không hợp lệ hoặc không thể ghi dữ liệu.');
    } finally {
      setStorageBusy(false);
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          <Check className="h-4 w-4 text-teal-700" />
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* General Settings */}
        <form
          onSubmit={handleSaveGeneral}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"
        >
          <h3 className="text-base font-bold text-slate-900">Thông tin đơn vị & Kỳ làm việc</h3>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Tên bệnh viện</label>
            <input
              type="text"
              value={settingsDraft.hospitalName}
              onChange={(e) => setSettingsDraft({ ...settingsDraft, hospitalName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Tên khoa</label>
            <input
              type="text"
              value={settingsDraft.departmentName}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, departmentName: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Năm quản lý mặc định
              </label>
              <select
                value={settingsDraft.activeYear}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, activeYear: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {[2025, 2026, 2027, 2028].map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tháng làm việc mặc định
              </label>
              <select
                value={settingsDraft.activeMonth}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, activeMonth: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Danh sách phòng chuyên môn thuộc khoa
            </label>
            <div className="mb-2 flex flex-wrap gap-2">
              {settingsDraft.rooms.map((r) => (
                <span
                  key={r}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  {r}
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsDraft({
                        ...settingsDraft,
                        rooms: settingsDraft.rooms.filter((x) => x !== r),
                      })
                    }
                    className="text-slate-400 hover:text-rose-600"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newRoom}
                onChange={(e) => setNewRoom(e.target.value)}
                placeholder="Thêm tên phòng mới..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={handleAddRoom}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Thêm phòng
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
          >
            <Save className="h-4 w-4" />
            Lưu thông tin hệ thống
          </button>
        </form>

        {/* Holidays Calendar */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-amber-600" />
            <h3 className="text-base font-bold text-slate-900">
              Danh sách ngày Lễ, Tết (phân biệt trên bảng chấm công)
            </h3>
          </div>

          <form onSubmit={handleAddHoliday} className="flex flex-wrap gap-2">
            <input
              type="date"
              value={newHolDate}
              onChange={(e) => setNewHolDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              value={newHolName}
              onChange={(e) => setNewHolName(e.target.value)}
              placeholder="Tên ngày lễ (VD: Quốc khánh 2/9)..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              Thêm lễ
            </button>
          </form>

          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-300">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#0F3D73] font-semibold text-white">
                <tr>
                  <th className="border-b border-r border-[#1E4F8A] px-3 py-2.5">Ngày</th>
                  <th className="border-b border-r border-[#1E4F8A] px-3 py-2.5">Tên ngày lễ</th>
                  <th className="border-b border-[#1E4F8A] px-3 py-2.5 text-right">Xóa</th>
                </tr>
              </thead>
              <tbody>
                {db.holidays.map((h) => (
                  <tr
                    key={h.id}
                    className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors"
                  >
                    <td className="border-b border-r border-slate-300 px-3 py-2 font-bold tabular-nums text-slate-800">
                      {formatViDate(h.date)}
                    </td>
                    <td className="border-b border-r border-slate-300 px-3 py-2 text-slate-700">
                      {h.name}
                    </td>
                    <td className="border-b border-slate-300 px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onSaveHolidays(db.holidays.filter((x) => x.id !== h.id))}
                        className="rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Backup, Restore & Audit Log */}
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <History className="mt-0.5 h-5 w-5 text-sky-800" />
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Sao lưu dữ liệu & Nhật ký thay đổi
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Tải bản sao lưu JSON định kỳ, khôi phục dữ liệu khoa từ file dự phòng hoặc theo dõi
                lịch sử chỉnh sửa công &amp; phép năm.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-sky-800" />
              Tải sao lưu (.json)
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-700 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100">
              <Upload className="h-3.5 w-3.5" />
              Khôi phục từ file
              <input type="file" accept=".json" onChange={handleRestoreFile} className="hidden" />
            </label>
            <button
              type="button"
              onClick={async () => {
                setStorageBusy(true);
                try {
                  await onResetSample();
                  setNotice('Đã đặt lại dữ liệu mẫu mặc định.');
                } finally {
                  setStorageBusy(false);
                }
              }}
              disabled={storageBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Đặt lại dữ liệu mẫu
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Hồ sơ nhân viên</div>
            <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
              {db.employees.length} nhân viên
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Bảng chấm công</div>
            <div className="mt-1 text-base font-bold text-slate-900 tabular-nums">
              {Object.keys(db.timesheets).length} kỳ tháng
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Đơn đăng ký phép</div>
            <div className="mt-1 text-base font-bold text-sky-900 tabular-nums">
              {db.leaveRequests.length} đơn
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-[11px] font-medium text-slate-500">Cập nhật gần nhất</div>
            <div className="mt-1 text-xs font-bold text-slate-800 tabular-nums">
              {db.lastSavedAt
                ? new Date(db.lastSavedAt).toLocaleString('vi-VN')
                : 'Chưa ghi nhận'}
            </div>
          </div>
        </div>

        {/* Audit Logs */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-sky-800" />
            <h4 className="text-sm font-bold text-slate-900">
              Nhật ký thay đổi dữ liệu (Audit Log)
            </h4>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-300">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[#0F3D73] font-semibold text-white">
                <tr>
                  <th className="border-b border-r border-[#1E4F8A] px-2.5 py-2">Thời gian</th>
                  <th className="border-b border-r border-[#1E4F8A] px-2.5 py-2">Người thao tác</th>
                  <th className="border-b border-[#1E4F8A] px-2.5 py-2">Nội dung thay đổi</th>
                </tr>
              </thead>
              <tbody>
                {!db.auditLogs || db.auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-3 py-6 text-center text-slate-500">
                      Chưa có lịch sử chỉnh sửa dữ liệu.
                    </td>
                  </tr>
                ) : (
                  db.auditLogs.map((log) => (
                    <tr
                      key={log.id}
                      className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90"
                    >
                      <td className="border-b border-r border-slate-300 px-2.5 py-2 tabular-nums text-slate-600 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString('vi-VN')}
                      </td>
                      <td className="border-b border-r border-slate-300 px-2.5 py-2 font-semibold text-slate-800">
                        {log.actor}
                      </td>
                      <td className="border-b border-slate-300 px-2.5 py-2 text-slate-700">
                        <div className="font-semibold text-sky-950">
                          {log.action} · <span className="font-normal">{log.target}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{log.detail}</div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
