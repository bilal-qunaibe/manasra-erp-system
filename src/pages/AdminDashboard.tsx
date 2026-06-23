import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  collection,
  query,
  where,
  getDocs,
  doc,
  getDoc,
  limit,
  updateDoc,
  setDoc,
  addDoc,
  deleteDoc,
  serverTimestamp,
  onSnapshot,
} from "firebase/firestore";
import { db } from "@/firebase";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";

import { useAuth } from "@/hooks/useAuth";
import {
  useAllAttendance,
  useWithdrawals,
  useLeaveRequests,
  addWithdrawal,
  deleteWithdrawal,
  editAttendance,
  getMonthlyAttendanceForAll,
} from "@/hooks/useAttendance";

import {
  LogOut,
  Users,
  Clock,
  Calendar,
  User,
  Search,
  Plus,
  Trash2,
  CheckCircle,
  XCircle,
  AlertCircle,
  RefreshCw,
  TrendingUp,
  Wallet,
  Copy,
  Check,
  Bell,
  Briefcase,
  Edit3
} from "lucide-react";

import type { User as UserType, Attendance, EmployeeStats, MonthlySummary, AttendanceStatus } from "@/types";
import UserAccountsPanel from "./UserAccountsPanel";

type CalendarDay = {
  date: string;
  day: number;
  status: string | null;
  checkIn: Date | null;
  checkOut: Date | null;
  overtimeHours: number;
  isToday: boolean;
  isWeekend: boolean;
};

