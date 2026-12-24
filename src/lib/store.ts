import { unstable_cache, revalidateTag } from 'next/cache';
import { Booking, BookingStatus, TaskStatus, SeafoodCategory, defaultSeafoodCategories, ReceptionEntry, defaultReceptionLogs, VisitStatus, PartyMenuSet, defaultPartyMenuSets, CommissionEntry, defaultStaffCommissions, CustomerProfile, CskhBill } from './data';
import { supabase } from './supabase';
import { isVisitExpired, normalizeRoomName } from './bookingUtils';

function safeRevalidateTag(tag: string) {
  try {
    revalidateTag(tag);
  } catch {
    // Ignore outside Next.js request context
  }
}

async function broadcastRealtimeSync(scope: 'bookings' | 'reception' | 'cms' | 'seafood' | 'party_menus' | 'cskh') {
  try {
    const channel = supabase.channel('app-sync-broadcast');
    await channel.send({
      type: 'broadcast',
      event: 'sync',
      payload: { scope, ts: Date.now() },
    });
    supabase.removeChannel(channel);
  } catch {
    // Non-blocking
  }
}

// In-memory micro-cache with TTL to protect Supabase Disk IO Budget & Vercel Transfer
const CACHE_TTL_MS = 60000; // 60 seconds (Writes automatically invalidate cache instantly)

let cacheBookings: { data: Booking[]; time: number } | null = null;
let cacheSeafood: { data: { updatedAt: string; categories: SeafoodCategory[] }; time: number } | null = null;
let cachePartyMenus: { data: PartyMenuSet[]; time: number } | null = null;
let cacheReceptionLogs: { data: ReceptionEntry[]; time: number } | null = null;
let cacheCommissions: { data: CommissionEntry[]; time: number } | null = null;
let cacheCskhCustomers: { data: CustomerProfile[]; time: number } | null = null;
let cacheCskhBills: { data: CskhBill[]; time: number } | null = null;
let globalCskhCustomers: CustomerProfile[] = [];
let globalCskhBills: CskhBill[] = [];

// Timeout wrapper to prevent hanging when Supabase IOPS are throttled
async function withTimeout<T>(promiseLike: PromiseLike<T>, timeoutMs: number, fallbackValue: any): Promise<T> {
  let timer: any;
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      resolve(fallbackValue as T);
    }, timeoutMs);
  });
  const nativePromise = Promise.resolve(promiseLike);
  return Promise.race([
    nativePromise.then((res) => {
      clearTimeout(timer);
      return res;
    }).catch(() => {
      clearTimeout(timer);
      return fallbackValue as T;
    }),
    timeoutPromise
  ]);
}

let globalStaffCommissions: CommissionEntry[] = defaultStaffCommissions;

let globalPartyMenuSets: PartyMenuSet[] = defaultPartyMenuSets;

let globalSeafoodData: { updatedAt: string; categories: SeafoodCategory[] } = {
  updatedAt: new Date().toISOString(),
  categories: defaultSeafoodCategories
};

let globalReceptionLogs: ReceptionEntry[] = defaultReceptionLogs;

let globalBookings: Booking[] = [
  {
    id: "MAY-T10-001",
    customerName: "Ms. Tâm (Châu)",
    phone: "0977815829",
    dateTime: "2026-10-12T18:30:00+07:00",
    guestsCount: 6,
    room: "Chưa chọn",
    menu: [],
    specialRequest: "",
    decorRequest: "Chưa chốt",
    status: "confirmed",
    receptionStatus: "pending",
    kitchenStatus: "pending",
    floorStatus: "pending"
  },
  {
    id: "MAY-T10-005",
    customerName: "Ms. Ngọc",
    phone: "0969513737",
    dateTime: "2026-10-11T12:30:00+07:00",
    guestsCount: 8,
    room: "Mây 101",
    menu: [],
    specialRequest: "",
    decorRequest: "Sinh nhật",
    status: "confirmed",
    receptionStatus: "done",
    kitchenStatus: "pending",
    floorStatus: "pending"
  },
  {
    id: "MAY-T10-006",
    customerName: "Ms. Tuyết",
    phone: "0903547168",
    dateTime: "2026-10-11T18:30:00+07:00",
    guestsCount: 2,
    room: "Chưa chọn",
    menu: [],
    specialRequest: "",
    decorRequest: "Chưa chốt",
    status: "pending",
    receptionStatus: "pending",
    kitchenStatus: "pending",
    floorStatus: "pending"
  },
  {
    id: "MAY-T10-010",
    customerName: "Ms. Kim Chung",
    phone: "0948377374",
    dateTime: "2026-10-31T19:00:00+07:00",
    guestsCount: 25,
    room: "Chưa chọn",
    menu: [],
    specialRequest: "",
    decorRequest: "Sinh nhật",
    status: "confirmed",
    receptionStatus: "pending",
    kitchenStatus: "pending",
    floorStatus: "pending"
  }
];

