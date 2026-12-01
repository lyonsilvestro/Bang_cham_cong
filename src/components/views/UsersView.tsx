import React, { useState } from 'react';
import { Plus, Power, Shield, UserCheck, X } from 'lucide-react';
import { AppUser, UserRole } from '../../types/hr';

interface UsersViewProps {
  users: AppUser[];
  activeUserId: string;
  rooms: string[];
  onSwitchUser: (userId: string) => void;
  onSaveUsers: (users: AppUser[]) => Promise<void>;
}

const ROLES: UserRole[] = ['Quản trị viên', 'Trưởng khoa', 'Chấm công viên', 'Nhân viên'];

export const UsersView: React.FC<UsersViewProps> = ({
  users,
  activeUserId,
  rooms,
  onSwitchUser,
  onSaveUsers,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AppUser | null>(null);

  const openAdd = () => {
    setEditing({
      id: `usr-${Date.now()}`,
      username: '',
      fullName: '',
      role: 'Chấm công viên',
      roomScope: 'Tất cả',
      isActive: true,
      lastActiveAt: new Date().toISOString(),
    });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const exists = users.some((u) => u.id === editing.id);
    const next = exists ? users.map((u) => (u.id === editing.id ? editing : u)) : [...users, editing];
    await onSaveUsers(next);
    setShowModal(false);
    setEditing(null);
  };

  const toggleActive = async (user: AppUser) => {
    const next = users.map((u) => (u.id === user.id ? { ...u, isActive: !u.isActive } : u));
    await onSaveUsers(next);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm text-slate-600">
          Quản lý tài khoản và phân quyền thao tác trong Khoa Cận Lâm Sàng.
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
        >
          <Plus className="h-4 w-4" />
          Thêm người dùng
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
            <tr>
              <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Tài khoản</th>
              <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Họ và tên</th>
              <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Vai trò</th>
              <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Phạm vi phòng</th>
              <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Trạng thái</th>
              <th className="border-b border-[#1E4F8A] px-4 py-3 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => {
              const isCurrent = u.id === activeUserId;
              return (
                <tr
                  key={u.id}
                  className={
                    !u.isActive
                      ? 'bg-slate-100 opacity-60'
                      : 'odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors'
                  }
                >
                  <td className="font-mono-tabular border-b border-r border-slate-300 px-4 py-3 font-bold text-sky-900">
                    {u.username}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3 font-semibold text-slate-900">
                    {u.fullName}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                      <Shield className="h-3.5 w-3.5 text-sky-700" />
                      {u.role}
                    </span>
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3 text-slate-700">
                    {u.roomScope}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-3">
                    <span className={u.isActive ? 'text-xs font-bold text-teal-700' : 'text-xs text-slate-500'}>
                      {u.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                    </span>
                  </td>
                  <td className="border-b border-slate-300 px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      {!isCurrent && u.isActive && (
                        <button
                          type="button"
                          onClick={() => onSwitchUser(u.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-900 hover:bg-sky-100"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Chọn phiên làm việc
                        </button>
                      )}
                      {isCurrent && (
                        <span className="text-xs font-bold text-teal-700">Đang đăng nhập</span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleActive(u)}
                        className="rounded p-1.5 text-slate-600 hover:bg-slate-200 hover:text-slate-900"
                        title={u.isActive ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {showModal && editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">Thêm tài khoản người dùng</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-6">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tên đăng nhập *
                </label>
                <input
                  required
                  type="text"
                  value={editing.username}
                  onChange={(e) => setEditing({ ...editing, username: e.target.value })}
                  className="font-mono-tabular w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Họ và tên *</label>
                <input
                  required
                  type="text"
                  value={editing.fullName}
                  onChange={(e) => setEditing({ ...editing, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Vai trò</label>
                <select
                  value={editing.role}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value as UserRole })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Phạm vi phòng
                </label>
                <select
                  value={editing.roomScope}
                  onChange={(e) => setEditing({ ...editing, roomScope: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="Tất cả">Tất cả các phòng</option>
                  {rooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                Lưu tài khoản
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
