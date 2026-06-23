import React, { useEffect, useMemo, useState } from 'react';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/firebase';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';

import { useAuth } from '@/hooks/useAuth';
import {
  useAttendance,
  useWithdrawals,
  useNotifications,
  useLeaveRequests,
  checkIn,
  checkOut,
  submitLeaveRequest,
  getTodayAttendance,
  getMonthlyAttendance,
  getAllAttendanceForEmployee,
} from '@/hooks/useAttendance';

import {
  LogOut,
  Clock,
  Calendar,
  User,
  DollarSign,
  LogIn,
  LogOut as LogOutIcon,
  CheckCircle,
  AlertCircle,
  XCircle,
  RefreshCw,
  Moon,
  BarChart3,
  Bell,
  FileText,
  Plus,
  TrendingUp,
  MapPin,
  Briefcase
} from 'lucide-react';

import type { Attendance, CalendarDay, MonthData } from '@/types';

const DEFAULT_ANNUAL_LEAVE_DAYS = 0;
const COMPANY_LOCATIONS = [
  { name: "المقر الرئيسي", lat: 31.5413116, lng: 35.0981601 },
  { name: "الفرع الأول", lat: 31.530836, lng: 35.094651 },
  { name: "الفرع الثاني", lat: 31.556730, lng: 35.101232 }
];
const ALLOWED_RADIUS_METERS = 150;

const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAY_NAMES_SHORT = ["أحد","اثن","ثلا","أرب","خمي","جمع","سبت"];

const toDateSafe = (value: any): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
};

const isYmd = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

const parseYmdToUTCDate = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map((x) => Number(x));
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
};

const diffDaysInclusiveUTC = (fromYmd: string, toYmd: string): number => {
  const a = parseYmdToUTCDate(fromYmd);
  const b = parseYmdToUTCDate(toYmd);
  const ms = b.getTime() - a.getTime();
  return Math.floor(ms / (1000 * 60 * 60 * 24)) + 1;
};

const clampRange = (fromYmd: string, toYmd: string): { from: string; to: string } => {
  if (!isYmd(fromYmd) || !isYmd(toYmd)) return { from: fromYmd, to: toYmd };
  const a = parseYmdToUTCDate(fromYmd);
  const b = parseYmdToUTCDate(toYmd);
  if (b.getTime() < a.getTime()) return { from: toYmd, to: fromYmd };
  return { from: fromYmd, to: toYmd };
};

// دالة جديدة لتحويل الرقم العشري إلى ساعات ودقائق مقروءة
const formatHoursMinutes = (decimalHours: number) => {
  if (!decimalHours || decimalHours <= 0) return "";
  const h = Math.floor(decimalHours);
  const m = Math.round((decimalHours - h) * 60);
  if (h > 0 && m > 0) return `(${h} س و ${m} د)`;
  if (h > 0) return ``;
  return `(${m} دقيقة)`;
};

const calcOvertimeHours = (checkInD: Date | null, checkOutD: Date | null) => {
  if (!checkInD || !checkOutD) return 0;
  
  const startMs = checkInD.getTime();
  const endMs = checkOutD.getTime();
  if (endMs <= startMs) return 0;

  let totalOtMs = 0;

  const getDayOverlap = (dateObj: Date) => {
    let ms = 0;
    let day10AM = new Date(dateObj); 
    day10AM.setHours(10, 0, 0, 0);

    let pre10Start = Math.max(startMs, dateObj.getTime());
    let pre10End = Math.min(endMs, day10AM.getTime());
    if (pre10End > pre10Start) {
      ms += (pre10End - pre10Start);
    }

    let post10Start = Math.max(startMs, day10AM.getTime());
    let post10End = Math.min(endMs, dateObj.getTime() + 24 * 60 * 60 * 1000);
    
    if (post10End > post10Start) {
      let post10Duration = post10End - post10Start;
      let eightHoursMs = 8 * 60 * 60 * 1000; 
      if (post10Duration > eightHoursMs) {
        ms += (post10Duration - eightHoursMs);
      }
    }

    return ms;
  };

  let startDay = new Date(checkInD); startDay.setHours(0,0,0,0);
  let endDay = new Date(checkOutD); endDay.setHours(0,0,0,0);

  let iterDay = new Date(startDay);
  while(iterDay <= endDay) {
    totalOtMs += getDayOverlap(iterDay);
    iterDay.setDate(iterDay.getDate() + 1);
  }

  return Math.max(0, totalOtMs / (1000 * 60 * 60));
};

const normalizeAttendance = (r: Attendance) => {
  const ci = toDateSafe((r as any).checkIn);
  const co = toDateSafe((r as any).checkOut);
  if ((r.status === 'present' || (r.status as string) === 'pending_off_site') && ci && co) {
    const ot = calcOvertimeHours(ci, co);
    return { ...r, checkIn: ci, checkOut: co, overtimeHours: ot, regularHours: 0, weightedHours: 0, totalHours: ot } as Attendance;
  }
  return { ...r, checkIn: ci, checkOut: co, overtimeHours: Number(r.overtimeHours || (r as any).totalHours || 0), regularHours: 0, weightedHours: 0, totalHours: Number(r.overtimeHours || (r as any).totalHours || 0) } as Attendance;
};

const deg2rad = (deg: number) => (deg * Math.PI) / 180;
const distanceMeters = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000;
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const LeaveRing = ({ value, max }: { value: number; max: number }): React.ReactElement => {
  const safeMaxForRing = Math.max(1, max);
  const v = Math.min(Math.max(value, 0), safeMaxForRing);
  const pct = max > 0 ? Math.round((v / safeMaxForRing) * 100) : 0;
  const bg = `conic-gradient(#D4AF37 ${pct}%, #f1f5f9 ${pct}% 100%)`;
  return (
    <div className="flex flex-col items-center justify-center">
      <div className="text-2xl font-bold mb-3 text-slate-800">رصيد الإجازات</div>
      <div className="w-36 h-36 rounded-full flex items-center justify-center shadow-inner" style={{ background: bg }}>
        <div className="w-24 h-24 bg-white rounded-full flex items-center justify-center shadow-sm">
          <span className="text-3xl font-black text-slate-900">{Math.max(0, value)}</span>
        </div>
      </div>
      <div className="text-sm text-slate-500 mt-3 font-medium">المتبقي من {Math.max(0, max)} يوم</div>
    </div>
  );
};

