// أنواع البيانات الرئيسية للتطبيق

export type UserRole = 'admin' | 'employee';
export type AttendanceStatus = 'present' | 'absent' | 'on_leave';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';
export type NotificationType = 'leave_approved' | 'leave_rejected' | 'attendance_edited';

export interface User {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  hourlyRate: number;
  createdAt: Date;
}

export interface Attendance {
  id?: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  checkIn: Date | null;
  checkOut: Date | null;
  totalHours: number;
  regularHours: number;
  overtimeHours: number;
  weightedHours: number;
  // حقول التعديل (للأدمن فقط)
  editedBy?: string;
  editedAt?: Date;
  editReason?: string;
  createdAt: Date;
}

export interface Withdrawal {
  id?: string;
  employeeId: string;
  amount: number;
  date: Date;
  reason: string;
  approvedBy: string;
}

export interface LeaveRequest {
  id?: string;
  employeeId: string;
  employeeName: string;
  employeeEmail: string;
  date: string; // YYYY-MM-DD
  reason: string;
  status: LeaveStatus;
  managerNote?: string;
  createdAt: Date;
  updatedAt?: Date;
}

export interface Notification {
  id?: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  read: boolean;
  data?: Record<string, unknown>;
  createdAt: Date;
}

export interface PendingUser {
  id?: string;
  name: string;
  email: string;
  tempPassword: string;
  role: UserRole;
  active: boolean;
  hourlyRate: number;
  createdAt: Date;
}

export interface EmployeeStats {
  totalEmployees: number;
  presentToday: number;
  absentToday: number;
  notCheckedIn: number;
}

export interface MonthlySummary {
  totalHours: number;
  totalWeightedHours: number;
  regularHours: number;
  overtimeHours: number;
  totalSalary: number;
  totalWithdrawals: number;
  netAmount: number;
}

export interface MonthData {
  month: number;
  year: number;
  monthName: string;
  weightedHours: number;
  regularHours: number;
  overtimeHours: number;
  salary: number;
  withdrawals: number;
  net: number;
}

export interface EmployeeWithStats extends User {
  lastAttendance?: Attendance;
  monthlyHours?: number;
  monthlyWithdrawals?: number;
}

// نوع بيانات يوم في التقويم
export interface CalendarDay {
  date: string;
  day: number;
  status: AttendanceStatus | null;
  checkIn: Date | null;
  checkOut: Date | null;
  regularHours: number;
  overtimeHours: number;
  weightedHours: number;
  isToday: boolean;
  isWeekend: boolean;
}

// نوع بيانات نموذج تصحيح الدوام
export interface AttendanceEditForm {
  status: AttendanceStatus;
  checkIn: string; // HH:MM format
  checkOut: string; // HH:MM format
  reason: string;
}
