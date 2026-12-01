import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Power, Search, X } from 'lucide-react';
import { AttendanceSymbol, SymbolCategory } from '../../types/hr';

interface SymbolsViewProps {
  symbols: AttendanceSymbol[];
  onAddSymbol: (sym: AttendanceSymbol) => Promise<void>;
  onUpdateSymbol: (sym: AttendanceSymbol) => Promise<void>;
}

const CATEGORIES: SymbolCategory[] = [
  'Đi làm',
  'Nghỉ phép',
  'Nghỉ bù',
  'Nghỉ chế độ / Ốm',
  'Công tác / Học / Tuyến',
  'Lễ tết',
  'Nghỉ khác / Không lương',
  'Kết hợp',
];

export const SymbolsView: React.FC<SymbolsViewProps> = ({
  symbols,
  onAddSymbol,
  onUpdateSymbol,
}) => {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'Tất cả' | SymbolCategory>('Tất cả');
  const [editing, setEditing] = useState<AttendanceSymbol | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return symbols.filter((s) => {
      if (catFilter !== 'Tất cả' && s.category !== catFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      }
      return true;
    });
  }, [symbols, catFilter, search]);

  const openNew = () => {
    setEditing({
      id: `sym-${Date.now()}`,
      code: '',
      name: '',
      category: 'Kết hợp',
      isCombined: false,
      isActive: true,
      colorHex: '#0369A1',
      components: {
        workDays: 0,
        leaveDays: 0,
        compOffDays: 0,
        unpaidDays: 0,
        holidayDays: 0,
        businessTripDays: 0,
        studyDays: 0,
        sickDays: 0,
        fieldTripDays: 0,
        practiceDays: 0,
        otherPaidDays: 0,
      },
    });
    setIsNew(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (isNew) {
      await onAddSymbol(editing);
      setNotice(`Đã thêm ký hiệu "${editing.code}" vào danh mục KH.`);
    } else {
      await onUpdateSymbol(editing);
      setNotice(`Đã cập nhật ký hiệu "${editing.code}". Dữ liệu chấm công lịch sử vẫn được bảo toàn.`);
    }
    setEditing(null);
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã hoặc nội dung ký hiệu..."
              className="w-64 rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-sky-600 focus:outline-none"
            />
          </div>

          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value as 'Tất cả' | SymbolCategory)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="Tất cả">Tất cả nhóm ký hiệu ({symbols.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
        >
          <Plus className="h-4 w-4" />
          Bổ sung ký hiệu
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[#0F3D73] font-semibold text-white">
              <tr>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3 text-center">STT</th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3">Ký hiệu</th>
                <th className="border-b border-r border-[#1E4F8A] px-4 py-3">Nội dung (Sheet KH)</th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3">Phân loại</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Làm</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Phép</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">NB</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Lễ</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">CT/H/T</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">Ốm/CĐ</th>
                <th className="border-b border-r border-[#1E4F8A] px-2.5 py-3 text-right">KL</th>
                <th className="border-b border-r border-[#1E4F8A] px-3 py-3">Trạng thái</th>
                <th className="border-b border-[#1E4F8A] px-3 py-3 text-center">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s, idx) => (
                <tr
                  key={s.id}
                  className={
                    !s.isActive
                      ? 'bg-slate-100 opacity-65'
                      : 'odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors'
                  }
                >
                  <td className="border-b border-r border-slate-300 px-3 py-2.5 text-center font-medium text-slate-600 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="font-mono-tabular border-b border-r border-slate-300 px-3 py-2.5 font-bold text-sky-900 whitespace-nowrap">
                    {s.code}
                  </td>
                  <td className="border-b border-r border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-900">
                    {s.name}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-2.5 text-slate-700 whitespace-nowrap">
                    {s.category}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.workDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right font-bold text-sky-900 tabular-nums">
                    {s.components.leaveDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.compOffDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.holidayDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.businessTripDays +
                      s.components.studyDays +
                      s.components.fieldTripDays +
                      s.components.practiceDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.sickDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-2.5 py-2.5 text-right tabular-nums">
                    {s.components.unpaidDays || '-'}
                  </td>
                  <td className="border-b border-r border-slate-300 px-3 py-2.5 whitespace-nowrap">
                    <span className={s.isActive ? 'font-bold text-teal-700' : 'text-slate-500'}>
                      {s.isActive ? 'Đang dùng' : 'Ngừng dùng'}
                    </span>
                  </td>
                  <td className="border-b border-slate-300 px-3 py-2.5 text-center whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ ...s, components: { ...s.components } });
                          setIsNew(false);
                        }}
                        title="Sửa quy đổi"
                        className="rounded p-1.5 text-slate-700 hover:bg-sky-100 hover:text-sky-900"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSymbol({ ...s, isActive: !s.isActive })}
                        title={s.isActive ? 'Ngừng sử dụng ký hiệu' : 'Kích hoạt lại ký hiệu'}
                        className="rounded p-1.5 text-slate-700 hover:bg-amber-100 hover:text-amber-700"
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit / Add Symbol Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">
                {isNew ? 'Thêm ký hiệu chấm công mới' : `Chỉnh sửa ký hiệu: ${editing.code}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Mã ký hiệu *
                </label>
                <input
                  required
                  type="text"
                  value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                  className="font-mono-tabular w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Nhóm</label>
                <select
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value as SymbolCategory })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nội dung / Diễn giải *
                </label>
                <input
                  required
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2 border-t border-slate-100 pt-2">
                <div className="mb-2 text-xs font-bold text-slate-700">
                  Quy đổi thành phần ngày công (ví dụ: 0, 0.5 hoặc 1)
                </div>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                  {(
                    [
                      ['workDays', 'Đi làm (X)'],
                      ['leaveDays', 'Phép (P)'],
                      ['compOffDays', 'Nghỉ bù (NB)'],
                      ['unpaidDays', 'Không lương'],
                      ['holidayDays', 'Lễ tết (LT)'],
                      ['businessTripDays', 'Công tác (CT)'],
                      ['studyDays', 'Học (H)'],
                      ['sickDays', 'Ốm / Chế độ'],
                      ['fieldTripDays', 'Khám tuyến (T)'],
                      ['practiceDays', 'Thực hành (TH)'],
                      ['otherPaidDays', 'Khác (O, ĐH, C)'],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field}>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">
                        {label}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        max="1"
                        value={editing.components[field]}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            components: {
                              ...editing.components,
                              [field]: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800"
              >
                Lưu ký hiệu
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