const getShiftDateStr = (date = new Date()) => {
  const d = new Date(date);
  if (d.getHours() < 4) d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export default function EmployeeDashboard(): React.ReactElement {
  const { userData, logout } = useAuth();
  const [todayStatus, setTodayStatus] = useState<Attendance | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const [currentShiftStr, setCurrentShiftStr] = useState(getShiftDateStr());
  const [liveOt, setLiveOt] = useState(0);

  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [monthlyRecords, setMonthlyRecords] = useState<Attendance[]>([]);
  const [allRecords, setAllRecords] = useState<Attendance[]>([]);
  const [calendarDays, setCalendarDays] = useState<CalendarDay[]>([]);
  const [loadingCalendar, setLoadingCalendar] = useState(false);

  const { attendance, loading: attendanceLoading, refresh: refreshAttendance } = useAttendance(userData?.employeeId);
  const { withdrawals, loading: withdrawalsLoading, refresh: refreshWithdrawals } = useWithdrawals(userData?.employeeId);
  const { notifications, unreadCount, markAsRead } = useNotifications(userData?.employeeId);
  const [showNotifications, setShowNotifications] = useState(false);
  const { requests: leaveRequests, refresh: refreshLeaveRequests } = useLeaveRequests(userData?.employeeId);
  
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ dateFrom: '', dateTo: '', reason: '' });
  const [submittingLeave, setSubmittingLeave] = useState(false);
  
  const [showCheckInConfirm, setShowCheckInConfirm] = useState(false);
  const [checkInTimeText, setCheckInTimeText] = useState<string>('');
  const [locationChecking, setLocationChecking] = useState(false);
  const [showLocationFail, setShowLocationFail] = useState(false);

  const [showOffSiteDialog, setShowOffSiteDialog] = useState(false);
  const [offSiteLocation, setOffSiteLocation] = useState('');

  const pastAndPresentAttendance = useMemo(() => {
    return attendance.filter((r: any) => String(r.date) <= currentShiftStr);
  }, [attendance, currentShiftStr]);

  useEffect(() => {
    if (!userData?.employeeId) return;
    fetchTodayStatus();
    fetchAllRecords();
  }, [userData?.employeeId, currentShiftStr]);

  useEffect(() => {
    if (!userData?.employeeId || showAllMonths) return;
    fetchMonthlyData();
  }, [userData?.employeeId, selectedYear, selectedMonth, showAllMonths, currentShiftStr]);

  useEffect(() => {
    const interval = setInterval(() => {
      const newShiftStr = getShiftDateStr();
      if (newShiftStr !== currentShiftStr) {
        setCurrentShiftStr(newShiftStr);
        fetchTodayStatus();
      }
      if (todayStatus?.checkIn && !todayStatus?.checkOut) {
        setLiveOt(calcOvertimeHours(todayStatus.checkIn, new Date()));
      }
    }, 60000); 
    return () => clearInterval(interval);
  }, [currentShiftStr, todayStatus]);

  const fetchTodayStatus = async (): Promise<void> => {
    if (!userData?.employeeId) return;
    try {
      const status = await getTodayAttendance(userData.employeeId);
      setTodayStatus(status ? normalizeAttendance(status) : null);
      if (status && status.checkIn && !status.checkOut) {
         setLiveOt(calcOvertimeHours(toDateSafe(status.checkIn), new Date()));
      }
    } catch (err) { console.error(err); }
  };

  const fetchAllRecords = async (): Promise<void> => {
    if (!userData?.employeeId) return;
    try {
      const records = await getAllAttendanceForEmployee(userData.employeeId);
      const normalized = (records || []).map(normalizeAttendance);
      const pastAndPresent = normalized.filter(r => String(r.date) <= currentShiftStr);
      setAllRecords(pastAndPresent);
    } catch (err) { console.error(err); }
  };

  const fetchMonthlyData = async (): Promise<void> => {
    if (!userData?.employeeId) return;
    setLoadingCalendar(true);
    try {
      const records = await getMonthlyAttendance(userData.employeeId, selectedYear, selectedMonth);
      const normalized = (records || []).map(normalizeAttendance);
      const pastAndPresentRecords = normalized.filter(r => String(r.date) <= currentShiftStr);
      setMonthlyRecords(pastAndPresentRecords);
      generateCalendarDays(normalized);
    } catch (err) { console.error(err); } 
    finally { setLoadingCalendar(false); }
  };

  const generateCalendarDays = (records: Attendance[]): void => {
    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const firstDow = new Date(selectedYear, selectedMonth, 1).getDay();
    const days: CalendarDay[] = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isFuture = dateStr > currentShiftStr;
      const record = isFuture ? undefined : records.find((r) => r.date === dateStr);
      const isTodayShift = dateStr === currentShiftStr;

      days.push({
        date: dateStr,
        day,
        status: record?.status || null,
        checkIn: record?.checkIn || null,
        checkOut: record?.checkOut || null,
        regularHours: 0,
        overtimeHours: Number(record?.overtimeHours || 0),
        weightedHours: 0,
        isToday: isTodayShift,
        isWeekend: new Date(selectedYear, selectedMonth, day).getDay() === 5 || new Date(selectedYear, selectedMonth, day).getDay() === 6,
      } as any);
    }
    (days as any)._firstDow = firstDow;
    setCalendarDays(days);
  };

  const handleLogout = async (): Promise<void> => { await logout(); };

  const sendAdminNotification = async (title: string, message: string, type: string) => {
    try {
      await addDoc(collection(db, 'notifications'), {
        targetRole: 'admin',
        title,
        message,
        type,
        employeeId: userData?.employeeId,
        createdAt: serverTimestamp(),
        read: false
      });
    } catch (e) { console.error(e); }
  };

  const requestAndValidateLocation = async (): Promise<boolean> => {
    if (!navigator.geolocation) { setError('ميزة الموقع غير مدعومة في جهازك.'); return false; }
    setLocationChecking(true); setError(null);
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    }).catch(() => null);
    setLocationChecking(false);
    
    if (!pos) { 
      setError('لم يتم الحصول على موقعك. تأكد من تفعيل خدمة الـ GPS في جهازك.'); 
      return false; 
    }

    const userLat = pos.coords.latitude;
    const userLng = pos.coords.longitude;
    
    const isWithinAnyBranch = COMPANY_LOCATIONS.some(branch => {
      const dist = distanceMeters(userLat, userLng, branch.lat, branch.lng);
      return dist <= ALLOWED_RADIUS_METERS;
    });

    if (!isWithinAnyBranch) { 
      setShowLocationFail(true); 
      await sendAdminNotification(
        'محاولة تسجيل دخول مرفوضة ❌',
        `حاول الموظف ${userData?.name} تسجيل الدخول وهو خارج حدود كافة فروع الشركة عند الساعة ${new Date().toLocaleTimeString('ar-PS')}`,
        'gps_reject'
      );
      return false; 
    }
    return true;
  };

  const beginCheckInFlow = (): void => {
    if (todayStatus) { setError('يوجد سجل لليوم بالفعل.'); return; }
    setCheckInTimeText(new Date().toLocaleTimeString('ar-PS', { hour: '2-digit', minute: '2-digit' }));
    setShowCheckInConfirm(true);
  };

  const confirmCheckInFlow = async (): Promise<void> => {
    setShowCheckInConfirm(false);
    const ok = await requestAndValidateLocation();
    if (!ok || !userData?.employeeId) return;
    setIsLoading(true); setError(null); setSuccess(null);
    try {
      await checkIn(userData.employeeId);
      await sendAdminNotification(
        'تسجيل دخول ✅',
        `قام الموظف ${userData?.name} بتسجيل الدخول في الشركة عند الساعة ${new Date().toLocaleTimeString('ar-PS')}`,
        'check_in'
      );
      setSuccess('تم تسجيل الدخول بنجاح');
      await fetchTodayStatus(); await refreshAttendance(); await fetchMonthlyData();
    } catch (err: any) { setError(err.message); } 
    finally { setIsLoading(false); }
  };

  const confirmOffSiteFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offSiteLocation.trim()) { setError('يرجى تحديد مكان العمل'); return; }
    setIsLoading(true); setError(null);
    try {
      const attendanceRef = collection(db, 'attendance');
      await addDoc(attendanceRef, {
        employeeId: userData?.employeeId,
        date: currentShiftStr,
        checkIn: serverTimestamp(),
        status: 'pending_off_site',
        offSiteLocation: offSiteLocation.trim(),
        createdAt: serverTimestamp()
      });

      await sendAdminNotification(
        'طلب دوام خارج الشركة 📍',
        `بدأ الموظف ${userData?.name} دواماً خارج الشركة في: ${offSiteLocation.trim()}`,
        'off_site_request'
      );

      setSuccess('تم بدء الدوام الخارجي وإرسال الطلب للإدارة');
      setShowOffSiteDialog(false);
      setOffSiteLocation('');
      await fetchTodayStatus();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCheckOut = async (): Promise<void> => {
    if (!userData?.employeeId) return;
    if (!(todayStatus?.status === 'present' || (todayStatus?.status as string) === 'pending_off_site') || !todayStatus?.checkIn || todayStatus?.checkOut) {
      setError('لا يمكنك تسجيل الخروج الآن.'); return;
    }
    
    setIsLoading(true); setError(null); setSuccess(null);
    try {
      await checkOut(userData.employeeId);
      await sendAdminNotification(
        'تسجيل خروج 🚪',
        `قام الموظف ${userData?.name} بتسجيل الخروج عند الساعة ${new Date().toLocaleTimeString('ar-PS')}`,
        'check_out'
      );
      setSuccess('تم تسجيل الخروج بنجاح');
      await fetchTodayStatus(); await refreshAttendance(); await fetchMonthlyData();
    } catch (err: any) { setError(err.message); } 
    finally { setIsLoading(false); }
  };

  const annualLeaveTotal = useMemo(() => {
    const raw = (userData as any)?.annualLeaveDays;
    if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
    if (typeof raw === 'string') { const n = Number(raw); if (Number.isFinite(n) && n >= 0) return n; }
    return DEFAULT_ANNUAL_LEAVE_DAYS;
  }, [userData]);

  const usedLeavesThisYear = useMemo(() => {
    const y = new Date().getFullYear();
    return (allRecords || []).filter(r => r.status === 'absent' && String(r.date).startsWith(String(y))).length;
  }, [allRecords]);

  const remainingAnnualLeaves = Math.max(0, annualLeaveTotal - usedLeavesThisYear);

  const handleSubmitLeave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!userData?.employeeId) return;
    const reasonText = String(leaveForm.reason || '').trim();
    if (!reasonText) { setError('يرجى كتابة السبب'); return; }

    let dateFrom = leaveForm.dateFrom;
    let dateTo = leaveForm.dateTo || leaveForm.dateFrom;

    if (!dateFrom) { setError('يرجى اختيار تاريخ البداية'); return; }
    if (!isYmd(dateFrom) || !isYmd(dateTo)) { setError('صيغة التاريخ يجب أن تكون YYYY-MM-DD'); return; }

    const range = clampRange(dateFrom, dateTo);
    dateFrom = range.from; dateTo = range.to;

    const requestedDays = Math.max(1, diffDaysInclusiveUTC(dateFrom, dateTo));
    
    if (remainingAnnualLeaves <= 0) { setError('لا يمكنك تقديم طلب إجازة لأن رصيد الإجازات المتبقي = 0.'); return; }
    if (requestedDays > remainingAnnualLeaves) { setError(`رصيدك لا يكفي. المطلوب ${requestedDays} يوم والمتبقي ${remainingAnnualLeaves} يوم.`); return; }

    setSubmittingLeave(true); setError(null); setSuccess(null);
    try {
      await submitLeaveRequest(
        userData.employeeId, 
        userData.name || 'بدون اسم', 
        userData.email || 'no-email@company.com', 
        dateFrom, 
        reasonText, 
        { dateFrom: dateFrom, dateTo: dateTo, type: 'leave', daysCount: requestedDays }
      );
      
      await sendAdminNotification(
        'طلب إجازة 📝',
        `قدم الموظف ${userData?.name} طلب إجازة.`,
        'leave_request'
      );

      setSuccess('تم تقديم طلب الإجازة بنجاح');
      setLeaveForm({ dateFrom: '', dateTo: '', reason: '' }); setShowLeaveDialog(false); refreshLeaveRequests();
    } catch (err: any) { setError(err.message); } 
    finally { setSubmittingLeave(false); }
  };

  const getLeaveStatusBadge = (status: string) => {
    switch (status) {
      case 'approved': return <Badge className="bg-emerald-500">تمت الموافقة</Badge>;
      case 'rejected': return <Badge variant="destructive">مرفوض</Badge>;
      default: return <Badge variant="outline" className="border-[#D4AF37] text-[#B8860B]">قيد الانتظار</Badge>;
    }
  };

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case 'present': return <Badge className="bg-emerald-500">حاضر</Badge>;
      case 'pending_off_site': return <Badge className="bg-[#D4AF37]">خارجي (معلق)</Badge>;
      case 'absent': return <Badge variant="destructive">غائب</Badge>;
      default: return <Badge variant="outline" className="border-slate-300">-</Badge>;
    }
  };

  const formatTime = (value: any): string => {
    const d = toDateSafe(value);
    if (!d) return '--:--';
    return d.toLocaleTimeString('ar-PS', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDate = (dateString: string): string => {
    const d = toDateSafe(dateString);
    if (!d) return dateString;
    return d.toLocaleDateString('ar-PS', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const calculateMonthlyStats = (records: Attendance[]) => {
    const presentRecords = (records || []).filter((r) => r.status === 'present' || (r.status as string) === 'pending_off_site');
    return {
      totalOvertimeHours: presentRecords.reduce((sum, r) => sum + (r.overtimeHours || 0), 0),
      presentDays: presentRecords.length,
      absentDays: (records || []).filter((r) => r.status === 'absent').length,
    };
  };

  const calculateAllMonthsStats = (): MonthData[] => {
    const monthMap = new Map<string, MonthData>();
    (allRecords || []).forEach((record) => {
      const d = toDateSafe(record.date) || new Date(record.date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!monthMap.has(key)) monthMap.set(key, { month: d.getMonth(), year: d.getFullYear(), monthName: MONTH_NAMES[d.getMonth()], weightedHours: 0, regularHours: 0, overtimeHours: 0, salary: 0, withdrawals: 0, net: 0 });
      const monthData = monthMap.get(key)!;
      if (record.status === 'present' || (record.status as string) === 'pending_off_site') { monthData.overtimeHours += record.overtimeHours || 0; }
    });
    (withdrawals || []).forEach((w) => {
      const d = toDateSafe(w.date) || new Date(w.date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (monthMap.has(key)) monthMap.get(key)!.withdrawals += w.amount;
    });
    
    const baseSalary = (userData as any)?.monthlySalary || 0;
    const otRate = (userData as any)?.overtimeRate || (userData as any)?.hourlyRate || 0;

    monthMap.forEach((data) => { 
      data.salary = baseSalary + (data.overtimeHours * otRate * 1.5); 
      data.net = data.salary - data.withdrawals; 
    });
    return Array.from(monthMap.values()).sort((a, b) => { if (a.year !== b.year) return b.year - a.year; return b.month - a.month; });
  };

  const getMonthlyWithdrawals = () => {
    return (withdrawals || []).filter((w) => {
      const d = toDateSafe(w.date) || new Date(w.date);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    }).reduce((sum, w) => sum + w.amount, 0);
  };

  const monthlyStats = calculateMonthlyStats(showAllMonths ? allRecords : monthlyRecords);
  const baseSalary = (userData as any)?.monthlySalary || 0;
  const otRate = (userData as any)?.overtimeRate || (userData as any)?.hourlyRate || 0;
  const monthlySalary = baseSalary + (monthlyStats.totalOvertimeHours * otRate * 1.5);
  
  const monthlyWithdrawals = getMonthlyWithdrawals();
  const monthlyNet = monthlySalary - monthlyWithdrawals;

  const allMonthsData = calculateAllMonthsStats();
  const totalAllTime = allMonthsData.reduce((sum, m) => sum + m.overtimeHours, 0);
  const totalAllSalary = allMonthsData.reduce((sum, m) => sum + m.salary, 0);
  const totalAllWithdrawals = allMonthsData.reduce((sum, m) => sum + m.withdrawals, 0);

  const canCheckIn = !todayStatus;
  const canCheckOut = (todayStatus?.status === 'present' || (todayStatus?.status as string) === 'pending_off_site') && todayStatus?.checkIn && !todayStatus?.checkOut;

  return (
    <div className="min-h-screen bg-slate-50" dir="rtl">
      <header className="bg-white shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07),0_10px_20px_-2px_rgba(0,0,0,0.04)] border-b border-slate-100 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-[#D4AF37]/20 to-[#B8860B]/10 border border-[#D4AF37]/30 rounded-xl flex items-center justify-center shadow-sm">
                <User className="w-6 h-6 text-[#B8860B]" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-800">{userData?.name}</h1>
                <p className="text-sm text-slate-500 font-medium">الأجر بالساعة: <b className="text-[#D4AF37]">{otRate} ₪</b></p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Popover open={showNotifications} onOpenChange={setShowNotifications}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="icon" className="relative border-slate-200 hover:bg-slate-50 hover:text-[#D4AF37] transition-colors rounded-full h-10 w-10">
                    <Bell className="w-5 h-5" />
                    {unreadCount > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 bg-[#D4AF37] text-white text-xs font-bold rounded-full flex items-center justify-center shadow-md">{unreadCount}</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80 p-0 rounded-xl shadow-xl border-slate-100 overflow-hidden" align="end">
                  <div className="p-3 bg-slate-50 border-b flex justify-between items-center">
                    <span className="font-bold text-slate-800">الإشعارات</span>
                  </div>
                  <ScrollArea className="h-72">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 text-sm">لا توجد إشعارات</div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {notifications.map((notification) => {
                          const createdAt = toDateSafe(notification.createdAt);
                          const isUnread = !notification.read;
                          return (
                            <div key={notification.id} className={`p-4 cursor-pointer transition-colors hover:bg-slate-50 ${isUnread ? 'bg-[#D4AF37]/5' : 'bg-white'}`} onClick={() => markAsRead(notification.id!)}>
                              <div className="flex items-start gap-3">
                                <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${isUnread ? 'bg-[#D4AF37]' : 'bg-transparent'}`} />
                                <div className="flex-1">
                                  <p className={`text-sm ${notification.title.includes('رفض') ? 'text-red-600 font-bold' : notification.title.includes('موافق') ? 'text-emerald-600 font-bold' : 'font-semibold text-slate-800'}`}>
                                    {notification.title}
                                  </p>
                                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{notification.message}</p>
                                  <p className="text-[10px] text-slate-400 mt-2">{createdAt ? createdAt.toLocaleTimeString('ar-PS', { hour: '2-digit', minute: '2-digit' }) : ''} - {createdAt ? createdAt.toLocaleDateString('ar-PS') : ''}</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </ScrollArea>
                </PopoverContent>
              </Popover>
              <Button variant="ghost" size="icon" onClick={handleLogout} className="text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full h-10 w-10">
                <LogOut className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {error && <Alert variant="destructive" className="mb-6 rounded-xl border-red-200"><AlertCircle className="h-5 w-5" /><AlertDescription className="font-medium text-sm">{error}</AlertDescription></Alert>}
        {success && <Alert className="mb-6 bg-emerald-50 border-emerald-200 rounded-xl"><CheckCircle className="h-5 w-5 text-emerald-600" /><AlertDescription className="text-emerald-700 font-medium text-sm">{success}</AlertDescription></Alert>}

        <Tabs defaultValue="attendance" className="space-y-6">
          <TabsList className="grid w-full grid-cols-4 bg-slate-200/50 p-1 rounded-xl">
            <TabsTrigger value="attendance" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الحضور</TabsTrigger>
            <TabsTrigger value="calendar" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">التقارير</TabsTrigger>
            <TabsTrigger value="leaves" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الإجازات</TabsTrigger>
            <TabsTrigger value="records" className="rounded-lg data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">السجل</TabsTrigger>
          </TabsList>

          <TabsContent value="attendance" className="space-y-6 focus:outline-none">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="lg:col-span-1 rounded-2xl border-slate-100 shadow-sm overflow-hidden">
                <div className="h-1 bg-gradient-to-r from-[#C5A059] to-[#D4AF37]"></div>
                <CardContent className="pt-8 pb-6 flex flex-col items-center gap-6">
                  <LeaveRing value={remainingAnnualLeaves} max={annualLeaveTotal} />
                  <Button className="w-full h-12 rounded-xl text-md font-bold bg-slate-900 hover:bg-slate-800 text-[#D4AF37] transition-all" onClick={() => { if (remainingAnnualLeaves <= 0) { setError('رصيد الإجازات المتبقي = 0. لا يمكنك تقديم إجازة قبل أن تحدد الإدارة رصيدك السنوي.'); return; } setLeaveForm({ dateFrom: '', dateTo: '', reason: '' }); setShowLeaveDialog(true); }}>
                    <Plus className="w-5 h-5 ml-2" /> تقديم إجازة
                  </Button>
                </CardContent>
              </Card>

              <Card className="lg:col-span-2 rounded-2xl border-slate-100 shadow-sm">
                <CardHeader className="border-b border-slate-50 pb-4">
                  <CardTitle className="flex items-center gap-2 text-slate-800"><Clock className="w-5 h-5 text-[#D4AF37]" /> تسجيل الحضور</CardTitle>
                  <CardDescription className="font-medium text-slate-500 mt-1">
                    وردية تاريخ: {formatDate(currentShiftStr)}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-6">
                  
                  {todayStatus?.status === ('pending_off_site' as any) ? (
                    <div className="p-5 bg-amber-50 text-amber-800 rounded-xl border border-amber-200 text-center space-y-3 shadow-inner">
                      <div className="flex items-center justify-center gap-2 font-bold text-lg">
                        <Briefcase className="w-6 h-6" /> دوام خارج الشركة
                      </div>
                      <p className="text-sm">بانتظار موافقة الإدارة على طلب الدوام الخارجي. يتم احتساب الوقت حالياً...</p>
                      <Button onClick={handleCheckOut} disabled={isLoading} className="mt-2 h-12 px-8 rounded-xl bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white font-bold shadow-md w-full sm:w-auto"><LogOutIcon className="w-5 h-5 ml-2" /> إنهاء الدوام الخارجي (تسجيل خروج)</Button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
                      {canCheckIn ? (
                        <>
                          <Button onClick={beginCheckInFlow} disabled={isLoading || locationChecking} className="h-14 rounded-xl text-lg font-bold bg-gradient-to-r from-[#C5A059] to-[#D4AF37] hover:from-[#B8860B] hover:to-[#C5A059] text-white shadow-md shadow-[#D4AF37]/20 transition-all active:scale-[0.98]">
                            <LogIn className="w-5 h-5 ml-2" /> تسجيل الدخول (في المقر)
                          </Button>
                          <Button onClick={() => setShowOffSiteDialog(true)} disabled={isLoading || locationChecking} className="h-14 rounded-xl text-lg font-bold bg-slate-900 hover:bg-slate-800 text-[#D4AF37] shadow-md transition-all active:scale-[0.98]">
                            <MapPin className="w-5 h-5 ml-2" /> دوام خارج الشركة
                          </Button>
                        </>
                      ) : (
                        <Button onClick={handleCheckOut} disabled={!canCheckOut || isLoading} className="sm:col-span-2 h-14 rounded-xl text-lg font-bold bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white shadow-md shadow-red-500/20 transition-all active:scale-[0.98]">
                          <LogOutIcon className="w-5 h-5 ml-2" /> تسجيل الخروج
                        </Button>
                      )}
                    </div>
                  )}

                  {locationChecking && <div className="mt-4 p-3 bg-blue-50 text-blue-700 text-sm rounded-lg text-center font-medium animate-pulse">جاري التحقق من موقعك (GPS)...</div>}
                  
                  {todayStatus && (todayStatus.status as string) !== 'pending_off_site' && (
                    <div className="mt-6 p-5 bg-slate-50 border border-slate-100 rounded-xl shadow-inner">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-sm font-semibold text-slate-500">حالة الوردية:</span>
                        {getStatusBadge(todayStatus.status)}
                      </div>
                      {todayStatus.checkIn && (
                        <div className="flex items-center justify-between mb-2 pb-2 border-b border-slate-200/60">
                          <span className="text-sm font-semibold text-slate-500">وقت الدخول:</span>
                          <span className="font-bold text-slate-800 text-lg">{formatTime(todayStatus.checkIn)}</span>
                        </div>
                      )}
                      
                      {todayStatus.checkIn && !todayStatus.checkOut && liveOt > 0 && (
                        <div className="flex justify-between items-center bg-[#D4AF37]/10 p-3 rounded-lg border border-[#D4AF37]/30 mt-3">
                          <div className="text-sm font-bold text-[#B8860B]">ساعات الإضافي (مباشر):</div>
                          <div className="font-black text-[#B8860B] text-xl"><span dir="ltr">{liveOt.toFixed(2)}</span> س</div>
                        </div>
                      )}

                      {todayStatus.checkOut && (
                        <>
                          <div className="flex items-center justify-between mb-3 pt-1">
                            <span className="text-sm font-semibold text-slate-500">وقت الخروج:</span>
                            <span className="font-bold text-slate-800 text-lg">{formatTime(todayStatus.checkOut)}</span>
                          </div>
                          <div className="flex justify-between items-center bg-gradient-to-l from-slate-900 to-slate-800 p-4 rounded-xl shadow-md mt-4">
                            <div className="text-sm font-medium text-[#D4AF37]">مجموع الإضافي لليوم:</div>
                            <div className="font-black text-white text-2xl flex items-center gap-2"><span dir="ltr">{todayStatus.overtimeHours?.toFixed(2) || '0.00'}</span> <span className="text-sm text-slate-400 font-normal">ساعات {formatHoursMinutes(todayStatus.overtimeHours || 0)}</span></div>
                          </div>
                        </>
                      )}
                      <div className="text-[10px] text-slate-400 mt-4 text-center leading-relaxed max-w-sm mx-auto">
                        الدوام قبل الـ 10 صباحاً يُحسب إضافي. <br/> يُحسب الإضافي المسائي بعد استكمال 8 ساعات عمل أساسية.
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card className="rounded-xl border-slate-100 shadow-sm hover:shadow-md transition-shadow"><CardContent className="p-5 flex flex-col items-center text-center"><DollarSign className="w-6 h-6 text-slate-400 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">الراتب الأساسي</div><div className="text-xl font-bold text-slate-800">{baseSalary} ₪</div></CardContent></Card>
              <Card className="rounded-xl border-slate-100 shadow-sm hover:shadow-md transition-shadow"><CardContent className="p-5 flex flex-col items-center text-center"><Moon className="w-6 h-6 text-[#D4AF37] mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">الإضافي (الشهر)</div><div className="text-xl font-bold text-[#D4AF37]">{(monthlyStats.totalOvertimeHours * otRate * 1.5).toFixed(2)} ₪</div></CardContent></Card>
              <Card className="rounded-xl border-slate-100 shadow-sm hover:shadow-md transition-shadow"><CardContent className="p-5 flex flex-col items-center text-center"><TrendingUp className="w-6 h-6 text-red-400 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">سحوبات (الشهر)</div><div className="text-xl font-bold text-red-500">{monthlyWithdrawals.toFixed(2)} ₪</div></CardContent></Card>
              <Card className="rounded-xl border-[#D4AF37]/30 shadow-sm hover:shadow-md transition-shadow bg-gradient-to-b from-white to-[#D4AF37]/5"><CardContent className="p-5 flex flex-col items-center text-center"><DollarSign className="w-6 h-6 text-[#B8860B] mb-2" /><div className="text-xs text-[#B8860B] font-bold mb-1">الصافي المتوقع</div><div className="text-2xl font-black text-slate-900">{monthlyNet.toFixed(2)} ₪</div></CardContent></Card>
            </div>
          </TabsContent>

          <TabsContent value="calendar" className="focus:outline-none">
            <Card className="rounded-2xl border-slate-100 shadow-sm">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-50 pb-4 gap-4">
                <div>
                  <CardTitle className="flex items-center gap-2 text-slate-800"><Calendar className="w-5 h-5 text-[#D4AF37]" /> التقويم والتقارير الشهرية</CardTitle>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-2 bg-slate-50 p-1 rounded-lg border border-slate-200">
                    <Select value={selectedYear.toString()} onValueChange={(v) => setSelectedYear(parseInt(v))} disabled={showAllMonths}>
                      <SelectTrigger className="w-24 h-9 border-none bg-transparent shadow-none focus:ring-0 font-medium"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-xl">{Array.from({ length: new Date().getFullYear() - 2019 + 2 }, (_, i) => 2020 + i).map((y) => (<SelectItem key={y} value={y.toString()}>{y}</SelectItem>))}</SelectContent>
                    </Select>
                    <div className="w-px h-5 bg-slate-300"></div>
                    <Select value={selectedMonth.toString()} onValueChange={(v) => setSelectedMonth(parseInt(v))} disabled={showAllMonths}>
                      <SelectTrigger className="w-32 h-9 border-none bg-transparent shadow-none focus:ring-0 font-medium"><SelectValue /></SelectTrigger>
                      <SelectContent className="rounded-xl">{MONTH_NAMES.map((m, i) => (<SelectItem key={i} value={i.toString()}>{m}</SelectItem>))}</SelectContent>
                    </Select>
                  </div>
                  <Button variant={showAllMonths ? 'default' : 'outline'} onClick={() => setShowAllMonths(!showAllMonths)} className={`h-11 rounded-lg font-bold ${showAllMonths ? 'bg-slate-900 text-[#D4AF37] hover:bg-slate-800' : 'text-slate-600'}`}><BarChart3 className="w-4 h-4 ml-2" /> إظهار الكل</Button>
                </div>
              </CardHeader>
              <CardContent className="pt-6">
                {showAllMonths ? (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <div className="p-5 bg-slate-50 rounded-xl border border-slate-100 text-center"><div className="text-xs font-semibold text-slate-500 mb-1">إجمالي الإضافي</div><div className="text-2xl font-black text-[#D4AF37]">{(totalAllTime * otRate * 1.5).toFixed(2)} ₪</div></div>
                      <div className="p-5 bg-slate-50 rounded-xl border border-slate-100 text-center"><div className="text-xs font-semibold text-slate-500 mb-1">إجمالي الرواتب</div><div className="text-2xl font-black text-slate-800">{totalAllSalary.toFixed(2)} ₪</div></div>
                      <div className="p-5 bg-slate-50 rounded-xl border border-slate-100 text-center"><div className="text-xs font-semibold text-slate-500 mb-1">إجمالي السحوبات</div><div className="text-2xl font-black text-red-500">{totalAllWithdrawals.toFixed(2)} ₪</div></div>
                      <div className="p-5 bg-gradient-to-br from-[#D4AF37]/10 to-transparent border border-[#D4AF37]/20 rounded-xl text-center"><div className="text-xs font-bold text-[#B8860B] mb-1">الصافي الكلي</div><div className="text-2xl font-black text-slate-900">{(totalAllSalary - totalAllWithdrawals).toFixed(2)} ₪</div></div>
                    </div>
                    <div className="overflow-auto rounded-xl border border-slate-200">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-100/80 border-b border-slate-200">
                          <tr><th className="p-3 text-right font-bold text-slate-700">الشهر</th><th className="p-3 text-center font-bold text-slate-700">الإضافي</th><th className="p-3 text-center font-bold text-slate-700">الراتب المستحق</th><th className="p-3 text-center font-bold text-slate-700">السحوبات</th><th className="p-3 text-center font-bold text-slate-700">الصافي</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {allMonthsData.map((month, idx) => (
                            <tr key={idx} className="hover:bg-slate-50 transition-colors">
                              <td className="p-3 font-semibold text-slate-800">{month.monthName} {month.year}</td>
                              <td className="p-3 text-center text-[#B8860B] font-bold">{(month.overtimeHours * otRate * 1.5).toFixed(2)} ₪</td>
                              <td className="p-3 text-center text-slate-600 font-medium">{month.salary.toFixed(2)} ₪</td>
                              <td className="p-3 text-center text-red-500 font-medium">{month.withdrawals.toFixed(2)} ₪</td>
                              <td className="p-3 text-center font-black text-slate-900">{month.net.toFixed(2)} ₪</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                      <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100 text-center"><div className="text-xs font-semibold text-emerald-600 mb-1">أيام الحضور</div><div className="text-xl font-black text-emerald-700">{monthlyStats.presentDays}</div></div>
                      <div className="p-4 bg-red-50/50 rounded-xl border border-red-100 text-center"><div className="text-xs font-semibold text-red-600 mb-1">أيام الغياب</div><div className="text-xl font-black text-red-700">{monthlyStats.absentDays}</div></div>
                      <div className="p-4 bg-amber-50/50 rounded-xl border border-amber-100 text-center"><div className="text-xs font-semibold text-amber-700 mb-1">ساعات الإضافي</div><div className="text-xl font-black text-amber-600">{monthlyStats.totalOvertimeHours.toFixed(2)} س <span className="text-sm">{formatHoursMinutes(monthlyStats.totalOvertimeHours)}</span></div></div>
                      <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-center shadow-sm"><div className="text-xs font-bold text-slate-600 mb-1">الصافي المتوقع</div><div className="text-xl font-black text-slate-900">{monthlyNet.toFixed(2)} ₪</div></div>
                    </div>

                    <div className="border border-slate-200 rounded-xl p-5 mb-6 bg-white shadow-sm">
                      {loadingCalendar ? (<div className="text-center py-12 text-slate-400 font-medium animate-pulse">جاري بناء التقويم...</div>) : (
                        <>
                          <div className="grid grid-cols-7 gap-1 mb-2">
                            {DAY_NAMES_SHORT.map((d) => (<div key={d} className="text-center text-xs font-bold text-slate-400 py-1">{d}</div>))}
                          </div>
                          <div className="grid grid-cols-7 gap-1 sm:gap-2">
                            {Array.from({ length: (calendarDays as any)._firstDow || 0 }).map((_, i) => (<div key={`empty-${i}`} className="p-2 border border-transparent" />))}
                            {calendarDays.map((day) => {
                              const record = monthlyRecords.find((r) => r.date === day.date);
                              return (
                                <div key={day.date} className={`relative flex flex-col p-1.5 sm:p-2 min-h-[90px] sm:min-h-[100px] border rounded-xl text-sm transition-all duration-200 ${day.isToday ? "border-[#D4AF37] bg-[#D4AF37]/5 shadow-sm ring-1 ring-[#D4AF37]/20" : "border-slate-100"} ${day.isWeekend && !record ? "bg-slate-50" : "bg-white hover:border-slate-300"}`}>
                                  <div className="flex justify-between items-start mb-1">
                                    <span className={`font-bold text-xs sm:text-sm ${day.isToday ? "text-[#B8860B]" : "text-slate-600"}`}>{day.day}</span>
                                    {day.status === "present" && <CheckCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500" />}
                                    {day.status === "absent" && <XCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-red-400" />}
                                    {(day.status as string) === "pending_off_site" && <Briefcase className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500" />}
                                  </div>
                                  {record ? (
                                    <div className="mt-auto space-y-1 sm:space-y-1.5 text-[9px] sm:text-[11px] leading-tight">
                                      <div className="flex justify-between w-full text-slate-500 font-medium">
                                        {record.checkIn && <span>{formatTime(record.checkIn)}</span>}
                                        {record.checkOut && <span>{formatTime(record.checkOut)}</span>}
                                      </div>
                                      
                                      {day.overtimeHours > 0 && (
                                        <div className="flex justify-center font-bold text-slate-900 bg-[#D4AF37]/20 border border-[#D4AF37]/30 rounded-[4px] py-0.5 sm:py-1 px-1 flex-col items-center">
                                          <span dir="ltr">{day.overtimeHours.toFixed(2)} س</span>
                                          <span className="text-[8px] font-medium text-[#B8860B] mt-0.5">{formatHoursMinutes(day.overtimeHours)}</span>
                                        </div>
                                      )}
                                      {record.editReason && (<div className="absolute top-1 left-1"><div className="w-2 h-2 rounded-full bg-amber-400 shadow-sm" title={`معدل: ${record.editReason}`} /></div>)}
                                    </div>
                                  ) : (
                                    <div className="mt-auto text-[10px] text-slate-300 text-center">-</div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="overflow-auto rounded-xl border border-slate-200 shadow-sm">
                      <table className="w-full text-sm">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr><th className="p-3 text-right font-bold text-slate-700">التاريخ</th><th className="p-3 text-center font-bold text-slate-700">الحالة</th><th className="p-3 text-center font-bold text-slate-700">الدخول</th><th className="p-3 text-center font-bold text-slate-700">الخروج</th><th className="p-3 text-center font-bold text-slate-700">ساعات الإضافي</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {monthlyRecords.length === 0 ? (
                            <tr><td colSpan={5} className="p-6 text-center text-slate-400 font-medium">لا توجد سجلات لهذا الشهر</td></tr>
                          ) : (
                            monthlyRecords.sort((a,b) => String(b.date).localeCompare(String(a.date))).map((record) => (
                              <tr key={record.id} className="hover:bg-slate-50 transition-colors">
                                <td className="p-3 font-semibold text-slate-800">{formatDate(record.date)}</td>
                                <td className="p-3 text-center">{getStatusBadge(record.status)}</td>
                                <td className="p-3 text-center font-medium text-slate-600">{formatTime(record.checkIn)}</td>
                                <td className="p-3 text-center font-medium text-slate-600">{formatTime(record.checkOut)}</td>
                                <td className="p-3 text-center font-black text-[#D4AF37]"><span dir="ltr">{record.overtimeHours?.toFixed(2) || '-'}</span> <span className="text-[10px] block">{formatHoursMinutes(record.overtimeHours || 0)}</span></td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="leaves" className="focus:outline-none">
            <Card className="rounded-2xl border-slate-100 shadow-sm">
              <CardHeader className="border-b border-slate-50 pb-4">
                <CardTitle className="flex items-center gap-2 text-slate-800"><FileText className="w-5 h-5 text-[#D4AF37]" /> طلبات الإجازات</CardTitle>
                <CardDescription className="font-medium text-slate-500">تقديم ومتابعة حالة طلبات الإجازات</CardDescription>
              </CardHeader>
              <CardContent className="pt-6">
                {leaveRequests.length === 0 ? (
                  <div className="text-center py-16 text-slate-400 bg-slate-50 rounded-xl border border-slate-100 border-dashed">
                    <FileText className="w-12 h-12 mx-auto mb-4 opacity-30 text-slate-400" />
                    <p className="font-medium">لم تقم بتقديم أي طلبات إجازة بعد</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {leaveRequests.map((request) => {
                      const createdAt = toDateSafe(request.createdAt);
                      const dateFrom = (request as any).dateFrom || request.date;
                      const dateTo = (request as any).dateTo || request.date;
                      const rangeText = dateFrom && dateTo && dateFrom !== dateTo ? `${new Date(dateFrom).toLocaleDateString('ar-PS')} ← ${new Date(dateTo).toLocaleDateString('ar-PS')}` : new Date(dateFrom || request.date).toLocaleDateString('ar-PS');
                      const daysCount = typeof (request as any).daysCount === 'number' ? (request as any).daysCount : isYmd(dateFrom) && isYmd(dateTo) ? diffDaysInclusiveUTC(clampRange(dateFrom, dateTo).from, clampRange(dateFrom, dateTo).to) : 1;
                      return (
                        <div key={request.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-white border border-slate-200 rounded-xl shadow-sm hover:border-[#D4AF37]/40 transition-colors gap-4">
                          <div>
                            <div className="font-bold text-slate-800 text-base mb-1">طلب إجازة | {rangeText} <span className="text-[#B8860B] font-medium text-sm">({daysCount > 1 ? `${daysCount} أيام` : 'يوم واحد'})</span></div>
                            <div className="text-sm text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 mt-2">السبب: {request.reason}</div>
                            <div className="text-[11px] text-slate-400 mt-2 font-medium">تاريخ التقديم: {createdAt ? createdAt.toLocaleDateString('ar-PS') : ''}</div>
                            {request.managerNote && <div className="text-sm text-red-600 bg-red-50 p-2 rounded-lg border border-red-100 mt-2 font-medium">ملاحظة الإدارة: {request.managerNote}</div>}
                          </div>
                          <div className="text-right shrink-0">{getLeaveStatusBadge(request.status)}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="records" className="focus:outline-none">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="rounded-2xl border-slate-100 shadow-sm">
                <CardHeader className="flex flex-row items-center justify-between border-b border-slate-50 pb-4">
                  <div><CardTitle className="flex items-center gap-2 text-slate-800"><Calendar className="w-5 h-5 text-[#D4AF37]" /> سجل الحضور الكامل</CardTitle></div>
                  <Button variant="ghost" size="sm" onClick={refreshAttendance} className="text-slate-400 hover:text-[#D4AF37] hover:bg-[#D4AF37]/10 rounded-full h-8 w-8 p-0"><RefreshCw className="w-4 h-4" /></Button>
                </CardHeader>
                <CardContent className="pt-4">
                  {attendanceLoading ? (
                    <div className="text-center py-12 text-slate-400 font-medium animate-pulse">جاري التحميل...</div>
                  ) : pastAndPresentAttendance.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 font-medium">لا توجد سجلات</div>
                  ) : (
                    <div className="space-y-3 max-h-[600px] overflow-auto pr-2 custom-scrollbar">
                      {pastAndPresentAttendance.sort((a:any, b:any) => String(b.date).localeCompare(String(a.date))).map((recordRaw: any) => {
                        const record = normalizeAttendance(recordRaw);
                        return (
                          <div key={record.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-white rounded-xl border border-slate-100 shadow-sm gap-3 hover:border-slate-300 transition-colors">
                            <div>
                              <div className="font-bold text-slate-800">{formatDate(record.date)}</div>
                              <div className="text-sm font-medium text-slate-500 mt-1">
                                {formatTime(record.checkIn)} - {formatTime(record.checkOut)}
                              </div>
                              {record.editReason && <div className="text-[10px] text-amber-700 mt-2 font-bold bg-amber-50 inline-block px-2 py-1 rounded-md border border-amber-200">مُعدّل من الإدارة</div>}
                            </div>
                            
                            <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
                              {getStatusBadge(record.status)}
                              {record.overtimeHours > 0 && (
                                <div className="mt-1">
                                  <span className="px-2 py-1 bg-slate-900 text-[#D4AF37] text-[11px] font-bold rounded-md shadow-sm flex items-center gap-1">
                                    <span>إضافي:</span> <span className="ltr" dir="ltr">{record.overtimeHours.toFixed(2)} س</span>
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="rounded-2xl border-slate-100 shadow-sm">
                <CardHeader className="flex flex-row items-center justify-between border-b border-slate-50 pb-4">
                  <div><CardTitle className="flex items-center gap-2 text-slate-800"><DollarSign className="w-5 h-5 text-red-400" /> سجل السحوبات</CardTitle></div>
                  <Button variant="ghost" size="sm" onClick={refreshWithdrawals} className="text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full h-8 w-8 p-0"><RefreshCw className="w-4 h-4" /></Button>
                </CardHeader>
                <CardContent className="pt-4">
                  {withdrawalsLoading ? (
                    <div className="text-center py-12 text-slate-400 font-medium animate-pulse">جاري التحميل...</div>
                  ) : withdrawals.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 font-medium">لا توجد سحوبات</div>
                  ) : (
                    <div className="space-y-3 max-h-[500px] overflow-auto pr-2 custom-scrollbar">
                      {withdrawals.sort((a:any, b:any) => (toDateSafe(b.date)?.getTime() || 0) - (toDateSafe(a.date)?.getTime() || 0)).map((withdrawal) => {
                        const d = toDateSafe(withdrawal.date);
                        return (
                          <div key={withdrawal.id} className="flex items-center justify-between p-4 bg-white rounded-xl border border-slate-100 shadow-sm hover:border-slate-300 transition-colors">
                            <div>
                              <div className="font-black text-red-500 text-lg"><span dir="ltr">{withdrawal.amount.toFixed(2)}</span> ₪</div>
                              <div className="text-sm text-slate-600 font-medium mt-1">{withdrawal.reason || 'سحب نقدي'}</div>
                            </div>
                            <div className="text-left text-[11px] font-medium text-slate-400 bg-slate-50 px-2 py-1 rounded-md border border-slate-100">{d ? d.toLocaleDateString('ar-PS') : ''}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <Separator className="my-5" />
                  <div className="flex justify-between items-center font-bold text-lg bg-red-50/50 border border-red-100 p-4 rounded-xl">
                    <span className="text-red-800">إجمالي السحوبات (الكل):</span>
                    <span className="text-red-600 font-black"><span dir="ltr">{withdrawals.reduce((sum, w) => sum + w.amount, 0).toFixed(2)}</span> ₪</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <Dialog open={showCheckInConfirm} onOpenChange={setShowCheckInConfirm}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">تأكيد الدخول على الساعة</DialogTitle><DialogDescription>سيتم تسجيل دخولك بالوقت الحالي وإرفاق موقعك الجغرافي للتحقق.</DialogDescription></DialogHeader>
          <div className="text-center text-5xl font-black my-6 text-[#D4AF37] drop-shadow-sm">{checkInTimeText}</div>
          <DialogFooter className="flex gap-3"><Button variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowCheckInConfirm(false)}>إلغاء</Button><Button className="flex-1 rounded-xl h-12 bg-slate-900 hover:bg-slate-800 text-[#D4AF37] font-bold" onClick={confirmCheckInFlow} disabled={locationChecking || isLoading}>تأكيد الدخول</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showOffSiteDialog} onOpenChange={setShowOffSiteDialog}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl border-[#D4AF37]/30 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-slate-800 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-[#B8860B]" /> بدء دوام خارج الشركة
            </DialogTitle>
            <DialogDescription className="text-slate-500 font-medium mt-2">سيتم إرسال إشعار للإدارة للموافقة. سيبدأ احتساب وقتك فوراً.</DialogDescription>
          </DialogHeader>
          <form onSubmit={confirmOffSiteFlow} className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label htmlFor="offsite-location" className="text-slate-700 font-bold">مكان العمل / الوجهة *</Label>
              <Input 
                id="offsite-location" 
                value={offSiteLocation} 
                onChange={(e) => setOffSiteLocation(e.target.value)} 
                placeholder="مثال: ورشة العميل في رام الله..." 
                className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 transition-all"
                required 
                autoFocus
              />
            </div>
            <DialogFooter className="flex gap-3 pt-2">
              <Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowOffSiteDialog(false)}>إلغاء</Button>
              <Button type="submit" className="flex-1 rounded-xl h-12 bg-gradient-to-r from-[#C5A059] to-[#D4AF37] hover:from-[#B8860B] hover:to-[#C5A059] text-white font-bold" disabled={isLoading}>
                {isLoading ? "جاري الإرسال..." : "بدء وحساب الوقت"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showLocationFail} onOpenChange={setShowLocationFail}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl border-red-200">
          <DialogHeader><DialogTitle className="text-red-600 flex items-center gap-2"><AlertCircle className="w-5 h-5" /> فشل التحقق من الموقع</DialogTitle><DialogDescription className="text-slate-600 mt-2 font-medium leading-relaxed">موقعك الحالي خارج المنطقة المخصصة للشركة.<br />تم إرسال إشعار للإدارة بمحاولة الدخول المرفوضة.</DialogDescription></DialogHeader>
          <DialogFooter><Button className="w-full rounded-xl h-12 bg-slate-900 hover:bg-slate-800 text-white font-bold" onClick={() => setShowLocationFail(false)}>حسناً، فهمت</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showLeaveDialog} onOpenChange={setShowLeaveDialog}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-slate-800">تقديم طلب إجازة</DialogTitle>
            <DialogDescription className="font-medium text-slate-500">اختر فترة الإجازة (من / إلى) ثم اكتب السبب.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmitLeave} className="space-y-5 mt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="leave-from" className="text-slate-700 font-bold">من *</Label>
                <Input id="leave-from" type="date" value={leaveForm.dateFrom} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" onChange={(e) => { const v = e.target.value; setLeaveForm((p) => ({ ...p, dateFrom: v, dateTo: !p.dateTo || (isYmd(p.dateTo) && isYmd(v) && p.dateTo < v) ? v : p.dateTo, })); }} required min={currentShiftStr} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="leave-to" className="text-slate-700 font-bold">إلى *</Label>
                <Input id="leave-to" type="date" value={leaveForm.dateTo} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" onChange={(e) => setLeaveForm((p) => ({ ...p, dateTo: e.target.value }))} required min={leaveForm.dateFrom || currentShiftStr} />
              </div>
              <p className="text-[11px] font-medium text-slate-400 md:col-span-2">حدد نفس التاريخ في الحقلين إذا كانت الإجازة ليوم واحد فقط.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="leave-reason" className="text-slate-700 font-bold">السبب *</Label>
              <Textarea id="leave-reason" value={leaveForm.reason} className="rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 resize-none" onChange={(e) => setLeaveForm((p) => ({ ...p, reason: e.target.value }))} placeholder='اذكر سبب طلب الإجازة...' required rows={3} />
            </div>
            <DialogFooter className="flex gap-3 pt-2">
              <Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowLeaveDialog(false)}>إلغاء</Button>
              <Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 hover:bg-slate-800 text-[#D4AF37] font-bold" disabled={submittingLeave}>{submittingLeave ? 'جاري التقديم...' : 'تقديم الطلب'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background-color: #cbd5e1; border-radius: 20px; }
      `}} />
    </div>
  );
}