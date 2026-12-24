'use server'

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getBookings, getRecentBookings, getBookingByIdFresh, addBooking, updateBookingData, deleteBookingData, updateKitchenStatus, updateFloorStatus, updateBookingStatus, updateReceptionStatus, getReceptionLogs, getReceptionLogsFresh, saveReceptionLogs, getPartyMenuSets, getPartyMenuSetsFresh, savePartyMenuSets, getStaffCommissions, getStaffCommissionsFresh, saveStaffCommissions, getSystemGeminiApiKey, saveSystemGeminiApiKey, getCskhCustomersFresh, saveCskhCustomers, getCskhBillsFresh, saveCskhBills } from '@/lib/store';
import { Booking, BookingStatus, TaskStatus, ReceptionEntry, VisitStatus, ReceptionFeedback, PartyMenuSet, CommissionEntry, AuthUser, ReceiptScanResult, ReceiptItem, CustomerProfile, CskhBill } from '@/lib/data';
import { KNOWN_ACCOUNTS, createSignedSessionToken, verifySignedSessionToken } from '@/lib/auth.server';
import { normalizeRoomName, isSameRoom, getBookingTableCount, DECOR_PACKAGE_NAMES, DECOR_PACKAGE_CAPACITIES, getVietnamNow, getVietnamTodayString, checkDecorConflict, checkRoomBookingConflict } from '@/lib/bookingUtils';
import { classifyReceiptItem } from '@/lib/receiptParser';
import { supabase } from '@/lib/supabase';

export async function loginAction(id: string, pass: string) {
  const cleanId = id.trim().toLowerCase();
  const cleanPass = pass.trim();
  const account = KNOWN_ACCOUNTS[cleanId];
  if (account && account.pass === cleanPass) {
    const token = createSignedSessionToken(cleanId);
    if (!token) {
      return { error: 'Không thể khởi tạo phiên đăng nhập!' };
    }
    cookies().set('booking_auth', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 14,
      sameSite: 'lax',
    });
    return { success: true, user: { id: cleanId, name: account.name, role: account.role } };
  }
  return { error: 'Tên đăng nhập hoặc mật khẩu không chính xác!' };
}

export async function logoutAction() {
  cookies().delete('booking_auth');
  return { success: true };
}

export async function getAuthUserAction(): Promise<AuthUser | null> {
  const cookieStore = cookies();
  const rawToken = cookieStore.get('booking_auth')?.value;
  return verifySignedSessionToken(rawToken);
}

export async function getAuthStatus(): Promise<boolean> {
  const user = await getAuthUserAction();
  return !!user && (user.role === 'admin' || user.role === 'supervisor' || user.role === 'sale');
}

export async function getCanAddGuestStatus(): Promise<boolean> {
  const user = await getAuthUserAction();
  return !!user && (user.role === 'admin' || user.role === 'supervisor' || user.role === 'receptionist' || user.role === 'sale');
}

async function verifySupervisorOrAdmin() {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff' || user.role === 'receptionist') {
    throw new Error('Chỉ tài khoản Quản Lý, Giám Sát hoặc Sale mới có quyền thực hiện thao tác này!');
  }
  return user;
}

const verifyAuthPermission = verifySupervisorOrAdmin;

async function verifyCanAddOrReception() {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff') {
    throw new Error('Vui lòng đăng nhập tài khoản Lễ Tân, Sale, Giám Sát hoặc Quản Lý để thực hiện thao tác này!');
  }
  return user;
}


export async function fetchBookings() {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff') return [];
  return getBookings();
}

export async function fetchRecentBookings(daysBack = 7) {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff') return [];
  return getRecentBookings(daysBack);
}

export async function createNewBooking(data: Omit<Booking, 'id'>) {
  try {
    await verifyCanAddOrReception();
    const bookings = await getRecentBookings(2);
    const decorError = checkDecorConflict(bookings, data.dateTime, data.decorRequest || "", undefined, data.room);
    if (decorError) return { error: decorError };

    const roomError = checkRoomBookingConflict(bookings, data.dateTime, data.room);
    if (roomError) return { error: roomError };

    const normalizedRoom = normalizeRoomName(data.room || 'Chưa chọn');
    const newBooking = await addBooking({
      ...data,
      phone: (data.phone || '').trim(),
      room: normalizedRoom
    });
    try {
      revalidatePath('/');
      revalidatePath('/bookings');
      revalidatePath('/kitchen');
      revalidatePath('/floor');
      revalidatePath('/floor-plan');
    } catch (e) {
      console.warn("revalidatePath warning in createNewBooking:", e);
    }
    return { success: true, booking: newBooking };
  } catch (err: any) {
    console.error("Error in createNewBooking:", err);
    return { error: err?.message || "Lỗi khi lưu đặt bàn" };
  }
}

