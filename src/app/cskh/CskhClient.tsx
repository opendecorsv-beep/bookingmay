'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Booking, CustomerProfile, CskhBill } from '@/lib/data';
import { useAuth } from '@/context/AuthContext';
import { upsertCskhCustomerAction, deleteCskhBillAction } from '@/app/actions';
import CskhBillScannerModal from '@/components/CskhBillScannerModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Search,
  HeartHandshake,
  Crown,
  Phone,
  Calendar,
  Receipt,
  UtensilsCrossed,
  Users,
  Wallet,
  Plus,
  Edit3,
  Check,
  X,
  Trash2,
  Camera,
  ChevronLeft,
  ChevronRight,
  Filter,
  Sparkles,
} from 'lucide-react';

interface CskhClientProps {
  initialBookings: Booking[];
  initialCustomers: CustomerProfile[];
  initialBills: CskhBill[];
}

interface AggregatedCustomer {
  key: string;
  phone: string;
  name: string;
  isVIP: boolean;
  source: string;
  note: string;
  bookings: Booking[];
  bills: CskhBill[];
  excelVisits: NonNullable<CustomerProfile['excelVisits']>;
  totalVisits: number;
  totalGuests: number;
  totalSpent: number;
  lastVisitDate: string;
  allDishesText: string;
}

function normalizePhone(raw: string): string {
  let s = String(raw || '').replace(/\D/g, '');
  if (s.length === 9 && !s.startsWith('0')) s = '0' + s;
  if (s.startsWith('84') && s.length >= 11) s = '0' + s.slice(2);
  return s;
}

function formatVnd(n: number): string {
  return (Number(n) || 0).toLocaleString('vi-VN') + 'đ';
}

