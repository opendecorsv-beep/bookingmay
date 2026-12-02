'use client';

import React from 'react';
import { Calendar, CalendarRange } from 'lucide-react';
import {
  TimeFilterMode,
  TimeFilterState,
  formatMonthVi,
  getVietnamDateContext,
} from '@/lib/dateFilter';

interface TimeRangeFilterBarProps {
  value: TimeFilterState;
  onChange: (next: TimeFilterState) => void;
  todayStr: string;
  accent?: 'orange' | 'amber' | 'dark';
  includeYesterday?: boolean;
  availableMonths?: string[];
}

export default function TimeRangeFilterBar({
  value,
  onChange,
  todayStr,
  accent = 'orange',
  includeYesterday = false,
  availableMonths = [],
}: TimeRangeFilterBarProps) {
  const ctx = getVietnamDateContext(todayStr);

  const buttons: { mode: TimeFilterMode; label: string }[] = [
    { mode: 'today', label: 'Hôm nay' },
    ...(includeYesterday ? [{ mode: 'yesterday' as TimeFilterMode, label: 'Hôm qua' }] : []),
    { mode: 'this_month', label: `Tháng này (${Number(ctx.thisMonth.split('-')[1])}/${ctx.thisMonth.split('-')[0]})` },
    { mode: 'last_month', label: `Tháng trước (${Number(ctx.lastMonth.split('-')[1])}/${ctx.lastMonth.split('-')[0]})` },
    { mode: 'pick_month', label: 'Chọn tháng' },
    { mode: 'custom_range', label: 'Tùy chỉnh ngày' },
    { mode: 'all', label: 'Tất cả' },
  ];

  const isDark = accent === 'dark';

  const containerClass = isDark
    ? 'bg-white/10 border-white/15'
    : 'bg-slate-100 border-slate-200';

  const getBtnClass = (active: boolean) => {
    if (isDark) {
      return active
        ? 'bg-amber-500 text-slate-900 shadow-xs font-bold'
        : 'text-indigo-100 hover:bg-white/15 hover:text-white';
    }
    if (accent === 'amber') {
      return active
        ? 'bg-white text-amber-700 shadow-xs font-bold'
        : 'text-slate-600 hover:text-slate-900';
    }
    return active
      ? 'bg-white text-orange-600 shadow-xs font-bold'
      : 'text-slate-600 hover:text-slate-900';
  };

  const setMode = (mode: TimeFilterMode) => {
    onChange({
      ...value,
      mode,
      selectedMonth: value.selectedMonth || ctx.lastMonth,
      startDate: value.startDate || ctx.thisMonthStart,
      endDate: value.endDate || todayStr,
    });
  };

  return (
    <div className="flex flex-col items-start sm:items-end gap-2 w-full sm:w-auto">
      <div className={`flex items-center gap-1 p-1 rounded-xl border flex-wrap ${containerClass}`}>
        {buttons.map((btn) => (
          <button
            key={btn.mode}
            type="button"
            onClick={() => setMode(btn.mode)}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${getBtnClass(
              value.mode === btn.mode
            )}`}
          >
            {btn.label}
          </button>
        ))}
      </div>

      {/* Month Picker Sub-bar */}
      {value.mode === 'pick_month' && (
        <div
          className={`flex items-center gap-2 flex-wrap px-3 py-2 rounded-xl border text-xs ${
            isDark
              ? 'bg-slate-800/80 border-indigo-700 text-indigo-100'
              : 'bg-orange-50/70 border-orange-200 text-slate-700'
          }`}
        >
          <span className="font-bold flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-orange-500" />
            <span>Chọn tháng:</span>
          </span>
          <input
            type="month"
            value={value.selectedMonth}
            onChange={(e) =>
              onChange({
                ...value,
                mode: 'pick_month',
                selectedMonth: e.target.value || ctx.thisMonth,
              })
            }
            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 ${
              isDark
                ? 'bg-slate-900 border-slate-600 text-white'
                : 'bg-white border-slate-300 text-slate-800'
            }`}
          />
          {availableMonths.length > 0 && (
            <div className="flex items-center gap-1 flex-wrap">
              {availableMonths.slice(0, 6).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onChange({ ...value, mode: 'pick_month', selectedMonth: m })}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                    value.selectedMonth === m
                      ? isDark
                        ? 'bg-amber-400 text-slate-900 font-bold'
                        : 'bg-orange-600 text-white font-bold'
                      : isDark
                      ? 'bg-white/10 text-slate-200 hover:bg-white/20'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-orange-100'
                  }`}
                >
                  {formatMonthVi(m)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Custom Date Range Sub-bar */}
      {value.mode === 'custom_range' && (
        <div
          className={`flex items-center gap-2 flex-wrap px-3 py-2 rounded-xl border text-xs ${
            isDark
              ? 'bg-slate-800/80 border-indigo-700 text-indigo-100'
              : 'bg-orange-50/70 border-orange-200 text-slate-700'
          }`}
        >
          <span className="font-bold flex items-center gap-1.5">
            <CalendarRange className="w-3.5 h-3.5 text-orange-500" />
            <span>Từ ngày:</span>
          </span>
          <input
            type="date"
            value={value.startDate}
            max={value.endDate || undefined}
            onChange={(e) =>
              onChange({
                ...value,
                mode: 'custom_range',
                startDate: e.target.value,
              })
            }
            className={`px-2 py-1 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 ${
              isDark
                ? 'bg-slate-900 border-slate-600 text-white'
                : 'bg-white border-slate-300 text-slate-800'
            }`}
          />
          <span className="font-bold">Đến ngày:</span>
          <input
            type="date"
            value={value.endDate}
            min={value.startDate || undefined}
            onChange={(e) =>
              onChange({
                ...value,
                mode: 'custom_range',
                endDate: e.target.value,
              })
            }
            className={`px-2 py-1 rounded-lg border text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 ${
              isDark
                ? 'bg-slate-900 border-slate-600 text-white'
                : 'bg-white border-slate-300 text-slate-800'
            }`}
          />
        </div>
      )}
    </div>
  );
}
