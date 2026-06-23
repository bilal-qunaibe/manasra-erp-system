import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  waitForPendingWrites,
  orderBy,
  onSnapshot
} from "firebase/firestore";
import { db } from "@/firebase";

import type { Attendance, AttendanceStatus, LeaveRequest, Withdrawal } from "@/types";

// =====================
// Helpers
// =====================

const toDate = (v: any): Date | null => {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v?.toDate === "function") {
    const d = v.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

// الوردية تتجدد الساعة 4:00 فجراً
const todayISO = (): string => {
  const now = new Date();
  if (now.getHours() < 4) {
    now.setDate(now.getDate() - 1);
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const parseYmdToUTCDate = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map((x) => Number(x));
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
};

const diffDaysInclusiveUTC = (fromYmd: string, toYmd: string): number => {
  const a = parseYmdToUTCDate(fromYmd);
  const b = parseYmdToUTCDate(toYmd);
  const ms = b.getTime() - a.getTime();
  const days = Math.floor(ms / (1000 * 60 * 60 * 24));
  return days + 1; 
};

const clampRange = (fromYmd: string, toYmd: string): { from: string; to: string } => {
  const a = parseYmdToUTCDate(fromYmd);
  const b = parseYmdToUTCDate(toYmd);
  if (b.getTime() < a.getTime()) return { from: toYmd, to: fromYmd };
  return { from: fromYmd, to: toYmd };
};

// حساب ساعات الإضافي
const calcOvertimeHours = (checkInD: Date | null, checkOutD: Date | null) => {
  if (!checkInD || !checkOutD) return 0;
  const startMs = checkInD.getTime();
  const endMs = checkOutD.getTime();
  if (endMs <= startMs) return 0;
  let totalOverlapMs = 0;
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
    totalOverlapMs += getDayOverlap(iterDay);
    iterDay.setDate(iterDay.getDate() + 1);
  }
  return Math.max(0, totalOverlapMs / (1000 * 60 * 60));
};

const normalizeAttendanceDoc = (id: string, data: any): Attendance => {
  const ci = toDate(data.checkIn);
  const co = toDate(data.checkOut);
  return {
    id,
    employeeId: data.employeeId,
    date: data.date,
    status: data.status as AttendanceStatus,
    checkIn: ci,
    checkOut: co,
    overtimeHours: Number(data.overtimeHours || 0), 
    regularHours: 0,
    weightedHours: 0,
    totalHours: Number(data.overtimeHours || 0),
    editedBy: data.editedBy,
    editedAt: toDate(data.editedAt) || undefined,
    editReason: data.editReason,
    createdAt: toDate(data.createdAt) || new Date(),
  };
};

// =====================
// Attendance Queries
// =====================
export const getTodayAttendance = async (employeeId: string): Promise<Attendance | null> => {
  const date = todayISO();
  const qRef = query(
    collection(db, "attendance"),
    where("employeeId", "==", employeeId),
    where("date", "==", date),
    limit(1)
  );
  const snap = await getDocs(qRef);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return normalizeAttendanceDoc(d.id, d.data());
};

export const getMonthlyAttendance = async (employeeId: string, year: number, month: number): Promise<Attendance[]> => {
  const start = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const endDate = new Date(year, month + 1, 0).getDate();
  const end = `${year}-${String(month + 1).padStart(2, "0")}-${String(endDate).padStart(2, "0")}`;
  const qRef = query(
    collection(db, "attendance"),
    where("employeeId", "==", employeeId),
    where("date", ">=", start),
    where("date", "<=", end)
  );
  const snap = await getDocs(qRef);
  const list = snap.docs.map((d) => normalizeAttendanceDoc(d.id, d.data()));
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return list;
};

export const getAllAttendanceForEmployee = async (employeeId: string): Promise<Attendance[]> => {
  const qRef = query(collection(db, "attendance"), where("employeeId", "==", employeeId));
  const snap = await getDocs(qRef);
  const list = snap.docs.map((d) => normalizeAttendanceDoc(d.id, d.data()));
  list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return list;
};

export const getMonthlyAttendanceForAll = async (year: number, month: number): Promise<any[]> => {
  const start = `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const endDate = new Date(year, month + 1, 0).getDate();
  const end = `${year}-${String(month + 1).padStart(2, "0")}-${String(endDate).padStart(2, "0")}`;
  const qRef = query(collection(db, "attendance"), where("date", ">=", start), where("date", "<=", end));
  const snap = await getDocs(qRef);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
};

export const checkIn = async (employeeId: string): Promise<void> => {
  const date = todayISO();
  const existing = await getTodayAttendance(employeeId);
  if (existing) throw new Error("تم تسجيل حالة لهذه الوردية مسبقًا");
  const now = new Date();
  await addDoc(collection(db, "attendance"), {
    employeeId, date, status: "present", checkIn: now, checkOut: null, overtimeHours: 0, totalHours: 0, createdAt: serverTimestamp(),
  });
  await waitForPendingWrites(db);
};

export const checkOut = async (employeeId: string): Promise<void> => {
  const record = await getTodayAttendance(employeeId);
  if (!record?.id) throw new Error("لا يوجد تسجيل دخول في هذه الوردية");
  const now = new Date();
  const overtime = calcOvertimeHours(record.checkIn, now);
  await updateDoc(doc(db, "attendance", record.id), {
    checkOut: now, overtimeHours: overtime, totalHours: overtime,
  });
  await waitForPendingWrites(db);
};

export const markAbsent = async (employeeId: string): Promise<void> => {
  const date = todayISO();
  const existing = await getTodayAttendance(employeeId);
  if (existing) throw new Error("تم تسجيل حالة لهذه الوردية مسبقًا");
  await addDoc(collection(db, "attendance"), {
    employeeId, date, status: "absent", checkIn: null, checkOut: null, overtimeHours: 0, totalHours: 0, createdAt: serverTimestamp(),
  });
  await waitForPendingWrites(db);
};

export const editAttendance = async (
  attendanceId: string,
  status: AttendanceStatus,
  checkInTime: string | null,
  checkOutTime: string | null,
  reason: string,
  managerId: string
): Promise<void> => {
  const ref = doc(db, "attendance", attendanceId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error("سجل الحضور غير موجود");
  const data: any = snap.data();
  const dateStr: string = data.date;
  const makeDate = (hhmm: string | null): Date | null => {
    if (!hhmm) return null;
    const [hh, mm] = hhmm.split(":").map((x) => Number(x));
    const d = new Date(dateStr);
    if (hh < 4) d.setDate(d.getDate() + 1);
    d.setHours(hh, mm, 0, 0);
    return d;
  };
  const inD = status === "absent" ? null : makeDate(checkInTime);
  const outD = status === "absent" ? null : makeDate(checkOutTime);
  const overtime = calcOvertimeHours(inD, outD);
  await updateDoc(ref, {
    status, checkIn: inD, checkOut: outD, overtimeHours: overtime, totalHours: overtime, editedBy: managerId, editedAt: serverTimestamp(), editReason: reason,
  });
  await waitForPendingWrites(db);
};

// =====================
// Withdrawals
// =====================
export const addWithdrawal = async (employeeId: string, amount: number, reason: string, approvedBy: string): Promise<void> => {
  await addDoc(collection(db, "withdrawals"), {
    employeeId, amount, reason: reason || "", approvedBy: approvedBy || "", date: new Date(), createdAt: serverTimestamp(),
  });
  await waitForPendingWrites(db);
};

export const deleteWithdrawal = async (withdrawalId: string): Promise<void> => {
  await deleteDoc(doc(db, "withdrawals", withdrawalId));
  await waitForPendingWrites(db);
};

// =====================
// Leave Requests
// =====================

// دالة جلب الرصيد السنوي للموظف
const getAnnualLeaveTotalForEmployee = async (employeeId: string): Promise<number> => {
  const qRef = query(collection(db, "users"), where("employeeId", "==", employeeId), limit(1));
  const snap = await getDocs(qRef);
  if (!snap.empty) {
    const data: any = snap.docs[0].data();
    return Number(data?.annualLeaveDays || 0);
  }
  return 0;
};

// دالة حساب عدد الأيام المستهلكة (للموظف عند تقديم الطلب)
const countApprovedLeavesForYear = async (employeeId: string, year: number): Promise<number> => {
  const qRef = query(
    collection(db, "leave_requests"), 
    where("employeeId", "==", employeeId),
    where("status", "==", "approved")
  );
  const snap = await getDocs(qRef);
  let count = 0;
  snap.docs.forEach((d) => {
    const data: any = d.data();
    const createdAt = toDate(data.createdAt);
    if (createdAt && createdAt.getFullYear() === year) {
        if (Number(data.daysCount) > 0) {
            count += Number(data.daysCount);
        } else if (data.dateFrom && data.dateTo) {
            count += Math.max(1, diffDaysInclusiveUTC(data.dateFrom, data.dateTo));
        }
    }
  });
  return count;
};

export const submitLeaveRequest = async (
  employeeId: string, employeeName: string, employeeEmail: string, dateFrom: string, reason: string, options?: any
): Promise<void> => {
  const dateToRaw = options?.dateTo ?? dateFrom;
  const range = clampRange(dateFrom, dateToRaw);
  const type = options?.type || (reason.startsWith("[طلب غياب]") ? "absence" : "leave");
  const today = todayISO();

  if (type === "leave") {
    if (range.from <= today) throw new Error("يجب اختيار تاريخ يبدأ من الغد.");
    const year = new Date().getFullYear();
    const total = await getAnnualLeaveTotalForEmployee(employeeId);
    const used = await countApprovedLeavesForYear(employeeId, year);
    const remaining = total - used;
    const requestedDays = diffDaysInclusiveUTC(range.from, range.to);
    if (remaining <= 0) throw new Error("رصيد الإجازات المتبقي = 0.");
    if (requestedDays > remaining) throw new Error(`رصيدك ${remaining} يوم فقط.`);
  }

  const daysCount = diffDaysInclusiveUTC(range.from, range.to);
  await addDoc(collection(db, "leave_requests"), { 
    employeeId, employeeName, employeeEmail, date: range.from, dateFrom: range.from, dateTo: range.to,
    daysCount, type, reason, status: "pending", createdAt: serverTimestamp(),
  });
  await waitForPendingWrites(db);
};

// =====================
// Hooks (Real-time)
// =====================

export const useLeaveRequests = (employeeId?: string) => {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(() => {
    const base = collection(db, "leave_requests"); 
    const qRef = employeeId ? query(base, where("employeeId", "==", employeeId)) : query(base, orderBy("createdAt", "desc"));

    return onSnapshot(qRef, (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
        createdAt: toDate(d.data().createdAt) || new Date(),
      })) as any;
      setRequests(list);
      setLoading(false);
    });
  }, [employeeId]);

  useEffect(() => {
    const unsub = refresh();
    return () => unsub();
  }, [refresh]);

  return { requests, loading, refresh };
};

export const useAttendance = (employeeId?: string) => {
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    if (!employeeId) return () => {};
    const qRef = query(collection(db, "attendance"), where("employeeId", "==", employeeId));
    return onSnapshot(qRef, (snapshot) => {
      const list = snapshot.docs.map((d) => normalizeAttendanceDoc(d.id, d.data()));
      list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      setAttendance(list);
      setLoading(false);
    });
  }, [employeeId]);
  useEffect(() => { const unsub = refresh(); return () => unsub(); }, [refresh]);
  return { attendance, loading, refresh };
};

export const useAllAttendance = (date: string) => {
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    const qRef = query(collection(db, "attendance"), where("date", "==", date));
    return onSnapshot(qRef, (snapshot) => {
      setAttendance(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
  }, [date]);
  useEffect(() => { const unsub = refresh(); return () => unsub(); }, [refresh]);
  return { attendance, loading, refresh };
};

export const useWithdrawals = (employeeId?: string) => {
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    const base = collection(db, "withdrawals");
    const qRef = employeeId ? query(base, where("employeeId", "==", employeeId)) : query(base, orderBy("createdAt", "desc"));
    return onSnapshot(qRef, (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id, ...d.data(), date: toDate(d.data().date) || new Date(),
      })) as any;
      setWithdrawals(list);
      setLoading(false);
    });
  }, [employeeId]);
  useEffect(() => { const unsub = refresh(); return () => unsub(); }, [refresh]);
  return { withdrawals, loading, refresh };
};

export const useNotifications = (employeeId?: string) => {
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    if (!employeeId) return () => {};
    const qRef = query(
      collection(db, "notifications"), 
      where("targetRole", "==", "employee"), 
      where("employeeId", "==", employeeId),
      limit(20)
    );
    return onSnapshot(qRef, (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id, ...d.data(), createdAt: toDate(d.data().createdAt) || new Date(),
      }));
      list.sort((a: any, b: any) => b.createdAt.getTime() - a.createdAt.getTime());
      setNotifications(list);
      setLoading(false);
    });
  }, [employeeId]);
  useEffect(() => { const unsub = refresh(); return () => unsub(); }, [refresh]);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const markAsRead = async (id: string) => { await updateDoc(doc(db, "notifications", id), { read: true }); };
  return { notifications, loading, refresh, unreadCount, markAsRead };
};