export async function updateExistingBooking(id: string, data: Partial<Omit<Booking, 'id'>>) {
  await verifyAuthPermission();
  if (data.dateTime || data.decorRequest || data.room) {
    const [bookings, existing] = await Promise.all([
      getRecentBookings(14),
      getBookingByIdFresh(id),
    ]);
    if (existing) {
      const dateTimeToCheck = data.dateTime || existing.dateTime;
      const decorToCheck = data.decorRequest !== undefined ? data.decorRequest : existing.decorRequest;
      const roomToCheck = data.room !== undefined ? data.room : existing.room;
      const decorError = checkDecorConflict(bookings, dateTimeToCheck, decorToCheck || "", id, roomToCheck);
      if (decorError) return { error: decorError };

      const roomError = checkRoomBookingConflict(bookings, dateTimeToCheck, roomToCheck, id);
      if (roomError) return { error: roomError };
    }
  }

  const updateData = { ...data };
  if (updateData.room) {
    updateData.room = normalizeRoomName(updateData.room);
  }

  await updateBookingData(id, updateData);

  // Tự động đồng bộ sang Lễ tân (CONFIG_RECEPTION):
  // Khi đổi phòng/bàn, số khách, tên khách hoặc thời gian tiệc, đồng bộ ngay lập tức sang lượt đón khách
  try {
    const currentLogs = await getReceptionLogsFresh();
    let hasChanges = false;
    const updatedLogs = currentLogs.map(item => {
      if (item.bookingId === id) {
        hasChanges = true;
        const [d, t] = updateData.dateTime ? updateData.dateTime.split('T') : [item.date, item.time];
        return {
          ...item,
          ...(updateData.room ? { room: updateData.room } : {}),
          ...(updateData.customerName ? { customerName: updateData.customerName.replace(/\[(VIP|SVIP)\]/g, '').trim() } : {}),
          ...(updateData.phone ? { phone: updateData.phone } : {}),
          ...(updateData.guestsCount ? { guestsCount: updateData.guestsCount } : {}),
          ...(d ? { date: d } : {}),
          ...(t ? { time: t.substring(0, 5) } : {}),
          updatedAt: new Date().toISOString()
        };
      }
      return item;
    });
    if (hasChanges) {
      await saveReceptionLogs(updatedLogs);
    }
  } catch (err) {
    console.error("Error syncing reception logs on updateExistingBooking:", err);
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/kitchen');
  revalidatePath('/floor');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  
  const updatedBooking = await getBookingByIdFresh(id);
  return { success: true, booking: updatedBooking || undefined };
}

export async function deleteBookingAction(id: string) {
  await verifyAuthPermission();
  await deleteBookingData(id);

  // Đồng bộ: nếu xóa booking, tự động xóa lượt đón khách lễ tân tương ứng
  try {
    const currentLogs = await getReceptionLogsFresh();
    const updatedLogs = currentLogs.filter(item => item.bookingId !== id);
    if (updatedLogs.length !== currentLogs.length) {
      await saveReceptionLogs(updatedLogs);
    }
  } catch (err) {
    console.error("Error removing linked reception log on delete:", err);
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/kitchen');
  revalidatePath('/floor');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  return { success: true };
}

export async function transferReceptionRoomAction(id: string, newRoom: string) {
  await verifyCanAddOrReception();
  const currentLogs = await getReceptionLogsFresh();
  let linkedBookingId: string | undefined;
  const normalizedNewRoom = normalizeRoomName(newRoom);

  const updatedLogs = currentLogs.map(item => {
    if (item.id === id) {
      if (item.bookingId) linkedBookingId = item.bookingId;
      return {
        ...item,
        room: normalizedNewRoom,
        updatedAt: new Date().toISOString()
      };
    }
    return item;
  });
  await saveReceptionLogs(updatedLogs);

  // Nếu lượt đón gắn với booking, cập nhật phòng cho booking tương ứng
  if (linkedBookingId) {
    try {
      await updateBookingData(linkedBookingId, { room: normalizedNewRoom });
    } catch (err) {
      console.error("Error syncing booking room on transferReceptionRoom:", err);
    }
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  revalidatePath('/floor');
  revalidatePath('/kitchen');
  return { success: true };
}

export async function setReceptionStatus(id: string, status: TaskStatus) {
  await verifyAuthPermission();
  await updateReceptionStatus(id, status);

  // Đồng bộ hai chiều: Khi Giám sát bấm Dọn xong (clean), đồng bộ lượt đón khách lễ tân sang 'left' (đã về)
  if (status === 'clean') {
    try {
      const currentLogs = await getReceptionLogsFresh();
      let hasChange = false;
      const updatedLogs = currentLogs.map(item => {
        if (item.bookingId === id && item.status === 'dining') {
          hasChange = true;
          return {
            ...item,
            status: 'left' as VisitStatus,
            updatedAt: new Date().toISOString()
          };
        }
        return item;
      });
      if (hasChange) {
        await saveReceptionLogs(updatedLogs);
      }
    } catch (err) {
      console.error("Error auto-syncing reception log on clean:", err);
    }
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  revalidatePath('/kitchen');
  revalidatePath('/floor');
}

export async function cleanRoomTableAction(params: {
  roomName: string;
  date?: string;
  bookingId?: string;
  receptionId?: string;
  markCleaned?: boolean;
}) {
  await verifyCanAddOrReception();
  const { roomName, date, bookingId, receptionId, markCleaned = true } = params;
  const targetDate = date ? date.split('T')[0] : undefined;

  try {
    // 1. Đồng bộ bên Lễ Tân (CONFIG_RECEPTION): chuyển trạng thái khách sang 'left' và cập nhật isCleaned
    const currentLogs = await getReceptionLogsFresh();
    let receptionChanged = false;
    let linkedBookingIdFromLog: string | undefined;

    const updatedLogs = currentLogs.map(item => {
      const isTarget = receptionId
        ? item.id === receptionId
        : (isSameRoom(item.room, roomName) &&
           (!targetDate || item.date === targetDate) &&
           (item.status === 'dining' || (markCleaned && item.status === 'left' && !item.isCleaned)));

      if (isTarget) {
        receptionChanged = true;
        if (item.bookingId) linkedBookingIdFromLog = item.bookingId;
        return {
          ...item,
          status: 'left' as VisitStatus,
          isCleaned: markCleaned,
          cleanedAt: markCleaned ? new Date().toISOString() : undefined,
          updatedAt: new Date().toISOString()
        };
      }
      return item;
    });

    if (receptionChanged) {
      await saveReceptionLogs(updatedLogs);
    }

    // 2. Đồng bộ bên Đặt Bàn (bookings): chuyển receptionStatus & floorStatus sang 'clean' (nếu dọn xong) hoặc 'done' (nếu khách ra về chờ dọn)
    const targetBookingIds = new Set<string>();

    if (bookingId) targetBookingIds.add(bookingId);
    if (linkedBookingIdFromLog) targetBookingIds.add(linkedBookingIdFromLog);

    // Nếu không truyền bookingId cụ thể, chỉ tìm các booking ĐÃ ĐƯỢC PHỤC VỤ (in_progress / done) trong phòng đó
    if (targetBookingIds.size === 0 && roomName && targetDate) {
      const recentBookings = await getRecentBookings(14);
      recentBookings.forEach(b => {
        if (isSameRoom(b.room, roomName)) {
          const bDate = (b.dateTime || '').split('T')[0];
          if (bDate === targetDate && b.status !== 'cancelled' && b.receptionStatus !== 'clean') {
            if (b.receptionStatus === 'in_progress' || b.receptionStatus === 'done') {
              targetBookingIds.add(b.id);
            }
          }
        }
      });
    }

    for (const bId of Array.from(targetBookingIds)) {
      try {
        await updateBookingData(bId, {
          receptionStatus: markCleaned ? 'clean' : 'done',
          floorStatus: markCleaned ? 'clean' : 'done'
        });
      } catch (err) {
        console.error(`Error updating booking ${bId} to clean:`, err);
      }
    }
  } catch (err) {
    console.error("Error in cleanRoomTableAction:", err);
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/floor');
  revalidatePath('/kitchen');
  revalidatePath('/archive');

  return { success: true };
}

export async function checkInBookingFromFloorAction(bookingId: string) {
  await verifyCanAddOrReception();
  const b = await getBookingByIdFresh(bookingId);
  if (!b) return { error: "Không tìm thấy thông tin tiệc" };

  const [datePart] = (b.dateTime || '').split('T');
  const now = getVietnamNow();
  const timeNow = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  // 1. Thêm lượt đón khách bên Lễ tân (status: dining)
  await addReceptionEntryAction({
    date: datePart || getVietnamTodayString(),
    time: timeNow,
    type: 'booking',
    bookingId: b.id,
    customerName: b.customerName.replace(/\[(VIP|SVIP)\]/g, '').trim(),
    phone: b.phone,
    guestsCount: b.guestsCount || 1,
    room: b.room || 'Sảnh chung',
    status: 'dining',
    notes: `Đón tiếp từ Sơ đồ bàn lúc ${timeNow}`
  });

  // 2. Chuyển trạng thái booking sang in_progress
  await updateBookingData(b.id, {
    receptionStatus: 'in_progress'
  });

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/floor');
  revalidatePath('/kitchen');

  return { success: true };
}

export async function revertCheckInBookingAction(bookingId: string) {
  try {
    await verifyCanAddOrReception();
    const b = await getBookingByIdFresh(bookingId);
    if (!b) return { error: "Không tìm thấy thông tin tiệc" };

    // 1. Chuyển trạng thái booking trở lại 'pending'
    await updateBookingData(b.id, {
      receptionStatus: 'pending',
      floorStatus: 'pending'
    });

    // 2. Xóa lượt đón khách tương ứng trong receptionLogs
    const currentLogs = await getReceptionLogsFresh();
    const [bDate] = (b.dateTime || '').split('T');
    const cleanName = b.customerName.replace(/\[(VIP|SVIP)\]/g, '').trim();
    const updatedLogs = currentLogs.filter(item => {
      if (item.bookingId === b.id) return false;
      if (item.status === 'dining' && item.date === bDate && item.customerName === cleanName && isSameRoom(item.room, b.room)) {
        return false;
      }
      return true;
    });

    if (updatedLogs.length !== currentLogs.length) {
      await saveReceptionLogs(updatedLogs);
    }

    revalidatePath('/');
    revalidatePath('/bookings');
    revalidatePath('/floor-plan');
    revalidatePath('/floor');
    revalidatePath('/kitchen');

    return { success: true };
  } catch (err: any) {
    console.error("Error in revertCheckInBookingAction:", err);
    return { error: err?.message || "Lỗi khi hoàn tác nhận khách" };
  }
}

export async function revertCheckInReceptionAction(receptionId: string) {
  try {
    await verifyCanAddOrReception();
    const currentLogs = await getReceptionLogsFresh();
    const target = currentLogs.find(l => l.id === receptionId);
    if (!target) return { error: "Không tìm thấy lượt đón khách" };

    // Nếu có linked bookingId, revert booking luôn
    if (target.bookingId) {
      await updateBookingData(target.bookingId, {
        receptionStatus: 'pending',
        floorStatus: 'pending'
      });
    }

    // Xóa log này khỏi reception
    const updatedLogs = currentLogs.filter(l => l.id !== receptionId);
    await saveReceptionLogs(updatedLogs);

    revalidatePath('/');
    revalidatePath('/bookings');
    revalidatePath('/floor-plan');
    revalidatePath('/floor');
    revalidatePath('/kitchen');

    return { success: true };
  } catch (err: any) {
    console.error("Error in revertCheckInReceptionAction:", err);
    return { error: err?.message || "Lỗi khi hoàn tác nhận khách" };
  }
}

export async function resetCleanRoomAction(params: {
  bookingId?: string;
  roomName?: string;
  date?: string;
  receptionId?: string;
}) {
  await verifyCanAddOrReception();
  const { bookingId, roomName, date, receptionId } = params;
  const targetDate = date ? date.split('T')[0] : undefined;

  try {
    // 1. Reset reception log isCleaned flag
    const currentLogs = await getReceptionLogsFresh();
    let receptionChanged = false;
    const updatedLogs = currentLogs.map(item => {
      const isTarget = receptionId
        ? item.id === receptionId
        : (roomName && isSameRoom(item.room, roomName) && (!targetDate || item.date === targetDate));

      if (isTarget && item.isCleaned) {
        receptionChanged = true;
        return {
          ...item,
          isCleaned: false,
          cleanedAt: undefined,
          updatedAt: new Date().toISOString()
        };
      }
      return item;
    });

    if (receptionChanged) {
      await saveReceptionLogs(updatedLogs);
    }

    // 2. Reset bookings
    const targetBookingIds = new Set<string>();
    if (bookingId) targetBookingIds.add(bookingId);

    if (targetBookingIds.size === 0 && roomName && targetDate) {
      const recentBookings = await getRecentBookings(14);
      recentBookings.forEach(b => {
        if (isSameRoom(b.room, roomName)) {
          const bDate = (b.dateTime || '').split('T')[0];
          if (bDate === targetDate && b.status !== 'cancelled' && b.receptionStatus === 'clean') {
            targetBookingIds.add(b.id);
          }
        }
      });
    }

    for (const bId of Array.from(targetBookingIds)) {
      await updateBookingData(bId, {
        receptionStatus: 'pending',
        floorStatus: 'pending'
      });
    }
  } catch (err) {
    console.error("Error resetting clean status:", err);
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/floor');
  revalidatePath('/kitchen');
  revalidatePath('/archive');

  return { success: true };
}

export async function setKitchenStatus(id: string, status: TaskStatus) {
  await verifyAuthPermission();
  await updateKitchenStatus(id, status);
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/kitchen');
  revalidatePath('/archive');
}

export async function setFloorStatus(id: string, status: TaskStatus) {
  await verifyAuthPermission();
  await updateFloorStatus(id, status);
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/floor');
  revalidatePath('/archive');
}

export async function setBookingStatus(id: string, status: BookingStatus) {
  await verifyAuthPermission();
  await updateBookingStatus(id, status);
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
}

export async function restoreBookingAction(id: string) {
  await verifyAuthPermission();
  const existing = await getBookingByIdFresh(id);
  let updatedSpecialRequest = existing?.specialRequest || '';
  if (!updatedSpecialRequest.includes('[RESTORED]')) {
    updatedSpecialRequest = `${updatedSpecialRequest}\n[RESTORED]`.trim();
  }
  await updateBookingData(id, {
    receptionStatus: 'pending',
    floorStatus: 'pending',
    specialRequest: updatedSpecialRequest
  });
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  revalidatePath('/kitchen');
  revalidatePath('/floor');
  return { success: true };
}

export async function fetchReceptionLogs(): Promise<ReceptionEntry[]> {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff') return [];
  return getReceptionLogs();
}

export async function addReceptionEntryAction(data: Omit<ReceptionEntry, 'id' | 'createdAt' | 'updatedAt'>) {
  await verifyCanAddOrReception();
  const currentLogs = await getReceptionLogsFresh();
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString();
  const id = `REC-${dateStr}-${randomSuffix}`;
  const normalizedRoom = normalizeRoomName(data.room || 'Sảnh chung');
  
  const newEntry: ReceptionEntry = {
    ...data,
    room: normalizedRoom,
    id,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const updatedLogs = [newEntry, ...currentLogs];
  await saveReceptionLogs(updatedLogs);

  // Nếu khách đặt bàn (booking) đã đến nhận bàn, chuyển trạng thái phục vụ sang 'in_progress'
  if (data.type === 'booking' && data.bookingId) {
    try {
      await updateReceptionStatus(data.bookingId, 'in_progress');
    } catch (err) {
      console.error("Error setting booking in_progress on checkin:", err);
    }
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  return { success: true, entry: newEntry };
}

export async function updateReceptionStatusAction(id: string, status: VisitStatus, feedback?: ReceptionFeedback) {
  await verifyCanAddOrReception();
  const currentLogs = await getReceptionLogsFresh();
  let linkedBookingId: string | undefined;

  const updatedLogs = currentLogs.map(item => {
    if (item.id === id) {
      if (item.bookingId) linkedBookingId = item.bookingId;
      return {
        ...item,
        status,
        ...(feedback ? { feedback } : {}),
        updatedAt: new Date().toISOString()
      };
    }
    return item;
  });
  await saveReceptionLogs(updatedLogs);

  // Nếu khách ra về và là khách booking, đồng bộ trạng thái booking sang 'clean' (đã dọn xong)
  if (status === 'left' && linkedBookingId) {
    try {
      await updateReceptionStatus(linkedBookingId, 'clean');
    } catch (err) {
      console.error("Error setting booking clean on reception left:", err);
    }
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  revalidatePath('/floor');
  revalidatePath('/kitchen');
  return { success: true };
}

export async function updateReceptionFeedbackAction(id: string, feedback: ReceptionFeedback) {
  await verifyCanAddOrReception();
  const currentLogs = await getReceptionLogsFresh();
  let linkedBookingId: string | undefined;

  const updatedLogs = currentLogs.map(item => {
    if (item.id === id) {
      if (item.bookingId) linkedBookingId = item.bookingId;
      return {
        ...item,
        feedback,
        status: 'left' as VisitStatus,
        updatedAt: new Date().toISOString()
      };
    }
    return item;
  });
  await saveReceptionLogs(updatedLogs);

  // Khi có feedback (khách ra về), tự động đồng bộ trạng thái booking sang 'clean' (đã dọn xong)
  if (linkedBookingId) {
    try {
      await updateReceptionStatus(linkedBookingId, 'clean');
    } catch (err) {
      console.error("Error setting booking clean on feedback left:", err);
    }
  }

  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/floor-plan');
  revalidatePath('/archive');
  revalidatePath('/floor');
  revalidatePath('/kitchen');
  return { success: true };
}

export async function deleteReceptionEntryAction(id: string) {
  await verifyCanAddOrReception();
  const currentLogs = await getReceptionLogsFresh();
  const target = currentLogs.find(item => item.id === id);
  if (target?.bookingId) {
    await updateBookingData(target.bookingId, {
      receptionStatus: 'pending',
      floorStatus: 'pending'
    });
  }
  const updatedLogs = currentLogs.filter(item => item.id !== id);
  await saveReceptionLogs(updatedLogs);
  revalidatePath('/');
  revalidatePath('/floor-plan');
  revalidatePath('/bookings');
  return { success: true };
}

export async function fetchPartyMenuSetsAction(): Promise<PartyMenuSet[]> {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff') return [];
  return getPartyMenuSets();
}

export async function savePartyMenuSetAction(set: PartyMenuSet) {
  await verifyAuthPermission();
  const currentSets = await getPartyMenuSetsFresh();
  const existingIdx = currentSets.findIndex(s => s.id === set.id);
  let updatedSets: PartyMenuSet[];
  if (existingIdx >= 0) {
    updatedSets = [...currentSets];
    updatedSets[existingIdx] = { ...set, updatedAt: new Date().toISOString() };
  } else {
    updatedSets = [...currentSets, { ...set, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }];
  }
  await savePartyMenuSets(updatedSets);
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/party-menu');
  return { success: true, sets: updatedSets };
}

export async function deletePartyMenuSetAction(setId: string) {
  await verifyAuthPermission();
  const currentSets = await getPartyMenuSetsFresh();
  const updatedSets = currentSets.filter(s => s.id !== setId);
  await savePartyMenuSets(updatedSets);
  revalidatePath('/');
  revalidatePath('/bookings');
  revalidatePath('/party-menu');
  return { success: true, sets: updatedSets };
}

export async function fetchStaffCommissionsAction(): Promise<CommissionEntry[]> {
  const user = await getAuthUserAction();
  if (!user || user.role === 'staff' || user.role === 'receptionist') return [];
  return getStaffCommissions();
}

export async function addStaffCommissionAction(data: {
  date: string;
  time: string;
  staffName: string;
  category: CommissionEntry['category'];
  productName?: string;
  unitPriceOrReward: number;
  quantity: number;
  billAmount?: number;
  billPercent?: number;
  billFoodAmount?: number;
  billExcludedAmount?: number;
  billItemsSummary?: string;
  billImageUrl?: string;
  totalReward: number;
  tableOrRoom?: string;
  note?: string;
}) {
  const user = await getAuthUserAction();
  if (!user || (user.role !== 'admin' && user.role !== 'supervisor' && user.role !== 'sale')) {
    return { error: 'Chỉ tài khoản Giám Sát, Quản Lý hoặc Sale mới có quyền ghi nhận CMS thưởng!' };
  }

  const currentCommissions = await getStaffCommissionsFresh();
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);

  const cleanData = { ...data };
  if (cleanData.billImageUrl && cleanData.billImageUrl.startsWith('data:')) {
    delete cleanData.billImageUrl;
  }

  // Quy định: Từ ngày 07/11/2026, cố định tỉ lệ 1% cho tất cả các ngày trong tuần
  if (cleanData.category === 'booking_bill') {
    if (cleanData.date >= '2026-11-07') {
      cleanData.billPercent = 1;
      const baseAmount = cleanData.billFoodAmount || cleanData.billAmount || 0;
      cleanData.totalReward = Math.round(baseAmount * 0.01);
      cleanData.unitPriceOrReward = cleanData.totalReward;
      cleanData.productName = 'Thưởng Bill Booking (1%)';
    }
  }

  const newEntry: CommissionEntry = {
    ...cleanData,
    id: `CMS-${data.date.replace(/-/g, '')}-${randomSuffix}`,
    createdById: user.id,
    createdByName: user.name,
    createdAt: new Date().toISOString()
  };

  const updated = [newEntry, ...currentCommissions].slice(0, 500);
  await saveStaffCommissions(updated);
  revalidatePath('/cms');
  revalidatePath('/nv');
  return { success: true, entry: newEntry };
}

export async function hasSystemGeminiApiKeyAction(): Promise<boolean> {
  const user = await getAuthUserAction();
  if (!user || !['admin', 'supervisor', 'sale', 'receptionist'].includes(user.role)) {
    return false;
  }
  const key = await getSystemGeminiApiKey();
  return Boolean(key && key.trim().length > 0);
}

export async function getSystemGeminiApiKeyAction(): Promise<string> {
  // Không trả raw API key ra client để tránh lộ khóa hệ thống
  return '';
}

export async function saveSystemGeminiApiKeyAction(key: string): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || user.role !== 'admin') {
      return { success: false, error: 'Chỉ Quản Lý (Admin) mới có quyền cấu hình API Key!' };
    }
    await saveSystemGeminiApiKey(key);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi lưu Gemini API Key lên Supabase' };
  }
}

export async function parseReceiptWithGeminiAction(params: {
  base64Image: string;
  userApiKey?: string;
}): Promise<{ success: boolean; result?: ReceiptScanResult; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || !['admin', 'supervisor', 'sale', 'receptionist'].includes(user.role)) {
      return {
        success: false,
        error: 'Vui lòng đăng nhập tài khoản nhân sự để sử dụng AI quét hóa đơn!'
      };
    }
    const { base64Image, userApiKey } = params;
    let apiKey = (userApiKey || '').trim();
    if (!apiKey) {
      apiKey = await getSystemGeminiApiKey();
    }
    if (!apiKey) {
      apiKey = (process.env.GEMINI_API_KEY || process.env.NEXT_PUBLIC_GEMINI_API_KEY || '').trim();
    }

    if (!apiKey) {
      return {
        success: false,
        error: 'Chưa có Google Gemini API Key. Quản lý có thể nhập API Key trong phần "Cấu hình Khóa AI" để kích hoạt cho toàn bộ nhân viên nhà hàng, hoặc sử dụng tính năng Dán Text Hóa Đơn / Bill Mẫu Thử Nghiệm.'
      };
    }

    // Clean base64 string
    const cleanBase64 = base64Image.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

    const promptText = `
Bạn là chuyên gia kiểm toán và bóc tách hóa đơn nhà hàng Mây (ẩm thực tiệc, hải sản & phòng VIP).
Hãy quét và phân tích hình ảnh hóa đơn thanh toán này.

QUAN TRỌNG: Hóa đơn có thể rất dài (25 - 50+ món). Bạn PHẢI quét và bóc tách ĐẦY ĐỦ 100% tất cả các dòng món từ đầu đến cuối hóa đơn, tuyệt đối KHÔNG ĐƯỢC BỎ SÓT hoặc cắt bớt bất kỳ món nào.

Quy tắc bóc tách và phân loại:
1. Đọc tên phòng/bàn (ví dụ: VIP 102, Bàn 4...), ngày giờ thanh toán nếu có.
2. Bóc tách từng dòng món: Tên món, số lượng, đơn giá, thành tiền.
3. Phân loại CỰC KỲ CHÍNH XÁC:
   - isFood = true (MÓN ĂN ĐƯỢC TÍNH HOA HỒNG): Mọi món ăn do Bếp & quầy Hải sản chế biến (món khai vị, gỏi, bò, gà, heo, cá mú, cá bơn, tôm hùm, cua, lẩu, cơm, mì, rau, tráng miệng trái cây...).
   - isFood = false (MẶT HÀNG BỊ LOẠI TRỪ - KHÔNG TÍNH HOA HỒNG):
     * BIA: Tiger, Heineken, Budweiser, Sài Gòn, Blanc 1664, Corona, Sapporo, Tuborg, bia các loại...
     * RƯỢU: Rượu vang (Cabernet, Merlot...), rượu mạnh, Chivas, Macallan, Soju, rượu gạo...
     * NƯỚC NGỌT / NƯỚC SUỐI: Coca, Pepsi, 7up, Redbull, Sting, Aquafina, Dasani, Lavie, trà xanh, C2...
     * GÓI DECOR / TIỆC: Gói Decor Mẫu 1, Mẫu 2, Hoa tươi, Bong bóng, Nến, Bánh sinh nhật...
     * PHỤ PHÍ: Khăn lạnh, khăn ướt, đậu phộng gói, xô đá, đá bi...
     * THUẾ & PHÍ: Thuế VAT 8%, 10%, Phí phục vụ (Service charge), Tiền tip, Voucher giảm giá...

Trả về ĐÚNG JSON nguyên bản, ngắn gọn, súc tích để xử lý siêu tốc (không dùng markdown code block, không giải thích ngoài JSON):
{
  "restaurantName": "Nhà hàng Mây",
  "billCode": "#L3VXY",
  "tableName": "MÂY 101 - TẦNG 1",
  "date": "2026-12-21",
  "timeIn": "17:25",
  "timeOut": "20:53",
  "guestsCount": 10,
  "discountAmount": 550000,
  "totalAmount": 10656000,
  "items": [
    {
      "name": "Tên món",
      "quantity": 1,
      "unitPrice": 100000,
      "totalPrice": 100000,
      "isFood": true
    }
  ]
}
`;

    // Sử dụng model Flash phổ biến trước để tránh gọi thừa model không tồn tại
    const candidateModels = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
    let res: Response | null = null;
    let lastError = '';

    for (const model of candidateModels) {
      try {
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const candidateRes = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: promptText },
                  {
                    inline_data: {
                      mime_type: 'image/jpeg',
                      data: cleanBase64
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              response_mime_type: 'application/json',
              temperature: 0.1,
              max_output_tokens: 8192
            }
          })
        });

        if (candidateRes.ok) {
          res = candidateRes;
          break;
        } else {
          lastError = await candidateRes.text();
          console.warn(`Model ${model} returned status ${candidateRes.status}:`, lastError);
        }
      } catch (callErr: any) {
        lastError = callErr.message || 'Lỗi kết nối Gemini API';
      }
    }

    if (!res) {
      return {
        success: false,
        error: `Lỗi kết nối Gemini API. Vui lòng kiểm tra lại API Key hoặc đường truyền.`
      };
    }

    const data = await res.json();
    const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) {
      return { success: false, error: 'Không nhận được dữ liệu phản hồi từ AI Vision.' };
    }

    // Cơ chế phân tích JSON an toàn và cứu dữ liệu tự động nếu bị cắt ngắn
    let parsed: any;
    try {
      parsed = JSON.parse(candidateText);
    } catch (parseErr) {
      const cleanJson = candidateText.replace(/```json/gi, '').replace(/```/g, '').trim();
      try {
        parsed = JSON.parse(cleanJson);
      } catch (retryErr) {
        const itemsIdx = cleanJson.lastIndexOf('"items"');
        if (itemsIdx !== -1) {
          const lastCurly = cleanJson.lastIndexOf('}');
          if (lastCurly > itemsIdx) {
            const salvaged = cleanJson.substring(0, lastCurly + 1) + ']}';
            parsed = JSON.parse(salvaged);
          } else {
            throw retryErr;
          }
        } else {
          throw retryErr;
        }
      }
    }

    // Double check & re-validate items with rule engine
    const items: ReceiptItem[] = (parsed.items || []).map((it: any, idx: number) => {
      const ruleClass = classifyReceiptItem(it.name || '');
      // If rule engine says it's excluded (e.g. bia, wine, decor, vat), force exclude
      const isFood = ruleClass.isFood ? Boolean(it.isFood ?? true) : false;
      const unitPrice = Number(it.unitPrice ?? it.totalPrice ?? 0);
      const totalPrice = it.totalPrice !== undefined && it.totalPrice !== null
        ? Number(it.totalPrice)
        : (unitPrice * (Number(it.quantity) || 1));

      return {
        id: `AI-ITEM-${idx + 1}`,
        name: it.name || `Món #${idx + 1}`,
        quantity: Number(it.quantity) || 1,
        unitPrice,
        totalPrice,
        isFood,
        category: ruleClass.category || it.category || (isFood ? 'food' : 'drink'),
        reason: it.reason || ruleClass.reason
      };
    });

    let totalFood = 0;
    let totalExcluded = 0;
    items.forEach(it => {
      if (it.isFood) totalFood += it.totalPrice;
      else totalExcluded += it.totalPrice;
    });

    const result: ReceiptScanResult = {
      restaurantName: parsed.restaurantName || 'Nhà hàng Mây',
      billCode: parsed.billCode || '',
      tableName: parsed.tableName || '',
      date: parsed.date || '',
      timeIn: parsed.timeIn || '',
      timeOut: parsed.timeOut || '',
      guestsCount: Number(parsed.guestsCount) || undefined,
      discountAmount: Number(parsed.discountAmount) || 0,
      items,
      totalReceipt: Number(parsed.totalAmount) || (totalFood + totalExcluded),
      totalFood,
      totalExcluded,
      imageUrl: undefined
    };

    return { success: true, result };
  } catch (err: any) {
    console.error('Error in parseReceiptWithGeminiAction:', err);
    return {
      success: false,
      error: err.message || 'Đã xảy ra lỗi khi bóc tách hóa đơn bằng AI.'
    };
  }
}

