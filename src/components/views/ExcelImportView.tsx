import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import {
  AppDatabase,
  Employee,
  LeaveAccount,
  MonthlyTimesheet,
} from '../../types/hr';
import {
  analyzeExcelWorkbook,
  WorkbookAnalysisResult,
} from '../../utils/excelService';
import { resolveAttendanceSymbol } from '../../utils/attendanceEngine';
import { InvalidSymbolModal } from '../InvalidSymbolModal';

interface ExcelImportViewProps {
  db: AppDatabase;
  currentUserFullName: string;
  onCommitImport: (payload: {
    employees?: Employee[];
    timesheets?: Record<string, MonthlyTimesheet>;
    leaveAccounts?: LeaveAccount[];
  }) => Promise<void>;
}

export const ExcelImportView: React.FC<ExcelImportViewProps> = ({
  db,
  currentUserFullName,
  onCommitImport,
}) => {
  const [analysis, setAnalysis] = useState<WorkbookAnalysisResult | null>(null);
  const [selectedSheets, setSelectedSheets] = useState<Record<string, boolean>>({});
  const [showInvalidModal, setShowInvalidModal] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResultMessage(null);
    const buffer = await file.arrayBuffer();
    const res = analyzeExcelWorkbook(
      buffer,
      file.name,
      db.symbols,
      db.employees,
      db.settings.activeYear,
      db.settings.rooms[0] || 'Phòng Xét nghiệm'
    );
    setAnalysis(res);
    const initSel: Record<string, boolean> = {};
    res.sheetPreviews.forEach((sp) => {
      initSel[sp.sheetName] = sp.detectedType !== 'unknown' && sp.detectedType !== 'kh';
    });
    setSelectedSheets(initSel);
    if (res.invalidOccurrences.length > 0) {
      setShowInvalidModal(true);
    }
    e.target.value = '';
  };

  const commitAnalysisToDb = async (currentAnalysis: WorkbookAnalysisResult) => {
    setImporting(true);
    try {
      const timesheets: Record<string, MonthlyTimesheet> = {};
      const leaveAccounts: LeaveAccount[] = [];
      const empByName = new Map<string, Employee>();
      currentAnalysis.detectedEmployees.forEach((emp) => {
        empByName.set(emp.fullName.trim().toLowerCase(), emp);
      });

      for (const sp of currentAnalysis.sheetPreviews) {
        if (!selectedSheets[sp.sheetName]) continue;

        if (sp.detectedType === 'monthly' && sp.month) {
          const key = `${sp.year}-${String(sp.month).padStart(2, '0')}`;
          const rows: Record<string, Record<string, string>> = {};
          for (const r of sp.rows) {
            const emp = empByName.get(r.fullName.trim().toLowerCase());
            if (!emp) continue;
            rows[emp.id] = r.days;
          }
          timesheets[key] = {
            year: sp.year,
            month: sp.month,
            isConfirmed: false,
            updatedAt: new Date().toISOString(),
            updatedBy: currentUserFullName,
            rows,
          };
        }

        if (sp.detectedType === 'th_phep' && sp.leaveAccountsPreview) {
          for (const la of sp.leaveAccountsPreview) {
            const emp = empByName.get(la.fullName.trim().toLowerCase());
            if (!emp) continue;
            emp.entitledLeaveDays = la.entitledDays;
            emp.carryOverLeaveDays = la.carryOverDays;
            leaveAccounts.push({
              id: `la-${sp.year}-${emp.id}`,
              employeeId: emp.id,
              year: sp.year,
              leaveStartDate: emp.leaveStartDate,
              standardDays: db.settings.leavePolicy.standardAnnualDays,
              entitledDays: la.entitledDays,
              carryOverFromPrevYear: la.carryOverDays,
              adjustmentIncrease: 0,
              adjustmentDecrease: 0,
            });
          }
        }
      }

      await onCommitImport({
        employees: currentAnalysis.detectedEmployees,
        timesheets,
        leaveAccounts,
      });

      setResultMessage(
        `Nhập thành công file "${currentAnalysis.fileName}": ${
          Object.keys(timesheets).length
        } bảng chấm công tháng, ${currentAnalysis.detectedEmployees.length} hồ sơ nhân viên.`
      );
      setAnalysis(null);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {resultMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-5 py-3.5 text-sm font-medium text-teal-900">
          <CheckCircle2 className="h-5 w-5 text-teal-700" />
          {resultMessage}
        </div>
      )}

      {/* Upload Zone */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
            <FileSpreadsheet className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">
            Nhập dữ liệu từ file Excel chấm công Khoa Cận Lâm Sàng
          </h3>
          <p className="mt-1 max-w-xl text-sm text-slate-600">
            Hỗ trợ file <span className="font-mono-tabular font-semibold">BangchamcongkhoaCLSnam2026.xlsx</span>{' '}
            (tự động nhận diện các sheet tháng T1–T12, sheet TH phép, danh sách nhân viên và ký hiệu kết hợp nhiều dòng).
          </p>
          <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-sky-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800">
            <Upload className="h-4 w-4" />
            Chọn file Excel (.xlsx, .xls)
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Preview Analyzed Sheets */}
      {analysis && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Kết quả phân tích: {analysis.fileName}
              </h3>
              <p className="text-xs text-slate-500">
                Tìm thấy {analysis.sheetPreviews.length} sheet · {analysis.detectedEmployees.length}{' '}
                nhân viên
              </p>
            </div>

            {analysis.invalidOccurrences.length > 0 && (
              <button
                type="button"
                onClick={() => setShowInvalidModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <AlertTriangle className="h-4 w-4" />
                Xử lý {analysis.invalidOccurrences.length} ký hiệu lỗi
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-300">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#0F3D73] text-xs font-semibold text-white">
                <tr>
                  <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5">Chọn nhập</th>
                  <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5">Tên Sheet</th>
                  <th className="border-b border-r border-[#1E4F8A] px-4 py-2.5">
                    Loại dữ liệu nhận diện
                  </th>
                  <th className="border-b border-[#1E4F8A] px-4 py-2.5 text-right">
                    Số dòng dữ liệu
                  </th>
                </tr>
              </thead>
              <tbody>
                {analysis.sheetPreviews.map((sp) => (
                  <tr
                    key={sp.sheetName}
                    className="odd:bg-white even:bg-slate-100/75 hover:bg-sky-50/90 transition-colors"
                  >
                    <td className="border-b border-r border-slate-300 px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedSheets[sp.sheetName])}
                        disabled={sp.detectedType === 'unknown'}
                        onChange={(e) =>
                          setSelectedSheets((prev) => ({
                            ...prev,
                            [sp.sheetName]: e.target.checked,
                          }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-sky-800"
                      />
                    </td>
                    <td className="font-mono-tabular border-b border-r border-slate-300 px-4 py-2.5 font-bold text-slate-900">
                      {sp.sheetName}
                    </td>
                    <td className="border-b border-r border-slate-300 px-4 py-2.5 text-slate-700">
                      {sp.detectedType === 'monthly' &&
                        `Bảng chấm công Tháng ${String(sp.month).padStart(2, '0')}/${sp.year}`}
                      {sp.detectedType === 'th_phep' && 'Bảng tổng hợp phép năm (TH phép)'}
                      {sp.detectedType === 'kh' && 'Danh mục ký hiệu (KH - dùng đối chiếu)'}
                      {sp.detectedType === 'employees' && 'Danh sách nhân viên'}
                      {sp.detectedType === 'unknown' && 'Sheet phụ / không chứa bảng chuẩn'}
                    </td>
                    <td className="border-b border-slate-300 px-4 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                      {sp.rowCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setAnalysis(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={importing || analysis.invalidOccurrences.length > 0}
              onClick={() => commitAnalysisToDb(analysis)}
              className="rounded-lg bg-sky-900 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            >
              {importing ? 'Đang nhập dữ liệu...' : 'Xác nhận nhập vào hệ thống'}
            </button>
          </div>
        </div>
      )}

      {analysis && (
        <InvalidSymbolModal
          isOpen={showInvalidModal}
          occurrences={analysis.invalidOccurrences}
          symbols={db.symbols}
          sourceLabel={`file Excel "${analysis.fileName}"`}
          onConfirm={(resolutions) => {
            // Apply resolutions back into analysis sheetPreviews
            const updatedPreviews = analysis.sheetPreviews.map((sp) => {
              if (sp.detectedType !== 'monthly') return sp;
              const updatedRows = sp.rows.map((r, rIdx) => {
                const nextDays = { ...r.days };
                Object.keys(nextDays).forEach((dayStr) => {
                  const colIdx = Number(dayStr) - 1;
                  const key = `${rIdx}:${colIdx}`;
                  if (resolutions[key]) {
                    nextDays[dayStr] = resolutions[key];
                  }
                });
                return { ...r, days: nextDays };
              });
              return { ...sp, rows: updatedRows };
            });

            // Recompute any remaining invalids
            const remaining: typeof analysis.invalidOccurrences = [];
            updatedPreviews.forEach((sp) => {
              if (sp.detectedType !== 'monthly' || !sp.month) return;
              sp.rows.forEach((r, rIdx) => {
                Object.entries(r.days).forEach(([dayStr, val]) => {
                  const res = resolveAttendanceSymbol(val, db.symbols);
                  if (!res.isValid) {
                    const day = Number(dayStr);
                    remaining.push({
                      rowIndex: rIdx,
                      colIndex: day - 1,
                      employeeId: r.code || r.fullName,
                      employeeName: r.fullName,
                      day,
                      dateStr: `${String(day).padStart(2, '0')}/${String(sp.month).padStart(2, '0')}/${sp.year}`,
                      rawValue: val,
                    });
                  }
                });
              });
            });

            setAnalysis({
              ...analysis,
              sheetPreviews: updatedPreviews,
              invalidOccurrences: remaining,
            });
            if (remaining.length === 0) {
              setShowInvalidModal(false);
            }
          }}
          onSkipAndEdit={() => {
            setAnalysis({ ...analysis, invalidOccurrences: [] });
            setShowInvalidModal(false);
          }}
          onCancel={() => {
            setShowInvalidModal(false);
            setAnalysis(null);
          }}
        />
      )}
    </div>
  );
};
