import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Eye, RefreshCw, X } from 'lucide-react';
import { AttendanceSymbol, InvalidSymbolOccurrence } from '../types/hr';

interface InvalidSymbolModalProps {
  isOpen: boolean;
  occurrences: InvalidSymbolOccurrence[];
  symbols: AttendanceSymbol[];
  sourceLabel?: string;
  onConfirm: (resolutions: Record<string, string>) => void; // key: `${rowIndex}:${colIndex}` -> chosen symbol code (or '' to clear/keep empty, or '__SKIP__' to keep raw for manual edit)
  onSkipAndEdit: () => void;
  onCancel: () => void;
}

export const InvalidSymbolModal: React.FC<InvalidSymbolModalProps> = ({
  isOpen,
  occurrences,
  symbols,
  sourceLabel = 'dữ liệu vừa dán',
  onConfirm,
  onSkipAndEdit,
  onCancel,
}) => {
  const activeSymbols = useMemo(() => symbols.filter((s) => s.isActive), [symbols]);

  // Group occurrences by raw invalid token
  const groupedTokens = useMemo(() => {
    const map = new Map<string, InvalidSymbolOccurrence[]>();
    for (const occ of occurrences) {
      const list = map.get(occ.rawValue) || [];
      list.push(occ);
      map.set(occ.rawValue, list);
    }
    return Array.from(map.entries()).map(([token, items]) => ({
      token,
      count: items.length,
      items,
    }));
  }, [occurrences]);

  // Batch mapping per token
  const [batchMap, setBatchMap] = useState<Record<string, string>>({});
  // Per-cell override mapping `${rowIndex}:${colIndex}` -> code
  const [cellOverrides, setCellOverrides] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<'grouped' | 'per-cell'>('grouped');
  const [showPreview, setShowPreview] = useState(false);

  if (!isOpen || occurrences.length === 0) return null;

  const getResolvedCodeForOccurrence = (occ: InvalidSymbolOccurrence): string => {
    const cellKey = `${occ.rowIndex}:${occ.colIndex}`;
    if (cellOverrides[cellKey] !== undefined) return cellOverrides[cellKey];
    if (batchMap[occ.rawValue] !== undefined) return batchMap[occ.rawValue];
    return '';
  };

  const resolvedCount = occurrences.filter((occ) => getResolvedCodeForOccurrence(occ) !== '').length;
  const allResolved = resolvedCount === occurrences.length;

  const handleBatchChange = (token: string, newCode: string) => {
    setBatchMap((prev) => ({ ...prev, [token]: newCode }));
    // Apply to any cells of that token that don't have a manual override or clear override to sync
    setCellOverrides((prev) => {
      const next = { ...prev };
      occurrences
        .filter((o) => o.rawValue === token)
        .forEach((o) => {
          delete next[`${o.rowIndex}:${o.colIndex}`];
        });
      return next;
    });
  };

  const handleApplyConfirm = () => {
    const finalMap: Record<string, string> = {};
    for (const occ of occurrences) {
      const cellKey = `${occ.rowIndex}:${occ.colIndex}`;
      const chosen = getResolvedCodeForOccurrence(occ);
      if (chosen) {
        finalMap[cellKey] = chosen;
      }
    }
    onConfirm(finalMap);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-red-100 bg-red-50/70 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-red-900">
                PHÁT HIỆN KÝ HIỆU CHẤM CÔNG KHÔNG HỢP LỆ
              </h2>
              <p className="mt-1 text-sm text-red-800/90">
                Phát hiện <strong className="tabular-nums">{occurrences.length}</strong> ô chứa ký
                hiệu không nằm trong danh mục KH hợp lệ từ {sourceLabel}. Vui lòng chọn ký hiệu thay
                thế trước khi áp dụng.
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-red-100/70 hover:text-slate-800"
            title="Hủy thao tác"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher & Summary Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-6 py-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode('grouped')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'grouped'
                  ? 'bg-sky-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Thay thế hàng loạt ({groupedTokens.length} mã lỗi)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('per-cell')}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                viewMode === 'per-cell'
                  ? 'bg-sky-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Chi tiết từng ô ({occurrences.length} vị trí)
            </button>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-slate-600 tabular-nums">
              Đã chọn thay thế: <strong className="text-sky-800">{resolvedCount}</strong> /{' '}
              {occurrences.length} ô
            </span>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showPreview
                  ? 'border-teal-600 bg-teal-50 text-teal-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {showPreview ? 'Ẩn xem trước' : 'Xem trước thay đổi'}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {viewMode === 'grouped' ? (
            <div className="overflow-hidden rounded-lg border border-slate-300">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
                  <tr>
                    <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5">Ký hiệu lỗi</th>
                    <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5 text-right">
                      Số lượng
                    </th>
                    <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5">
                      Vị trí tiêu biểu
                    </th>
                    <th className="border-b border-[#1E4F8A] px-4 py-2.5">
                      Ký hiệu thay thế hàng loạt
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {groupedTokens.map((group) => {
                    const first = group.items[0];
                    const selected = batchMap[group.token] || '';
                    return (
                      <tr
                        key={group.token}
                        className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/80"
                      >
                        <td className="border-b border-r border-slate-300 px-4 py-3">
                          <span className="font-mono-tabular inline-block rounded border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-bold text-red-700">
                            {group.token}
                          </span>
                        </td>
                        <td className="border-b border-r border-slate-300 px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                          {group.count}
                        </td>
                        <td className="border-b border-r border-slate-300 px-4 py-3 text-xs text-slate-700">
                          <div>
                            {first.employeeName} · Ngày {first.dateStr}
                          </div>
                          {group.count > 1 && (
                            <div className="mt-0.5 text-slate-500">
                              và {group.count - 1} vị trí khác
                            </div>
                          )}
                        </td>
                        <td className="border-b border-slate-300 px-4 py-3">
                          <select
                            value={selected}
                            onChange={(e) => handleBatchChange(group.token, e.target.value)}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-sky-600 focus:outline-none"
                          >
                            <option value="">-- Chọn ký hiệu thay thế --</option>
                            {activeSymbols.map((sym) => (
                              <option key={sym.id} value={sym.code}>
                                {sym.code} — {sym.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-slate-300">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
                  <tr>
                    <th className="border-b border-r border-[#1E4F8A] px-3 py-2.5">Nhân viên</th>
                    <th className="border-b border-r border-[#1E4F8A] px-3 py-2.5">Ngày</th>
                    <th className="border-b border-r border-[#1E4F8A] px-3 py-2.5">Ký hiệu lỗi</th>
                    <th className="border-b border-[#1E4F8A] px-3 py-2.5">Ký hiệu thay thế</th>
                  </tr>
                </thead>
                <tbody>
                  {occurrences.map((occ) => {
                    const cellKey = `${occ.rowIndex}:${occ.colIndex}`;
                    const currentVal = getResolvedCodeForOccurrence(occ);
                    return (
                      <tr
                        key={cellKey}
                        className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/80"
                      >
                        <td className="border-b border-r border-slate-300 px-3 py-2.5 font-semibold text-slate-900">
                          {occ.employeeName}
                        </td>
                        <td className="border-b border-r border-slate-300 px-3 py-2.5 text-xs text-slate-700 tabular-nums">
                          {occ.dateStr}
                        </td>
                        <td className="border-b border-r border-slate-300 px-3 py-2.5">
                          <span className="font-mono-tabular inline-block rounded border border-red-300 bg-red-50 px-2 py-0.5 text-xs font-bold text-red-700">
                            {occ.rawValue}
                          </span>
                        </td>
                        <td className="border-b border-slate-300 px-3 py-2.5">
                          <select
                            value={currentVal}
                            onChange={(e) =>
                              setCellOverrides((prev) => ({ ...prev, [cellKey]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-sky-600 focus:outline-none"
                          >
                            <option value="">-- Chọn ký hiệu thay thế --</option>
                            {activeSymbols.map((sym) => (
                              <option key={sym.id} value={sym.code}>
                                {sym.code} — {sym.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Preview Drawer */}
          {showPreview && (
            <div className="mt-4 rounded-lg border border-teal-200 bg-teal-50/50 p-4">
              <div className="mb-2 flex items-center gap-2 text-xs font-bold text-teal-900">
                <RefreshCw className="h-3.5 w-3.5" />
                XEM TRƯỚC KẾT QUẢ THAY THẾ ({resolvedCount}/{occurrences.length} ô sẽ cập nhật)
              </div>
              <div className="max-h-44 overflow-y-auto rounded border border-teal-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-teal-50 text-teal-900">
                    <tr>
                      <th className="px-3 py-1.5">Nhân viên</th>
                      <th className="px-3 py-1.5">Ngày</th>
                      <th className="px-3 py-1.5">Giá trị cũ</th>
                      <th className="px-3 py-1.5">Giá trị mới</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {occurrences.map((occ) => {
                      const nextVal = getResolvedCodeForOccurrence(occ);
                      const symObj = activeSymbols.find((s) => s.code === nextVal);
                      return (
                        <tr key={`${occ.rowIndex}:${occ.colIndex}`}>
                          <td className="px-3 py-1.5 font-medium text-slate-800">
                            {occ.employeeName}
                          </td>
                          <td className="px-3 py-1.5 tabular-nums text-slate-600">
                            {occ.dateStr}
                          </td>
                          <td className="px-3 py-1.5 font-mono-tabular text-red-600 line-through">
                            {occ.rawValue}
                          </td>
                          <td className="px-3 py-1.5">
                            {nextVal ? (
                              <span className="font-semibold text-teal-700">
                                {nextVal} ({symObj?.name})
                              </span>
                            ) : (
                              <span className="italic text-amber-700">Chưa chọn thay thế</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <div className="text-xs text-slate-500">
            Các ô ký hiệu hợp lệ trong vùng dữ liệu vẫn được bảo toàn nguyên vẹn.
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Hủy thao tác
            </button>
            <button
              type="button"
              onClick={onSkipAndEdit}
              className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
            >
              Bỏ qua ô lỗi & tiếp tục sửa
            </button>
            <button
              type="button"
              onClick={handleApplyConfirm}
              disabled={resolvedCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-900 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              {allResolved
                ? 'Xác nhận thay thế tất cả'
                : `Áp dụng (${resolvedCount}/${occurrences.length} ô)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
