import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AttendanceSymbol,
  DailyCellMap,
  Employee,
  HolidayItem,
  InvalidSymbolOccurrence,
} from '../types/hr';
import {
  findHolidayForDay,
  getWeekdayShortVi,
  isWeekendDay,
  parseExcelClipboardText,
  resolveAttendanceSymbol,
  summarizeEmployeeMonth,
} from '../utils/attendanceEngine';
import { InvalidSymbolModal } from './InvalidSymbolModal';

export interface GridRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

interface PendingCommit {
  sourceLabel: string;
  targetUpdates: Array<{ rowIndex: number; colIndex: number; value: string }>;
  invalidOccurrences: InvalidSymbolOccurrence[];
}

interface SpreadsheetGridProps {
  year: number;
  month: number;
  daysInMonth: number;
  employees: Employee[];
  rows: Record<string, DailyCellMap>;
  symbols: AttendanceSymbol[];
  holidays: HolidayItem[];
  onChangeRows: (nextRows: Record<string, DailyCellMap>) => void;
  onUndoRedoStateChange?: (canUndo: boolean, canRedo: boolean) => void;
  externalActionRef?: React.MutableRefObject<{
    undo: () => void;
    redo: () => void;
    fillSelection: (value: string) => void;
    clearSelection: () => void;
    copySelection: () => void;
    getSelectionInfo: () => { count: number; rangeLabel: string };
  } | null>;
}

function normalizeRange(r: GridRange): GridRange {
  return {
    startRow: Math.min(r.startRow, r.endRow),
    endRow: Math.max(r.startRow, r.endRow),
    startCol: Math.min(r.startCol, r.endCol),
    endCol: Math.max(r.startCol, r.endCol),
  };
}

function getSymbolStyle(
  rawValue: string,
  symbols: AttendanceSymbol[]
): { bg: string; text: string; isInvalid: boolean; title?: string } {
  if (!rawValue || !rawValue.trim()) {
    return { bg: '', text: 'text-slate-700', isInvalid: false };
  }
  const res = resolveAttendanceSymbol(rawValue, symbols, { allowInactiveForHistory: true });
  if (!res.isValid || !res.symbol) {
    return {
      bg: 'bg-red-100/90 ring-1 ring-inset ring-red-500',
      text: 'text-red-800 font-bold',
      isInvalid: true,
      title: `Ký hiệu không hợp lệ: "${rawValue}"`,
    };
  }
  const code = res.symbol.code;
  if (code === 'X') return { bg: '', text: 'text-slate-800 font-medium', isInvalid: false, title: res.symbol.name };
  if (code === 'X/2') return { bg: 'bg-teal-50/70', text: 'text-teal-800 font-medium', isInvalid: false, title: res.symbol.name };
  if (code.includes('P')) return { bg: 'bg-sky-50', text: 'text-sky-800 font-semibold', isInvalid: false, title: res.symbol.name };
  if (code.includes('NB')) return { bg: 'bg-indigo-50', text: 'text-indigo-800 font-semibold', isInvalid: false, title: res.symbol.name };
  if (code.includes('LT')) return { bg: 'bg-amber-100/80', text: 'text-amber-900 font-semibold', isInvalid: false, title: res.symbol.name };
  if (code === 'KL' || code === 'NV') return { bg: 'bg-rose-50', text: 'text-rose-700 font-semibold', isInvalid: false, title: res.symbol.name };
  if (code.includes('Ô') || code === 'TS' || code === 'KT' || code === 'DS' || code === 'CL' || code === '1/2CL' || code === 'VS' || code === 'TN') {
    return { bg: 'bg-orange-50', text: 'text-orange-800 font-semibold', isInvalid: false, title: res.symbol.name };
  }
  return { bg: 'bg-cyan-50/70', text: 'text-cyan-900 font-semibold', isInvalid: false, title: res.symbol.name };
}

