import React, { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Users,
  UserCheck,
  CalendarOff,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileWarning,
  ClipboardCheck,
  ArrowRight,
} from 'lucide-react';
import { AppDatabase, NavSectionId } from '../../types/hr';
import {
  calculateAnnualLeaveForEmployee,
  getDaysInMonth,
  isWeekendDay,
  summarizeEmployeeMonth,
} from '../../utils/attendanceEngine';

interface DashboardViewProps {
  db: AppDatabase;
  year: number;
  month: number;
  onNavigate: (section: NavSectionId) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ db, year, month, onNavigate }) => {
  const daysInActiveMonth = getDaysInMonth(year, month);
  const activeKey = `${year}-${String(month).padStart(2, '0')}`;
  const activeSheet = db.timesheets[activeKey];

  const stats = useMemo(() => {
    const totalEmployees = db.employees.length;
    const activeEmployees = db.employees.filter((e) => e.status === 'Đang làm việc');
    const activeCount = activeEmployees.length;

    let employeesWithLeaveThisMonth = 0;
    let errorCasesCount = 0;
    let incompleteCasesCount = 0;

    // Count expected workdays (weekdays) in current month
    let expectedWorkdays = 0;
    for (let d = 1; d <= daysInActiveMonth; d++) {
      if (!isWeekendDay(year, month, d)) expectedWorkdays++;
    }

    for (const emp of activeEmployees) {
      const cells = activeSheet?.rows[emp.id];
      const sum = summarizeEmployeeMonth(cells, daysInActiveMonth, db.symbols);
      if (sum.totalLeaveDays > 0) employeesWithLeaveThisMonth++;
      if (sum.errorDays.length > 0) errorCasesCount++;

      // Count how many weekdays have entries
      let filledWeekdays = 0;
      for (let d = 1; d <= daysInActiveMonth; d++) {
        if (!isWeekendDay(year, month, d) && cells?.[String(d)]?.trim()) {
          filledWeekdays++;
        }
      }
      if (filledWeekdays < expectedWorkdays) {
        incompleteCasesCount++;
      }
    }

    let totalLeaveUsedYear = 0;
    let totalLeaveRemainingYear = 0;
    let expiringOrWarningCount = 0;

    const annualCalculations = db.employees.map((emp) => {
      const acc = db.leaveAccounts.find((a) => a.employeeId === emp.id && a.year === year);
      return {
        emp,
        calc: calculateAnnualLeaveForEmployee(
          emp,
          acc,
          db.timesheets,
          db.leaveRequests,
          db.symbols,
          db.settings.leavePolicy,
          year
        ),
      };
    });

    for (const item of annualCalculations) {
      totalLeaveUsedYear += item.calc.totalUsedFromTimesheet;
      if (item.emp.status === 'Đang làm việc') {
        totalLeaveRemainingYear += Math.max(0, item.calc.remainingDays);
        if (item.calc.isExpiringCarryOverWarning || item.calc.isOverUsedWarning) {
          expiringOrWarningCount++;
        }
      }
    }

    return {
      totalEmployees,
      activeCount,
      employeesWithLeaveThisMonth,
      totalLeaveUsedYear: Math.round(totalLeaveUsedYear * 100) / 100,
      totalLeaveRemainingYear: Math.round(totalLeaveRemainingYear * 100) / 100,
      expiringOrWarningCount,
      errorCasesCount,
      incompleteCasesCount,
      annualCalculations,
    };
  }, [db, year, month, daysInActiveMonth, activeSheet]);

  // Chart 1: Monthly attendance & leave breakdown across 12 months
  const monthlyAttendanceChart = useMemo(() => {
    return Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const key = `${year}-${String(m).padStart(2, '0')}`;
      const sheet = db.timesheets[key];
      const days = getDaysInMonth(year, m);

      let work = 0;
      let leave = 0;
      let other = 0;

      if (sheet) {
        for (const emp of db.employees) {
          const sum = summarizeEmployeeMonth(sheet.rows[emp.id], days, db.symbols);
          work += sum.totalWorkDays;
          leave += sum.totalLeaveDays;
          other += sum.totalCompOffDays + sum.totalBusinessTripDays + sum.totalStudyDays + sum.totalSickDays;
        }
      }

      return {
        name: `T${m}`,
        'Công đi làm': Math.round(work * 10) / 10,
        'Nghỉ phép': Math.round(leave * 10) / 10,
        'Chế độ/CT/H': Math.round(other * 10) / 10,
      };
    });
  }, [db, year]);

  // Chart 2: Overall annual leave usage distribution
  const leaveUsagePieData = useMemo(() => {
    let used = 0;
    let remaining = 0;
    let approvedPending = 0;
    for (const item of stats.annualCalculations) {
      if (item.emp.status !== 'Đang làm việc') continue;
      used += item.calc.totalUsedFromTimesheet;
      approvedPending += item.calc.approvedPendingSyncDays;
      remaining += Math.max(0, item.calc.remainingDays - item.calc.approvedPendingSyncDays);
    }
    return [
      { name: 'Đã sử dụng (Chấm công)', value: Math.round(used * 10) / 10, color: '#0369A1' },
      { name: 'Đã duyệt (Chờ chấm công)', value: Math.round(approvedPending * 10) / 10, color: '#D97706' },
      { name: 'Phép còn lại', value: Math.round(remaining * 10) / 10, color: '#0D9488' },
    ].filter((d) => d.value > 0);
  }, [stats.annualCalculations]);

  // Chart 3: Leave days by employee (Top 10)
  const leaveByEmployeeChart = useMemo(() => {
    return stats.annualCalculations
      .filter((x) => x.emp.status === 'Đang làm việc')
      .map((x) => ({
        name: x.emp.fullName.split(' ').slice(-2).join(' '),
        fullName: x.emp.fullName,
        'Đã dùng': x.calc.totalUsedFromTimesheet,
        'Còn lại': Math.max(0, x.calc.remainingDays),
      }))
      .sort((a, b) => b['Đã dùng'] - a['Đã dùng'])
      .slice(0, 10);
  }, [stats.annualCalculations]);

  // Chart 4: Leave comparison across rooms
  const roomComparisonChart = useMemo(() => {
    const map = new Map<string, { room: string; used: number; remaining: number; staff: number }>();
    for (const item of stats.annualCalculations) {
      if (item.emp.status !== 'Đang làm việc') continue;
      const shortRoom = item.emp.room.replace(/^Phòng\s+/i, '');
      const cur = map.get(shortRoom) || { room: shortRoom, used: 0, remaining: 0, staff: 0 };
      cur.used += item.calc.totalUsedFromTimesheet;
      cur.remaining += Math.max(0, item.calc.remainingDays);
      cur.staff += 1;
      map.set(shortRoom, cur);
    }
    return Array.from(map.values()).map((r) => ({
      name: r.room,
      'Đã dùng': Math.round(r.used * 10) / 10,
      'Còn lại': Math.round(r.remaining * 10) / 10,
      'TB phép/người': r.staff > 0 ? Math.round((r.used / r.staff) * 10) / 10 : 0,
    }));
  }, [stats.annualCalculations]);

  const kpiCards = [
    {
      label: 'Tổng số nhân viên',
      value: stats.totalEmployees,
      sub: 'Toàn khoa Cận lâm sàng',
      icon: Users,
      tone: 'text-sky-900 bg-sky-50 border-sky-200',
      action: () => onNavigate('employees'),
    },
    {
      label: 'Đang làm việc',
      value: stats.activeCount,
      sub: `${stats.totalEmployees - stats.activeCount} tạm nghỉ / đã nghỉ`,
      icon: UserCheck,
      tone: 'text-teal-800 bg-teal-50 border-teal-200',
      action: () => onNavigate('employees'),
    },
    {
      label: `Nghỉ phép T${month}/${year}`,
      value: stats.employeesWithLeaveThisMonth,
      sub: 'Nhân viên phát sinh ngày phép',
      icon: CalendarOff,
      tone: 'text-sky-800 bg-sky-50 border-sky-200',
      action: () => onNavigate('monthly-leave'),
    },
    {
      label: 'Tổng phép đã sử dụng',
      value: stats.totalLeaveUsedYear,
      sub: `Lũy kế năm ${year} (ngày)`,
      icon: CheckCircle2,
      tone: 'text-indigo-800 bg-indigo-50 border-indigo-200',
      action: () => onNavigate('annual-leave'),
    },
    {
      label: 'Tổng phép còn lại',
      value: stats.totalLeaveRemainingYear,
      sub: `Quỹ phép đang hoạt động (ngày)`,
      icon: Clock,
      tone: 'text-emerald-800 bg-emerald-50 border-emerald-200',
      action: () => onNavigate('annual-leave'),
    },
    {
      label: 'Phép cần kiểm tra / hết hạn',
      value: stats.expiringOrWarningCount,
      sub: 'Tồn năm trước hoặc vượt phép',
      icon: AlertTriangle,
      tone:
        stats.expiringOrWarningCount > 0
          ? 'text-amber-800 bg-amber-50 border-amber-200'
          : 'text-slate-700 bg-slate-50 border-slate-200',
      action: () => onNavigate('annual-leave'),
    },
    {
      label: 'Chấm công có ký hiệu lỗi',
      value: stats.errorCasesCount,
      sub: `Tháng ${month}/${year}`,
      icon: FileWarning,
      tone:
        stats.errorCasesCount > 0
          ? 'text-rose-800 bg-rose-50 border-rose-200'
          : 'text-slate-700 bg-slate-50 border-slate-200',
      action: () => onNavigate('timesheet'),
    },
    {
      label: 'Chưa hoàn thiện chấm công',
      value: stats.incompleteCasesCount,
      sub: `Thiếu ngày công T${month}/${year}`,
      icon: ClipboardCheck,
      tone:
        stats.incompleteCasesCount > 0
          ? 'text-amber-800 bg-amber-50 border-amber-200'
          : 'text-teal-800 bg-teal-50 border-teal-200',
      action: () => onNavigate('timesheet'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header action banner if leave policy not confirmed */}
      {!db.settings.leavePolicy.adminConfirmed && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/80 px-5 py-3.5">
          <div className="flex items-center gap-3 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
            <span>
              Cấu hình quy tắc tính phép năm hiện đang ở chế độ mặc định. Quản trị viên vui lòng
              kiểm tra và xác nhận chính sách bệnh viện trước khi chốt dữ liệu chính thức.
            </span>
          </div>
          <button
            onClick={() => onNavigate('annual-leave')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
          >
            Kiểm tra quy tắc phép
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 8 KPI Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.action}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-sky-300 hover:bg-slate-50/40"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">{card.label}</span>
                <span className={`rounded-lg border p-2 ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-bold text-slate-900 tabular-nums">{card.value}</span>
              </div>
              <span className="mt-1 text-xs text-slate-500">{card.sub}</span>
            </button>
          );
        })}
      </div>

      {/* 4 Charts Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        {/* Chart 1: Tình hình chấm công theo tháng */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Tình hình chấm công theo tháng ({year})
              </h3>
              <p className="text-xs text-slate-500">
                Tổng hợp công đi làm, nghỉ phép và chế độ/công tác toàn khoa
              </p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyAttendanceChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Công đi làm" fill="#0F4C81" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Nghỉ phép" fill="#0D9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Chế độ/CT/H" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Tình hình sử dụng phép năm */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Tỷ lệ sử dụng quỹ phép năm ({year})
            </h3>
            <p className="text-xs text-slate-500">
              Phân tách phép đã trừ qua chấm công, đơn đã duyệt chờ chấm công và quỹ còn lại
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={leaveUsagePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={62}
                  outerRadius={96}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, value }) => `${value} ng`}
                >
                  {leaveUsagePieData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => [`${value ?? 0} ngày`, 'Số lượng']}
                  contentStyle={{ borderRadius: '8px', borderColor: '#E2E8F0', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 3: Số ngày nghỉ phép theo từng nhân viên */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              Số ngày nghỉ phép theo nhân viên (Top 10 - {year})
            </h3>
            <p className="text-xs text-slate-500">
              Đối chiếu ngày phép đã dùng và số ngày phép còn lại
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={leaveByEmployeeChart} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={100}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', borderColor: '#E2E8F0', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Đã dùng" stackId="a" fill="#0369A1" />
                <Bar dataKey="Còn lại" stackId="a" fill="#CBD5E1" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 4: So sánh tình hình nghỉ phép giữa các phòng */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900">
              So sánh tình hình nghỉ phép giữa các phòng ({year})
            </h3>
            <p className="text-xs text-slate-500">
              Tổng số ngày phép đã sử dụng và quỹ còn lại theo phòng chuyên môn
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={roomComparisonChart}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{ borderRadius: '8px', borderColor: '#E2E8F0', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Đã dùng" fill="#0F4C81" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Còn lại" fill="#0D9488" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};
