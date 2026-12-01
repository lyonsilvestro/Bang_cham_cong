import React, { useState } from 'react';
import { Check, Lock, Mail, Plus, Power, Shield, Trash2, UserCheck, X } from 'lucide-react';
import { AppUser, UserRole } from '../../types/hr';

interface UsersViewProps {
  users: AppUser[];
  activeUserId: string;
  rooms: string[];
  allowedEmails: string[];
  currentAuthEmail: string;
  isWorkspaceAdmin: boolean;
  onSwitchUser: (userId: string) => void;
  onSaveUsers: (users: AppUser[]) => Promise<void>;
  onSaveAllowedEmails: (emails: string[]) => Promise<void>;
}

const ROLES: UserRole[] = ['Quản trị viên', 'Trưởng khoa', 'Chấm công viên', 'Nhân viên'];
const PRIMARY_ADMIN_EMAIL = 'lyonsilvestro@gmail.com';

export const UsersView: React.FC<UsersViewProps> = ({
  users,
  activeUserId,
  rooms,
  allowedEmails,
  currentAuthEmail,
  isWorkspaceAdmin,
  onSwitchUser,
  onSaveUsers,
  onSaveAllowedEmails,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<AppUser | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState<string | null>(null);
  const [emailErr, setEmailErr] = useState<string | null>(null);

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

  const handleAddAllowedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg(null);
    setEmailErr(null);
    const clean = newEmail.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setEmailErr('Vui lòng nhập đúng định dạng địa chỉ email Google (ví dụ: ten@gmail.com).');
      return;
    }
    if (allowedEmails.includes(clean)) {
      setEmailErr(`Email "${clean}" đã có trong danh sách được phép truy cập.`);
      return;
    }
    setEmailBusy(true);
    try {
      await onSaveAllowedEmails([...allowedEmails, clean]);
      setNewEmail('');
      setEmailMsg(`Đã cấp quyền truy cập cho tài khoản Google: ${clean}`);
    } catch {
      setEmailErr('Không thể cập nhật quyền truy cập. Chỉ Quản trị viên gốc mới có quyền thay đổi.');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRemoveAllowedEmail = async (target: string) => {
    if (target.toLowerCase() === PRIMARY_ADMIN_EMAIL) return;
    setEmailMsg(null);
    setEmailErr(null);
    setEmailBusy(true);
    try {
      await onSaveAllowedEmails(allowedEmails.filter((e) => e !== target));
      setEmailMsg(`Đã thu hồi quyền truy cập của ${target}.`);
    } catch {
      setEmailErr('Không thể thu hồi quyền truy cập.');
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Google Accounts Whitelist Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-start gap-2.5">
            <Mail className="mt-0.5 h-5 w-5 text-sky-800" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Tài khoản Google được phép truy cập dữ liệu Khoa
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Chỉ những địa chỉ Gmail có trong danh sách này mới xem và thao tác được dữ liệu
                chấm công, nhân sự và phép năm khi đăng nhập bằng Google.
              </p>
            </div>
          </div>
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 tabular-nums">
            {allowedEmails.length} / 50 tài khoản
          </span>
        </div>

        {emailMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-900">
            <Check className="h-4 w-4 shrink-0 text-teal-700" />
            {emailMsg}
          </div>
        )}
        {emailErr && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {emailErr}
          </div>
        )}

        {isWorkspaceAdmin ? (
          <form onSubmit={handleAddAllowedEmail} className="flex flex-wrap gap-2">
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Nhập địa chỉ Gmail của cán bộ (VD: nguyenvana@gmail.com)..."
              className="flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={emailBusy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {emailBusy ? 'Đang đồng bộ...' : 'Cấp quyền truy cập'}
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <Lock className="h-4 w-4 shrink-0" />
            Chỉ tài khoản quản trị hệ thống ({PRIMARY_ADMIN_EMAIL}) mới có quyền thêm hoặc gỡ Gmail
            được phép truy cập.
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {allowedEmails.map((em) => {
            const isOwner = em.toLowerCase() === PRIMARY_ADMIN_EMAIL;
            const isSelf = em.toLowerCase() === currentAuthEmail.toLowerCase();
            return (
              <div
                key={em}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs"
              >
                <span className="font-mono font-semibold text-slate-800">{em}</span>
                {isOwner && (
                  <span className="rounded bg-sky-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    Quản trị gốc
                  </span>
                )}
                {!isOwner && isSelf && (
                  <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                    Bạn
                  </span>
                )}
                {isWorkspaceAdmin && !isOwner && (
                  <button
                    type="button"
                    disabled={emailBusy}
                    onClick={() => handleRemoveAllowedEmail(em)}
                    title="Gỡ quyền truy cập"
                    className="rounded p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Internal Role Roster Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="text-sm text-slate-600">
          Quản lý hồ sơ người chấm công và vai trò hiển thị trên biểu mẫu khoa.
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