export const SpreadsheetGrid: React.FC<SpreadsheetGridProps> = ({
  year,
  month,
  daysInMonth,
  employees,
  rows,
  symbols,
  holidays,
  onChangeRows,
  onUndoRedoStateChange,
  externalActionRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  // Selection state
  const [activeCell, setActiveCell] = useState<{ row: number; col: number } | null>(
    employees.length > 0 ? { row: 0, col: 0 } : null
  );
  const [selection, setSelection] = useState<GridRange | null>(
    employees.length > 0 ? { startRow: 0, startCol: 0, endRow: 0, endCol: 0 } : null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isFillDragging, setIsFillDragging] = useState(false);
  const [fillTargetRange, setFillTargetRange] = useState<GridRange | null>(null);

  // Inline editing state
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [editValue, setEditValue] = useState('');

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState<Record<string, DailyCellMap>[]>([]);
  const [redoStack, setRedoStack] = useState<Record<string, DailyCellMap>[]>([]);
  const internalClipboardRef = useRef<string>('');

  // Pending invalid symbol modal state
  const [pendingCommit, setPendingCommit] = useState<PendingCommit | null>(null);

  useEffect(() => {
    onUndoRedoStateChange?.(undoStack.length > 0, redoStack.length > 0);
  }, [undoStack.length, redoStack.length, onUndoRedoStateChange]);

  // Reset stacks when switching month/year
  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    setEditingCell(null);
    if (employees.length > 0) {
      setActiveCell({ row: 0, col: 0 });
      setSelection({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    } else {
      setActiveCell(null);
      setSelection(null);
    }
  }, [year, month]);

  const commitRowsWithHistory = useCallback(
    (nextRows: Record<string, DailyCellMap>) => {
      setUndoStack((prev) => [...prev.slice(-49), rows]);
      setRedoStack([]);
      onChangeRows(nextRows);
    },
    [rows, onChangeRows]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, rows]);
    onChangeRows(previous);
  }, [undoStack, rows, onChangeRows]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, rows]);
    onChangeRows(next);
  }, [redoStack, rows, onChangeRows]);

  const getCellValue = useCallback(
    (rowIdx: number, colIdx: number): string => {
      const emp = employees[rowIdx];
      if (!emp) return '';
      return rows[emp.id]?.[String(colIdx + 1)] ?? '';
    },
    [employees, rows]
  );

  const applyUpdatesToRows = useCallback(
    (updates: Array<{ rowIndex: number; colIndex: number; value: string }>) => {
      const nextRows: Record<string, DailyCellMap> = { ...rows };
      for (const u of updates) {
        const emp = employees[u.rowIndex];
        if (!emp) continue;
        const empRow = { ...(nextRows[emp.id] || {}) };
        if (!u.value) {
          delete empRow[String(u.colIndex + 1)];
        } else {
          empRow[String(u.colIndex + 1)] = u.value;
        }
        nextRows[emp.id] = empRow;
      }
      commitRowsWithHistory(nextRows);
    },
    [rows, employees, commitRowsWithHistory]
  );

  /**
   * Validates a batch of cell updates before committing.
   * If any symbol is invalid, opens InvalidSymbolModal without mutating data yet.
   */
  const validateAndCommitUpdates = useCallback(
    (
      rawUpdates: Array<{ rowIndex: number; colIndex: number; value: string }>,
      sourceLabel: string
    ) => {
      const normalizedUpdates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];
      const invalidOccurrences: InvalidSymbolOccurrence[] = [];

      for (const u of rawUpdates) {
        if (u.rowIndex < 0 || u.rowIndex >= employees.length) continue;
        if (u.colIndex < 0 || u.colIndex >= daysInMonth) continue;
        const emp = employees[u.rowIndex];
        const trimmed = u.value.trim();

        if (!trimmed) {
          normalizedUpdates.push({ ...u, value: '' });
          continue;
        }

        const resolved = resolveAttendanceSymbol(trimmed, symbols);
        if (resolved.isValid) {
          normalizedUpdates.push({ ...u, value: resolved.canonicalCode });
        } else {
          normalizedUpdates.push({ ...u, value: trimmed });
          const day = u.colIndex + 1;
          invalidOccurrences.push({
            rowIndex: u.rowIndex,
            colIndex: u.colIndex,
            employeeId: emp.id,
            employeeName: emp.fullName,
            day,
            dateStr: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
            rawValue: trimmed,
          });
        }
      }

      if (invalidOccurrences.length > 0) {
        setPendingCommit({
          sourceLabel,
          targetUpdates: normalizedUpdates,
          invalidOccurrences,
        });
        return false;
      }

      applyUpdatesToRows(normalizedUpdates);
      return true;
    },
    [employees, daysInMonth, symbols, month, year, applyUpdatesToRows]
  );

  const buildTsvFromSelection = useCallback((): string => {
    if (!selection) return '';
    const nr = normalizeRange(selection);
    const lines: string[] = [];
    for (let r = nr.startRow; r <= nr.endRow; r++) {
      const cols: string[] = [];
      for (let c = nr.startCol; c <= nr.endCol; c++) {
        const val = getCellValue(r, c);
        if (val.includes('\n') || val.includes('\t') || val.includes('"')) {
          cols.push(`"${val.replace(/"/g, '""')}"`);
        } else {
          cols.push(val);
        }
      }
      lines.push(cols.join('\t'));
    }
    return lines.join('\n');
  }, [selection, getCellValue]);

  const copySelectionToClipboard = useCallback(async () => {
    const tsv = buildTsvFromSelection();
    if (tsv === undefined) return;
    internalClipboardRef.current = tsv;
    try {
      await navigator.clipboard.writeText(tsv);
    } catch {
      // Fallback handled by internalClipboardRef
    }
  }, [buildTsvFromSelection]);

  const clearSelectedCells = useCallback(() => {
    if (!selection) return;
    const nr = normalizeRange(selection);
    const updates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];
    for (let r = nr.startRow; r <= nr.endRow; r++) {
      for (let c = nr.startCol; c <= nr.endCol; c++) {
        updates.push({ rowIndex: r, colIndex: c, value: '' });
      }
    }
    applyUpdatesToRows(updates);
  }, [selection, applyUpdatesToRows]);

  const fillSelectionWithValue = useCallback(
    (value: string) => {
      if (!selection) return;
      const nr = normalizeRange(selection);
      const updates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];
      for (let r = nr.startRow; r <= nr.endRow; r++) {
        for (let c = nr.startCol; c <= nr.endCol; c++) {
          updates.push({ rowIndex: r, colIndex: c, value });
        }
      }
      validateAndCommitUpdates(updates, 'điền hàng loạt vào vùng chọn');
    },
    [selection, validateAndCommitUpdates]
  );

  // Expose imperative actions to parent toolbar
  useEffect(() => {
    if (!externalActionRef) return;
    externalActionRef.current = {
      undo: handleUndo,
      redo: handleRedo,
      fillSelection: fillSelectionWithValue,
      clearSelection: clearSelectedCells,
      copySelection: copySelectionToClipboard,
      getSelectionInfo: () => {
        if (!selection) return { count: 0, rangeLabel: 'Chưa chọn ô' };
        const nr = normalizeRange(selection);
        const rowsCount = nr.endRow - nr.startRow + 1;
        const colsCount = nr.endCol - nr.startCol + 1;
        return {
          count: rowsCount * colsCount,
          rangeLabel: `${rowsCount} NV × ${colsCount} ngày (Ngày ${nr.startCol + 1}–${nr.endCol + 1})`,
        };
      },
    };
  }, [
    externalActionRef,
    handleUndo,
    handleRedo,
    fillSelectionWithValue,
    clearSelectedCells,
    copySelectionToClipboard,
    selection,
  ]);

  const processPastedText = useCallback(
    (rawText: string) => {
      if (!activeCell && !selection) return;
      const matrix = parseExcelClipboardText(rawText);
      if (matrix.length === 0) return;

      const nr = selection ? normalizeRange(selection) : null;
      const anchorRow = nr ? nr.startRow : activeCell!.row;
      const anchorCol = nr ? nr.startCol : activeCell!.col;

      const updates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];

      // If single value copied & multi-cell range selected -> fill entire selected range (Excel behavior!)
      if (
        matrix.length === 1 &&
        matrix[0].length === 1 &&
        nr &&
        (nr.endRow > nr.startRow || nr.endCol > nr.startCol)
      ) {
        const val = matrix[0][0];
        for (let r = nr.startRow; r <= nr.endRow; r++) {
          for (let c = nr.startCol; c <= nr.endCol; c++) {
            updates.push({ rowIndex: r, colIndex: c, value: val });
          }
        }
      } else {
        let maxR = anchorRow;
        let maxC = anchorCol;
        for (let r = 0; r < matrix.length; r++) {
          const targetRow = anchorRow + r;
          if (targetRow >= employees.length) break;
          for (let c = 0; c < matrix[r].length; c++) {
            const targetCol = anchorCol + c;
            if (targetCol >= daysInMonth) break;
            updates.push({
              rowIndex: targetRow,
              colIndex: targetCol,
              value: matrix[r][c],
            });
            maxR = Math.max(maxR, targetRow);
            maxC = Math.max(maxC, targetCol);
          }
        }
        setSelection({
          startRow: anchorRow,
          startCol: anchorCol,
          endRow: maxR,
          endCol: maxC,
        });
      }

      if (updates.length > 0) {
        validateAndCommitUpdates(updates, 'dán dữ liệu từ Excel / Clipboard');
      }
    },
    [activeCell, selection, employees.length, daysInMonth, validateAndCommitUpdates]
  );

  // Mouse up stops drag selection or commits fill handle
  useEffect(() => {
    const onWindowMouseUp = () => {
      if (isDragging) setIsDragging(false);
      if (isFillDragging && fillTargetRange && selection) {
        const src = normalizeRange(selection);
        const tgt = normalizeRange(fillTargetRange);
        const srcH = src.endRow - src.startRow + 1;
        const srcW = src.endCol - src.startCol + 1;
        const updates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];
        for (let r = tgt.startRow; r <= tgt.endRow; r++) {
          for (let c = tgt.startCol; c <= tgt.endCol; c++) {
            if (r >= src.startRow && r <= src.endRow && c >= src.startCol && c <= src.endCol) {
              continue;
            }
            const srcR = src.startRow + (((r - src.startRow) % srcH) + srcH) % srcH;
            const srcC = src.startCol + (((c - src.startCol) % srcW) + srcW) % srcW;
            updates.push({ rowIndex: r, colIndex: c, value: getCellValue(srcR, srcC) });
          }
        }
        if (updates.length > 0) {
          validateAndCommitUpdates(updates, 'kéo điền tự động (Fill Handle)');
          setSelection(tgt);
        }
        setIsFillDragging(false);
        setFillTargetRange(null);
      } else if (isFillDragging) {
        setIsFillDragging(false);
        setFillTargetRange(null);
      }
    };

    window.addEventListener('mouseup', onWindowMouseUp);
    return () => window.removeEventListener('mouseup', onWindowMouseUp);
  }, [
    isDragging,
    isFillDragging,
    fillTargetRange,
    selection,
    getCellValue,
    validateAndCommitUpdates,
  ]);

  const startEditing = (row: number, col: number, initialValue?: string) => {
    setEditingCell({ row, col });
    setEditValue(initialValue !== undefined ? initialValue : getCellValue(row, col));
    setTimeout(() => editInputRef.current?.focus(), 0);
  };

  const commitInlineEdit = (moveDelta?: { dRow: number; dCol: number }, fillAllSelected = false) => {
    if (!editingCell) return;
    const { row, col } = editingCell;
    setEditingCell(null);

    if (fillAllSelected && selection) {
      const nr = normalizeRange(selection);
      const updates: Array<{ rowIndex: number; colIndex: number; value: string }> = [];
      for (let r = nr.startRow; r <= nr.endRow; r++) {
        for (let c = nr.startCol; c <= nr.endCol; c++) {
          updates.push({ rowIndex: r, colIndex: c, value: editValue });
        }
      }
      validateAndCommitUpdates(updates, 'nhập giá trị cho vùng chọn');
    } else {
      const prevVal = getCellValue(row, col);
      if (editValue.trim() !== prevVal.trim()) {
        validateAndCommitUpdates(
          [{ rowIndex: row, colIndex: col, value: editValue }],
          'chỉnh sửa ô trực tiếp'
        );
      }
    }

    if (moveDelta) {
      const nextR = Math.max(0, Math.min(employees.length - 1, row + moveDelta.dRow));
      const nextC = Math.max(0, Math.min(daysInMonth - 1, col + moveDelta.dCol));
      setActiveCell({ row: nextR, col: nextC });
      setSelection({ startRow: nextR, startCol: nextC, endRow: nextR, endCol: nextC });
      containerRef.current?.focus();
    } else {
      containerRef.current?.focus();
    }
  };

  const handleGridKeyDown = async (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (pendingCommit) return;

    // When inline input is open, let input handle keys except Esc/Tab/Enter
    if (editingCell) {
      return;
    }

    const isMod = e.ctrlKey || e.metaKey;

    if (isMod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (isMod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      await copySelectionToClipboard();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      await copySelectionToClipboard();
      clearSelectedCells();
      return;
    }
    if (isMod && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (employees.length > 0) {
        setActiveCell({ row: 0, col: 0 });
        setSelection({
          startRow: 0,
          startCol: 0,
          endRow: employees.length - 1,
          endCol: daysInMonth - 1,
        });
      }
      return;
    }

    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      clearSelectedCells();
      return;
    }

    if (!activeCell) return;

    const moveFocus = (dRow: number, dCol: number, extendSelection: boolean) => {
      const baseRow = extendSelection && selection ? selection.endRow : activeCell.row;
      const baseCol = extendSelection && selection ? selection.endCol : activeCell.col;
      const nextR = Math.max(0, Math.min(employees.length - 1, baseRow + dRow));
      const nextC = Math.max(0, Math.min(daysInMonth - 1, baseCol + dCol));

      if (extendSelection && selection) {
        setSelection({
          startRow: selection.startRow,
          startCol: selection.startCol,
          endRow: nextR,
          endCol: nextC,
        });
      } else {
        setActiveCell({ row: nextR, col: nextC });
        setSelection({ startRow: nextR, startCol: nextC, endRow: nextR, endCol: nextC });
      }
    };

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-1, 0, e.shiftKey);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(1, 0, e.shiftKey);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveFocus(0, -1, e.shiftKey);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveFocus(0, 1, e.shiftKey);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        if (activeCell.col > 0) moveFocus(0, -1, false);
        else if (activeCell.row > 0) {
          const nextR = activeCell.row - 1;
          const nextC = daysInMonth - 1;
          setActiveCell({ row: nextR, col: nextC });
          setSelection({ startRow: nextR, startCol: nextC, endRow: nextR, endCol: nextC });
        }
      } else {
        if (activeCell.col < daysInMonth - 1) moveFocus(0, 1, false);
        else if (activeCell.row < employees.length - 1) {
          const nextR = activeCell.row + 1;
          setActiveCell({ row: nextR, col: 0 });
          setSelection({ startRow: nextR, startCol: 0, endRow: nextR, endCol: 0 });
        }
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) moveFocus(-1, 0, false);
      else startEditing(activeCell.row, activeCell.col);
    } else if (e.key === 'F2') {
      e.preventDefault();
      startEditing(activeCell.row, activeCell.col);
    } else if (!isMod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      startEditing(activeCell.row, activeCell.col, e.key);
    }
  };

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (editingCell || pendingCommit) return;
    const text = e.clipboardData.getData('text/plain');
    if (text) {
      e.preventDefault();
      processPastedText(text);
    } else if (internalClipboardRef.current) {
      e.preventDefault();
      processPastedText(internalClipboardRef.current);
    }
  };

  const normSelection = useMemo(
    () => (selection ? normalizeRange(selection) : null),
    [selection]
  );
  const normFillRange = useMemo(
    () => (fillTargetRange ? normalizeRange(fillTargetRange) : null),
    [fillTargetRange]
  );

  const dayHeaders = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const weekend = isWeekendDay(year, month, day);
      const holiday = findHolidayForDay(year, month, day, holidays);
      const weekday = getWeekdayShortVi(year, month, day);
      return { day, weekday, weekend, holiday };
    });
  }, [year, month, daysInMonth, holidays]);

  return (
    <div className="relative flex flex-col">
      <div
        ref={containerRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        onPaste={handlePasteEvent}
        className="grid-scroll relative max-h-[640px] w-full overflow-auto rounded-xl border border-slate-300 bg-white shadow-xs focus:outline-none focus:ring-2 focus:ring-sky-600/30"
      >
        <table className="border-separate border-spacing-0 text-xs select-none">
          <thead className="sticky top-0 z-30 bg-[#0F3D73] text-white">
            {/* Row 1: Weekday labels */}
            <tr>
              <th
                rowSpan={2}
                className="sticky left-0 z-40 w-[46px] min-w-[46px] border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-2 py-2 text-center font-semibold text-white"
              >
                STT
              </th>
              <th
                rowSpan={2}
                className="sticky left-[46px] z-40 w-[210px] min-w-[210px] border-b border-r border-[#1E4F8A] bg-[#0F3D73] px-3 py-2 text-left font-semibold text-white"
              >
                Họ và tên
              </th>
              <th
                rowSpan={2}
                className="sticky left-[256px] z-40 w-[165px] min-w-[165px] border-b border-r-2 border-[#1E4F8A] bg-[#0F3D73] px-3 py-2 text-left font-semibold text-white shadow-[2px_0_4px_-2px_rgba(0,0,0,0.2)]"
              >
                Phòng
              </th>
              {dayHeaders.map((h) => (
                <th
                  key={`dow-${h.day}`}
                  onClick={() => {
                    if (employees.length === 0) return;
                    setActiveCell({ row: 0, col: h.day - 1 });
                    setSelection({
                      startRow: 0,
                      startCol: h.day - 1,
                      endRow: employees.length - 1,
                      endCol: h.day - 1,
                    });
                  }}
                  title={h.holiday ? `Ngày lễ: ${h.holiday.name}` : 'Nhấn để chọn cả cột'}
                  className={`w-[58px] min-w-[58px] cursor-pointer border-b border-r border-[#1E4F8A] px-1 py-1 text-center text-[11px] font-medium ${
                    h.holiday
                      ? 'bg-amber-600 text-white'
                      : h.weekday === 'CN'
                        ? 'bg-rose-800 text-rose-100'
                        : h.weekday === 'T7'
                          ? 'bg-amber-800/80 text-amber-100'
                          : 'bg-[#0F3D73] text-sky-200'
                  }`}
                >
                  {h.weekday}
                </th>
              ))}
              <th
                colSpan={6}
                className="border-b border-l-2 border-[#1E4F8A] bg-[#09294F] px-2 py-1 text-center font-semibold text-white"
              >
                Tổng hợp tháng {String(month).padStart(2, '0')}/{year}
              </th>
            </tr>

            {/* Row 2: Day numbers */}
            <tr>
              {dayHeaders.map((h) => {
                const isColSelected =
                  normSelection &&
                  normSelection.startRow === 0 &&
                  normSelection.endRow === employees.length - 1 &&
                  h.day - 1 >= normSelection.startCol &&
                  h.day - 1 <= normSelection.endCol;
                return (
                  <th
                    key={`day-${h.day}`}
                    onClick={() => {
                      if (employees.length === 0) return;
                      setActiveCell({ row: 0, col: h.day - 1 });
                      setSelection({
                        startRow: 0,
                        startCol: h.day - 1,
                        endRow: employees.length - 1,
                        endCol: h.day - 1,
                      });
                    }}
                    title={h.holiday ? `${h.holiday.name} (Nhấn để chọn cả cột)` : 'Nhấn để chọn cả cột'}
                    className={`w-[58px] min-w-[58px] cursor-pointer border-b border-r border-[#1E4F8A] px-1 py-1.5 text-center font-bold tabular-nums transition-colors ${
                      isColSelected
                        ? 'bg-teal-600 text-white'
                        : h.holiday
                          ? 'bg-amber-500 text-white'
                          : h.weekday === 'CN'
                            ? 'bg-rose-700 text-white'
                            : h.weekday === 'T7'
                              ? 'bg-amber-700 text-white'
                              : 'bg-[#164C8C] text-white hover:bg-[#1E5DA8]'
                    }`}
                  >
                    {h.day}
                  </th>
                );
              })}
              <th className="min-w-[54px] border-b border-l-2 border-r border-[#1E4F8A] bg-[#164C8C] px-2 py-1.5 text-right font-semibold text-white">
                Làm
              </th>
              <th className="min-w-[54px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2 py-1.5 text-right font-semibold text-white">
                Phép
              </th>
              <th className="min-w-[48px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2 py-1.5 text-right font-semibold text-white">
                NB
              </th>
              <th className="min-w-[54px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2 py-1.5 text-right font-semibold text-white">
                CT/H
              </th>
              <th className="min-w-[48px] border-b border-r border-[#1E4F8A] bg-[#164C8C] px-2 py-1.5 text-right font-semibold text-white">
                KL
              </th>
              <th className="min-w-[62px] border-b border-[#1E4F8A] bg-teal-700 px-2 py-1.5 text-right font-bold text-white">
                H.Lương
              </th>
            </tr>
          </thead>

          <tbody>
            {employees.length === 0 ? (
              <tr>
                <td
                  colSpan={daysInMonth + 9}
                  className="px-6 py-12 text-center text-sm text-slate-500"
                >
                  Chưa có nhân viên phù hợp bộ lọc. Hãy thêm nhân viên hoặc chọn bộ lọc phòng ban khác.
                </td>
              </tr>
            ) : (
              employees.map((emp, rowIdx) => {
                const empCells = rows[emp.id] || {};
                const summary = summarizeEmployeeMonth(empCells, daysInMonth, symbols);
                const isRowSelected =
                  normSelection &&
                  normSelection.startCol === 0 &&
                  normSelection.endCol === daysInMonth - 1 &&
                  rowIdx >= normSelection.startRow &&
                  rowIdx <= normSelection.endRow;
                const rowStripeBg = rowIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white';

                return (
                  <tr key={emp.id} className="group hover:bg-sky-50/60">
                    {/* STT - click to select entire row */}
                    <td
                      onClick={() => {
                        setActiveCell({ row: rowIdx, col: 0 });
                        setSelection({
                          startRow: rowIdx,
                          startCol: 0,
                          endRow: rowIdx,
                          endCol: daysInMonth - 1,
                        });
                        containerRef.current?.focus();
                      }}
                      title="Nhấn để chọn toàn bộ hàng"
                      className={`sticky left-0 z-20 cursor-pointer border-b border-r border-slate-300 px-2 py-2 text-center font-semibold tabular-nums ${
                        isRowSelected
                          ? 'bg-sky-700 text-white'
                          : `${rowStripeBg} text-slate-600 group-hover:bg-sky-50`
                      }`}
                    >
                      {rowIdx + 1}
                    </td>

                    {/* Họ và tên */}
                    <td
                      className={`sticky left-[46px] z-20 border-b border-r border-slate-300 ${rowStripeBg} px-3 py-2 font-semibold text-slate-900 group-hover:bg-sky-50`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate max-w-[180px]" title={emp.fullName}>
                          {emp.fullName}
                        </span>
                        {emp.status !== 'Đang làm việc' && (
                          <span className="text-[10px] font-semibold text-amber-700">
                            {emp.status === 'Nghỉ việc' ? '(Nghỉ)' : '(Tạm nghỉ)'}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Phòng */}
                    <td
                      className={`sticky left-[256px] z-20 border-b border-r-2 border-slate-300 ${rowStripeBg} px-3 py-2 text-slate-700 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.08)] group-hover:bg-sky-50`}
                    >
                      <div className="truncate max-w-[145px]" title={emp.room}>
                        {emp.room.replace(/^Phòng\s+/i, '')}
                      </div>
                    </td>

                    {/* Day Cells */}
                    {dayHeaders.map((h, colIdx) => {
                      const val = empCells[String(h.day)] ?? '';
                      const isActive = activeCell?.row === rowIdx && activeCell?.col === colIdx;
                      const isEditing = editingCell?.row === rowIdx && editingCell?.col === colIdx;

                      const inSel =
                        normSelection &&
                        rowIdx >= normSelection.startRow &&
                        rowIdx <= normSelection.endRow &&
                        colIdx >= normSelection.startCol &&
                        colIdx <= normSelection.endCol;

                      const inFill =
                        normFillRange &&
                        rowIdx >= normFillRange.startRow &&
                        rowIdx <= normFillRange.endRow &&
                        colIdx >= normFillRange.startCol &&
                        colIdx <= normFillRange.endCol;

                      const isSelectionBottomRight =
                        normSelection &&
                        rowIdx === normSelection.endRow &&
                        colIdx === normSelection.endCol;

                      const style = getSymbolStyle(val, symbols);
                      const baseWeekendBg = h.holiday
                        ? 'bg-amber-50/85'
                        : h.weekday === 'CN'
                          ? 'bg-rose-50/65'
                          : h.weekday === 'T7'
                            ? 'bg-amber-50/45'
                            : rowStripeBg;

                      // Selection border edges
                      const borderTop =
                        inSel && rowIdx === normSelection!.startRow ? 'border-t-2 border-t-sky-600' : '';
                      const borderBottom =
                        inSel && rowIdx === normSelection!.endRow ? 'border-b-2 border-b-sky-600' : '';
                      const borderLeft =
                        inSel && colIdx === normSelection!.startCol ? 'border-l-2 border-l-sky-600' : '';
                      const borderRight =
                        inSel && colIdx === normSelection!.endCol ? 'border-r-2 border-r-sky-600' : '';

                      return (
                        <td
                          key={`cell-${emp.id}-${h.day}`}
                          title={style.title || (h.holiday ? h.holiday.name : undefined)}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            if (editingCell && (editingCell.row !== rowIdx || editingCell.col !== colIdx)) {
                              commitInlineEdit();
                            }
                            if (e.shiftKey && activeCell) {
                              setSelection({
                                startRow: activeCell.row,
                                startCol: activeCell.col,
                                endRow: rowIdx,
                                endCol: colIdx,
                              });
                            } else {
                              setActiveCell({ row: rowIdx, col: colIdx });
                              setSelection({
                                startRow: rowIdx,
                                startCol: colIdx,
                                endRow: rowIdx,
                                endCol: colIdx,
                              });
                              setIsDragging(true);
                            }
                            containerRef.current?.focus();
                          }}
                          onMouseEnter={() => {
                            if (isFillDragging && normSelection) {
                              setFillTargetRange({
                                startRow: Math.min(normSelection.startRow, rowIdx),
                                startCol: Math.min(normSelection.startCol, colIdx),
                                endRow: Math.max(normSelection.endRow, rowIdx),
                                endCol: Math.max(normSelection.endCol, colIdx),
                              });
                            } else if (isDragging && selection) {
                              setSelection((prev) =>
                                prev ? { ...prev, endRow: rowIdx, endCol: colIdx } : null
                              );
                            }
                          }}
                          onDoubleClick={() => startEditing(rowIdx, colIdx)}
                          className={`relative h-[38px] border-b border-r border-slate-300 p-0 text-center align-middle transition-colors ${
                            style.bg || baseWeekendBg
                          } ${inSel ? 'bg-sky-500/15' : ''} ${
                            inFill && !inSel ? 'bg-teal-500/15 ring-1 ring-inset ring-teal-500/50' : ''
                          } ${borderTop} ${borderBottom} ${borderLeft} ${borderRight} ${
                            isActive ? 'z-10 ring-2 ring-inset ring-sky-700' : ''
                          }`}
                        >
                          {isEditing ? (
                            <input
                              ref={editInputRef}
                              type="text"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={() => commitInlineEdit()}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  if (e.ctrlKey || e.metaKey) {
                                    commitInlineEdit(undefined, true);
                                  } else {
                                    commitInlineEdit({ dRow: 1, dCol: 0 });
                                  }
                                } else if (e.key === 'Tab') {
                                  e.preventDefault();
                                  commitInlineEdit({ dRow: 0, dCol: e.shiftKey ? -1 : 1 });
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingCell(null);
                                  containerRef.current?.focus();
                                }
                              }}
                              className="font-mono-tabular h-full w-full bg-white px-1 text-center text-[11px] font-semibold text-slate-900 focus:outline-none"
                            />
                          ) : (
                            <div
                              className={`font-mono-tabular flex h-full w-full items-center justify-center px-0.5 text-[11px] leading-tight whitespace-nowrap ${style.text}`}
                            >
                              {val}
                            </div>
                          )}

                          {/* Excel Fill Handle */}
                          {isSelectionBottomRight && !isEditing && (
                            <div
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                setIsFillDragging(true);
                                setFillTargetRange(normSelection);
                              }}
                              title="Kéo để điền tự động"
                              className="absolute -bottom-1 -right-1 z-20 h-2.5 w-2.5 cursor-crosshair border border-white bg-sky-700"
                            />
                          )}
                        </td>
                      );
                    })}

                    {/* Summary Columns */}
                    <td className="border-b border-l-2 border-r border-slate-300 bg-slate-100/80 px-2 py-2 text-right font-semibold text-slate-900 tabular-nums">
                      {summary.totalWorkDays}
                    </td>
                    <td className="border-b border-r border-slate-300 bg-sky-50/70 px-2 py-2 text-right font-bold text-sky-900 tabular-nums">
                      {summary.totalLeaveDays}
                    </td>
                    <td className="border-b border-r border-slate-300 bg-slate-100/80 px-2 py-2 text-right font-medium text-indigo-800 tabular-nums">
                      {summary.totalCompOffDays}
                    </td>
                    <td className="border-b border-r border-slate-300 bg-slate-100/80 px-2 py-2 text-right font-medium text-cyan-900 tabular-nums">
                      {summary.totalBusinessTripDays + summary.totalStudyDays}
                    </td>
                    <td className="border-b border-r border-slate-300 bg-slate-100/80 px-2 py-2 text-right font-medium text-rose-700 tabular-nums">
                      {summary.totalUnpaidDays}
                    </td>
                    <td className="border-b border-slate-300 bg-teal-50/80 px-2 py-2 text-right font-bold text-teal-900 tabular-nums">
                      {summary.totalPaidEquivalent}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Invalid Symbol Resolution Dialog */}
      <InvalidSymbolModal
        isOpen={Boolean(pendingCommit)}
        occurrences={pendingCommit?.invalidOccurrences || []}
        symbols={symbols}
        sourceLabel={pendingCommit?.sourceLabel}
        onConfirm={(resolutions) => {
          if (!pendingCommit) return;
          const patchedUpdates = pendingCommit.targetUpdates.map((u) => {
            const key = `${u.rowIndex}:${u.colIndex}`;
            if (resolutions[key] !== undefined) {
              return { ...u, value: resolutions[key] };
            }
            return u;
          });
          // Re-verify if all invalid cells were resolved; if any remain unmapped, keep raw for manual edit or clear? Only apply mapped + valid
          const stillInvalid: InvalidSymbolOccurrence[] = [];
          const finalUpdates: typeof patchedUpdates = [];

          for (const u of patchedUpdates) {
            const res = resolveAttendanceSymbol(u.value, symbols);
            if (!u.value.trim() || res.isValid) {
              finalUpdates.push({ ...u, value: res.canonicalCode });
            } else {
              const occ = pendingCommit.invalidOccurrences.find(
                (o) => o.rowIndex === u.rowIndex && o.colIndex === u.colIndex
              );
              if (occ) stillInvalid.push(occ);
              finalUpdates.push(u);
            }
          }

          if (stillInvalid.length > 0) {
            setPendingCommit({
              ...pendingCommit,
              targetUpdates: finalUpdates,
              invalidOccurrences: stillInvalid,
            });
            return;
          }

          applyUpdatesToRows(finalUpdates);
          setPendingCommit(null);
        }}
        onSkipAndEdit={() => {
          if (!pendingCommit) return;
          applyUpdatesToRows(pendingCommit.targetUpdates);
          setPendingCommit(null);
        }}
        onCancel={() => {
          setPendingCommit(null);
        }}
      />
    </div>
  );
};