export async function deleteStaffCommissionAction(id: string) {
  const user = await getAuthUserAction();
  if (!user || (user.role !== 'admin' && user.role !== 'supervisor')) {
    return { error: 'Chỉ tài khoản Giám Sát hoặc Quản Lý mới có quyền xóa CMS thưởng!' };
  }

  const currentCommissions = await getStaffCommissionsFresh();
  const updated = currentCommissions.filter(item => item.id !== id);
  await saveStaffCommissions(updated);
  revalidatePath('/cms');
  revalidatePath('/nv');
  return { success: true };
}

export async function clearAllStaffCommissionsAction() {
  const user = await getAuthUserAction();
  if (!user || (user.role !== 'admin' && user.role !== 'supervisor')) {
    return { error: 'Chỉ tài khoản Giám Sát hoặc Quản Lý mới có quyền xóa dữ liệu CMS!' };
  }

  await saveStaffCommissions([]);
  revalidatePath('/cms');
  revalidatePath('/nv');
  return { success: true };
}

export async function forceReloadAllClientsAction(): Promise<{ success: boolean; error?: string }> {
  try {
    await verifyAuthPermission();
    const channel = supabase.channel('system-control');
    await channel.send({
      type: 'broadcast',
      event: 'force-reload',
      payload: { initiatedAt: new Date().toISOString() }
    });
    supabase.removeChannel(channel);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi gửi lệnh làm mới' };
  }
}

