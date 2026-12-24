'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import * as XLSX from 'xlsx';
import { Booking, CustomerProfile, CskhBill } from '@/lib/data';
import { useAuth } from '@/context/AuthContext';
import { upsertCskhCustomerAction, deleteCskhBillAction, updateCskhBillAction } from '@/app/actions';
import { getVietnamTodayString } from '@/lib/bookingUtils';
import CskhBillScannerModal from '@/components/CskhBillScannerModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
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
  Copy,
  CheckCheck,
  FileSpreadsheet,
  ArrowUpDown,
  MessageSquareText,
  StickyNote,
  CalendarRange,
} from 'lucide-react';

interface CskhClientProps {
  initialBookings: Booking[];
  initialCustomers: CustomerProfile[];
  initialBills: CskhBill[];
}

interface CustomerNoteItem {
  date: string;
  source: 'Hóa đơn' | 'Hồ sơ CSKH' | 'Đặt bàn' | 'Excel cũ';
  text: string;
  meta?: string;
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
  notesList: CustomerNoteItem[];
  allNotesText: string;
  latestNoteDate: string;
  latestPreviewNote: string;
}

type SegmentFilter = 'all' | 'vip' | 'loyal' | 'has_bill' | 'has_note' | 'high_spend' | 'no_phone';
type SortOption = 'spent_desc' | 'recent_desc' | 'visits_desc' | 'notes_desc';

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

