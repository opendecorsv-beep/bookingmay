export type TimeFilterMode =
  | 'today'
  | 'yesterday'
  | 'this_month'
  | 'last_month'
  | 'pick_month'
  | 'custom_range'
  | 'all';

export interface TimeFilterState {
  mode: TimeFilterMode;
  selectedMonth: string; // YYYY-MM
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export function shiftVietnamDate(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  if (!y || !m || !d) return baseDateStr;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getVietnamDateContext(todayStr: string) {
  const [y, m] = todayStr.split('-').map(Number);
  const thisMonth = todayStr.substring(0, 7);
  const lastMonthDate = new Date(Date.UTC(y, m - 2, 1));
  const lastMonth = `${lastMonthDate.getUTCFullYear()}-${String(lastMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const yesterdayStr = shiftVietnamDate(todayStr, -1);
  const thisMonthStart = `${thisMonth}-01`;

  return {
    todayStr,
    yesterdayStr,
    thisMonth,
    lastMonth,
    thisMonthStart,
  };
}

export function createInitialTimeFilter(
  todayStr: string,
  defaultMode: TimeFilterMode = 'this_month'
): TimeFilterState {
  const ctx = getVietnamDateContext(todayStr);
  return {
    mode: defaultMode,
    selectedMonth: ctx.lastMonth,
    startDate: ctx.thisMonthStart,
    endDate: todayStr,
  };
}

export function formatMonthVi(monthStr: string): string {
  if (!monthStr || !monthStr.includes('-')) return monthStr;
  const [y, m] = monthStr.split('-');
  return `Tháng ${Number(m)}/${y}`;
}

export function formatDateVi(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr;
  const [y, m, d] = dateStr.substring(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function matchesTimeFilter(
  rawDateOrIso: string | undefined | null,
  filter: TimeFilterState,
  todayStr: string
): boolean {
  if (filter.mode === 'all') return true;
  if (!rawDateOrIso) return false;

  const dateOnly = rawDateOrIso.substring(0, 10);
  const ctx = getVietnamDateContext(todayStr);

  switch (filter.mode) {
    case 'today':
      return dateOnly === ctx.todayStr;
    case 'yesterday':
      return dateOnly === ctx.yesterdayStr;
    case 'this_month':
      return dateOnly.startsWith(ctx.thisMonth);
    case 'last_month':
      return dateOnly.startsWith(ctx.lastMonth);
    case 'pick_month':
      return filter.selectedMonth ? dateOnly.startsWith(filter.selectedMonth) : true;
    case 'custom_range':
      if (filter.startDate && dateOnly < filter.startDate) return false;
      if (filter.endDate && dateOnly > filter.endDate) return false;
      return true;
    default:
      return true;
  }
}

export function getTimeFilterLabel(filter: TimeFilterState, todayStr: string): string {
  const ctx = getVietnamDateContext(todayStr);
  switch (filter.mode) {
    case 'today':
      return `Hôm Nay (${formatDateVi(ctx.todayStr)})`;
    case 'yesterday':
      return `Hôm Qua (${formatDateVi(ctx.yesterdayStr)})`;
    case 'this_month':
      return `Tháng Này (${formatMonthVi(ctx.thisMonth)})`;
    case 'last_month':
      return `Tháng Trước (${formatMonthVi(ctx.lastMonth)})`;
    case 'pick_month':
      return filter.selectedMonth ? formatMonthVi(filter.selectedMonth) : 'Theo Tháng';
    case 'custom_range':
      if (filter.startDate && filter.endDate) {
        if (filter.startDate === filter.endDate) {
          return `Ngày ${formatDateVi(filter.startDate)}`;
        }
        return `${formatDateVi(filter.startDate)} - ${formatDateVi(filter.endDate)}`;
      }
      if (filter.startDate) return `Từ ${formatDateVi(filter.startDate)}`;
      if (filter.endDate) return `Đến ${formatDateVi(filter.endDate)}`;
      return 'Khoảng Thời Gian Tùy Chỉnh';
    case 'all':
    default:
      return 'Toàn Bộ Thời Gian';
  }
}

export function getTimeFilterSlug(filter: TimeFilterState, todayStr: string): string {
  const ctx = getVietnamDateContext(todayStr);
  switch (filter.mode) {
    case 'today':
      return ctx.todayStr;
    case 'yesterday':
      return ctx.yesterdayStr;
    case 'this_month':
      return `Thang_${ctx.thisMonth}`;
    case 'last_month':
      return `Thang_${ctx.lastMonth}`;
    case 'pick_month':
      return filter.selectedMonth ? `Thang_${filter.selectedMonth}` : 'Theo_Thang';
    case 'custom_range':
      if (filter.startDate && filter.endDate) {
        return filter.startDate === filter.endDate
          ? filter.startDate
          : `${filter.startDate}_den_${filter.endDate}`;
      }
      return filter.startDate || filter.endDate || 'Tuy_Chinh';
    case 'all':
    default:
      return 'Toan_Bo';
  }
}