// ---------------------------------------------------------------------------
// CSKH ACTIONS (CHĂM SÓC KHÁCH HÀNG & LƯU HÓA ĐƠN CHỮ)
// ---------------------------------------------------------------------------

function normalizeVnPhone(raw: string): string {
  let s = String(raw || '').replace(/\D/g, '');
  if (s.length === 9 && !s.startsWith('0')) s = '0' + s;
  if (s.startsWith('84') && s.length >= 11) s = '0' + s.slice(2);
  return s;
}

export async function upsertCskhCustomerAction(profile: {
  phone: string;
  name: string;
  previousName?: string;
  isVIP?: boolean;
  source?: string;
  note?: string;
}): Promise<{ success: boolean; customer?: CustomerProfile; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || (user.id !== 'maybmt' && user.id !== 'salemay')) {
      return { success: false, error: 'Chỉ tài khoản maybmt (Admin) và salemay mới có quyền truy cập CSKH!' };
    }

    const cleanPhone = normalizeVnPhone(profile.phone);
    const hasValidPhone = cleanPhone.length >= 9;
    const cleanName = (profile.name || '').trim();
    const prevNameNorm = (profile.previousName || cleanName).trim().toLowerCase();

    if (!hasValidPhone && !cleanName) {
      return { success: false, error: 'Vui lòng nhập Tên hoặc Số điện thoại khách hàng.' };
    }

    const list = await getCskhCustomersFresh();
    let idx = -1;
    if (hasValidPhone) {
      idx = list.findIndex((c) => normalizeVnPhone(c.phone) === cleanPhone);
    }
    if (idx === -1 && prevNameNorm) {
      idx = list.findIndex(
        (c) => normalizeVnPhone(c.phone).length < 9 && (c.name || '').trim().toLowerCase() === prevNameNorm
      );
    }

    const nowIso = new Date().toISOString();

    let saved: CustomerProfile;
    if (idx >= 0) {
      saved = {
        ...list[idx],
        phone: hasValidPhone ? cleanPhone : '',
        name: cleanName || list[idx].name || 'Khách hàng',
        isVIP: profile.isVIP !== undefined ? profile.isVIP : list[idx].isVIP,
        source: profile.source !== undefined ? profile.source : list[idx].source,
        note: profile.note !== undefined ? profile.note : list[idx].note,
        updatedAt: nowIso,
      };
      list[idx] = saved;
    } else {
      saved = {
        phone: hasValidPhone ? cleanPhone : '',
        name: cleanName || 'Khách hàng',
        isVIP: Boolean(profile.isVIP),
        source: profile.source || '',
        note: profile.note || '',
        updatedAt: nowIso,
      };
      list.unshift(saved);
    }

    await saveCskhCustomers(list);

    // Nếu bổ sung SĐT mới cho khách trước đó chưa có SĐT, đồng bộ sang các hóa đơn trùng tên chưa có SĐT
    if (hasValidPhone && prevNameNorm) {
      const bills = await getCskhBillsFresh();
      let billsChanged = false;
      const updatedBills = bills.map((b) => {
        const bPhoneNorm = normalizeVnPhone(b.phone);
        const bNameNorm = (b.customerName || '').trim().toLowerCase();
        if (bPhoneNorm.length < 9 && bNameNorm === prevNameNorm) {
          billsChanged = true;
          return {
            ...b,
            phone: cleanPhone,
            customerName: cleanName || b.customerName,
          };
        }
        return b;
      });
      if (billsChanged) {
        await saveCskhBills(updatedBills);
      }
    }

    revalidatePath('/cskh');
    return { success: true, customer: saved };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi lưu thông tin khách hàng' };
  }
}

