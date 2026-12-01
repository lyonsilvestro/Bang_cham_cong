import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  Edit3,
  Plus,
  Search,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import { Employee, EmployeeStatus, SystemSettings } from '../../types/hr';
import { formatViDate } from '../../utils/attendanceEngine';
import { analyzeExcelWorkbook, exportEmployeesToExcel } from '../../utils/excelService';

interface EmployeesViewProps {
  employees: Employee[];
  settings: SystemSettings;
  onSaveEmployee: (emp: Employee, isNew: boolean) => Promise<void>;
  onBulkImportEmployees: (emps: Employee[]) => Promise<void>;
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  employees,
  settings,
  onSaveEmployee,
  onBulkImportEmployees,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState('Tất cả');
  const [statusFilter, setStatusFilter] = useState<'Tất cả' | EmployeeStatus>('Tất cả');
  const [sortBy, setSortBy] = useState<'code' | 'fullName'>('code');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [isNewModal, setIsNewModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const rooms = useMemo(() => {
    const set = new Set(settings.rooms);
    employees.forEach((e) => e.room && set.add(e.room));
    return ['Tất cả', ...Array.from(set)];
  }, [settings.rooms, employees]);

  const filteredEmployees = useMemo(() => {
    return employees
      .filter((e) => {
        if (roomFilter !== 'Tất cả' && e.room !== roomFilter) return false;
        if (statusFilter !== 'Tất cả' && e.status !== statusFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            e.fullName.toLowerCase().includes(q) ||
            e.code.toLowerCase().includes(q) ||
            e.position.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        const valA = a[sortBy].toLowerCase();
        const valB = b[sortBy].toLowerCase();
        return sortDir === 'asc' ? valA.localeCompare(valB, 'vi') : valB.localeCompare(valA, 'vi');
      });
  }, [employees, roomFilter, statusFilter, search, sortBy, sortDir]);

  const openAddModal = () => {
    const nextNum = employees.length + 1;
    setEditingEmp({
      id: `emp-${Date.now()}`,
      code: `CLS${String(nextNum).padStart(3, '0')}`,
      fullName: '',
      room: settings.rooms[0] || 'Phòng Xét nghiệm',
      position: 'Kỹ thuật viên',
      hireDate: `${settings.activeYear}-01-01`,
      leaveStartDate: `${settings.activeYear}-01-01`,
      status: 'Đang làm việc',
      entitledLeaveDays: settings.leavePolicy.standardAnnualDays,
      carryOverLeaveDays: 0,
      notes: '',
    });
    setIsNewModal(true);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    setSaving(true);
    try {
      await onSaveEmployee(editingEmp, isNewModal);
      setEditingEmp(null);
      setMessage(isNewModal ? 'Đã thêm nhân viên mới thành công.' : 'Đã cập nhật thông tin nhân viên.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (emp: Employee) => {
    const nextStatus: EmployeeStatus = emp.status === 'Nghỉ việc' ? 'Đang làm việc' : 'Nghỉ việc';
    const updated: Employee = {
      ...emp,
      status: nextStatus,
      endDate:
        nextStatus === 'Nghỉ việc' ? emp.endDate || new Date().toISOString().slice(0, 10) : undefined,
    };
    await onSaveEmployee(updated, false);
    setMessage(
      nextStatus === 'Nghỉ việc'
        ? `Đã chuyển trạng thái "${emp.fullName}" sang Nghỉ việc. Toàn bộ dữ liệu chấm công và phép lịch sử được bảo lưu.`
        : `Đã khôi phục trạng thái làm việc cho "${emp.fullName}".`
    );
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const analyzed = analyzeExcelWorkbook(
      buffer,
      file.name,
      [],
      employees,
      settings.activeYear,
      settings.rooms[0] || 'Phòng Xét nghiệm'
    );
    const empSheets = analyzed.sheetPreviews.filter((s) => s.employeesPreview && s.employeesPreview.length > 0);
    const imported = empSheets.flatMap((s) => s.employeesPreview || []);
    if (imported.length === 0 && analyzed.detectedEmployees.length > employees.length) {
      await onBulkImportEmployees(analyzed.detectedEmployees);
      setMessage(`Đã nhập danh sách nhân viên từ file "${file.name}".`);
    } else if (imported.length > 0) {
      await onBulkImportEmployees(imported);
      setMessage(`Đã nhập ${imported.length} nhân viên từ file "${file.name}".`);
    } else {
      setMessage('Không tìm thấy cột "Họ và tên" hợp lệ trong file Excel.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {message && (
        <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          <span>{message}</span>
          <button onClick={() => setMessage(null)} className="text-teal-700 hover:text-teal-950">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo tên, mã NV, chức danh..."
              className="w-64 rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-sky-600 focus:outline-none"
            />
          </div>

          <select
            value={roomFilter}
            onChange={(e) => setRoomFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
          >
            {rooms.map((r) => (
              <option key={r} value={r}>
                {r === 'Tất cả' ? 'Tất cả các phòng' : r}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Tất cả' | EmployeeStatus)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-sky-600 focus:outline-none"
          >
            <option value="Tất cả">Tất cả trạng thái</option>
            <option value="Đang làm việc">Đang làm việc</option>
            <option value="Tạm nghỉ">Tạm nghỉ</option>
            <option value="Nghỉ việc">Nghỉ việc</option>
          </select>

          <button
            type="button"
            onClick={() => {
              if (sortBy === 'code') {
                setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
              } else {
                setSortBy('code');
                setSortDir('asc');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Mã NV
          </button>

          <button
            type="button"
            onClick={() => {
              if (sortBy === 'fullName') {
                setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
              } else {
                setSortBy('fullName');
                setSortDir('asc');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            Họ tên
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleExcelUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-sky-700" />
            Nhập Excel
          </button>
          <button
            type="button"
            onClick={() => exportEmployeesToExcel(filteredEmployees, settings)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-teal-700" />
            Xuất Excel
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Thêm nhân viên
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
              <tr>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 text-center whitespace-nowrap">
                  STT
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Mã NV
                </th>
                <th className="min-w-[200px] border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Họ và tên
                </th>
                <th className="min-w-[170px] border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Phòng chuyên môn
                </th>
                <th className="min-w-[160px] border-b border-r border-[#1E4F8A] px-4 py-3 whitespace-nowrap">
                  Chức danh
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Ngày vào làm
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Tính phép từ
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 text-right whitespace-nowrap">
                  Phép hưởng
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 text-right whitespace-nowrap">
                  Chuyển năm trước
                </th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 whitespace-nowrap">
                  Trạng thái
                </th>
                <th className="border-b border-[#1E4F8A] px-3 py-3 text-center whitespace-nowrap">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredEmployees.map((emp, idx) => (
                <tr
                  key={emp.id}
                  className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors"
                >
                  <td className="border-b border-r border-slate-300 px-3 py-3 text-center font-medium text-slate-600 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="font-mono-tabular border-b border-r border-slate-300 px-3 py-3 font-bold text-sky-900 whitespace-nowrap">
                    {emp.code}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3 font-semibold text-slate-900">
                    <div>{emp.fullName}</div>
                    {emp.notes && (
                      <div className="mt-0.5 text-xs font-normal text-slate-500">{emp.notes}</div>
                    )}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3 text-slate-700">
                    {emp.room}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3 text-slate-700">
                    {emp.position}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-3 text-slate-700 tabular-nums whitespace-nowrap">
                    {formatViDate(emp.hireDate)}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-3 text-slate-700 tabular-nums whitespace-nowrap">
                    {formatViDate(emp.leaveStartDate)}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-3 text-right font-bold text-slate-900 tabular-nums">
                    {emp.entitledLeaveDays}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-3 text-right font-semibold text-teal-700 tabular-nums">
                    {emp.carryOverLeaveDays}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-3 whitespace-nowrap">
                    <span
                      className={`text-xs font-bold ${
                        emp.status === 'Đang làm việc'
                          ? 'text-teal-700'
                          : emp.status === 'Tạm nghỉ'
                            ? 'text-amber-700'
                            : 'text-rose-700'
                      }`}
                    >
                      {emp.status}
                    </span>
                    {emp.endDate && (
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        Nghỉ: {formatViDate(emp.endDate)}
                      </div>
                    )}
                  </td>
                  <td className="border-b border-slate-300 px-3 py-3 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEmp(emp);
                          setIsNewModal(false);
                        }}
                        title="Sửa thông tin"
                        className="rounded-lg p-1.5 text-slate-700 hover:bg-sky-100 hover:text-sky-900"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeactivate(emp)}
                        title={
                          emp.status === 'Nghỉ việc'
                            ? 'Khôi phục làm việc'
                            : 'Chuyển trạng thái ngừng làm việc (bảo lưu lịch sử)'
                        }
                        className="rounded-lg p-1.5 text-slate-700 hover:bg-rose-100 hover:text-rose-700"
                      >
                        <UserX className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {editingEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSubmitForm}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">
                {isNewModal ? 'Thêm nhân viên mới' : `Cập nhật hồ sơ: ${editingEmp.fullName}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mã nhân viên *
                </label>
                <input
                  required
                  type="text"
                  value={editingEmp.code}
                  onChange={(e) => setEditingEmp({ ...editingEmp, code: e.target.value })}
                  className="font-mono-tabular w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Họ và tên *
                </label>
                <input
                  required
                  type="text"
                  value={editingEmp.fullName}
                  onChange={(e) => setEditingEmp({ ...editingEmp, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phòng chuyên môn *
                </label>
                <input
                  required
                  list="cls-rooms-list"
                  value={editingEmp.room}
                  onChange={(e) => setEditingEmp({ ...editingEmp, room: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
                <datalist id="cls-rooms-list">
                  {settings.rooms.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Chức danh</label>
                <input
                  type="text"
                  value={editingEmp.position}
                  onChange={(e) => setEditingEmp({ ...editingEmp, position: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Ngày vào làm
                </label>
                <input
                  type="date"
                  value={editingEmp.hireDate}
                  onChange={(e) => setEditingEmp({ ...editingEmp, hireDate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Ngày bắt đầu tính phép
                </label>
                <input
                  type="date"
                  value={editingEmp.leaveStartDate}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, leaveStartDate: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Trạng thái làm việc
                </label>
                <select
                  value={editingEmp.status}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, status: e.target.value as EmployeeStatus })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                >
                  <option value="Đang làm việc">Đang làm việc</option>
                  <option value="Tạm nghỉ">Tạm nghỉ</option>
                  <option value="Nghỉ việc">Nghỉ việc</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Ngày kết thúc làm việc (nếu có)
                </label>
                <input
                  type="date"
                  value={editingEmp.endDate || ''}
                  onChange={(e) =>
                    setEditingEmp({ ...editingEmp, endDate: e.target.value || undefined })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Số ngày phép năm được hưởng
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={editingEmp.entitledLeaveDays}
                  onChange={(e) =>
                    setEditingEmp({
                      ...editingEmp,
                      entitledLeaveDays: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Số phép chuyển từ năm trước
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={editingEmp.carryOverLeaveDays}
                  onChange={(e) =>
                    setEditingEmp({
                      ...editingEmp,
                      carryOverLeaveDays: Number(e.target.value) || 0,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Ghi chú</label>
                <input
                  type="text"
                  value={editingEmp.notes || ''}
                  onChange={(e) => setEditingEmp({ ...editingEmp, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : 'Lưu thông tin'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
