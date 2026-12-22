'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Moon, Zap } from 'lucide-react';

const IDLE_TIMEOUT_MS = 10 * 60 * 1000; // 10 phút không tương tác -> Ngủ để tiết kiệm tài nguyên
const MIN_REFRESH_INTERVAL_MS = 3000; // Throttling: Tối thiểu 3 giây giữa các lần refresh

export default function AutoRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const [isIdle, setIsIdle] = useState(false);
  const isIdleRef = useRef(false);
  isIdleRef.current = isIdle;

  const lastRefreshRef = useRef(Date.now());
  const pendingRefreshRef = useRef(false);
  const idleTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Chỉ refresh khi có tín hiệu thay đổi dữ liệu thật (từ thao tác user khác)
  const triggerRefresh = useCallback(() => {
    if (document.hidden || isIdleRef.current) {
      pendingRefreshRef.current = true;
      return;
    }

    const now = Date.now();
    if (now - lastRefreshRef.current > MIN_REFRESH_INTERVAL_MS) {
      lastRefreshRef.current = now;
      pendingRefreshRef.current = false;
      router.refresh();
    }
  }, [router]);

  // Đặt lại đồng hồ đếm ngược khi có tương tác thật của user
  const resetIdleTimer = useCallback(() => {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!isIdleRef.current) {
      idleTimerRef.current = setTimeout(() => {
        setIsIdle(true);
        isIdleRef.current = true;
      }, IDLE_TIMEOUT_MS);
    }
  }, []);

  // Đánh thức ứng dụng khi user bấm tiếp tục
  const wakeUp = useCallback(() => {
    setIsIdle(false);
    isIdleRef.current = false;
    if (pendingRefreshRef.current) {
      lastRefreshRef.current = Date.now();
      pendingRefreshRef.current = false;
      router.refresh();
    }
    resetIdleTimer();
  }, [router, resetIdleTimer]);

  useEffect(() => {
    const activityEvents = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click'];
    const handleActivity = () => {
      if (!isIdleRef.current) {
        resetIdleTimer();
      }
    };

    activityEvents.forEach((ev) => window.addEventListener(ev, handleActivity, { passive: true }));
    resetIdleTimer();

    // Chỉ refresh khi quay lại tab NẾU có thay đổi thật xảy ra lúc tab đang ẩn
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        resetIdleTimer();
        if (pendingRefreshRef.current) {
          lastRefreshRef.current = Date.now();
          pendingRefreshRef.current = false;
          router.refresh();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Kênh Broadcast siêu nhẹ (~50 bytes): Không nhận nguyên cục JSON 200KB qua postgres_changes
    const syncChannel = supabase
      .channel('app-sync-broadcast')
      .on('broadcast', { event: 'sync' }, ({ payload }) => {
        if (isIdleRef.current) {
          pendingRefreshRef.current = true;
          return;
        }
        const scope = payload?.scope as string;
        const currentPath = pathnameRef.current || '/';

        if (scope === 'reception') {
          if (currentPath === '/' || currentPath === '/floor-plan' || currentPath === '/dashboard') {
            triggerRefresh();
          }
          return;
        }
        if (scope === 'cms') {
          if (currentPath.startsWith('/cms') || currentPath.startsWith('/nv')) {
            triggerRefresh();
          }
          return;
        }
        if (scope === 'seafood') {
          if (currentPath === '/seafood') triggerRefresh();
          return;
        }
        if (scope === 'party_menus') {
          if (currentPath === '/party-menu') triggerRefresh();
          return;
        }
        if (scope === 'cskh') {
          if (currentPath.startsWith('/cskh')) triggerRefresh();
          return;
        }
        if (scope === 'bookings') {
          const isBookingPage =
            currentPath === '/' ||
            currentPath === '/bookings' ||
            currentPath === '/floor' ||
            currentPath === '/kitchen' ||
            currentPath === '/floor-plan' ||
            currentPath === '/archive' ||
            currentPath === '/dashboard' ||
            currentPath.startsWith('/cskh');
          if (isBookingPage) {
            triggerRefresh();
          }
        }
      })
      .subscribe();

    // Kênh Broadcast cứu hộ: Admin ra lệnh tải lại trang
    const controlChannel = supabase
      .channel('system-control')
      .on('broadcast', { event: 'force-reload' }, () => {
        window.location.reload();
      })
      .subscribe();

    return () => {
      activityEvents.forEach((ev) => window.removeEventListener(ev, handleActivity));
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      supabase.removeChannel(syncChannel);
      supabase.removeChannel(controlChannel);
    };
  }, [router, resetIdleTimer, triggerRefresh]);

  if (!isIdle) return null;

  return (
    <div
      onClick={wakeUp}
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 animate-in fade-in duration-300 select-none cursor-pointer"
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          wakeUp();
        }}
        className="max-w-md w-full bg-slate-900 border border-amber-500/30 rounded-2xl p-6 sm:p-8 text-center shadow-2xl space-y-4"
      >
        <div className="w-16 h-16 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
          <Moon className="w-8 h-8 animate-pulse" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Hệ Thống Đang Tạm Nghỉ
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Ứng dụng đã tạm ngắt đồng bộ sau 10 phút không có thao tác để tiết kiệm băng thông và pin thiết bị.
          </p>
        </div>

        <div className="pt-2">
          <button
            onClick={wakeUp}
            className="w-full py-3.5 px-6 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold text-sm sm:text-base shadow-lg shadow-orange-500/20 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Zap className="w-4 h-4 fill-white" />
            <span>Chạm để tiếp tục làm việc</span>
          </button>
        </div>
      </div>
    </div>
  );
}