export async function updateCskhBillAction(
  billId: string,
  updates: {
    date?: string;
    customerName?: string;
    phone?: string;
    tableName?: string;
    guestsCount?: number;
    totalAmount?: number;
    note?: string;
  }
): Promise<{ success: boolean; bill?: CskhBill; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || (user.id !== 'maybmt' && user.id !== 'salemay')) {
      return { success: false, error: 'Chỉ tài khoản maybmt (Admin) và salemay mới có quyền sửa hóa đơn!' };
    }

    const bills = await getCskhBillsFresh();
    const idx = bills.findIndex((b) => b.id === billId);
    if (idx === -1) {
      return { success: false, error: 'Không tìm thấy hóa đơn cần sửa.' };
    }

    const existing = bills[idx];
    const cleanPhone = updates.phone !== undefined ? normalizeVnPhone(updates.phone) : existing.phone;
    const cleanName = updates.customerName !== undefined ? updates.customerName.trim() : existing.customerName;

    const updated: CskhBill = {
      ...existing,
      date: updates.date !== undefined ? updates.date : existing.date,
      customerName: cleanName || existing.customerName,
      phone: updates.phone !== undefined ? (cleanPhone.length >= 9 ? cleanPhone : updates.phone.trim()) : existing.phone,
      tableName: updates.tableName !== undefined ? updates.tableName.trim() : existing.tableName,
      guestsCount: updates.guestsCount !== undefined ? (Number(updates.guestsCount) || undefined) : existing.guestsCount,
      totalAmount: updates.totalAmount !== undefined ? (Number(updates.totalAmount) || 0) : existing.totalAmount,
      note: updates.note !== undefined ? updates.note.trim() : existing.note,
    };

    bills[idx] = updated;
    await saveCskhBills(bills);

    // Tự động thêm vào danh bạ KH nếu SĐT mới hợp lệ mà chưa tồn tại
    if (cleanPhone.length >= 9) {
      const customers = await getCskhCustomersFresh();
      const exists = customers.some((c) => normalizeVnPhone(c.phone) === cleanPhone);
      if (!exists) {
        customers.unshift({
          phone: cleanPhone,
          name: updated.customerName || 'Khách hàng',
          updatedAt: new Date().toISOString(),
        });
        await saveCskhCustomers(customers);
      }
    }

    revalidatePath('/cskh');
    return { success: true, bill: updated };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi cập nhật hóa đơn' };
  }
}