function cleanSpecialRequestNote(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[Nguồn:\s*[^\]]*\]/gi, '')
    .replace(/\[Cọc:\s*[^\]]*\]/gi, '')
    .replace(/\[Giảm giá:\s*[^\]]*\]/gi, '')
    .replace(/\[RESTORED\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function CskhClient({
  initialBookings,
  initialCustomers,
  initialBills,
}: CskhClientProps) {
  const router = useRouter();
  const { user } = useAuth();
  const canEditCskh = user?.id === 'maybmt' || user?.id === 'salemay';

  // Filters & Sorting (100% client-side, 0 API calls)
  const [searchQuery, setSearchQuery] = useState('');
  const [segment, setSegment] = useState<SegmentFilter>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('spent_desc');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 30;

  // Selected Customer & Modals
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerPrefill, setScannerPrefill] = useState<{ phone: string; name: string }>({ phone: '', name: '' });
  const [copiedZaloKey, setCopiedZaloKey] = useState<string | null>(null);

  // Edit Customer Note/VIP/Phone
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editPrevName, setEditPrevName] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVIP, setEditVIP] = useState(false);
  const [editNote, setEditNote] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Inline Edit Bill State
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [billEditForm, setBillEditForm] = useState<{
    date: string;
    customerName: string;
    phone: string;
    tableName: string;
    guestsCount: string;
    totalAmount: string;
    note: string;
  }>({
    date: '',
    customerName: '',
    phone: '',
    tableName: '',
    guestsCount: '',
    totalAmount: '',
    note: '',
  });
  const [isSavingBill, setIsSavingBill] = useState(false);

  // Add New Customer Modal
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newVIP, setNewVIP] = useState(false);
  const [newNote, setNewNote] = useState('');

  // Reset inline bill editor when switching customer
  useEffect(() => {
    setEditingBillId(null);
  }, [selectedKey]);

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
          notesList: [],
          allNotesText: '',
          latestNoteDate: '',
          latestPreviewNote: '',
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

    // Compute totals & notes per customer
    return Array.from(map.values()).map((c) => {
      const visitDates = new Set<string>();
      let guests = 0;
      let spent = 0;
      let lastDate = '';
      const dishNames: string[] = [];
      const notesList: CustomerNoteItem[] = [];

      if (c.note && c.note.trim()) {
        notesList.push({
          date: c.lastVisitDate || '',
          source: 'Hồ sơ CSKH',
          text: c.note.trim(),
        });
      }

      // Sort bills newest first
      c.bills.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      // Sort bookings newest first
      c.bookings.sort((a, b) => (b.dateTime || '').localeCompare(a.dateTime || ''));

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
        if (bill.note && bill.note.trim()) {
          const metaParts: string[] = [];
          if (bill.tableName) metaParts.push(bill.tableName);
          if (bill.billCode) metaParts.push(bill.billCode);
          notesList.push({
            date: d,
            source: 'Hóa đơn',
            text: bill.note.trim(),
            meta: metaParts.join(' • ') || undefined,
          });
        }
      });

      c.bookings.forEach((b) => {
        const d = (b.dateTime || '').substring(0, 10);
        if (d) {
          if (!visitDates.has(d)) {
            guests += Number(b.guestsCount) || 0;
          }
          visitDates.add(d);
          if (d > lastDate) lastDate = d;
        }
        if (Array.isArray(b.menu)) {
          b.menu.forEach((m) => typeof m === 'string' && dishNames.push(m.toLowerCase()));
        }
        const cleanReq = cleanSpecialRequestNote(b.specialRequest);
        if (cleanReq) {
          notesList.push({
            date: d,
            source: 'Đặt bàn',
            text: cleanReq,
            meta: b.room || undefined,
          });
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
        if (ev.note && ev.note.trim()) {
          notesList.push({
            date: ev.d || '',
            source: 'Excel cũ',
            text: ev.note.trim(),
            meta: ev.r || undefined,
          });
        }
      });

      // Sort notes: Hồ sơ CSKH & Hóa đơn prioritized by date desc
      const sourcePriority: Record<CustomerNoteItem['source'], number> = {
        'Hóa đơn': 3,
        'Hồ sơ CSKH': 2,
        'Đặt bàn': 1,
        'Excel cũ': 0,
      };
      notesList.sort((a, b) => {
        if (b.date !== a.date) return (b.date || '').localeCompare(a.date || '');
        return sourcePriority[b.source] - sourcePriority[a.source];
      });

      const primaryNote =
        notesList.find((n) => n.source === 'Hóa đơn' || n.source === 'Hồ sơ CSKH') || notesList[0];

      c.totalVisits = Math.max(visitDates.size, c.bookings.length, c.bills.length, c.excelVisits.length);
      c.totalGuests = guests;
      c.totalSpent = spent;
      c.lastVisitDate = lastDate;
      c.allDishesText = dishNames.join(' | ');
      c.notesList = notesList;
      c.allNotesText = notesList.map((n) => n.text.toLowerCase()).join(' | ');
      c.latestNoteDate = primaryNote?.date || '';
      c.latestPreviewNote = primaryNote?.text || '';
      return c;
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

  const matchesDateBounds = (rawDate?: string): boolean => {
    if (!rawDate) return false;
    const d = rawDate.substring(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    if (monthFilter !== 'all' && !d.startsWith(monthFilter)) return false;
    if (yearFilter !== 'all' && !d.startsWith(yearFilter)) return false;
    return true;
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    segment !== 'all' ||
    yearFilter !== 'all' ||
    monthFilter !== 'all' ||
    startDate !== '' ||
    endDate !== '';

  const resetAllFilters = () => {
    setSearchQuery('');
    setSegment('all');
    setYearFilter('all');
    setMonthFilter('all');
    setStartDate('');
    setEndDate('');
    setSortBy('spent_desc');
    setPage(1);
  };

  // Filtered & Sorted list
  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const filteringByDate = yearFilter !== 'all' || monthFilter !== 'all' || Boolean(startDate) || Boolean(endDate);

    const list = aggregatedCustomers.filter((c) => {
      if (segment === 'vip' && !c.isVIP) return false;
      if (segment === 'loyal' && c.totalVisits < 2) return false;
      if (segment === 'has_bill' && c.bills.length === 0) return false;
      if (segment === 'has_note' && c.notesList.length === 0) return false;
      if (segment === 'high_spend' && c.totalSpent < 10_000_000) return false;
      if (segment === 'no_phone' && Boolean(c.phone)) return false;

      if (filteringByDate) {
        const hasInPeriod =
          c.bookings.some((b) => matchesDateBounds(b.dateTime)) ||
          c.bills.some((b) => matchesDateBounds(b.date)) ||
          c.excelVisits.some((e) => matchesDateBounds(e.d));
        if (!hasInPeriod) return false;
      }

      if (q) {
        const matchPhone = qDigits.length >= 3 && c.phone.includes(qDigits);
        const matchName = c.name.toLowerCase().includes(q);
        const matchDish = c.allDishesText.includes(q);
        const matchNote = c.allNotesText.includes(q);
        const matchSource = c.source.toLowerCase().includes(q);
        if (!matchPhone && !matchName && !matchDish && !matchNote && !matchSource) return false;
      }

      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'recent_desc') {
        if (b.lastVisitDate !== a.lastVisitDate) return b.lastVisitDate.localeCompare(a.lastVisitDate);
        return b.totalSpent - a.totalSpent;
      }
      if (sortBy === 'visits_desc') {
        if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
        return b.totalSpent - a.totalSpent;
      }
      if (sortBy === 'notes_desc') {
        const aHas = a.notesList.length > 0 ? 1 : 0;
        const bHas = b.notesList.length > 0 ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        if (b.latestNoteDate !== a.latestNoteDate) return b.latestNoteDate.localeCompare(a.latestNoteDate);
        return b.notesList.length - a.notesList.length;
      }
      // default: spent_desc
      if (b.totalSpent !== a.totalSpent) return b.totalSpent - a.totalSpent;
      if (b.lastVisitDate !== a.lastVisitDate) return b.lastVisitDate.localeCompare(a.lastVisitDate);
      return b.totalVisits - a.totalVisits;
    });
  }, [aggregatedCustomers, searchQuery, segment, yearFilter, monthFilter, startDate, endDate, sortBy]);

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

  // Quick KPI counts for segment tabs
  const segmentCounts = useMemo(() => {
    let vip = 0;
    let loyal = 0;
    let hasBill = 0;
    let hasNote = 0;
    let highSpend = 0;
    let noPhone = 0;
    aggregatedCustomers.forEach((c) => {
      if (c.isVIP) vip++;
      if (c.totalVisits >= 2) loyal++;
      if (c.bills.length > 0) hasBill++;
      if (c.notesList.length > 0) hasNote++;
      if (c.totalSpent >= 10_000_000) highSpend++;
      if (!c.phone) noPhone++;
    });
    return { vip, loyal, hasBill, hasNote, highSpend, noPhone };
  }, [aggregatedCustomers]);

  const startEditProfile = (c: AggregatedCustomer) => {
    setEditPrevName(c.name);
    setEditName(c.name);
    setEditPhone(c.phone);
    setEditVIP(c.isVIP);
    setEditNote(c.note);
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async () => {
    const cleanP = normalizePhone(editPhone);
    const cleanN = editName.trim();
    if (cleanP.length < 9 && !cleanN) {
      alert('Vui lòng nhập Tên hoặc Số điện thoại hợp lệ (≥ 9 số).');
      return;
    }
    setIsSavingProfile(true);
    const res = await upsertCskhCustomerAction({
      phone: cleanP.length >= 9 ? cleanP : '',
      name: cleanN,
      previousName: editPrevName,
      isVIP: editVIP,
      note: editNote,
    });
    setIsSavingProfile(false);
    if (!res.success) {
      alert(res.error || 'Lỗi lưu thông tin.');
      return;
    }
    const nextKey = cleanP.length >= 9 ? cleanP : `name:${cleanN.toLowerCase()}`;
    setSelectedKey(nextKey);
    setIsEditingProfile(false);
    router.refresh();
  };

  const handleCreateCustomer = async () => {
    const cleanP = normalizePhone(newPhone);
    const cleanN = newName.trim();
    if (cleanP.length < 9 && !cleanN) {
      alert('Vui lòng nhập Tên hoặc SĐT hợp lệ (≥ 9 số).');
      return;
    }
    const res = await upsertCskhCustomerAction({
      phone: cleanP.length >= 9 ? cleanP : '',
      name: cleanN || 'Khách hàng',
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
    setSelectedKey(cleanP.length >= 9 ? cleanP : `name:${(cleanN || 'Khách hàng').toLowerCase()}`);
    router.refresh();
  };

  const startEditBill = (bill: CskhBill) => {
    setEditingBillId(bill.id);
    setBillEditForm({
      date: (bill.date || '').substring(0, 10),
      customerName: bill.customerName || '',
      phone: bill.phone || '',
      tableName: bill.tableName || '',
      guestsCount: bill.guestsCount ? String(bill.guestsCount) : '',
      totalAmount: String(bill.totalAmount ?? 0),
      note: bill.note || '',
    });
  };

  const handleSaveBillEdit = async (billId: string) => {
    setIsSavingBill(true);
    const res = await updateCskhBillAction(billId, {
      date: billEditForm.date,
      customerName: billEditForm.customerName,
      phone: billEditForm.phone,
      tableName: billEditForm.tableName,
      guestsCount: billEditForm.guestsCount ? Number(billEditForm.guestsCount) : undefined,
      totalAmount: Number(billEditForm.totalAmount) || 0,
      note: billEditForm.note,
    });
    setIsSavingBill(false);
    if (!res.success) {
      alert(res.error || 'Lỗi cập nhật hóa đơn.');
      return;
    }
    const normNewPhone = normalizePhone(billEditForm.phone);
    if (normNewPhone.length >= 9) {
      setSelectedKey(normNewPhone);
    }
    setEditingBillId(null);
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

  const handleCopyZalo = async (c: AggregatedCustomer) => {
    const topDishes = (selectedAnalytics?.topDishes || [])
      .slice(0, 5)
      .map((d) => `${d.name} (x${d.qty})`)
      .join(', ');

    const lines: string[] = [
      `📋 HỒ SƠ CSKH: ${c.name}${c.isVIP ? ' [VIP]' : ''}`,
      `📞 SĐT: ${c.phone || 'Chưa có SĐT'}`,
      `📊 ${c.totalVisits} lần ghé | ${c.totalGuests} khách | Chi tiêu: ${formatVnd(c.totalSpent)}`,
    ];
    if (c.lastVisitDate) {
      lines.push(`🗓️ Gần nhất: ${formatDateVi(c.lastVisitDate)}`);
    }
    if (topDishes) {
      lines.push(`🍽️ Món hay gọi: ${topDishes}`);
    }
    if (c.notesList.length > 0) {
      lines.push(`⚠️ LƯU Ý / Ý KIẾN KHÁCH:`);
      c.notesList.slice(0, 5).forEach((n) => {
        const prefix = n.date ? `[${formatDateVi(n.date)} - ${n.source}]` : `[${n.source}]`;
        lines.push(`• ${prefix} ${n.text}`);
      });
    } else {
      lines.push(`ℹ️ Chưa có lưu ý / góp ý đặc biệt.`);
    }

    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedZaloKey(c.key);
    setTimeout(() => setCopiedZaloKey((prev) => (prev === c.key ? null : prev)), 2000);
  };

  const handleExportExcel = () => {
    if (filteredCustomers.length === 0) {
      alert('Không có khách hàng nào khớp bộ lọc để xuất Excel!');
      return;
    }

    // Sheet 1: Tổng hợp KH
    const summaryRows = filteredCustomers.map((c, idx) => {
      const dishMap: Record<string, number> = {};
      c.bills.forEach((bill) => {
        (bill.items || []).forEach((it) => {
          const k = (it.n || '').trim();
          if (!k) return;
          dishMap[k] = (dishMap[k] || 0) + (Number(it.q) || 1);
        });
      });
      const topDishNames = Object.entries(dishMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([n, q]) => `${n} (x${q})`)
        .join(', ');

      const allNotesFormatted = c.notesList
        .map((n) => `${n.date ? `[${formatDateVi(n.date)} - ${n.source}] ` : `[${n.source}] `}${n.text}`)
        .join(' | ');

      return {
        STT: idx + 1,
        'Tên Khách Hàng': c.name,
        'Số Điện Thoại': c.phone || 'Chưa có SĐT',
        'Hạng': c.isVIP ? 'VIP' : 'Thường',
        'Nguồn': c.source || '',
        'Số Lần Ghé': c.totalVisits,
        'Tổng Số Khách': c.totalGuests,
        'Số Hóa Đơn': c.bills.length,
        'Tổng Chi Tiêu (VNĐ)': c.totalSpent,
        'Lần Ghé Gần Nhất': c.lastVisitDate ? formatDateVi(c.lastVisitDate) : '',
        'Món Hay Gọi Nhất': topDishNames,
        'Toàn Bộ Lưu Ý & Ý Kiến': allNotesFormatted,
      };
    });

    // Sheet 2: Hóa đơn & Lưu ý
    const billRows: Record<string, any>[] = [];
    const dishAggMap: Record<string, { name: string; calls: number; qty: number; revenue: number }> = {};

    filteredCustomers.forEach((c) => {
      c.bills.forEach((bill) => {
        const itemsText = (bill.items || []).map((it) => `${it.n} x${it.q}`).join(', ');
        billRows.push({
          'Ngày': formatDateVi(bill.date),
          'Mã HĐ': bill.billCode || '',
          'Tên Khách Hàng': bill.customerName || c.name,
          'Số Điện Thoại': bill.phone || c.phone || '',
          'Bàn / Phòng': bill.tableName || '',
          'Số Khách': bill.guestsCount || '',
          'Tổng Tiền (VNĐ)': Number(bill.totalAmount) || 0,
          'Chi Tiết Món Gọi': itemsText,
          'Lưu Ý / Ý Kiến Khách Hàng': bill.note || '',
        });

        (bill.items || []).forEach((it) => {
          const rawName = (it.n || '').trim();
          const k = rawName.toLowerCase();
          if (!k) return;
          if (!dishAggMap[k]) dishAggMap[k] = { name: rawName, calls: 0, qty: 0, revenue: 0 };
          dishAggMap[k].calls += 1;
          dishAggMap[k].qty += Number(it.q) || 1;
          dishAggMap[k].revenue += Number(it.t) || 0;
        });
      });
    });

    // Sheet 3: Thống kê món ăn
    const dishRows = Object.values(dishAggMap)
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .map((d, idx) => ({
        STT: idx + 1,
        'Tên Món': d.name,
        'Số Lượt Gọi': d.calls,
        'Tổng Số Lượng': d.qty,
        'Tổng Doanh Thu (VNĐ)': d.revenue,
      }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Tong_Hop_KH');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(billRows.length > 0 ? billRows : [{ 'Thông báo': 'Chưa có hóa đơn trong bộ lọc này' }]),
      'Hoa_Don_Va_Luu_Y'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(dishRows.length > 0 ? dishRows : [{ 'Thông báo': 'Chưa có dữ liệu món gọi' }]),
      'Thong_Ke_Mon_An'
    );

    const todaySlug = getVietnamTodayString();
    XLSX.writeFile(wb, `CSKH_May_${todaySlug}.xlsx`);
  };

  const totalBillsCount = initialBills.length;
  const totalRevenueFromBills = useMemo(
    () => initialBills.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0),
    [initialBills]
  );

  const noteSourceStyle: Record<CustomerNoteItem['source'], string> = {
    'Hóa đơn': 'bg-amber-100 text-amber-900 border-amber-300',
    'Hồ sơ CSKH': 'bg-rose-100 text-rose-800 border-rose-200',
    'Đặt bàn': 'bg-blue-100 text-blue-800 border-blue-200',
    'Excel cũ': 'bg-slate-200 text-slate-700 border-slate-300',
  };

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
            <Badge className="bg-amber-50 text-amber-800 border-amber-200">
              {segmentCounts.hasNote} khách có lưu ý
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Tra cứu theo SĐT, tên, món ăn hoặc nội dung lưu ý/góp ý; lọc chi tiêu theo tháng/năm &amp; xuất báo cáo Excel 0 tốn quota.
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
            Quét Hóa Đơn
          </Button>
          <Button variant="outline" onClick={handleExportExcel} className="border-emerald-300 text-emerald-700 hover:bg-emerald-50">
            <FileSpreadsheet className="w-4 h-4 mr-1.5" />
            Xuất Excel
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
            <label className="text-xs font-semibold text-slate-600">SĐT (có thể bỏ trống)</label>
            <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="09xxxxxxxx" className="h-9 mt-1" />
          </div>
          <div>
            <label className="text-xs font-semibold text-slate-600">Tên khách *</label>
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Anh / Chị..." className="h-9 mt-1" />
          </div>
          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-slate-600">Ghi chú sở thích / lưu ý</label>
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

      {/* Search, Filters & Sort */}
      <div className="bg-white p-4 rounded-xl border border-slate-200/80 shadow-xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm SĐT, tên khách, món ăn, hoặc từ khóa lưu ý (VD: mất sóng, súp)..."
              className="pl-9 h-10 text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <select
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setMonthFilter('all');
                setPage(1);
              }}
              className="w-full h-10 rounded-md border border-slate-200 px-2.5 text-xs sm:text-sm bg-white"
            >
              <option value="all">Tất cả năm</option>
              {availableYears.map((y) => (
                <option key={y} value={y}>Năm {y}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <select
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-10 rounded-md border border-slate-200 px-2.5 text-xs sm:text-sm bg-white"
            >
              <option value="all">Tất cả tháng</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>Tháng {m.split('-')[1]}/{m.split('-')[0]}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3 flex items-center gap-1.5">
            <ArrowUpDown className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortOption);
                setPage(1);
              }}
              className="w-full h-10 rounded-md border border-slate-200 px-2.5 text-xs sm:text-sm bg-white"
            >
              <option value="spent_desc">Chi tiêu cao nhất</option>
              <option value="recent_desc">Ghé gần nhất</option>
              <option value="visits_desc">Ghé nhiều lần nhất</option>
              <option value="notes_desc">Có lưu ý / góp ý mới nhất</option>
            </select>
          </div>
        </div>

        {/* Custom Date Range Row */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
            <CalendarRange className="w-3.5 h-3.5 text-orange-500" />
            Khoảng ngày:
          </span>
          <Input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36 text-xs"
          />
          <span className="text-slate-400">đến</span>
          <Input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            className="h-8 w-36 text-xs"
          />
          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetAllFilters}
              className="h-8 text-xs text-rose-600 hover:bg-rose-50 px-2.5 ml-auto"
            >
              <X className="w-3.5 h-3.5 mr-1" />
              Xóa bộ lọc
            </Button>
          )}
        </div>

        {/* Segment Filter Chips */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          {[
            { id: 'all', label: `Tất cả (${aggregatedCustomers.length})` },
            { id: 'has_note', label: `Có lưu ý / góp ý (${segmentCounts.hasNote})` },
            { id: 'has_bill', label: `Có hóa đơn (${segmentCounts.hasBill})` },
            { id: 'high_spend', label: `Chi tiêu ≥ 10tr (${segmentCounts.highSpend})` },
            { id: 'vip', label: `VIP (${segmentCounts.vip})` },
            { id: 'loyal', label: `Khách quen ≥ 2 lần (${segmentCounts.loyal})` },
            { id: 'no_phone', label: `Chưa có SĐT (${segmentCounts.noPhone})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setSegment(tab.id as SegmentFilter);
                setPage(1);
              }}
              className={`px-3 py-1 rounded-full font-medium transition-colors ${
                segment === tab.id
                  ? 'bg-orange-600 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <span className="ml-auto text-slate-500">
            Khớp: <strong>{filteredCustomers.length}</strong> khách
          </span>
        </div>
      </div>

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Customer List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden flex flex-col">
          <div className="divide-y max-h-[720px] overflow-y-auto">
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
                    className={`w-full text-left p-3.5 transition-colors flex flex-col gap-1 ${
                      isSelected ? 'bg-orange-50/90 border-l-4 border-l-orange-500' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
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
                          {c.notesList.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <StickyNote className="w-2.5 h-2.5" /> {c.notesList.length} lưu ý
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
                    </div>

                    {c.latestPreviewNote && (
                      <div className="text-[11px] text-amber-900/90 bg-amber-50/80 border border-amber-200/70 rounded-md px-2 py-1 line-clamp-1 w-full">
                        💬 {c.latestPreviewNote}
                      </div>
                    )}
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
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopyZalo(selectedCustomer)}
                      className="h-8 text-xs border-blue-200 text-blue-700 hover:bg-blue-50"
                    >
                      {copiedZaloKey === selectedCustomer.key ? (
                        <>
                          <CheckCheck className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                          Đã copy!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 mr-1" />
                          Copy Zalo
                        </>
                      )}
                    </Button>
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
                    {canEditCskh && (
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

                {/* Inline Edit Profile Form (works for phoneless customers too) */}
                {isEditingProfile && (
                  <div className="bg-slate-50 p-3 rounded-xl border space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500">Tên khách hàng</label>
                        <Input value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Tên khách" className="h-8 text-xs bg-white mt-0.5" />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-500">SĐT (bổ sung để gộp hồ sơ)</label>
                        <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="VD: 0977815829" className="h-8 text-xs bg-white mt-0.5" />
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-500">Ghi chú cố định trên hồ sơ CSKH</label>
                      <Textarea value={editNote} onChange={(e) => setEditNote(e.target.value)} rows={2} placeholder="Ghi chú sở thích, lưu ý phục vụ..." className="text-xs bg-white mt-0.5" />
                    </div>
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
                          <Check className="w-3.5 h-3.5 mr-1" /> {isSavingProfile ? 'Đang lưu...' : 'Lưu'}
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

              {/* Aggregated Notes & Feedback Box */}
              {selectedCustomer.notesList.length > 0 && (
                <div className="bg-amber-50/90 rounded-2xl border border-amber-300/80 shadow-xs p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-amber-950 flex items-center gap-1.5">
                    <MessageSquareText className="w-4 h-4 text-amber-600" />
                    Tổng Hợp Lưu Ý &amp; Ý Kiến Khách Hàng ({selectedCustomer.notesList.length})
                  </h3>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {selectedCustomer.notesList.map((item, idx) => (
                      <div key={idx} className="bg-white/90 border border-amber-200 rounded-xl p-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${noteSourceStyle[item.source]}`}>
                            {item.source}
                          </span>
                          {item.date && <span className="font-semibold text-slate-600">{formatDateVi(item.date)}</span>}
                          {item.meta && <span className="text-slate-400">• {item.meta}</span>}
                        </div>
                        <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{item.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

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
                    {selectedCustomer.bills.map((bill) => {
                      const isEditingThisBill = editingBillId === bill.id;
                      return (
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
                              {canEditCskh && !isEditingThisBill && (
                                <button
                                  onClick={() => startEditBill(bill)}
                                  title="Sửa ngày, SĐT hoặc lưu ý hóa đơn"
                                  className="text-slate-400 hover:text-blue-600"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEditCskh && (
                                <button
                                  onClick={() => handleDeleteBill(bill.id)}
                                  title="Xóa hóa đơn"
                                  className="text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Bill Items */}
                          <div className="text-[11px] text-slate-600 flex flex-wrap gap-1.5">
                            {(bill.items || []).map((it, i) => (
                              <span key={i} className="bg-white border border-slate-200 rounded px-2 py-0.5">
                                {it.n} <strong>x{it.q}</strong> ({formatVnd(it.t)})
                              </span>
                            ))}
                          </div>

                          {/* Bill Note Display */}
                          {!isEditingThisBill && bill.note && bill.note.trim() && (
                            <div className="bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-2 text-xs text-amber-950 flex items-start gap-2">
                              <StickyNote className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                              <span className="whitespace-pre-wrap leading-relaxed">
                                <strong>Lưu ý / Góp ý:</strong> {bill.note}
                              </span>
                            </div>
                          )}

                          {/* Inline Bill Edit Form */}
                          {isEditingThisBill && (
                            <div className="bg-white border border-blue-200 rounded-lg p-3 space-y-2 mt-1">
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">Ngày hóa đơn</label>
                                  <Input
                                    type="date"
                                    value={billEditForm.date}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, date: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">Bàn / Phòng</label>
                                  <Input
                                    value={billEditForm.tableName}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, tableName: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">Số khách</label>
                                  <Input
                                    type="number"
                                    value={billEditForm.guestsCount}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, guestsCount: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">Tên khách</label>
                                  <Input
                                    value={billEditForm.customerName}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, customerName: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">SĐT khách</label>
                                  <Input
                                    value={billEditForm.phone}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, phone: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-semibold text-slate-500">Tổng tiền (VNĐ)</label>
                                  <Input
                                    type="number"
                                    value={billEditForm.totalAmount}
                                    onChange={(e) => setBillEditForm((f) => ({ ...f, totalAmount: e.target.value }))}
                                    className="h-7 text-xs mt-0.5"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="text-[10px] font-semibold text-slate-500">Lưu ý / Ý kiến khách hàng</label>
                                <Textarea
                                  value={billEditForm.note}
                                  onChange={(e) => setBillEditForm((f) => ({ ...f, note: e.target.value }))}
                                  rows={2}
                                  className="text-xs mt-0.5"
                                />
                              </div>
                              <div className="flex justify-end gap-2">
                                <Button size="sm" variant="ghost" onClick={() => setEditingBillId(null)} className="h-7 text-xs">
                                  <X className="w-3.5 h-3.5 mr-1" /> Hủy
                                </Button>
                                <Button
                                  size="sm"
                                  disabled={isSavingBill}
                                  onClick={() => handleSaveBillEdit(bill.id)}
                                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <Check className="w-3.5 h-3.5 mr-1" /> {isSavingBill ? 'Đang lưu...' : 'Lưu bill'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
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