const MONTH_NAMES = ["يناير","فبراير","مارس","إبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
const DAY_NAMES_SHORT = ["أحد","اثن","ثلا","أرب","خمي","جمع","سبت"];

const pad2 = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

const normalizeEmployeeId = (v: any) => String(v ?? "").trim();
const genPin = (len = 4) => {
  let s = "";
  for (let i = 0; i < len; i++) s += Math.floor(Math.random() * 10);
  return s;
};
async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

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
    let day10AM = new Date(dateObj); day10AM.setHours(10, 0, 0, 0);

    let pre10Start = Math.max(startMs, dateObj.getTime());
    let pre10End = Math.min(endMs, day10AM.getTime());
    if (pre10End > pre10Start) ms += (pre10End - pre10Start);

    let post10Start = Math.max(startMs, day10AM.getTime());
    let post10End = Math.min(endMs, dateObj.getTime() + 24 * 60 * 60 * 1000);
    if (post10End > post10Start) {
      let post10Duration = post10End - post10Start;
      let eightHoursMs = 8 * 60 * 60 * 1000;
      if (post10Duration > eightHoursMs) ms += (post10Duration - eightHoursMs);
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

export default function AdminDashboard(): React.ReactElement {
  const { userData, logout } = useAuth();

  const [employees, setEmployees] = useState<UserType[]>([]);
  const [selectedEmployee, setSelectedEmployee] = useState<UserType | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [activeTab, setActiveTab] = useState("employees"); 

  const [showAddEmployeeDialog, setShowAddEmployeeDialog] = useState(false);
  const [showWithdrawalDialog, setShowWithdrawalDialog] = useState(false);
  const [showEmployeeDetailsDialog, setShowEmployeeDetailsDialog] = useState(false);
  const [showEditAttendanceDialog, setShowEditAttendanceDialog] = useState(false);

  const [showLeaveRejectDialog, setShowLeaveRejectDialog] = useState(false);
  const [leaveRejectReason, setLeaveRejectReason] = useState("");
  const [selectedLeaveRequest, setSelectedLeaveRequest] = useState<{id: string, employeeId: string} | null>(null);
  const [leaveUpdateTrigger, setLeaveUpdateTrigger] = useState(0); 

  const [employeeStats, setEmployeeStats] = useState<EmployeeStats>({ totalEmployees: 0, presentToday: 0, absentToday: 0, notCheckedIn: 0 });
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummary>({ totalHours: 0, totalWeightedHours: 0, regularHours: 0, overtimeHours: 0, totalSalary: 0, totalWithdrawals: 0, netAmount: 0 });

  const [newEmployee, setNewEmployee] = useState({ name: "", employeeId: "", pin: "", monthlySalary: "", overtimeRate: "", annualLeaveDays: "" });
  const [showSuccessMessage, setShowSuccessMessage] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [createdCredentials, setCreatedCredentials] = useState<{ employeeId: string; pin: string } | null>(null);

  const [editingRecord, setEditingRecord] = useState<Attendance | null>(null);
  const [editForm, setEditForm] = useState({ status: "present" as AttendanceStatus, checkIn: "", checkOut: "", reason: "" });

  const [newWithdrawal, setNewWithdrawal] = useState({ amount: "", reason: "" });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [employeeWithdrawals, setEmployeeWithdrawals] = useState<any[]>([]);

  const [detailsYear, setDetailsYear] = useState(new Date().getFullYear());
  const [detailsMonth, setDetailsMonth] = useState(new Date().getMonth());
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsMonthlyAttendance, setDetailsMonthlyAttendance] = useState<Attendance[]>([]);
  const [detailsCalendarDays, setDetailsCalendarDays] = useState<CalendarDay[]>([]);
  const [detailsMonthlyStats, setDetailsMonthlyStats] = useState({ presentDays: 0, absentDays: 0, overtimeHours: 0, salary: 0, withdrawals: 0, net: 0 });

  const [showLeaveQuotaDialog, setShowLeaveQuotaDialog] = useState(false);
  const [quotaEmployee, setQuotaEmployee] = useState<UserType | null>(null);
  const [quotaDays, setQuotaDays] = useState<string>("0");
  const [savingQuota, setSavingQuota] = useState(false);

  const [showResetPinDialog, setShowResetPinDialog] = useState(false);
  const [resetPinValue, setResetPinValue] = useState("");
  const [isResettingPin, setIsResettingPin] = useState(false);
  const [resetPinResult, setResetPinResult] = useState<string | null>(null);

  const [showEditSalaryDialog, setShowEditSalaryDialog] = useState(false);
  const [editSalaryForm, setEditSalaryForm] = useState({ monthlySalary: "", overtimeRate: "" });
  const [isSavingSalary, setIsSavingSalary] = useState(false);

  const [yearlyAbsences, setYearlyAbsences] = useState<Record<string, number>>({});

  const today = new Date().toISOString().split("T")[0];
  const { attendance: todayAttendance, refresh: refreshTodayAttendance } = useAllAttendance(today);
  const { withdrawals: allWithdrawals, refresh: refreshAllWithdrawals } = useWithdrawals();
  const { requests: allLeaveRequests, refresh: refreshLeaveRequests } = useLeaveRequests();

  const [adminNotifications, setAdminNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [selectedNotification, setSelectedNotification] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [showRejectReasonDialog, setShowRejectReasonDialog] = useState(false);
  const [actionProcessing, setActionProcessing] = useState(false);

  useEffect(() => {
    const fetchAbsences = async () => {
      try {
        const currentYear = new Date().getFullYear().toString();
        const q = query(collection(db, "attendance"), where("status", "==", "absent"));
        const snap = await getDocs(q);
        const counts: Record<string, number> = {};
        
        snap.forEach(doc => {
          const data = doc.data();
          if (String(data.date).startsWith(currentYear)) {
            const empId = String(data.employeeId || "").trim();
            counts[empId] = (counts[empId] || 0) + 1;
          }
        });
        setYearlyAbsences(counts);
      } catch (error) { console.error("Error fetching absences:", error); }
    };
    fetchAbsences();
  }, [leaveUpdateTrigger, todayAttendance]);

  useEffect(() => {
    const q = query(collection(db, "notifications"), where("targetRole", "==", "admin"), limit(50));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const notifs: any[] = [];
      snapshot.forEach((docSnap) => { notifs.push({ id: docSnap.id, ...docSnap.data() }); });
      notifs.sort((a, b) => (b.createdAt?.toDate?.()?.getTime() || 0) - (a.createdAt?.toDate?.()?.getTime() || 0));
      setAdminNotifications(notifs);
    });
    return () => unsubscribe();
  }, []);

  const unreadCount = adminNotifications.filter(n => !n.read).length;

  const markNotifAsRead = async (id: string) => {
    try { await updateDoc(doc(db, "notifications", id), { read: true }); } catch (e) {}
  };

  const markAllNotifAsRead = async () => {
    adminNotifications.filter(n => !n.read).forEach(n => markNotifAsRead(n.id));
  };

  const openNotificationDetail = (notif: any) => {
    setSelectedNotification(notif);
    if (!notif.read) markNotifAsRead(notif.id);
  };

  const sendEmployeeNotification = async (employeeId: string, title: string, message: string) => {
    try {
      await addDoc(collection(db, 'notifications'), { targetRole: 'employee', employeeId, title, message, createdAt: serverTimestamp(), read: false });
    } catch (e) {}
  };

  const handleOffSiteAction = async (notif: any, action: 'approve' | 'reject') => {
    if (action === 'reject' && !rejectReason.trim()) { setError("يجب كتابة سبب الرفض"); return; }
    setActionProcessing(true); setError(null); setSuccess(null);
    try {
      const qRef = query(collection(db, "attendance"), where("employeeId", "==", notif.employeeId), where("status", "==", "pending_off_site"));
      const snap = await getDocs(qRef);
      if (snap.empty) { throw new Error("لا توجد جلسة دوام خارجي معلقة لهذا الموظف. قد يكون سجل خروج أو تم إلغاؤها."); }

      const recordDoc = snap.docs[0];
      
      if (action === 'approve') {
        await updateDoc(recordDoc.ref, { status: 'present' });
        await sendEmployeeNotification(notif.employeeId, "✅ تمت الموافقة", `تمت الموافقة على طلب الدوام خارج الشركة. يتم احتساب ساعات عملك الآن بشكل طبيعي.`);
        setSuccess("تمت الموافقة على الدوام الخارجي بنجاح");
      } else {
        await deleteDoc(recordDoc.ref);
        await sendEmployeeNotification(notif.employeeId, "❌ تم رفض طلب الدوام خارج الشركة", `تم رفض جلسة الدوام الخارجي وإلغاء الساعات المحسوبة.\nالسبب: ${rejectReason}\nيرجى العودة وتسجيل الدخول المعتاد.`);
        setSuccess("تم رفض الدوام وإلغاء الجلسة بنجاح");
        setShowRejectReasonDialog(false);
        setRejectReason("");
      }
      setSelectedNotification(null);
      refreshTodayAttendance();
    } catch (err:any) { setError(err.message); } finally { setActionProcessing(false); }
  };

  const handleLeaveAction = async (requestId: string, action: 'approved' | 'rejected', employeeId: string, reasonForRejection: string = "") => {
    setIsLoading(true); setError(null); setSuccess(null);
    try {
      let isUpdated = false;
      let updateError = null;

      try {
        await updateDoc(doc(db, "leave_requests", requestId), { status: action, updatedAt: serverTimestamp() });
        isUpdated = true;
      } catch (err: any) { updateError = err; }

      if (!isUpdated) {
        try {
          await updateDoc(doc(db, "leaveRequests", requestId), { status: action, updatedAt: serverTimestamp() });
          isUpdated = true;
        } catch (err: any) { updateError = err; }
      }

      if (!isUpdated) {
        throw new Error(updateError?.message?.includes('permission') 
          ? "قاعدة الفايربيس ترفض التعديل. تأكد من السماح للجدول في الـ Rules." 
          : "لم نتمكن من الوصول للطلب في قاعدة البيانات.");
      }
      
      let notificationSent = true;
      try {
        const title = action === 'approved' ? '✅ تمت الموافقة على الإجازة' : '❌ تم رفض طلب الإجازة';
        const msg = action === 'approved' 
          ? 'تمت الموافقة على طلب الإجازة الخاص بك بنجاح.' 
          : `نعتذر، تم رفض طلب الإجازة الخاص بك من قبل الإدارة.${reasonForRejection ? `\n\nسبب الرفض: ${reasonForRejection}` : ''}`;
          
        await sendEmployeeNotification(employeeId, title, msg);
      } catch (notifErr) { notificationSent = false; }
      
      if (notificationSent) {
         setSuccess(action === 'approved' ? 'تمت الموافقة على الطلب بنجاح ✅' : 'تم رفض الطلب بنجاح ❌');
      } else {
         setSuccess(action === 'approved' ? 'تمت الموافقة بنجاح (لكن تعذر إرسال الإشعار) ✅' : 'تم الرفض (لكن تعذر إرسال إشعار) ❌');
      }

      setLeaveUpdateTrigger(prev => prev + 1);
      if (typeof refreshLeaveRequests === 'function') refreshLeaveRequests();
    } catch (err: any) { setError(err.message || 'حدث خطأ غير متوقع.'); } finally { setIsLoading(false); }
  };

  const toDateSafe = (value: any): Date | null => {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value === "object" && typeof value.toDate === "function") {
      const d = value.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    }
    if (typeof value === "string" || typeof value === "number") {
      const d = new Date(value);
      return !Number.isNaN(d.getTime()) ? d : null;
    }
    return null;
  };

  const getLeaveInfo = useCallback((employee: UserType | null) => {
    if (!employee) return { quota: 0, used: 0, remaining: 0 };
    
    const totalLeave = Number((employee as any).annualLeaveDays || 0);
    const myEmpId = String((employee as any).employeeId || "").trim();
    const myUid = String(employee.uid || "").trim();
    const myName = String((employee as any).name || "").replace(/\s+/g, "");

    const currentYear = new Date().getFullYear();
    const usedFromRequests = allLeaveRequests.reduce((sum: number, req: any) => {
      if (req.status !== "approved") return sum;
      const reqEmpId = String(req.employeeId || req.employee_id || req.uid || "").trim();
      const reqName = String(req.employeeName || req.name || "").replace(/\s+/g, "");
      const isMatch = (reqEmpId !== "" && (reqEmpId === myEmpId || reqEmpId === myUid)) || (reqName !== "" && reqName === myName);
      
      if (!isMatch) return sum;

      const dateFrom = String(req.dateFrom || req.date || "");
      const d = new Date(dateFrom || req.date || new Date());
      if (d.getFullYear() !== currentYear) return sum;

      const daysCount = typeof req.daysCount === "number" ? Math.max(1, req.daysCount) : 1;
      return sum + daysCount;
    }, 0);

    let usedFromAbsence = yearlyAbsences[myEmpId] || 0;
    if (myUid !== myEmpId && yearlyAbsences[myUid]) {
      usedFromAbsence += yearlyAbsences[myUid];
    }
    
    const usedTotal = usedFromRequests + usedFromAbsence;
    const remaining = totalLeave - usedTotal;
    
    return { 
      quota: totalLeave, 
      used: usedTotal, 
      remaining: Math.max(0, remaining) 
    };
  }, [yearlyAbsences, allLeaveRequests]);

  const fetchEmployees = useCallback(async () => {
    try {
      const qRef = query(collection(db, "users"), where("role", "==", "employee"));
      const snapshot = await getDocs(qRef);
      const list: UserType[] = [];
      snapshot.forEach((docItem) => {
        const data: any = docItem.data();
        list.push({
          uid: docItem.id, name: data.name, email: data.email, role: data.role, active: data.active,
          monthlySalary: data.monthlySalary || 0,
          overtimeRate: data.overtimeRate || data.hourlyRate || 0,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(),
          employeeId: data.employeeId || docItem.id, annualLeaveDays: typeof data.annualLeaveDays === "number" ? data.annualLeaveDays : 0,
        } as any);
      });
      setEmployees(list);
    } catch (err) { setError("حدث خطأ أثناء جلب قائمة الموظفين"); }
  }, []);

  useEffect(() => { fetchEmployees(); }, [fetchEmployees]);

  useEffect(() => {
    const totalEmployees = employees.filter((e) => (e as any).active !== false).length;
    const presentToday = todayAttendance.filter((a: any) => (a.status === "present" || (a.status as string) === "pending_off_site") && a.checkIn).length;
    const absentToday = todayAttendance.filter((a: any) => a.status === "absent").length;
    const notCheckedIn = Math.max(0, totalEmployees - presentToday - absentToday);
    setEmployeeStats({ totalEmployees, presentToday, absentToday, notCheckedIn });
  }, [employees, todayAttendance]);

  useEffect(() => {
    const fetchMonthlyData = async () => {
      const currentMonth = new Date().getMonth();
      const currentYear = new Date().getFullYear();
      try {
        const monthAttendance = await getMonthlyAttendanceForAll(currentYear, currentMonth);
        const activeEmployeeIds = employees.filter((e) => (e as any).active !== false).map((e: any) => e.employeeId);
        const relevantAttendance = monthAttendance.filter((a: any) => activeEmployeeIds.includes(a.employeeId));

        let totalOvertimeHours = 0;
        let totalSalary = 0;
        
        relevantAttendance.forEach((a: any) => {
          const emp: any = employees.find((e: any) => e.employeeId === a.employeeId);
          if (!emp) return;
          const ci = toDateSafe(a.checkIn); const co = toDateSafe(a.checkOut);
          let ot = 0;
          if (ci && co && a.status !== 'absent') {
            ot = calcOvertimeHours(ci, co);
          } else {
            ot = Number(a.overtimeHours || a.totalHours || 0);
          }
          totalOvertimeHours += ot;
          totalSalary += (ot * (emp.overtimeRate || 0) * 1.5);
        });

        const monthWithdrawals = allWithdrawals.filter((w: any) => {
          const d = toDateSafe(w.date) ?? toDateSafe(w.createdAt);
          if (!d) return false;
          return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
        });
        const totalWithdrawals = monthWithdrawals.reduce((sum: number, w: any) => sum + Number(w.amount || 0), 0);
        let totalBaseSalaries = employees.filter((e: any) => e.active !== false).reduce((sum, e: any) => sum + (e.monthlySalary || 0), 0);

        setMonthlySummary({ 
          totalHours: totalOvertimeHours, 
          totalWeightedHours: 0, 
          regularHours: 0, 
          overtimeHours: totalOvertimeHours, 
          totalSalary: totalBaseSalaries + totalSalary, 
          totalWithdrawals, 
          netAmount: (totalBaseSalaries + totalSalary) - totalWithdrawals 
        });
      } catch (err) {}
    };
    if (employees.length > 0) fetchMonthlyData();
  }, [employees, allWithdrawals]);

  const handleLogout = async (): Promise<void> => { await logout(); };

  const copyToClipboard = async (text: string, field: string): Promise<void> => {
    try { await navigator.clipboard.writeText(text); setCopiedField(field); setTimeout(() => setCopiedField(null), 2000); } catch (err) {}
  };

  const handleAddEmployee = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const name = newEmployee.name.trim();
    const employeeId = normalizeEmployeeId(newEmployee.employeeId);
    const monthlySalaryNum = Number(newEmployee.monthlySalary || 0);
    const overtimeRateNum = Number(newEmployee.overtimeRate || 0);
    const annualLeaveNum = Number(newEmployee.annualLeaveDays || 0);

    if (!name || !employeeId) { setError("يرجى إدخال الاسم الكامل + رقم الموظف"); return; }
    if (!Number.isFinite(monthlySalaryNum) || monthlySalaryNum < 0) { setError("الراتب الشهري غير صحيح"); return; }
    if (!Number.isFinite(overtimeRateNum) || overtimeRateNum <= 0) { setError("يرجى إدخال الأجر بالساعة بشكل صحيح (إجباري)"); return; }

    setIsLoading(true); setError(null); setSuccess(null);
    try {
      const userRef = doc(db, "users", employeeId);
      const exists = await getDoc(userRef);
      if (exists.exists()) throw new Error("رقم الموظف مستخدم مسبقاً، يرجى اختيار رقم آخر.");

      const pin = String(newEmployee.pin || genPin(4)).trim();
      if (pin.length < 3) throw new Error("PIN لازم يكون 3 أرقام أو أكثر");
      const pinHash = await sha256Hex(pin);

      const payload = {
        name, employeeId, pinHash, role: "employee", active: true,
        monthlySalary: monthlySalaryNum,
        overtimeRate: overtimeRateNum,
        annualLeaveDays: Math.floor(annualLeaveNum),
        mustChangePin: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      };
      await setDoc(userRef, payload, { merge: false });
      setSuccess("تم إنشاء الموظف بنجاح"); setShowSuccessMessage(true); setCreatedCredentials({ employeeId, pin });
      setShowAddEmployeeDialog(false); 
      await fetchEmployees();
    } catch (err: any) { 
      setError(err?.message || "حدث خطأ غير متوقع أثناء إضافة الموظف"); 
    } finally { 
      setIsLoading(false); 
    }
  };

  const closeSuccessDialog = (): void => {
    setShowSuccessMessage(false); setCreatedCredentials(null);
    setNewEmployee({ name: "", employeeId: "", pin: "", monthlySalary: "", overtimeRate: "", annualLeaveDays: "" });
  };

  const openEditDialog = (record: Attendance): void => {
    setEditingRecord(record);
    const checkInDate = toDateSafe(record.checkIn);
    const checkOutDate = toDateSafe(record.checkOut);
    setEditForm({
      status: record.status,
      checkIn: checkInDate ? checkInDate.toTimeString().slice(0, 5) : "",
      checkOut: checkOutDate ? checkOutDate.toTimeString().slice(0, 5) : "",
      reason: "",
    });
    setShowEditAttendanceDialog(true);
  };

  const handleEditAttendance = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!editingRecord) return;
    
    const now = new Date();
    const todayStr = ymd(now.getFullYear(), now.getMonth(), now.getDate());

    if (editingRecord.date === todayStr && editForm.status !== "absent") {
      const currentTimeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (editForm.checkIn && editForm.checkIn > currentTimeStr) { setError("لا يمكن تجاوز الوقت الحالي."); return; }
      if (editForm.checkOut && editForm.checkOut > currentTimeStr) { setError("لا يمكن تجاوز الوقت الحالي."); return; }
    }

    setIsLoading(true); setError(null); setSuccess(null);
    try {
      const checkInToSend = editForm.status === "absent" ? null : (editForm.checkIn || null);
      const checkOutToSend = editForm.status === "absent" ? null : (editForm.checkOut || null);
      const finalReason = editForm.reason || "تعديل إداري";

      if (editingRecord.id) {
        await editAttendance(editingRecord.id, editForm.status, checkInToSend, checkOutToSend, finalReason, userData?.uid || "");
      } else {
        const makeDate = (hhmm: string | null): Date | null => {
          if (!hhmm) return null;
          const [hh, mm] = hhmm.split(":").map(Number);
          const d = new Date(editingRecord.date);
          if (hh < 4) d.setDate(d.getDate() + 1);
          d.setHours(hh, mm, 0, 0);
          return d;
        };

        const inD = makeDate(checkInToSend);
        const outD = makeDate(checkOutToSend);
        const overtime = calcOvertimeHours(inD, outD);

        await addDoc(collection(db, "attendance"), {
          employeeId: editingRecord.employeeId,
          date: editingRecord.date,
          status: editForm.status,
          checkIn: inD,
          checkOut: outD,
          overtimeHours: overtime,
          totalHours: overtime,
          editedBy: userData?.uid || "",
          editedAt: serverTimestamp(),
          editReason: finalReason,
          createdAt: serverTimestamp()
        });
      }

      setSuccess("تم حفظ السجل بنجاح ✅"); 
      setShowEditAttendanceDialog(false); 
      setEditingRecord(null);
      setLeaveUpdateTrigger(prev => prev + 1);
      
      if (selectedEmployee) {
        await fetchEmployeeMonthDetails((selectedEmployee as any).employeeId, detailsYear, detailsMonth);
      }
      refreshTodayAttendance(); 
    } catch (err: any) { 
      setError(err?.message || "حدث خطأ أثناء الحفظ"); 
    } finally { 
      setIsLoading(false); 
    }
  };

  const handleAddWithdrawal = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!selectedEmployee || !newWithdrawal.amount) return;
    setIsLoading(true); setError(null);
    try {
      await addWithdrawal((selectedEmployee as any).employeeId, parseFloat(newWithdrawal.amount), newWithdrawal.reason, userData?.uid || "");
      setSuccess("تم التسجيل"); setNewWithdrawal({ amount: "", reason: "" }); setShowWithdrawalDialog(false); refreshAllWithdrawals();
      if (selectedEmployee) await fetchEmployeeMonthDetails((selectedEmployee as any).employeeId, detailsYear, detailsMonth);
    } catch (err: any) { setError(err?.message); } finally { setIsLoading(false); }
  };

  const fetchEmployeeDetails = async (employeeUid: string): Promise<void> => {
    try {
      const empDoc = await getDoc(doc(db, "users", employeeUid));
      let empId = employeeUid;
      if (empDoc.exists()) {
        const data: any = empDoc.data();
        empId = data.employeeId || employeeUid;
        setSelectedEmployee({ uid: employeeUid, name: data.name, email: data.email, role: data.role, active: data.active, monthlySalary: data.monthlySalary || 0, overtimeRate: data.overtimeRate || data.hourlyRate || 0, createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date(), annualLeaveDays: typeof data.annualLeaveDays === "number" ? data.annualLeaveDays : 0, employeeId: empId } as any);
      }
      const withdrawalQuery = query(collection(db, "withdrawals"), where("employeeId", "==", empId), limit(120));
      const withdrawalSnapshot = await getDocs(withdrawalQuery);
      const withdrawalList: any[] = [];
      withdrawalSnapshot.forEach((docItem) => {
        const data: any = docItem.data();
        withdrawalList.push({ id: docItem.id, employeeId: data.employeeId, amount: data.amount, date: toDateSafe(data.date) ?? toDateSafe(data.createdAt), reason: data.reason });
      });
      withdrawalList.sort((a, b) => (b.date?.getTime?.() || 0) - (a.date?.getTime?.() || 0));
      setEmployeeWithdrawals(withdrawalList.slice(0, 10));
    } catch (err) {}
  };

  const fetchEmployeeMonthDetails = async (employeeId: string, year: number, month: number) => {
    setDetailsLoading(true);
    try {
      const start = ymd(year, month, 1);
      const end = ymd(year, month, new Date(year, month + 1, 0).getDate());
      const attQ = query(collection(db, "attendance"), where("employeeId", "==", employeeId), where("date", ">=", start), where("date", "<=", end), limit(500));
      const attSnap = await getDocs(attQ);
      const records: Attendance[] = [];
      attSnap.forEach((docItem) => {
        const data: any = docItem.data();
        records.push({ id: docItem.id, employeeId: data.employeeId, date: data.date, status: data.status, checkIn: data.checkIn?.toDate ? data.checkIn.toDate() : toDateSafe(data.checkIn), checkOut: data.checkOut?.toDate ? data.checkOut.toDate() : toDateSafe(data.checkIn), totalHours: data.totalHours || 0, regularHours: 0, overtimeHours: data.overtimeHours || data.totalHours || 0, weightedHours: 0, editReason: data.editReason, createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : new Date() });
      });

      const todayStr = ymd(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const pastAndPresentRecords = records.filter(r => String(r.date) <= todayStr);
      pastAndPresentRecords.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      setDetailsMonthlyAttendance(pastAndPresentRecords);

      const monthWithdrawals = allWithdrawals.filter((w: any) => {
        if (w.employeeId !== employeeId) return false;
        const d = toDateSafe(w.date) ?? toDateSafe(w.createdAt);
        return d && d.getFullYear() === year && d.getMonth() === month;
      }).reduce((sum: number, w: any) => sum + Number(w.amount || 0), 0);

      let presentDays = 0; let absentDays = 0; let totalOvertimeHours = 0;
      pastAndPresentRecords.forEach((r) => {
        if (r.status === "present" || (r.status as string) === "pending_off_site") presentDays += 1;
        if (r.status === "absent") absentDays += 1;
        const ci = toDateSafe(r.checkIn); const co = toDateSafe(r.checkOut);
        if (ci && co && r.status !== "absent") {
          totalOvertimeHours += calcOvertimeHours(ci, co);
        } else {
          totalOvertimeHours += Number(r.overtimeHours || 0);
        }
      });
      
      const baseSalary = (selectedEmployee as any)?.monthlySalary || 0;
      const otRate = (selectedEmployee as any)?.overtimeRate || 0;
      const salary = baseSalary + (totalOvertimeHours * otRate * 1.5);
      const net = salary - monthWithdrawals;

      setDetailsMonthlyStats({ presentDays, absentDays, overtimeHours: totalOvertimeHours, salary, withdrawals: monthWithdrawals, net });

      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const firstDow = new Date(year, month, 1).getDay(); 
      const days: CalendarDay[] = [];
      for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = ymd(year, month, day);
        const record = records.find((r) => r.date === dateStr);
        const dateObj = new Date(year, month, day);
        const ci = record ? toDateSafe(record.checkIn) : null;
        const co = record ? toDateSafe(record.checkOut) : null;
        let ot = Number(record?.overtimeHours || 0);
        if (ci && co && record?.status !== "absent") ot = calcOvertimeHours(ci, co);
        days.push({ date: dateStr, day, status: record?.status || null, checkIn: ci, checkOut: co, overtimeHours: ot, isToday: dateObj.toDateString() === new Date().toDateString(), isWeekend: dateObj.getDay() === 5 || dateObj.getDay() === 6 } as any);
      }
      (days as any)._firstDow = firstDow;
      setDetailsCalendarDays(days);
    } catch (err: any) { setError(err?.message); } finally { setDetailsLoading(false); }
  };

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return employees.filter((emp) => String((emp as any).name || "").toLowerCase().includes(q) || String((emp as any).employeeId || emp.uid || "").toLowerCase().includes(q));
  }, [employees, searchQuery]);

  const formatTime = (value: any): string => {
    const d = toDateSafe(value);
    if (!d) return "--:--";
    return d.toLocaleTimeString("ar-PS", { hour: "2-digit", minute: "2-digit" });
  };

  const formatDate = (dateString: string): string => {
    const d = toDateSafe(dateString) ?? new Date(dateString);
    if (Number.isNaN(d.getTime())) return String(dateString || "");
    return d.toLocaleDateString("ar-PS", { year: "numeric", month: "short", day: "numeric" });
  };

  const getStatusBadge = (status: string): React.ReactElement => {
    switch (status) {
      case "present": return <Badge className="bg-emerald-500">حاضر</Badge>;
      case "pending_off_site": return <Badge className="bg-[#D4AF37]">خارجي (معلق)</Badge>;
      case "absent": return <Badge variant="destructive">غائب</Badge>;
      default: return <Badge variant="outline" className="border-slate-300">غير محدد</Badge>;
    }
  };

  const getLeaveStatusBadge = (status: string): React.ReactElement => {
    switch (status) {
      case "approved": return <Badge className="bg-emerald-500">تمت الموافقة</Badge>;
      case "rejected": return <Badge variant="destructive">مرفوض</Badge>;
      default: return <Badge variant="outline" className="border-[#D4AF37] text-[#B8860B]">قيد الانتظار</Badge>;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50" dir="rtl">
      <header className="bg-white shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07)] border-b border-slate-100 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-gradient-to-br from-[#D4AF37]/20 to-[#B8860B]/10 border border-[#D4AF37]/30 rounded-xl flex items-center justify-center shadow-sm">
                <User className="w-6 h-6 text-[#B8860B]" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-800">لوحة الإدارة</h1>
                <p className="text-sm text-slate-500 font-medium">مرحباً، {userData?.name}</p>
              </div>
            </div>
            
            <div className="flex items-center gap-3">
              <Popover open={showNotifications} onOpenChange={setShowNotifications}>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="icon" className="relative border-slate-200 hover:bg-slate-50 hover:text-[#D4AF37] transition-colors rounded-full h-10 w-10">
                    <Bell className="w-5 h-5" />
                    {unreadCount > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center shadow-md animate-pulse">{unreadCount}</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80 p-0 rounded-xl shadow-2xl border-slate-100 overflow-hidden" align="end">
                  <div className="p-3 bg-slate-50 border-b flex justify-between items-center">
                    <span className="font-bold text-slate-800">إشعارات النظام</span>
                    {unreadCount > 0 && <Button variant="ghost" size="sm" onClick={markAllNotifAsRead} className="text-[#B8860B] hover:text-[#D4AF37] text-xs">مقروء</Button>}
                  </div>
                  <ScrollArea className="h-[350px]">
                    {adminNotifications.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 text-sm">لا توجد إشعارات</div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {adminNotifications.map((notif) => (
                          <div key={notif.id} className={`p-4 cursor-pointer transition-colors hover:bg-slate-50 ${!notif.read ? 'bg-[#D4AF37]/5' : 'bg-white'}`} onClick={() => openNotificationDetail(notif)}>
                            <div className="flex items-start gap-3">
                              <div className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${!notif.read ? 'bg-[#D4AF37]' : 'bg-transparent'}`} />
                              <div className="flex-1">
                                <p className={`text-sm font-bold ${notif.type === 'gps_reject' ? 'text-red-600' : notif.type === 'check_in' ? 'text-emerald-600' : 'text-slate-800'}`}>{notif.title}</p>
                                <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">{notif.message}</p>
                                <p className="text-[10px] text-slate-400 mt-2">{notif.createdAt?.toDate()?.toLocaleTimeString('ar-PS')} - {notif.createdAt?.toDate()?.toLocaleDateString('ar-PS')}</p>
                              </div>
                            </div>
                          </div>
                        ))}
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
        {error && !showAddEmployeeDialog && (
          <Alert variant="destructive" className="mb-6 rounded-xl border-red-200">
            <AlertCircle className="h-5 w-5" />
            <AlertDescription className="font-medium text-sm">{error}</AlertDescription>
          </Alert>
        )}
        
        {success && (
          <Alert className="mb-6 bg-emerald-50 border-emerald-200 rounded-xl">
            <CheckCircle className="h-5 w-5 text-emerald-600" />
            <AlertDescription className="text-emerald-700 font-medium text-sm">{success}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <Card className="rounded-2xl border-slate-100 shadow-sm"><CardContent className="p-5 flex flex-col items-center"><Users className="w-6 h-6 text-slate-400 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">الموظفين</div><div className="text-2xl font-black text-slate-800">{employeeStats.totalEmployees}</div></CardContent></Card>
          <Card className="rounded-2xl border-slate-100 shadow-sm"><CardContent className="p-5 flex flex-col items-center"><CheckCircle className="w-6 h-6 text-emerald-500 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">حاضر / خارجي</div><div className="text-2xl font-black text-emerald-600">{employeeStats.presentToday}</div></CardContent></Card>
          <Card className="rounded-2xl border-slate-100 shadow-sm"><CardContent className="p-5 flex flex-col items-center"><XCircle className="w-6 h-6 text-red-400 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">غائب</div><div className="text-2xl font-black text-red-500">{employeeStats.absentToday}</div></CardContent></Card>
          <Card className="rounded-2xl border-slate-100 shadow-sm"><CardContent className="p-5 flex flex-col items-center"><Clock className="w-6 h-6 text-amber-400 mb-2" /><div className="text-xs text-slate-500 font-medium mb-1">لم يسجلوا</div><div className="text-2xl font-black text-amber-500">{employeeStats.notCheckedIn}</div></CardContent></Card>
        </div>

        <Card className="mb-6 rounded-2xl border-slate-100 shadow-sm">
          <CardHeader className="border-b border-slate-50 pb-4">
            <CardTitle className="flex items-center gap-2 text-slate-800"><TrendingUp className="w-5 h-5 text-[#D4AF37]" /> ملخص مالية الشركة (الشهر الحالي)</CardTitle>
          </CardHeader>
          <CardContent className="pt-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-5 bg-slate-50 rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-2">إجمالي الإضافي</div><div className="text-xl font-black text-[#D4AF37]">{monthlySummary.overtimeHours.toFixed(2)} س <span className="text-sm font-medium">{formatHoursMinutes(monthlySummary.overtimeHours)}</span></div></div>
              <div className="p-5 bg-slate-50 rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-2">الرواتب المتوقعة</div><div className="text-xl font-black text-slate-800"><span dir="ltr">{monthlySummary.totalSalary.toFixed(2)}</span> ₪</div></div>
              <div className="p-5 bg-slate-50 rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-2">إجمالي السحوبات</div><div className="text-xl font-black text-red-500"><span dir="ltr">{monthlySummary.totalWithdrawals.toFixed(2)}</span> ₪</div></div>
              <div className="p-5 bg-gradient-to-br from-[#D4AF37]/10 to-transparent border border-[#D4AF37]/20 rounded-xl text-center"><div className="text-xs font-bold text-[#B8860B] mb-2">الصافي للدفع</div><div className="text-xl font-black text-slate-900"><span dir="ltr">{monthlySummary.netAmount.toFixed(2)}</span> ₪</div></div>
            </div>
          </CardContent>
        </Card>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-2 md:grid-cols-4 bg-slate-200/50 p-1 rounded-xl h-auto">
            <TabsTrigger value="employees" className="rounded-lg py-2.5 data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الموظفين</TabsTrigger>
            <TabsTrigger value="attendance" className="rounded-lg py-2.5 data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الحضور اليوم</TabsTrigger>
            <TabsTrigger value="leaves" className="rounded-lg py-2.5 data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الطلبات</TabsTrigger>
            <TabsTrigger value="accounts" className="rounded-lg py-2.5 data-[state=active]:bg-white data-[state=active]:text-[#D4AF37] data-[state=active]:shadow-sm font-medium">الإعدادات</TabsTrigger>
          </TabsList>

          <TabsContent value="employees" className="focus:outline-none">
            <Card className="rounded-2xl border-slate-100 shadow-sm">
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between border-b border-slate-50 pb-4 gap-4">
                <div><CardTitle className="text-slate-800">قائمة الموظفين</CardTitle></div>
                <Button onClick={() => setShowAddEmployeeDialog(true)} className="bg-slate-900 hover:bg-slate-800 text-[#D4AF37] font-bold rounded-xl"><Plus className="w-4 h-4 ml-2" /> موظف جديد</Button>
              </CardHeader>
              <CardContent className="pt-6">
                <div className="relative mb-6">
                  <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                  <Input placeholder="بحث بالاسم أو الرقم..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pr-10 h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredEmployees.map((employee) => {
                    const leaveInfo = getLeaveInfo(employee);
                    return (
                    <div key={employee.uid} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 hover:border-[#D4AF37]/50 transition-all">
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <div className="font-bold text-lg text-slate-800 mb-1">{(employee as any).name}</div>
                          <div className="text-xs font-semibold text-slate-400">ID: <span className="ltr">{(employee as any).employeeId}</span></div>
                        </div>
                        <Badge variant={(employee as any).active !== false ? "default" : "secondary"} className={(employee as any).active !== false ? "bg-emerald-100 text-emerald-700" : ""}>{(employee as any).active !== false ? "نشط" : "معطل"}</Badge>
                      </div>
                      
                      <div className="space-y-2 mb-5">
                        <div className="flex justify-between text-sm"><span className="text-slate-500">الأجر بالساعة:</span><span className="font-bold text-[#D4AF37]">{(employee as any).overtimeRate} ₪</span></div>
                        {(employee as any).monthlySalary > 0 && <div className="flex justify-between text-sm"><span className="text-slate-500">الراتب الأساسي:</span><span className="font-bold text-slate-700">{(employee as any).monthlySalary} ₪</span></div>}
                        <div className="flex justify-between text-sm">
                          <span className="text-slate-500">رصيد الإجازات:</span>
                          <span className="font-bold text-blue-600">
                            {leaveInfo.remaining} <span className="text-xs text-slate-400 font-normal">من {leaveInfo.quota} <span className="text-red-400">(استهلك {leaveInfo.used})</span></span>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-4 border-t border-slate-50">
                        <Button variant="outline" size="sm" onClick={() => { setSelectedEmployee(employee); const y = new Date().getFullYear(); const m = new Date().getMonth(); setDetailsYear(y); setDetailsMonth(m); fetchEmployeeDetails(employee.uid); fetchEmployeeMonthDetails((employee as any).employeeId, y, m); setShowEmployeeDetailsDialog(true); }} className="flex-1 rounded-lg text-xs font-bold hover:bg-[#D4AF37]/5 hover:text-[#B8860B] hover:border-[#D4AF37]/30">التقرير</Button>
                        <Button variant="outline" size="sm" onClick={() => { setQuotaEmployee(employee); setQuotaDays(String((employee as any).annualLeaveDays||0)); setShowLeaveQuotaDialog(true); }} className="flex-1 rounded-lg text-xs font-bold">الإجازات</Button>
                        {/* زر تعديل الأجر الجديد */}
                        <Button variant="outline" size="sm" onClick={() => { setSelectedEmployee(employee); setEditSalaryForm({ monthlySalary: String((employee as any).monthlySalary || ""), overtimeRate: String((employee as any).overtimeRate || "") }); setShowEditSalaryDialog(true); }} className="flex-1 rounded-lg text-xs font-bold hover:bg-slate-100 text-slate-700 border-slate-200">الأجر</Button>
                        <Button size="sm" onClick={() => { setSelectedEmployee(employee); setShowWithdrawalDialog(true); }} className="w-10 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 p-0 shadow-none"><Wallet className="w-4 h-4" /></Button>
                      </div>
                    </div>
                  )})}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="attendance" className="focus:outline-none">
            <Card className="rounded-2xl border-slate-100 shadow-sm">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-50 pb-4">
                <CardTitle className="text-slate-800">حضور اليوم</CardTitle>
                <Button variant="ghost" size="sm" onClick={refreshTodayAttendance} className="rounded-full"><RefreshCw className="w-4 h-4" /></Button>
              </CardHeader>
              <CardContent className="pt-6">
                <div className="space-y-3">
                  {todayAttendance.map((record: any) => {
                    const emp = employees.find((e: any) => e.employeeId === record.employeeId);
                    return (
                      <div key={record.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-white border border-slate-100 rounded-xl shadow-sm gap-3 hover:border-slate-200 transition-colors">
                        <div>
                          <div className="font-bold text-slate-800 text-lg">{(emp as any)?.name || record.employeeId}</div>
                          {record.status === 'pending_off_site' && record.offSiteLocation && (
                            <div className="text-xs font-bold text-[#B8860B] mt-1 bg-[#D4AF37]/10 inline-block px-2 py-0.5 rounded border border-[#D4AF37]/20">📍 {record.offSiteLocation}</div>
                          )}
                          <div className="text-sm font-medium text-slate-500 mt-2">
                            {formatTime(record.checkIn)} - {formatTime(record.checkOut)}
                          </div>
                        </div>
                        <div className="shrink-0">{getStatusBadge(record.status)}</div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="leaves" className="focus:outline-none">
             <Card className="rounded-2xl border-slate-100 shadow-sm">
              <CardHeader className="border-b border-slate-50 pb-4">
                <CardTitle className="text-slate-800">طلبات الإجازات السابقة</CardTitle>
              </CardHeader>
              <CardContent className="pt-6">
                  {allLeaveRequests.map((request: any) => {
                    const dateFrom = request.dateFrom || request.date;
                    const dateTo = request.dateTo || request.date;
                    const dateDisplay = (dateFrom && dateTo && dateFrom !== dateTo) ? `${dateFrom} ← ${dateTo}` : dateFrom;
                    
                    let daysCountText = "";
                    if (typeof request.daysCount === 'number' && request.daysCount > 0) {
                      daysCountText = request.daysCount > 1 ? `(${request.daysCount} أيام)` : `(يوم واحد)`;
                    } else if (dateFrom && dateTo && dateFrom !== dateTo) {
                      const d1 = new Date(dateFrom); const d2 = new Date(dateTo);
                      if(!isNaN(d1.getTime()) && !isNaN(d2.getTime())) {
                        const diff = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
                        daysCountText = diff > 1 ? `(${diff} أيام)` : `(يوم واحد)`;
                      }
                    } else if (dateFrom) {
                      daysCountText = `(يوم واحد)`;
                    }

                    return (
                      <div key={request.id} className="flex flex-col md:flex-row md:items-center justify-between p-4 border border-slate-100 rounded-xl mb-3 bg-white shadow-sm hover:border-[#D4AF37]/30 transition-all">
                        <div className="mb-4 md:mb-0">
                          <div className="font-bold text-slate-800 text-lg flex items-center gap-2">
                            {request.employeeName}
                            {daysCountText && <span className="text-sm font-medium text-[#B8860B] bg-[#D4AF37]/10 px-2 py-0.5 rounded-md">{daysCountText}</span>}
                          </div>
                          <div className="text-sm text-slate-600 mt-1 flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-[#D4AF37]"/>
                            تاريخ: <span dir="ltr" className="inline-block font-medium">{dateDisplay}</span>
                          </div>
                          <div className="text-sm text-slate-500 mt-2 bg-slate-50 p-2 rounded-lg border border-slate-100">السبب: {request.reason}</div>
                        </div>
                        
                        <div className="flex flex-col gap-3 min-w-[120px] text-left">
                          <div className="self-start md:self-end">{getLeaveStatusBadge(request.status)}</div>
                          
                          {request.status === 'pending' && (
                            <div className="flex items-center gap-2 mt-1">
                              <Button 
                                size="sm" 
                                disabled={isLoading}
                                onClick={() => handleLeaveAction(request.id, 'approved', request.employeeId)} 
                                className="flex-1 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold shadow-sm"
                              >
                                <CheckCircle className="w-4 h-4 ml-1"/> قبول
                              </Button>
                              <Button 
                                size="sm" 
                                disabled={isLoading}
                                onClick={() => {
                                  setSelectedLeaveRequest({ id: request.id, employeeId: request.employeeId });
                                  setLeaveRejectReason("");
                                  setShowLeaveRejectDialog(true);
                                }} 
                                variant="destructive" 
                                className="flex-1 rounded-lg font-bold shadow-sm"
                              >
                                <XCircle className="w-4 h-4 ml-1"/> رفض
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {allLeaveRequests.length === 0 && (
                    <div className="text-center text-slate-400 py-10 font-medium">لا توجد طلبات إجازات مسجلة</div>
                  )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="accounts">
            <UserAccountsPanel />
          </TabsContent>
        </Tabs>
      </main>

      <Dialog open={selectedNotification !== null} onOpenChange={(open) => { if(!open) setSelectedNotification(null) }}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl border-slate-200 shadow-2xl">
          <DialogHeader>
            <DialogTitle className={`flex items-center gap-2 ${selectedNotification?.type === 'gps_reject' ? 'text-red-600' : 'text-[#B8860B]'}`}>
              {selectedNotification?.title}
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <p className="text-slate-700 font-medium leading-relaxed bg-slate-50 p-4 rounded-xl border border-slate-100">
              {selectedNotification?.message}
            </p>
            <div className="text-xs text-slate-400 mt-3 font-semibold text-center">
              تم الاستلام: {selectedNotification?.createdAt?.toDate()?.toLocaleString('ar-PS')}
            </div>
          </div>
          
          {selectedNotification?.type === 'off_site_request' && (
            <div className="flex gap-3 pt-4 border-t border-slate-100">
              <Button onClick={() => setShowRejectReasonDialog(true)} disabled={actionProcessing} variant="destructive" className="flex-1 rounded-xl h-12 font-bold"><XCircle className="w-5 h-5 ml-2"/> رفض</Button>
              <Button onClick={() => handleOffSiteAction(selectedNotification, 'approve')} disabled={actionProcessing} className="flex-1 rounded-xl h-12 font-bold bg-emerald-600 hover:bg-emerald-700"><CheckCircle className="w-5 h-5 ml-2"/> موافقة</Button>
            </div>
          )}

          {selectedNotification?.type === 'leave_request' && (
            <div className="pt-4 border-t border-slate-100 text-center">
              <Button onClick={() => { 
                setSelectedNotification(null); 
                setActiveTab("leaves"); 
              }} className="w-full rounded-xl h-12 bg-slate-900 text-[#D4AF37] font-bold">الذهاب لطلبات الإجازات</Button>
            </div>
          )}
          
          {selectedNotification?.type !== 'off_site_request' && selectedNotification?.type !== 'leave_request' && (
             <DialogFooter><Button onClick={() => setSelectedNotification(null)} className="w-full rounded-xl h-12 bg-slate-200 text-slate-800 hover:bg-slate-300 font-bold">إغلاق</Button></DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showRejectReasonDialog} onOpenChange={setShowRejectReasonDialog}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl border-red-200">
          <DialogHeader><DialogTitle className="text-red-600">تأكيد الرفض</DialogTitle><DialogDescription>يرجى كتابة سبب رفض الدوام الخارجي للموظف:</DialogDescription></DialogHeader>
          <Textarea placeholder="السبب الإلزامي..." value={rejectReason} onChange={e=>setRejectReason(e.target.value)} className="rounded-xl mt-2 h-24 resize-none focus:border-red-400 focus:ring-red-400/20" />
          <DialogFooter className="flex gap-3 mt-4">
            <Button variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowRejectReasonDialog(false)}>تراجع</Button>
            <Button variant="destructive" className="flex-1 rounded-xl h-12 font-bold" disabled={actionProcessing} onClick={() => handleOffSiteAction(selectedNotification, 'reject')}>تأكيد وإلغاء الجلسة</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showLeaveRejectDialog} onOpenChange={setShowLeaveRejectDialog}>
        <DialogContent dir="rtl" className="max-w-md rounded-2xl border-red-200">
          <DialogHeader>
            <DialogTitle className="text-red-600">تأكيد رفض الإجازة</DialogTitle>
            <DialogDescription>يرجى كتابة سبب رفض الإجازة للموظف (إجباري):</DialogDescription>
          </DialogHeader>
          <Textarea 
            placeholder="مثال: ضغط عمل في هذا اليوم، يرجى اختيار يوم آخر..." 
            value={leaveRejectReason} 
            onChange={e=>setLeaveRejectReason(e.target.value)} 
            className="rounded-xl mt-2 h-24 resize-none focus:border-red-400 focus:ring-red-400/20" 
          />
          <DialogFooter className="flex gap-3 mt-4">
            <Button variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowLeaveRejectDialog(false)}>تراجع</Button>
            <Button 
              variant="destructive" 
              className="flex-1 rounded-xl h-12 font-bold" 
              disabled={isLoading || !leaveRejectReason.trim()} 
              onClick={() => {
                if (selectedLeaveRequest) {
                  handleLeaveAction(selectedLeaveRequest.id, 'rejected', selectedLeaveRequest.employeeId, leaveRejectReason);
                  setShowLeaveRejectDialog(false);
                }
              }}
            >
              تأكيد الرفض
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showAddEmployeeDialog} onOpenChange={(open) => {
        setShowAddEmployeeDialog(open);
        if(!open) setError(null);
      }}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">إضافة موظف جديد</DialogTitle></DialogHeader>
          
          {error && (
            <Alert variant="destructive" className="rounded-xl border-red-200 bg-red-50">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription className="font-medium text-sm">{error}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={handleAddEmployee} className="space-y-4">
            <div className="space-y-2"><Label>الاسم الكامل *</Label><Input className="rounded-xl h-12" value={newEmployee.name} onChange={(e) => setNewEmployee({ ...newEmployee, name: e.target.value })} required /></div>
            <div className="space-y-2"><Label>رقم الموظف (ID) *</Label><Input className="rounded-xl h-12" value={newEmployee.employeeId} onChange={(e) => setNewEmployee({ ...newEmployee, employeeId: e.target.value })} required /></div>
            <div className="space-y-2"><Label>PIN (اختياري)</Label><Input className="rounded-xl h-12 text-left tracking-widest ltr" value={newEmployee.pin} onChange={(e) => setNewEmployee({ ...newEmployee, pin: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2"><Label>الراتب الشهري (اختياري)</Label><Input className="rounded-xl h-12" type="number" value={newEmployee.monthlySalary} onChange={(e) => setNewEmployee({ ...newEmployee, monthlySalary: e.target.value })} /></div>
              <div className="space-y-2"><Label>الأجر بالساعة *</Label><Input className="rounded-xl h-12 border-[#D4AF37] focus:ring-[#D4AF37]/20" type="number" value={newEmployee.overtimeRate} onChange={(e) => setNewEmployee({ ...newEmployee, overtimeRate: e.target.value })} required /></div>
            </div>
            <div className="space-y-2"><Label>رصيد الإجازات السنوي</Label><Input className="rounded-xl h-12" type="number" value={newEmployee.annualLeaveDays} onChange={(e) => setNewEmployee({ ...newEmployee, annualLeaveDays: e.target.value })} /></div>
            <DialogFooter className="flex gap-3 pt-4"><Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowAddEmployeeDialog(false)}>إلغاء</Button><Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 text-[#D4AF37]" disabled={isLoading}>إضافة الموظف</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      
      <Dialog open={showWithdrawalDialog} onOpenChange={setShowWithdrawalDialog}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">سحب نقدي</DialogTitle></DialogHeader>
          <form onSubmit={handleAddWithdrawal} className="space-y-4">
            <div className="space-y-2"><Label>المبلغ *</Label><Input className="rounded-xl h-12" type="number" step="0.01" value={newWithdrawal.amount} onChange={(e) => setNewWithdrawal({ ...newWithdrawal, amount: e.target.value })} required /></div>
            <div className="space-y-2"><Label>السبب</Label><Input className="rounded-xl h-12" value={newWithdrawal.reason} onChange={(e) => setNewWithdrawal({ ...newWithdrawal, reason: e.target.value })} /></div>
            <DialogFooter className="pt-4"><Button type="submit" className="w-full rounded-xl h-12 bg-red-600 hover:bg-red-700 font-bold" disabled={isLoading}>تسجيل السحب</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showSuccessMessage} onOpenChange={setShowSuccessMessage}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="flex items-center gap-2 text-emerald-600"><CheckCircle className="w-6 h-6" /> تم إنشاء الموظف بنجاح</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-3">
              <div className="p-4 bg-slate-50 rounded-xl flex items-center justify-between border border-slate-100">
                <div><div className="text-sm text-slate-500 font-medium">رقم الموظف</div><div className="font-bold text-lg ltr text-slate-800">{createdCredentials?.employeeId || "-"}</div></div>
                <Button variant="ghost" size="sm" className="hover:text-[#D4AF37] hover:bg-[#D4AF37]/10" onClick={() => createdCredentials?.employeeId && copyToClipboard(createdCredentials.employeeId, "employeeId")}>{copiedField === "employeeId" ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5" />}</Button>
              </div>
              <div className="p-4 bg-slate-50 rounded-xl flex items-center justify-between border border-slate-100">
                <div><div className="text-sm text-slate-500 font-medium">PIN</div><div className="font-bold text-lg ltr text-slate-800">{createdCredentials?.pin || "-"}</div></div>
                <Button variant="ghost" size="sm" className="hover:text-[#D4AF37] hover:bg-[#D4AF37]/10" onClick={() => createdCredentials?.pin && copyToClipboard(createdCredentials.pin, "pin")}>{copiedField === "pin" ? <Check className="w-5 h-5 text-emerald-600" /> : <Copy className="w-5 h-5" />}</Button>
              </div>
              <Alert className="bg-amber-50 border-amber-200 rounded-xl"><AlertCircle className="h-4 w-4 text-amber-600" /><AlertDescription className="text-amber-800 text-xs font-medium">* يُفضّل تسليم رقم الموظف + PIN للموظف. وسيُطلب منه تغيير الـ PIN عند أول دخول.</AlertDescription></Alert>
            </div>
            <DialogFooter><Button onClick={closeSuccessDialog} className="w-full rounded-xl h-12 bg-slate-900 text-[#D4AF37]">تم</Button></DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showLeaveQuotaDialog} onOpenChange={setShowLeaveQuotaDialog}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">تحديد رصيد الإجازات السنوي</DialogTitle><DialogDescription>للموظف: <span className="font-bold text-[#B8860B]">{quotaEmployee ? (quotaEmployee as any).name : ""}</span></DialogDescription></DialogHeader>
          <form onSubmit={async (e) => {
            e.preventDefault();
            if (!quotaEmployee?.uid) return;
            const n = Number(quotaDays);
            if (!Number.isFinite(n) || n < 0 || n > 365) { setError("الرجاء إدخال رقم صحيح (0 - 365)"); return; }
            setSavingQuota(true); setError(null); setSuccess(null);
            try {
              await updateDoc(doc(db, "users", quotaEmployee.uid), { annualLeaveDays: Math.floor(n) });
              setSuccess("تم التحديث بنجاح"); setShowLeaveQuotaDialog(false); fetchEmployees();
            } catch (err: any) { setError(err?.message); } finally { setSavingQuota(false); }
          }} className="space-y-4">
            <div className="space-y-2"><Label>عدد أيام الإجازة السنوي (0 - 365)</Label><Input type="number" min={0} max={365} value={quotaDays} onChange={(e) => setQuotaDays(e.target.value)} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" required /></div>
            <DialogFooter className="flex gap-3"><Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowLeaveQuotaDialog(false)}>إلغاء</Button><Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 text-[#D4AF37]" disabled={savingQuota}>حفظ</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showResetPinDialog} onOpenChange={(open) => { if (!open) setResetPinResult(null); setShowResetPinDialog(open); }}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">إعادة تعيين كلمة المرور (PIN)</DialogTitle><DialogDescription>للموظف: <span className="font-bold text-[#B8860B]">{selectedEmployee?.name}</span></DialogDescription></DialogHeader>
          {resetPinResult ? (
            <div className="space-y-4 mt-2">
              <Alert className="bg-emerald-50 border-emerald-200 rounded-xl"><CheckCircle className="h-5 w-5 text-emerald-600" /><AlertDescription className="text-emerald-700 font-medium">تم التغيير بنجاح!</AlertDescription></Alert>
              <div className="p-6 bg-slate-50 rounded-xl text-center border border-slate-100">
                <div className="text-sm text-slate-500 font-medium mb-3">كلمة المرور (PIN) الجديدة هي:</div>
                <div className="text-4xl font-black tracking-widest ltr text-slate-800">{resetPinResult}</div>
              </div>
              <DialogFooter><Button onClick={() => setShowResetPinDialog(false)} className="w-full rounded-xl h-12 bg-slate-900 text-[#D4AF37]">تم</Button></DialogFooter>
            </div>
          ) : (
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedEmployee) return;
              const pin = resetPinValue.trim();
              if (pin.length < 3) { setError("الـ PIN يجب أن يكون 3 أرقام أو أكثر"); return; }
              setIsResettingPin(true); setError(null);
              try {
                const pinHash = await sha256Hex(pin);
                await updateDoc(doc(db, "users", selectedEmployee.uid), { pinHash, mustChangePin: true, updatedAt: serverTimestamp() });
                setResetPinResult(pin); setSuccess("تم تغيير كلمة المرور بنجاح");
              } catch (err: any) { setError(err?.message); } finally { setIsResettingPin(false); }
            }} className="space-y-4">
              <div className="space-y-2"><Label>الـ PIN الجديد (3 أرقام على الأقل)</Label><Input value={resetPinValue} onChange={(e) => setResetPinValue(e.target.value)} className="text-center text-2xl tracking-widest ltr h-14 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" placeholder="•••" required /></div>
              <DialogFooter className="flex gap-3"><Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowResetPinDialog(false)}>إلغاء</Button><Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 text-[#D4AF37]" disabled={isResettingPin}>حفظ كلمة المرور</Button></DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showEditSalaryDialog} onOpenChange={setShowEditSalaryDialog}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800 flex items-center gap-2"><Edit3 className="w-5 h-5 text-[#D4AF37]" /> تعديل الراتب والأجور</DialogTitle><DialogDescription>تعديل رواتب الموظف: <span className="font-bold text-[#B8860B]">{selectedEmployee?.name}</span></DialogDescription></DialogHeader>
          <form onSubmit={async (e) => {
            e.preventDefault();
            if (!selectedEmployee) return;
            const ms = Number(editSalaryForm.monthlySalary); const ot = Number(editSalaryForm.overtimeRate);
            if (!Number.isFinite(ms) || ms < 0) { setError("الراتب الشهري غير صحيح"); return; }
            if (!Number.isFinite(ot) || ot <= 0) { setError("إدخال الأجر بالساعة إجباري"); return; }
            setIsSavingSalary(true); setError(null); setSuccess(null);
            try {
              await updateDoc(doc(db, "users", selectedEmployee.uid), { monthlySalary: ms, overtimeRate: ot, updatedAt: serverTimestamp() });
              setSuccess("تم تحديث الرواتب بنجاح ✅"); setShowEditSalaryDialog(false); fetchEmployees();
            } catch (err: any) { setError(err?.message); } finally { setIsSavingSalary(false); }
          }} className="space-y-4">
            <div className="space-y-2"><Label>الراتب الشهري (اختياري) (₪)</Label><Input type="number" value={editSalaryForm.monthlySalary} onChange={(e) => setEditSalaryForm({ ...editSalaryForm, monthlySalary: e.target.value })} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" /></div>
            <div className="space-y-2"><Label>الأجر بالساعة (₪) *</Label><Input type="number" value={editSalaryForm.overtimeRate} onChange={(e) => setEditSalaryForm({ ...editSalaryForm, overtimeRate: e.target.value })} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" required /></div>
            <DialogFooter className="flex gap-3"><Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowEditSalaryDialog(false)}>إلغاء</Button><Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 text-[#D4AF37]" disabled={isSavingSalary}>حفظ التعديلات</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showEditAttendanceDialog} onOpenChange={setShowEditAttendanceDialog}>
        <DialogContent dir="rtl" className="rounded-2xl">
          <DialogHeader><DialogTitle className="text-slate-800">تصحيح سجل الدوام</DialogTitle><DialogDescription>تعديل سجل يوم: <span className="font-bold text-[#B8860B]">{editingRecord ? formatDate(editingRecord.date) : ""}</span></DialogDescription></DialogHeader>
          <form onSubmit={handleEditAttendance} className="space-y-4">
            <div className="space-y-2">
              <Label>الحالة</Label>
              <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value as AttendanceStatus })} className="w-full p-3 border border-slate-200 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 bg-white">
                <option value="present">حاضر</option>
                <option value="pending_off_site">خارجي (معلق)</option>
                <option value="absent">غائب</option>
              </select>
            </div>
            {editForm.status !== "absent" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2"><Label>وقت الدخول</Label><Input type="time" value={editForm.checkIn} onChange={(e) => setEditForm({ ...editForm, checkIn: e.target.value })} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" /></div>
                <div className="space-y-2"><Label>وقت الخروج</Label><Input type="time" value={editForm.checkOut} onChange={(e) => setEditForm({ ...editForm, checkOut: e.target.value })} className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" /></div>
              </div>
            )}
            <div className="space-y-2"><Label>سبب التعديل</Label><Input value={editForm.reason} onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })} placeholder="مثال: نسي تسجيل الدخول..." className="h-12 rounded-xl focus:border-[#D4AF37] focus:ring-[#D4AF37]/20" /></div>
            <DialogFooter className="flex gap-3"><Button type="button" variant="outline" className="flex-1 rounded-xl h-12" onClick={() => setShowEditAttendanceDialog(false)}>إلغاء</Button><Button type="submit" className="flex-1 rounded-xl h-12 bg-slate-900 text-[#D4AF37]" disabled={isLoading}>حفظ التعديل</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showEmployeeDetailsDialog} onOpenChange={setShowEmployeeDetailsDialog}>
        <DialogContent dir="rtl" className="!w-[98vw] sm:!w-[96vw] md:!w-[94vw] lg:!w-[92vw] xl:!w-[90vw] !max-w-none max-h-[92vh] overflow-auto rounded-2xl bg-slate-50">
          <DialogHeader><DialogTitle className="text-xl text-slate-800">تقرير الموظف: <span className="text-[#B8860B]">{(selectedEmployee as any)?.name}</span></DialogTitle></DialogHeader>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-2">
            <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-100 flex justify-between items-center"><div className="text-sm font-medium text-slate-500">رقم الموظف (ID)</div><div className="font-bold ltr text-slate-800">{(selectedEmployee as any)?.employeeId}</div></div>
            <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-100 flex justify-between items-center"><div className="text-sm font-medium text-slate-500">الأجر بالساعة</div><div className="font-bold text-[#D4AF37]">{(selectedEmployee as any)?.overtimeRate} ₪</div></div>
            <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-100 flex justify-between items-center">
              <div className="text-sm font-medium text-slate-500">رصيد الإجازات</div>
              {(() => {
                const info = getLeaveInfo(selectedEmployee);
                return (
                  <div className="font-bold text-blue-600">
                    {info.remaining} <span className="text-xs text-slate-400 font-normal">من {info.quota} <span className="text-red-400">(استهلك {info.used})</span></span>
                  </div>
                );
              })()}
            </div>
            <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-100 flex items-center gap-2">
                <Select value={String(detailsYear)} onValueChange={(v) => { const y = Number(v); setDetailsYear(y); if (selectedEmployee) fetchEmployeeMonthDetails((selectedEmployee as any).employeeId, y, detailsMonth); }}><SelectTrigger className="flex-1 h-9 rounded-lg font-medium border-slate-200"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="2024">2024</SelectItem><SelectItem value="2025">2025</SelectItem><SelectItem value="2026">2026</SelectItem></SelectContent></Select>
                <Select value={String(detailsMonth)} onValueChange={(v) => { const m = Number(v); setDetailsMonth(m); if (selectedEmployee) fetchEmployeeMonthDetails((selectedEmployee as any).employeeId, detailsYear, m); }}><SelectTrigger className="flex-1 h-9 rounded-lg font-medium border-slate-200"><SelectValue /></SelectTrigger><SelectContent>{MONTH_NAMES.map((m,i)=>(<SelectItem key={i} value={String(i)}>{m}</SelectItem>))}</SelectContent></Select>
            </div>
          </div>

          {detailsLoading ? (<div className="py-20 text-center text-slate-400 font-medium animate-pulse">جاري تحميل التقويم...</div>) : (
             <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mt-6">
               <div className="lg:col-span-3 space-y-6">
                 <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="p-4 bg-white border border-slate-100 shadow-sm rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-1">أيام الحضور</div><div className="text-xl font-black text-emerald-600">{detailsMonthlyStats.presentDays}</div></div>
                    <div className="p-4 bg-white border border-slate-100 shadow-sm rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-1">ساعات الإضافي</div><div className="text-xl font-black text-[#B8860B]">{detailsMonthlyStats.overtimeHours.toFixed(2)} س <span className="text-sm font-medium">{formatHoursMinutes(detailsMonthlyStats.overtimeHours)}</span></div></div>
                    <div className="p-4 bg-white border border-slate-100 shadow-sm rounded-xl text-center"><div className="text-xs font-semibold text-slate-500 mb-1">الراتب المستحق</div><div className="text-xl font-black text-slate-800">{detailsMonthlyStats.salary.toFixed(2)} ₪</div></div>
                    <div className="p-4 bg-gradient-to-br from-[#D4AF37]/10 to-transparent border border-[#D4AF37]/20 shadow-sm rounded-xl text-center"><div className="text-xs font-bold text-[#B8860B] mb-1">الصافي المقدر</div><div className="text-xl font-black text-slate-900">{detailsMonthlyStats.net.toFixed(2)} ₪</div></div>
                 </div>

                 <div className="bg-white border border-slate-100 shadow-sm rounded-2xl p-5">
                    <h3 className="font-bold text-lg mb-4 text-slate-800 flex items-center gap-2"><Calendar className="w-5 h-5 text-[#D4AF37]"/> تقويم الحضور - {MONTH_NAMES[detailsMonth]}</h3>
                    <div className="grid grid-cols-7 gap-1 sm:gap-2">
                      {DAY_NAMES_SHORT.map((d) => (<div key={d} className="text-center text-xs font-bold text-slate-400 py-1">{d}</div>))}
                      {Array.from({ length: (detailsCalendarDays as any)._firstDow || 0 }).map((_, i) => (<div key={`empty-${i}`} className="p-2 border border-transparent" />))}
                      {detailsCalendarDays.map((day) => {
                        const record = detailsMonthlyAttendance.find((r) => r.date === day.date);
                        return (
                          <div key={day.date} onClick={() => { if (record) openEditDialog(record); else openEditDialog({ employeeId: (selectedEmployee as any)?.employeeId, date: day.date, status: "absent", checkIn: null, checkOut: null, totalHours: 0, regularHours: 0, overtimeHours: 0, weightedHours: 0, createdAt: new Date() } as any); }} className={`relative flex flex-col p-1.5 sm:p-2 min-h-[90px] border rounded-xl text-sm transition-all cursor-pointer hover:border-[#D4AF37]/50 hover:shadow-md ${day.isToday ? "border-[#D4AF37] bg-[#D4AF37]/5 ring-1 ring-[#D4AF37]/20" : "border-slate-100"} ${day.isWeekend && !record ? "bg-slate-50" : "bg-white"}`}>
                            <div className="flex justify-between items-start mb-1">
                              <span className={`font-bold text-xs sm:text-sm ${day.isToday ? "text-[#B8860B]" : "text-slate-600"}`}>{day.day}</span>
                              {day.status === "present" && <CheckCircle className="w-4 h-4 text-emerald-500" />}
                              {day.status === "absent" && <XCircle className="w-4 h-4 text-red-400" />}
                              {(day.status as string) === "pending_off_site" && <Briefcase className="w-4 h-4 text-amber-500" />}
                            </div>
                            {record ? (
                                <div className="mt-auto space-y-1.5 text-[10px] sm:text-[11px] leading-tight">
                                  <div className="flex justify-between w-full text-slate-500 font-medium">{record.checkIn && <span>{formatTime(record.checkIn)}</span>}{record.checkOut && <span>{formatTime(record.checkOut)}</span>}</div>
                                  {day.overtimeHours > 0 && (<div className="flex justify-center font-bold text-slate-900 bg-[#D4AF37]/20 border border-[#D4AF37]/30 rounded-[4px] py-0.5 px-1 flex-col items-center"><span dir="ltr">{day.overtimeHours.toFixed(2)} س</span><span className="text-[8px] font-medium text-[#B8860B]">{formatHoursMinutes(day.overtimeHours)}</span></div>)}
                                </div>
                            ) : (<div className="mt-auto text-[10px] text-slate-300 text-center">-</div>)}
                          </div>
                        );
                      })}
                    </div>
                 </div>
               </div>

               <div className="space-y-4">
                 <Button className="w-full rounded-xl h-12 bg-red-50 text-red-600 hover:bg-red-100 font-bold" onClick={() => { setShowEmployeeDetailsDialog(false); setShowWithdrawalDialog(true); }}><Wallet className="w-5 h-5 ml-2" /> تسجيل سحب نقدي</Button>
                 <div className="bg-white border border-slate-100 shadow-sm rounded-2xl overflow-hidden">
                   <div className="bg-slate-50 p-4 border-b border-slate-100 font-bold text-slate-800 flex justify-between items-center"><span>آخر السحوبات</span><Badge variant="secondary" className="bg-slate-200">{employeeWithdrawals.length}</Badge></div>
                   <div className="max-h-[350px] overflow-y-auto">
                      {employeeWithdrawals.length === 0 ? (<div className="p-6 text-center text-sm font-medium text-slate-400">لا يوجد سحوبات</div>) : (
                        <div className="divide-y divide-slate-100">
                          {employeeWithdrawals.map((w) => (
                            <div key={w.id} className="p-4 hover:bg-slate-50 transition-colors">
                              <div className="flex justify-between items-start mb-1"><span className="font-black text-red-500"><span dir="ltr">{w.amount}</span> ₪</span><Button variant="ghost" size="icon" className="h-6 w-6 text-slate-400 hover:text-red-500 hover:bg-red-50" onClick={() => { if(confirm('متأكد من حذف السحب؟')) { deleteWithdrawal(w.id); fetchEmployeeDetails((selectedEmployee as any).uid); fetchEmployeeMonthDetails((selectedEmployee as any).employeeId, detailsYear, detailsMonth); } }}><Trash2 className="w-4 h-4" /></Button></div>
                              <div className="text-xs text-slate-600 font-medium">{w.reason || 'سحب نقدي'}</div>
                              <div className="text-[10px] text-slate-400 mt-1">{w.date ? w.date.toLocaleDateString("ar-PS") : ""}</div>
                            </div>
                          ))}
                        </div>
                      )}
                   </div>
                 </div>
               </div>
             </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}