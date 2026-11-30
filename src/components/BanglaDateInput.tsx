import React from 'react';
import { Calendar, Clock, X } from 'lucide-react';
import { BANGLA_MONTH_NAMES_AD, formatIsoDateBn, toBanglaDigits } from '../lib/money';

interface BanglaDateInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  mode?: 'date' | 'datetime';
  disabled?: boolean;
  clearable?: boolean;
  id?: string;
  ariaLabel?: string;
  minYear?: number;
  maxYear?: number;
}

function daysInMonth(year: number, month: number): number {
  if (!year || !month) return 31;
  return new Date(year, month, 0).getDate();
}

function parseIsoParts(value: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Number(m[4]) : 0;
  const minute = m[5] !== undefined ? Number(m[5]) : 0;
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day, hour, minute };
}

function buildIsoString(
  year: number,
  month: number,
  day: number,
  mode: 'date' | 'datetime',
  hour: number,
  minute: number
): string {
  const maxDay = daysInMonth(year, month);
  const safeDay = Math.max(1, Math.min(day, maxDay));
  const datePart = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
  if (mode === 'date') return datePart;
  const safeHour = Math.max(0, Math.min(23, hour));
  const safeMinute = Math.max(0, Math.min(59, minute));
  return `${datePart}T${String(safeHour).padStart(2, '0')}:${String(safeMinute).padStart(2, '0')}`;
}

export const BanglaDateInput: React.FC<BanglaDateInputProps> = ({
  value,
  onChange,
  mode = 'date',
  disabled = false,
  clearable = true,
  id,
  ariaLabel,
  minYear,
  maxYear,
}) => {
  const now = new Date();
  const currentYear = now.getFullYear();
  const startYear = minYear ?? currentYear - 2;
  const endYear = maxYear ?? currentYear + 5;
  const years: number[] = [];
  for (let y = startYear; y <= endYear; y++) {
    years.push(y);
  }

  const parsed = parseIsoParts(value);
  const year = parsed?.year ?? currentYear;
  const month = parsed?.month ?? now.getMonth() + 1;
  const maxDay = daysInMonth(year, month);
  const day = parsed ? Math.min(parsed.day, maxDay) : now.getDate();
  const hour = parsed?.hour ?? 23;
  const minute = parsed?.minute ?? 59;

  if (parsed && !years.includes(parsed.year)) {
    years.push(parsed.year);
    years.sort((a, b) => a - b);
  }

  const updatePart = (patch: Partial<{ year: number; month: number; day: number; hour: number; minute: number }>) => {
    const nextYear = patch.year ?? year;
    const nextMonth = patch.month ?? month;
    const nextDay = patch.day ?? day;
    const nextHour = patch.hour ?? hour;
    const nextMinute = patch.minute ?? minute;
    onChange(buildIsoString(nextYear, nextMonth, nextDay, mode, nextHour, nextMinute));
  };

  const dayOptions: number[] = [];
  for (let d = 1; d <= maxDay; d++) {
    dayOptions.push(d);
  }

  const hourOptions: number[] = [];
  for (let h = 0; h <= 23; h++) {
    hourOptions.push(h);
  }

  const minuteOptions = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 59];
  if (parsed && !minuteOptions.includes(minute)) {
    minuteOptions.push(minute);
    minuteOptions.sort((a, b) => a - b);
  }

  return (
    <div id={id} aria-label={ariaLabel} className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
          <Calendar className="h-4 w-4" />
        </span>

        {/* Day */}
        <select
          aria-label="দিন"
          disabled={disabled}
          value={parsed ? String(day) : ''}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (val) updatePart({ day: val });
          }}
          className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 disabled:bg-slate-100"
        >
          {!parsed && <option value="">দিন</option>}
          {dayOptions.map((d) => (
            <option key={d} value={d}>
              {toBanglaDigits(String(d).padStart(2, '0'))}
            </option>
          ))}
        </select>

        {/* Month */}
        <select
          aria-label="মাস"
          disabled={disabled}
          value={parsed ? String(month) : ''}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (val) updatePart({ month: val });
          }}
          className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 disabled:bg-slate-100"
        >
          {!parsed && <option value="">মাস</option>}
          {BANGLA_MONTH_NAMES_AD.map((m) => (
            <option key={m.value} value={m.value}>
              {m.labelBn}
            </option>
          ))}
        </select>

        {/* Year */}
        <select
          aria-label="বছর"
          disabled={disabled}
          value={parsed ? String(year) : ''}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (val) updatePart({ year: val });
          }}
          className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20 disabled:bg-slate-100"
        >
          {!parsed && <option value="">বছর</option>}
          {years.map((y) => (
            <option key={y} value={y}>
              {toBanglaDigits(y)}
            </option>
          ))}
        </select>

        {mode === 'datetime' && (
          <div className="flex items-center gap-1">
            <span className="inline-flex h-10 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-500">
              <Clock className="h-4 w-4" />
            </span>
            <select
              aria-label="ঘণ্টা"
              disabled={disabled}
              value={parsed ? String(hour) : ''}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val)) updatePart({ hour: val });
              }}
              className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-teal-600 disabled:bg-slate-100"
            >
              {!parsed && <option value="">ঘণ্টা</option>}
              {hourOptions.map((h) => (
                <option key={h} value={h}>
                  {toBanglaDigits(String(h).padStart(2, '0'))}টা
                </option>
              ))}
            </select>
            <select
              aria-label="মিনিট"
              disabled={disabled}
              value={parsed ? String(minute) : ''}
              onChange={(e) => {
                const val = Number(e.target.value);
                if (!Number.isNaN(val)) updatePart({ minute: val });
              }}
              className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-teal-600 disabled:bg-slate-100"
            >
              {!parsed && <option value="">মিনিট</option>}
              {minuteOptions.map((min) => (
                <option key={min} value={min}>
                  {toBanglaDigits(String(min).padStart(2, '0'))} মি.
                </option>
              ))}
            </select>
          </div>
        )}

        {clearable && parsed && !disabled && (
          <button
            type="button"
            onClick={() => onChange('')}
            title="তারিখ মুছুন"
            aria-label="তারিখ মুছুন"
            className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            <span>মুছুন</span>
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        নির্বাচিত: <span className="font-semibold text-slate-700">{parsed ? formatIsoDateBn(value) : 'নির্ধারিত নয়'}</span>
      </p>
    </div>
  );
};