function formatDateVi(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate || '—';
  const [y, m, d] = isoDate.substring(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export default function CskhClient({
  initialBookings,
  initialCustomers,
  initialBills,
}: CskhClientProps) {
  const router = useRouter();
  const { isAdmin, isSupervisor } = useAuth();
  const canDeleteBill = isAdmin || isSupervisor;

  // Filters (100% client-side, 0 API calls)
  const [searchQuery, setSearchQuery] = useState('');
  const [segment, setSegment] = useState<'all' | 'vip' | 'loyal' | 'has_bill'>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 30;

  // Selected Customer & Modals
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerPrefill, setScannerPrefill] = useState<{ phone: string; name: string }>({ phone: '', name: '' });

  // Edit Customer Note/VIP
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVIP, setEditVIP] = useState(false);
  const [editNote, setEditNote] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Add New Customer Modal
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newVIP, setNewVIP] = useState(false);
  const [newNote, setNewNote] = useState('');

  // Merge Customers + Bookings + Bills
  const aggregatedCustomers = useMemo<AggregatedCustomer[]>(() => {
    const map = new Map<string, AggregatedCustomer>();

    const getOrCreate = (rawPhone: string, rawName: string): AggregatedCustomer | null => {
      const normP = normalizePhone(rawPhone);
      const cleanName = (rawName || '').replace(/\[(VIP|SVIP)\]/gi, '').trim();
      const key = normP.length >= 9 ? normP : (cleanName ? `name:${cleanName.toLowerCase()}` : '');
      if (!key) return null;

      let existing = map.get(key);
      if (!existing) {
        existing = {
          key,
          phone: normP.length >= 9 ? normP : '',
          name: cleanName || 'Khách hàng',
          isVIP: /\[(VIP|SVIP)\]/i.test(rawName || ''),
          source: '',
          note: '',
          bookings: [],
          bills: [],
          excelVisits: [],
          totalVisits: 0,
          totalGuests: 0,
          totalSpent: 0,
          lastVisitDate: '',
          allDishesText: '',
        };
        map.set(key, existing);
      } else {
        if (!existing.phone && normP.length >= 9) existing.phone = normP;
        if ((existing.name === 'Khách hàng' || !existing.name) && cleanName) existing.name = cleanName;
        if (/\[(VIP|SVIP)\]/i.test(rawName || '')) existing.isVIP = true;
      }
      return existing;
    };

    // 1. From CONFIG_CUSTOMERS (Excel + Saved Profiles)
    initialCustomers.forEach((c) => {
      const entry = getOrCreate(c.phone, c.name);
      if (!entry) return;
      if (c.isVIP) entry.isVIP = true;
      if (c.source && !entry.source) entry.source = c.source;
      if (c.note) entry.note = c.note;
      if (Array.isArray(c.excelVisits)) {
        entry.excelVisits.push(...c.excelVisits);
      }
    });

    // 2. From Bookings
    initialBookings.forEach((b) => {
      if (b.id.startsWith('CONFIG_') || b.status === 'cancelled') return;
      const entry = getOrCreate(b.phone, b.customerName);
      if (!entry) return;
      entry.bookings.push(b);
    });

    // 3. From CSKH Bills
    initialBills.forEach((bill) => {
      const entry = getOrCreate(bill.phone, bill.customerName);
      if (!entry) return;
      entry.bills.push(bill);
    });

    // Compute totals per customer
    const list = Array.from(map.values()).map((c) => {
      const visitDates = new Set<string>();
      let guests = 0;
      let spent = 0;
      let lastDate = '';
      const dishNames: string[] = [];

      c.bookings.forEach((b) => {
        const d = (b.dateTime || '').substring(0, 10);
        if (d) {
          visitDates.add(d);
          if (d > lastDate) lastDate = d;
        }
        guests += Number(b.guestsCount) || 0;
        if (Array.isArray(b.menu)) {
          b.menu.forEach((m) => typeof m === 'string' && dishNames.push(m.toLowerCase()));
        }
      });

      c.excelVisits.forEach((ev) => {
        if (ev.d) {
          if (!visitDates.has(ev.d)) {
            visitDates.add(ev.d);
            guests += Number(ev.g) || 0;
          }
          if (ev.d > lastDate) lastDate = ev.d;
        }
      });

      c.bills.forEach((bill) => {
        const d = (bill.date || '').substring(0, 10);
        if (d) {
          if (!visitDates.has(d)) {
            visitDates.add(d);
            guests += Number(bill.guestsCount) || 0;
          }
          if (d > lastDate) lastDate = d;
        }
        spent += Number(bill.totalAmount) || 0;
        (bill.items || []).forEach((it) => {
          if (it.n) dishNames.push(it.n.toLowerCase());
        });
      });

      c.totalVisits = Math.max(visitDates.size, c.bookings.length, c.bills.length, c.excelVisits.length);
      c.totalGuests = guests;
      c.totalSpent = spent;
      c.lastVisitDate = lastDate;
      c.allDishesText = dishNames.join(' | ');
      return c;
    });

    // Sort: VIP/Bills/Most recent first
    return list.sort((a, b) => {
      if (b.totalSpent !== a.totalSpent) return b.totalSpent - a.totalSpent;
      if (b.lastVisitDate !== a.lastVisitDate) return b.lastVisitDate.localeCompare(a.lastVisitDate);
      return b.totalVisits - a.totalVisits;
    });
  }, [initialCustomers, initialBookings, initialBills]);

  // Available Years & Months
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    aggregatedCustomers.forEach((c) => {
      c.bookings.forEach((b) => b.dateTime?.length >= 4 && years.add(b.dateTime.substring(0, 4)));
      c.bills.forEach((b) => b.date?.length >= 4 && years.add(b.date.substring(0, 4)));
      c.excelVisits.forEach((e) => e.d?.length >= 4 && years.add(e.d.substring(0, 4)));
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [aggregatedCustomers]);

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    aggregatedCustomers.forEach((c) => {
      c.bookings.forEach((b) => b.dateTime?.length >= 7 && months.add(b.dateTime.substring(0, 7)));
      c.bills.forEach((b) => b.date?.length >= 7 && months.add(b.date.substring(0, 7)));
      c.excelVisits.forEach((e) => e.d?.length >= 7 && months.add(e.d.substring(0, 7)));
    });
    return Array.from(months)
      .filter((m) => yearFilter === 'all' || m.startsWith(yearFilter))
      .sort((a, b) => b.localeCompare(a));
  }, [aggregatedCustomers, yearFilter]);

  // Filtered list
  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');

    return aggregatedCustomers.filter((c) => {
      if (segment === 'vip' && !c.isVIP) return false;
      if (segment === 'loyal' && c.totalVisits < 2) return false;
      if (segment === 'has_bill' && c.bills.length === 0) return false;

      if (yearFilter !== 'all' || monthFilter !== 'all') {
        const prefix = monthFilter !== 'all' ? monthFilter : yearFilter;
        const hasInPeriod =
          c.bookings.some((b) => (b.dateTime || '').startsWith(prefix)) ||
          c.bills.some((b) => (b.date || '').startsWith(prefix)) ||
          c.excelVisits.some((e) => (e.d || '').startsWith(prefix));
        if (!hasInPeriod) return false;
      }

      if (q) {
        const matchPhone = qDigits.length >= 3 && c.phone.includes(qDigits);
        const matchName = c.name.toLowerCase().includes(q);
        const matchDish = c.allDishesText.includes(q);
        const matchNote = c.note.toLowerCase().includes(q);
        if (!matchPhone && !matchName && !matchDish && !matchNote) return false;
      }

      return true;
    });
  }, [aggregatedCustomers, searchQuery, segment, yearFilter, monthFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE));
  const pagedCustomers = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredCustomers.slice(start, start + PAGE_SIZE);
  }, [filteredCustomers, page, totalPages]);

  const selectedCustomer = useMemo(() => {
    if (selectedKey) {
      const found = aggregatedCustomers.find((c) => c.key === selectedKey);
      if (found) return found;
    }
    return filteredCustomers[0] || null;
  }, [selectedKey, aggregatedCustomers, filteredCustomers]);

  // Selected customer monthly & yearly spending + favorite dishes
  const selectedAnalytics = useMemo(() => {
    if (!selectedCustomer) return null;

    const byYear: Record<string, { spent: number; bills: number }> = {};
    const byMonth: Record<string, { spent: number; bills: number }> = {};
    const dishes: Record<string, { name: string; count: number; qty: number; spent: number }> = {};

    selectedCustomer.bills.forEach((bill) => {
      const d = (bill.date || '').substring(0, 10);
      const y = d.substring(0, 4) || 'Khác';
      const m = d.substring(0, 7) || 'Khác';
      if (!byYear[y]) byYear[y] = { spent: 0, bills: 0 };
      byYear[y].spent += Number(bill.totalAmount) || 0;
      byYear[y].bills += 1;

      if (!byMonth[m]) byMonth[m] = { spent: 0, bills: 0 };
      byMonth[m].spent += Number(bill.totalAmount) || 0;
      byMonth[m].bills += 1;

      (bill.items || []).forEach((it) => {
        const key = (it.n || '').trim().toLowerCase();
        if (!key) return;
        if (!dishes[key]) dishes[key] = { name: it.n.trim(), count: 0, qty: 0, spent: 0 };
        dishes[key].count += 1;
        dishes[key].qty += Number(it.q) || 1;
        dishes[key].spent += Number(it.t) || 0;
      });
    });

    return {
      yearly: Object.entries(byYear).sort((a, b) => b[0].localeCompare(a[0])),
      monthly: Object.entries(byMonth).sort((a, b) => b[0].localeCompare(a[0])),
      topDishes: Object.values(dishes).sort((a, b) => b.qty - a.qty || b.spent - a.spent),
    };
  }, [selectedCustomer]);

  const startEditProfile = (c: AggregatedCustomer) => {
    setEditName(c.name);
    setEditPhone(c.phone);
    setEditVIP(c.isVIP);
    setEditNote(c.note);
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async () => {
    if (!editPhone || normalizePhone(editPhone).length < 9) {
      alert('Cần SĐT hợp lệ (≥ 9 số) để lưu hồ sơ.');
      return;
    }
    setIsSavingProfile(true);
    const res = await upsertCskhCustomerAction({
      phone: editPhone,
      name: editName,
      isVIP: editVIP,
      note: editNote,
    });
    setIsSavingProfile(false);
    if (!res.success) {
      alert(res.error || 'Lỗi lưu thông tin.');
      return;
    }
    setIsEditingProfile(false);
    router.refresh();
  };

  const handleCreateCustomer = async () => {
    const cleanP = normalizePhone(newPhone);
    if (cleanP.length < 9) {
      alert('Vui lòng nhập SĐT hợp lệ (≥ 9 số).');
      return;
    }
    const res = await upsertCskhCustomerAction({
      phone: cleanP,
      name: newName.trim() || 'Khách hàng',
      isVIP: newVIP,
      note: newNote.trim(),
    });
    if (!res.success) {
      alert(res.error || 'Lỗi tạo khách hàng.');
      return;
    }
    setIsAddingCustomer(false);
    setNewName('');
    setNewPhone('');
    setNewVIP(false);
    setNewNote('');
    setSelectedKey(cleanP);
    router.refresh();
  };

  const handleDeleteBill = async (billId: string) => {
    if (!confirm('Xóa hóa đơn này khỏi lịch sử CSKH?')) return;
    const res = await deleteCskhBillAction(billId);
    if (!res.success) {
      alert(res.error || 'Không thể xóa hóa đơn.');
      return;
    }
    router.refresh();
  };

  const totalBillsCount = initialBills.length;
  const totalRevenueFromBills = useMemo(
    () => initialBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0),
    [initialBills]
  );

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="p-2 bg-rose-100 text-rose-600 rounded-xl">
              <HeartHandshake className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-800">
              CSKH &amp; Lịch Sử Chi Tiêu Khách Hàng
            </h1>
            <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">
              {aggregatedCustomers.length} khách hàng
            </Badge>
            <Badge className="bg-orange-50 text-orange-700 border-orange-200">
              {totalBillsCount} hóa đơn ({formatVnd(totalRevenueFromBills)})
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Tra cứu theo SĐT, lịch sử đặt bàn, các món đã gọi thực tế &amp; tổng chi tiêu theo tháng/năm (Chỉ lưu data chữ, không lưu ảnh).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setScannerPrefill({ phone: '', name: '' });
              setScannerOpen(true);
            }}
            className="bg-orange-600 hover:bg-orange-700 text-white shadow-sm"
          >
            <Camera className="w-4 h-4 mr-1.5" />
            Quét Hóa Đơn (Chỉ Lưu Chữ)
          </Button>
          <Button variant="outline" onClick={() => setIsAddingCustomer((v) => !v)}>
            <Plus className="w-4 h-4 mr-1" />
            Thêm Khách
          </Button>
        </div>
      </div>

      {/* Quick Add Customer Form */}
      {isAddingCustomer && (
        <div className="bg-white p-4 rounded-xl border border-orange-200 shadow-xs grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <div>
            <label className="text-xs font-semibold text-slate-600">SĐT *</label>
            <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="09xxxxxxxx" className="h-9 mt-1" />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Tên khách *</label>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Anh / Chị..." className="h-9 mt-1" />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-slate-600">Ghi chú sở thích</label>
            <Input value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="VD: Thích phòng yên tĩnh, không hành..." className="h-9 mt-1" />
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 cursor-pointer">
              <input type="checkbox" checked={newVIP} onChange={(e) => setNewVIP(e.target.checked)} />
              VIP
            </label>
            <Button size="sm" onClick={handleCreateCustomer} className="bg-emerald-600 hover:bg-emerald-700 text-white ml-auto">
              Lưu
            </Button>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Nhập SĐT (VD: 0977815829), tên khách, hoặc món đã gọi (VD: Lẩu Riêu Cua)..."
              className="pl-9 h-10 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <select
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setMonthFilter('all');
                setPage(1);
              }}
              className="w-full h-10 rounded-md border border-slate-200 px-3 text-sm bg-white"
            >
              <option value="all">Tất cả các năm</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>Năm {y}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <select
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 rounded-md border border-slate-200 px-3 text-sm bg-white"
            >
              <option value="all">Tất cả các tháng</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>Tháng {m.split('-')[1]}/{m.split('-')[0]}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          {[
            { id: 'all', label: `Tất cả (${aggregatedCustomers.length})` },
            { id: 'vip', label: 'Khách VIP' },
            { id: 'loyal', label: 'Khách quen (≥ 2 lần)' },
            { id: 'has_bill', label: 'Đã có hóa đơn thực tế' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setSegment(tab.id as any);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full font-medium transition-colors ${
                segment === tab.id
                  ? 'bg-orange-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <span className="ml-auto text-slate-400">
            Tìm thấy <strong>{filteredCustomers.length}</strong> khách hàng
          </span>
        </div>
      </div>

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Customer List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
          <div className="divide-y max-h-[680px] overflow-y-auto">
            {pagedCustomers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Không tìm thấy khách hàng phù hợp bộ lọc.
              </div>
            ) : (
              pagedCustomers.map((c) => {
                const isSelected = selectedCustomer?.key === c.key;
                return (
                  <button
                    key={c.key}
                    onClick={() => {
                      setSelectedKey(c.key);
                      setIsEditingProfile(false);
                    }}
                    className={`w-full text-left p-3.5 transition-colors flex items-start justify-between gap-2 ${
                      isSelected ? 'bg-orange-50/90 border-l-4 border-l-orange-500' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-sm text-slate-800 truncate">{c.name}</span>
                        {c.isVIP && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                            <Crown className="w-3 h-3" /> VIP
                          </span>
                        )}
                        {c.bills.length > 0 && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                            {c.bills.length} bill
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className="font-mono">{c.phone || 'Chưa có SĐT'}</span>
                        {c.lastVisitDate && <span>• Gần nhất: {formatDateVi(c.lastVisitDate)}</span>}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold text-slate-700">{c.totalVisits} lần ghé</div>
                      {c.totalSpent > 0 && (
                        <div className="text-xs font-bold text-orange-600">{formatVnd(c.totalSpent)}</div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="p-2.5 border-t bg-slate-50 flex items-center justify-between text-xs text-slate-600">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-7 px-2"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span>Trang {Math.min(page, totalPages)} / {totalPages}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-7 px-2"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Right: Customer Detail Profile */}
        <div className="lg:col-span-7 space-y-4">
          {!selectedCustomer ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 text-sm">
              Chọn một khách hàng bên trái để xem hồ sơ chi tiết.
            </div>
          ) : (
            <>
              {/* Profile Header Card */}
              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl font-bold text-slate-800">{selectedCustomer.name}</h2>
                      {selectedCustomer.isVIP && (
                        <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                          <Crown className="w-3 h-3 mr-1" /> VIP
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                      <span className="inline-flex items-center gap-1 font-mono text-slate-700 font-semibold">
                        <Phone className="w-3.5 h-3.5 text-orange-500" />
                        {selectedCustomer.phone || 'Chưa có SĐT'}
                      </span>
                      {selectedCustomer.source && <span>Nguồn: {selectedCustomer.source}</span>}
                    </div>
                    {selectedCustomer.note && !isEditingProfile && (
                      <p className="text-xs text-slate-600 mt-2 bg-amber-50/70 border border-amber-200/70 rounded-lg px-3 py-1.5">
                        <strong>Ghi chú CSKH:</strong> {selectedCustomer.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        setScannerPrefill({
                          phone: selectedCustomer.phone,
                          name: selectedCustomer.name,
                        });
                        setScannerOpen(true);
                      }}
                      className="bg-orange-600 hover:bg-orange-700 text-white h-8 text-xs"
                    >
                      <Camera className="w-3.5 h-3.5 mr-1" />
                      Quét Bill
                    </Button>
                    {selectedCustomer.phone && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startEditProfile(selectedCustomer)}
                        className="h-8 text-xs"
                      >
                        <Edit3 className="w-3.5 h-3.5 mr-1" />
                        Sửa
                      </Button>
                    )}
                  </div>
                </div>

                {/* Inline Edit Form */}
                {isEditingProfile && (
                  <div className="bg-slate-50 p-3 rounded-xl border space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Tên khách" className="h-8 text-xs bg-white" />
                      <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="SĐT" className="h-8 text-xs bg-white" />
                    </div>
                    <Input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Ghi chú sở thích, lưu ý CSKH..." className="h-8 text-xs bg-white" />
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 cursor-pointer">
                        <input type="checkbox" checked={editVIP} onChange={(e) => setEditVIP(e.target.checked)} />
                        Đánh dấu Khách VIP
                      </label>
                      <div className="flex gap-2">
                        <Button size="sm" variant="ghost" onClick={() => setIsEditingProfile(false)} className="h-7 text-xs">
                          <X className="w-3.5 h-3.5 mr-1" /> Hủy
                        </Button>
                        <Button size="sm" onClick={handleSaveProfile} disabled={isSavingProfile} className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white">
                          <Check className="w-3.5 h-3.5 mr-1" /> Lưu
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4 KPI Mini Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><Calendar className="w-3 h-3" /> Số lần ghé</div>
                    <div className="text-lg font-extrabold text-slate-800 mt-0.5">{selectedCustomer.totalVisits}</div>
                  </div>
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1"><Users className="w-3 h-3" /> Tổng số khách</div>
                    <div className="text-lg font-extrabold text-slate-800 mt-0.5">{selectedCustomer.totalGuests}</div>
                  </div>
                  <div className="bg-orange-50/70 p-3 rounded-xl border border-orange-100">
                    <div className="text-[11px] text-orange-700 flex items-center gap-1"><Wallet className="w-3 h-3" /> Tổng chi tiêu</div>
                    <div className="text-lg font-extrabold text-orange-700 mt-0.5">{formatVnd(selectedCustomer.totalSpent)}</div>
                  </div>
                  <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-100">
                    <div className="text-[11px] text-emerald-700 flex items-center gap-1"><Receipt className="w-3 h-3" /> Hóa đơn đã lưu</div>
                    <div className="text-lg font-extrabold text-emerald-700 mt-0.5">{selectedCustomer.bills.length}</div>
                  </div>
                </div>
              </div>

              {/* Spending by Year / Month & Top Dishes */}
              {selectedAnalytics && (selectedAnalytics.yearly.length > 0 || selectedAnalytics.topDishes.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-orange-500" />
                      Chi Tiêu Theo Năm &amp; Tháng
                    </h3>
                    <div className="space-y-1.5 text-xs">
                      {selectedAnalytics.yearly.map(([y, val]) => (
                        <div key={y} className="flex justify-between items-center bg-orange-50/60 px-2.5 py-1.5 rounded-lg font-semibold">
                          <span>Năm {y} ({val.bills} bill)</span>
                          <span className="text-orange-700">{formatVnd(val.spent)}</span>
                        </div>
                      ))}
                      {selectedAnalytics.monthly.map(([m, val]) => (
                        <div key={m} className="flex justify-between items-center px-2.5 py-1 border-b border-slate-100 text-slate-600">
                          <span>Tháng {m.split('-')[1]}/{m.split('-')[0]} ({val.bills} bill)</span>
                          <span className="font-semibold text-slate-800">{formatVnd(val.spent)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                      <UtensilsCrossed className="w-4 h-4 text-emerald-600" />
                      Các Món Đã Từng Gọi ({selectedAnalytics.topDishes.length})
                    </h3>
                    <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
                      {selectedAnalytics.topDishes.map((d, idx) => (
                        <div key={idx} className="flex justify-between items-center py-1 border-b border-slate-100">
                          <span className="text-slate-700 truncate pr-2">{d.name}</span>
                          <span className="shrink-0 font-semibold text-slate-800">
                            x{d.qty} <span className="text-slate-400 font-normal">({formatVnd(d.spent)})</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Actual Scanned Bills */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                  <Receipt className="w-4 h-4 text-orange-600" />
                  Hóa Đơn Thực Tế ({selectedCustomer.bills.length})
                </h3>
                {selectedCustomer.bills.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Chưa có hóa đơn thực tế nào. Bấm &ldquo;Quét Bill&rdquo; để chụp/tải hóa đơn và lưu dạng chữ.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {selectedCustomer.bills.map((bill) => (
                      <div key={bill.id} className="border rounded-xl p-3 bg-slate-50/60 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-bold text-slate-800">
                            {formatDateVi(bill.date)}
                            {bill.billCode && <span className="ml-2 font-mono text-orange-600">{bill.billCode}</span>}
                            {bill.tableName && <span className="ml-2 text-slate-500 font-normal">• {bill.tableName}</span>}
                            {bill.guestsCount ? <span className="ml-2 text-slate-500 font-normal">• {bill.guestsCount} khách</span> : null}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-extrabold text-orange-700">{formatVnd(bill.totalAmount)}</span>
                            {canDeleteBill && (
                              <button onClick={() => handleDeleteBill(bill.id)} className="text-slate-400 hover:text-rose-600">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-1.5">
                          {(bill.items || []).map((it, i) => (
                            <span key={i} className="bg-white border border-slate-200 rounded px-2 py-0.5">
                              {it.n} <strong>x{it.q}</strong> ({formatVnd(it.t)})
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Bookings & Excel History */}
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  Lịch Sử Đặt Bàn &amp; Hồ Sơ Cũ ({selectedCustomer.bookings.length + selectedCustomer.excelVisits.length})
                </h3>
                <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                  {selectedCustomer.bookings.map((b) => (
                    <div key={b.id} className="border rounded-lg p-2.5 flex flex-wrap justify-between gap-2 bg-blue-50/30">
                      <div>
                        <div className="font-bold text-slate-800">
                          {formatDateVi(b.dateTime)} {(b.dateTime || '').substring(11, 16)} • {b.room || 'Chưa chọn phòng'} • {b.guestsCount} khách
                        </div>
                        {Array.isArray(b.menu) && b.menu.length > 0 && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Món đặt trước (tham khảo): {b.menu.join(', ')}
                          </div>
                        )}
                        {b.specialRequest && (
                          <div className="text-[11px] text-slate-500">Yêu cầu: {b.specialRequest}</div>
                        )}
                      </div>
                      <Badge variant="outline" className="h-fit text-[10px]">{b.status}</Badge>
                    </div>
                  ))}

                  {selectedCustomer.excelVisits.map((ev, idx) => (
                    <div key={idx} className="border rounded-lg p-2.5 flex flex-wrap justify-between gap-2 bg-slate-50">
                      <div>
                        <div className="font-semibold text-slate-700">
                          {formatDateVi(ev.d)} {ev.r ? `• ${ev.r}` : ''} {ev.g ? `• ${ev.g} khách` : ''} {ev.occ ? `• ${ev.occ}` : ''}
                        </div>
                        {ev.note && <div className="text-[11px] text-slate-500 mt-0.5">{ev.note}</div>}
                      </div>
                      <Badge variant="outline" className="h-fit text-[10px] text-slate-500">Excel cũ</Badge>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bill OCR Scanner Modal */}
      <CskhBillScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        prefillPhone={scannerPrefill.phone}
        prefillName={scannerPrefill.name}
        customers={initialCustomers}
        onSaved={() => router.refresh()}
      />
    </div>
  );
}