export async function addCskhBillAction(billInput: Omit<CskhBill, 'id' | 'createdAt'>): Promise<{ success: boolean; bill?: CskhBill; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || (user.id !== 'maybmt' && user.id !== 'salemay')) {
      return { success: false, error: 'Chỉ tài khoản maybmt (Admin) và salemay mới có quyền truy cập CSKH!' };
    }

    const cleanPhone = normalizeVnPhone(billInput.phone);
    const cleanName = (billInput.customerName || 'Khách hàng').trim();
    if (!cleanPhone && !cleanName) {
      return { success: false, error: 'Vui lòng nhập Tên hoặc Số điện thoại khách hàng.' };
    }

    const newBill: CskhBill = {
      ...billInput,
      id: `BILL-${(billInput.date || getVietnamTodayString()).replace(/-/g, '')}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      phone: cleanPhone || billInput.phone || '',
      customerName: cleanName,
      createdAt: new Date().toISOString(),
    };

    const bills = await getCskhBillsFresh();
    bills.unshift(newBill);
    await saveCskhBills(bills);

    // Tự động cập nhật vào danh bạ KH nếu có SĐT hợp lệ mà chưa tồn tại
    if (cleanPhone.length >= 9) {
      const customers = await getCskhCustomersFresh();
      const exists = customers.some((c) => normalizeVnPhone(c.phone) === cleanPhone);
      if (!exists) {
        customers.unshift({
          phone: cleanPhone,
          name: cleanName,
          updatedAt: new Date().toISOString(),
        });
        await saveCskhCustomers(customers);
      }
    }

    revalidatePath('/cskh');
    return { success: true, bill: newBill };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi lưu hóa đơn' };
  }
}

export async function deleteCskhBillAction(billId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const user = await getAuthUserAction();
    if (!user || (user.id !== 'maybmt' && user.id !== 'salemay')) {
      return { success: false, error: 'Chỉ Quản Lý (maybmt) hoặc Sale (salemay) mới có quyền xóa hóa đơn!' };
    }
    const bills = await getCskhBillsFresh();
    const filtered = bills.filter((b) => b.id !== billId);
    await saveCskhBills(filtered);
    revalidatePath('/cskh');
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi xóa hóa đơn' };
  }
}