const fetchBookingsUncached = async (cutoffIso?: string): Promise<Booking[]> => {
  const PAGE_SIZE = 1000;
  let allRows: any[] = [];
  let offset = 0;

  while (true) {
    let query = supabase
      .from('bookings')
      .select('id, customerName, phone, dateTime, guestsCount, room, menu, specialRequest, decorRequest, status, receptionStatus, kitchenStatus, floorStatus')
      .not('id', 'like', 'CONFIG_%')
      .order('dateTime', { ascending: false })
      .range(offset, offset + PAGE_SIZE - 1);

    if (cutoffIso) {
      query = query.gte('dateTime', cutoffIso);
    }

    const res = await withTimeout(
      query,
      8000,
      { data: null as any, error: 'TIMEOUT' as any }
    );
    const data = res.data;
    const error = res.error;

    if (error || !data) {
      throw new Error(`Supabase bookings fetch failed: ${error?.message || error}`);
    }

    allRows = allRows.concat(data);
    if (data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  if (!cutoffIso && allRows.length === 0 && globalBookings.length > 0) {
    return globalBookings;
  }

  const formatted = allRows.map((b: any) => ({
    ...b,
    menu: typeof b.menu === 'string' ? JSON.parse(b.menu) : (b.menu || [])
  })) as Booking[];

  if (!cutoffIso) {
    cacheBookings = { data: formatted, time: Date.now() };
    globalBookings = formatted;
  }
  return formatted;
};

const getBookingsCached = unstable_cache(
  async () => fetchBookingsUncached(),
  ['bookings-all'],
  { tags: ['bookings'], revalidate: 300 }
);

export async function getBookings(): Promise<Booking[]> {
  try {
    return await getBookingsCached();
  } catch (err) {
    console.warn("getBookings failed, using fallback:", err);
    return cacheBookings?.data || globalBookings;
  }
}

export async function getRecentBookings(daysBack = 7): Promise<Booking[]> {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const cutoff = new Date(vnNow.getTime() - daysBack * 24 * 60 * 60 * 1000);
  const cutoffDateStr = cutoff.toISOString().substring(0, 10);
  const cutoffIso = `${cutoffDateStr}T00:00:00`;

  const cachedFn = unstable_cache(
    async () => fetchBookingsUncached(cutoffIso),
    ['bookings-recent', cutoffDateStr],
    { tags: ['bookings'], revalidate: 300 }
  );
  try {
    return await cachedFn();
  } catch (err) {
    console.warn("getRecentBookings failed, using fallback:", err);
    return cacheBookings?.data || globalBookings;
  }
}

export async function addBooking(booking: Omit<Booking, 'id'>) {
  cacheBookings = null;
  const newId = "MAY-" + Math.random().toString(36).substring(2, 8).toUpperCase();
  const newBooking = { ...booking, id: newId };
  
  try {
    const { error } = await supabase.from('bookings').insert([{
      ...newBooking,
      menu: JSON.stringify(newBooking.menu)
    }]);
    if (error) throw error;
  } catch (err) {
    console.warn("Supabase insert failed. Falling back to memory.");
    globalBookings.push(newBooking);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
  return newBooking;
}

export async function updateBookingData(id: string, data: Partial<Omit<Booking, 'id'>>) {
  cacheBookings = null;
  globalBookings = globalBookings.map(b => b.id === id ? { ...b, ...data } : b);
  try {
    const updatePayload: any = { ...data };
    if (data.menu) {
      updatePayload.menu = JSON.stringify(data.menu);
    }
    const { error } = await supabase.from('bookings').update(updatePayload).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase updateBookingData error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

export async function deleteBookingData(id: string) {
  cacheBookings = null;
  globalBookings = globalBookings.filter(b => b.id !== id);
  try {
    const { error } = await supabase.from('bookings').delete().eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase deleteBookingData error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

export async function updateKitchenStatus(id: string, status: TaskStatus) {
  cacheBookings = null;
  globalBookings = globalBookings.map(b => b.id === id ? { ...b, kitchenStatus: status } : b);
  try {
    const { error } = await supabase.from('bookings').update({ kitchenStatus: status }).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase updateKitchenStatus error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

export async function updateReceptionStatus(id: string, status: TaskStatus) {
  cacheBookings = null;
  globalBookings = globalBookings.map(b => b.id === id ? { ...b, receptionStatus: status } : b);
  try {
    const { error } = await supabase.from('bookings').update({ receptionStatus: status }).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase updateReceptionStatus error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

export async function updateFloorStatus(id: string, status: TaskStatus) {
  cacheBookings = null;
  globalBookings = globalBookings.map(b => b.id === id ? { ...b, floorStatus: status } : b);
  try {
    const { error } = await supabase.from('bookings').update({ floorStatus: status }).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase updateFloorStatus error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

export async function updateBookingStatus(id: string, status: BookingStatus) {
  cacheBookings = null;
  globalBookings = globalBookings.map(b => b.id === id ? { ...b, status } : b);
  try {
    const { error } = await supabase.from('bookings').update({ status }).eq('id', id);
    if (error) throw error;
  } catch (err) {
    console.error("Supabase updateBookingStatus error:", err);
  }
  safeRevalidateTag('bookings');
  await broadcastRealtimeSync('bookings');
}

const fetchSeafoodInventoryUncached = async (): Promise<{ updatedAt: string; categories: SeafoodCategory[] }> => {
  const query = supabase.from('bookings').select('menu, dateTime').eq('id', 'CONFIG_SEAFOOD').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error || !data) {
    throw new Error(`Supabase seafood fetch failed: ${error?.message || error}`);
  }
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (parsed && parsed.categories) {
    cacheSeafood = { data: parsed, time: Date.now() };
    globalSeafoodData = parsed;
    return parsed;
  }
  throw new Error('Invalid CONFIG_SEAFOOD format');
};

const getSeafoodInventoryCached = unstable_cache(
  fetchSeafoodInventoryUncached,
  ['seafood-inventory'],
  { tags: ['seafood'], revalidate: 300 }
);

export async function getSeafoodInventory(): Promise<{ updatedAt: string; categories: SeafoodCategory[] }> {
  try {
    return await getSeafoodInventoryCached();
  } catch (err) {
    console.warn("getSeafoodInventory failed, using fallback:", err);
    return cacheSeafood?.data || globalSeafoodData;
  }
}

export async function saveSeafoodInventory(inventory: { updatedAt: string; categories: SeafoodCategory[] }) {
  cacheSeafood = null;
  globalSeafoodData = inventory;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_SEAFOOD',
      customerName: 'SEAFOOD_INVENTORY',
      phone: '0000000000',
      dateTime: inventory.updatedAt,
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(inventory),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving seafood to Supabase:", error);
  } catch (err) {
    console.error("Error saving seafood to Supabase:", err);
  }
  safeRevalidateTag('seafood');
  await broadcastRealtimeSync('seafood');
}

const fetchPartyMenuSetsUncached = async (): Promise<PartyMenuSet[]> => {
  const query = supabase.from('bookings').select('menu').eq('id', 'CONFIG_PARTY_MENUS').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error || !data) {
    throw new Error(`Supabase party menus fetch failed: ${error?.message || error}`);
  }
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (Array.isArray(parsed) && parsed.length > 0) {
    cachePartyMenus = { data: parsed, time: Date.now() };
    globalPartyMenuSets = parsed;
    return parsed;
  }
  return globalPartyMenuSets;
};

const getPartyMenuSetsCached = unstable_cache(
  fetchPartyMenuSetsUncached,
  ['party-menus'],
  { tags: ['party-menus'], revalidate: 300 }
);

export async function getPartyMenuSets(): Promise<PartyMenuSet[]> {
  try {
    return await getPartyMenuSetsCached();
  } catch (err) {
    console.warn("getPartyMenuSets failed, using fallback:", err);
    return cachePartyMenus?.data || globalPartyMenuSets;
  }
}

export async function savePartyMenuSets(sets: PartyMenuSet[]): Promise<void> {
  cachePartyMenus = null;
  globalPartyMenuSets = sets;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_PARTY_MENUS',
      customerName: 'PARTY_MENUS',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(sets),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving party menus to Supabase:", error);
  } catch (err) {
    console.error("Error saving party menus to Supabase:", err);
  }
  safeRevalidateTag('party-menus');
  await broadcastRealtimeSync('party_menus');
}

function normalizeReceptionList(logs: ReceptionEntry[]): { normalized: ReceptionEntry[]; hasChanges: boolean } {
  let hasChanges = false;
  const normalized = logs.map(item => {
    let current = { ...item };

    // 1. Tự động chuẩn hóa tên phòng/bàn (ví dụ: "3" -> "Bàn 3", "6" -> "Bàn 6")
    const normRoom = normalizeRoomName(current.room);
    if (normRoom && normRoom !== current.room) {
      hasChanges = true;
      current.room = normRoom;
    }

    // 2. Chuyển trạng thái sang 'left' nếu tiệc đã kết thúc/hết hạn
    if (current.status === 'dining' && isVisitExpired(current.date, current.time)) {
      hasChanges = true;
      current.status = 'left' as VisitStatus;
      current.updatedAt = current.updatedAt || new Date().toISOString();
    }
    return current;
  });
  return { normalized, hasChanges };
}

const fetchReceptionLogsUncached = async (): Promise<ReceptionEntry[]> => {
  const query = supabase.from('bookings').select('menu').eq('id', 'CONFIG_RECEPTION').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error || !data) {
    throw new Error(`Supabase reception fetch failed: ${error?.message || error}`);
  }
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (Array.isArray(parsed)) {
    const filtered = parsed.filter((item: any) => !item.id?.startsWith('REC-20261014-00') && !item.id?.startsWith('REC-20261013-00'));
    const { normalized } = normalizeReceptionList(filtered);
    cacheReceptionLogs = { data: normalized, time: Date.now() };
    globalReceptionLogs = normalized;
    return normalized;
  }
  throw new Error('Invalid CONFIG_RECEPTION format');
};

const getReceptionLogsCached = unstable_cache(
  fetchReceptionLogsUncached,
  ['reception-logs'],
  { tags: ['reception'], revalidate: 300 }
);

export async function getReceptionLogs(): Promise<ReceptionEntry[]> {
  try {
    return await getReceptionLogsCached();
  } catch (err) {
    console.warn("getReceptionLogs failed, using fallback:", err);
    return cacheReceptionLogs?.data || normalizeReceptionList(globalReceptionLogs).normalized;
  }
}

export async function saveReceptionLogs(logs: ReceptionEntry[]) {
  cacheReceptionLogs = null;
  globalReceptionLogs = logs;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_RECEPTION',
      customerName: 'RECEPTION_LOGS',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(logs),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving reception logs to Supabase:", error);
  } catch (err) {
    console.error("Error saving reception logs to Supabase:", err);
  }
  safeRevalidateTag('reception');
  await broadcastRealtimeSync('reception');
}

const fetchStaffCommissionsUncached = async (): Promise<CommissionEntry[]> => {
  const query = supabase.from('bookings').select('menu').eq('id', 'CONFIG_CMS').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error || !data) {
    throw new Error(`Supabase CMS fetch failed: ${error?.message || error}`);
  }
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (Array.isArray(parsed)) {
    cacheCommissions = { data: parsed, time: Date.now() };
    globalStaffCommissions = parsed;
    return parsed;
  }
  throw new Error('Invalid CONFIG_CMS format');
};

const getStaffCommissionsCached = unstable_cache(
  fetchStaffCommissionsUncached,
  ['cms-commissions'],
  { tags: ['cms'], revalidate: 300 }
);

export async function getStaffCommissions(): Promise<CommissionEntry[]> {
  try {
    return await getStaffCommissionsCached();
  } catch (err) {
    console.warn("getStaffCommissions failed, using fallback:", err);
    return cacheCommissions?.data || globalStaffCommissions;
  }
}

export async function saveStaffCommissions(commissions: CommissionEntry[]): Promise<void> {
  cacheCommissions = null;
  // Bỏ toàn bộ base64 ảnh hóa đơn để bảo vệ dung lượng Supabase Egress
  const sanitized = commissions.slice(0, 500).map(item => {
    if (item.billImageUrl && item.billImageUrl.startsWith('data:')) {
      const { billImageUrl, ...rest } = item;
      return rest;
    }
    return item;
  });
  globalStaffCommissions = sanitized;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_CMS',
      customerName: 'STAFF_COMMISSIONS',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(sanitized),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving CMS commissions to Supabase:", error);
  } catch (err) {
    console.error("Error saving CMS commissions to Supabase:", err);
  }
  safeRevalidateTag('cms');
  await broadcastRealtimeSync('cms');
}

let globalSystemAiKey: string = '';

export async function getSystemGeminiApiKey(): Promise<string> {
  if (globalSystemAiKey) return globalSystemAiKey;

  if (process.env.GEMINI_API_KEY) {
    globalSystemAiKey = process.env.GEMINI_API_KEY.trim();
    return globalSystemAiKey;
  }
  if (process.env.NEXT_PUBLIC_GEMINI_API_KEY) {
    globalSystemAiKey = process.env.NEXT_PUBLIC_GEMINI_API_KEY.trim();
    return globalSystemAiKey;
  }

  try {
    const { data, error } = await supabase.from('bookings').select('menu').eq('id', 'CONFIG_AI').single();
    if (error || !data) {
      return globalSystemAiKey;
    }
    const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
    if (parsed && typeof parsed.geminiApiKey === 'string') {
      globalSystemAiKey = parsed.geminiApiKey.trim();
      return globalSystemAiKey;
    }
    return globalSystemAiKey;
  } catch (err) {
    return globalSystemAiKey;
  }
}

export async function saveSystemGeminiApiKey(key: string): Promise<void> {
  const cleanKey = (key || '').trim();
  globalSystemAiKey = cleanKey;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_AI',
      customerName: 'AI_GEMINI_CONFIG',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify({ geminiApiKey: cleanKey, updatedAt: new Date().toISOString() }),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving Gemini API key to Supabase:", error);
  } catch (err) {
    console.error("Error saving Gemini API key to Supabase:", err);
  }
}

// ---------------------------------------------------------------------------
// CSKH: DANH BẠ KHÁCH HÀNG (CONFIG_CUSTOMERS) & HÓA ĐƠN CHỮ (CONFIG_CSKH_BILLS)
// ---------------------------------------------------------------------------

const fetchCskhCustomersUncached = async (): Promise<CustomerProfile[]> => {
  const query = supabase.from('bookings').select('menu').eq('id', 'CONFIG_CUSTOMERS').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error) {
    if (error.code === 'PGRST116') return [];
    throw new Error(`Supabase CSKH customers fetch failed: ${error?.message || error}`);
  }
  if (!data) return [];
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (Array.isArray(parsed)) {
    cacheCskhCustomers = { data: parsed, time: Date.now() };
    globalCskhCustomers = parsed;
    return parsed;
  }
  throw new Error('Invalid CONFIG_CUSTOMERS format');
};

const getCskhCustomersCached = unstable_cache(
  fetchCskhCustomersUncached,
  ['cskh-customers'],
  { tags: ['cskh'], revalidate: 300 }
);

export async function getCskhCustomers(): Promise<CustomerProfile[]> {
  try {
    return await getCskhCustomersCached();
  } catch (err) {
    console.warn("getCskhCustomers failed, using fallback:", err);
    return cacheCskhCustomers?.data || globalCskhCustomers;
  }
}

export async function saveCskhCustomers(customers: CustomerProfile[]): Promise<void> {
  cacheCskhCustomers = { data: customers, time: Date.now() };
  globalCskhCustomers = customers;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_CUSTOMERS',
      customerName: 'CSKH_CUSTOMERS',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(customers),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving CSKH customers to Supabase:", error);
  } catch (err) {
    console.error("Error saving CSKH customers to Supabase:", err);
  }
  safeRevalidateTag('cskh');
  await broadcastRealtimeSync('cskh');
}

const fetchCskhBillsUncached = async (): Promise<CskhBill[]> => {
  const query = supabase.from('bookings').select('menu').eq('id', 'CONFIG_CSKH_BILLS').single();
  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  const data = res.data;
  const error = res.error;
  if (error) {
    if (error.code === 'PGRST116') return [];
    throw new Error(`Supabase CSKH bills fetch failed: ${error?.message || error}`);
  }
  if (!data) return [];
  const parsed = typeof data.menu === 'string' ? JSON.parse(data.menu) : data.menu;
  if (Array.isArray(parsed)) {
    cacheCskhBills = { data: parsed, time: Date.now() };
    globalCskhBills = parsed;
    return parsed;
  }
  throw new Error('Invalid CONFIG_CSKH_BILLS format');
};

const getCskhBillsCached = unstable_cache(
  fetchCskhBillsUncached,
  ['cskh-bills'],
  { tags: ['cskh'], revalidate: 300 }
);

export async function getCskhBills(): Promise<CskhBill[]> {
  try {
    return await getCskhBillsCached();
  } catch (err) {
    console.warn("getCskhBills failed, using fallback:", err);
    return cacheCskhBills?.data || globalCskhBills;
  }
}

export async function saveCskhBills(bills: CskhBill[]): Promise<void> {
  cacheCskhBills = { data: bills, time: Date.now() };
  globalCskhBills = bills;
  try {
    const { error } = await supabase.from('bookings').upsert([{
      id: 'CONFIG_CSKH_BILLS',
      customerName: 'CSKH_BILLS',
      phone: '0000000000',
      dateTime: new Date().toISOString(),
      guestsCount: 0,
      room: 'CONFIG',
      menu: JSON.stringify(bills),
      specialRequest: '',
      decorRequest: '',
      status: 'cancelled',
      receptionStatus: 'done',
      kitchenStatus: 'done',
      floorStatus: 'done'
    }]);
    if (error) console.error("Error saving CSKH bills to Supabase:", error);
  } catch (err) {
    console.error("Error saving CSKH bills to Supabase:", err);
  }
  safeRevalidateTag('cskh');
  await broadcastRealtimeSync('cskh');
}

// ---------------------------------------------------------------------------
// FRESH (UNCACHED) READERS CHO LUỒNG GHI (READ-MODIFY-WRITE CHỐNG GHI ĐÈ)
// ---------------------------------------------------------------------------

export async function getReceptionLogsFresh(): Promise<ReceptionEntry[]> {
  return fetchReceptionLogsUncached();
}

export async function getStaffCommissionsFresh(): Promise<CommissionEntry[]> {
  return fetchStaffCommissionsUncached();
}

export async function getCskhCustomersFresh(): Promise<CustomerProfile[]> {
  return fetchCskhCustomersUncached();
}

export async function getCskhBillsFresh(): Promise<CskhBill[]> {
  return fetchCskhBillsUncached();
}

export async function getPartyMenuSetsFresh(): Promise<PartyMenuSet[]> {
  return fetchPartyMenuSetsUncached();
}

export async function getBookingByIdFresh(id: string): Promise<Booking | null> {
  const query = supabase
    .from('bookings')
    .select('id, customerName, phone, dateTime, guestsCount, room, menu, specialRequest, decorRequest, status, receptionStatus, kitchenStatus, floorStatus')
    .eq('id', id)
    .maybeSingle();

  const res = await withTimeout(query, 8000, { data: null as any, error: 'TIMEOUT' as any });
  if (res.error) {
    throw new Error(`Supabase booking fetch by id failed: ${res.error?.message || res.error}`);
  }
  if (!res.data) return null;
  const b: any = res.data;
  return {
    ...b,
    menu: typeof b.menu === 'string' ? JSON.parse(b.menu) : (b.menu || [])
  } as Booking;
}


