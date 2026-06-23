import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";

import { httpsCallable, getFunctions } from "firebase/functions";
import { collection, query, where, getDocs, updateDoc, doc, orderBy } from "firebase/firestore";
import { db } from "@/firebase";

import {
  Search,
  User,
  UserCheck,
  UserX,
  AlertCircle,
  CheckCircle,
  RefreshCw,
  ShieldAlert,
  Mail,
  DollarSign,
  Calendar,
  Trash2,
} from "lucide-react";
import type { User as UserType } from "@/types";

type DeleteEmployeePayload = { uid: string };
type DeleteEmployeeResult = { ok: boolean; message?: string };

export default function UserAccountsPanel(): React.ReactElement {
  const [employees, setEmployees] = useState<UserType[]>([]);
  const [filteredEmployees, setFilteredEmployees] = useState<UserType[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selectedEmployee, setSelectedEmployee] = useState<UserType | null>(null);
  const [showDetailsDialog, setShowDetailsDialog] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  // ✅ حذف حساب
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [employeeToDelete, setEmployeeToDelete] = useState<UserType | null>(null);

  // ✅ مهم جداً: نفس الريجن تبع Cloud Functions
  const functions = getFunctions(undefined, "us-central1");
  const deleteEmployeeFn = httpsCallable<DeleteEmployeePayload, DeleteEmployeeResult>(functions, "deleteEmployee");

  const fetchEmployees = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const q = query(collection(db, "users"), where("role", "==", "employee"), orderBy("createdAt", "desc"));
      const snapshot = await getDocs(q);

      const list: UserType[] = [];
      snapshot.forEach((docItem) => {
        const data: any = docItem.data();
        list.push({
          uid: docItem.id,
          name: data.name || "",
          email: data.email || "",
          role: data.role,
          active: data.active ?? true,
          hourlyRate: data.hourlyRate || 0,
          createdAt: data.createdAt?.toDate?.() || new Date(),
          // ✅ بدون UI: نخزّن رصيد الإجازات لو بدنا نستخدمه لاحقًا
          // @ts-ignore
          annualLeaveDays: typeof data.annualLeaveDays === "number" ? data.annualLeaveDays : (typeof data.annualLeaveDays === "string" ? Number(data.annualLeaveDays) : 0),
        } as any);
      });

      setEmployees(list);
      setFilteredEmployees(list);
    } catch (err) {
      console.error("خطأ في جلب الموظفين:", err);
      setError("حدث خطأ أثناء جلب قائمة الموظفين");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEmployees();
  }, [fetchEmployees]);

  useEffect(() => {
    const filtered = employees.filter(
      (emp) =>
        (emp.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (emp.email || "").toLowerCase().includes(searchQuery.toLowerCase())
    );
    setFilteredEmployees(filtered);
  }, [searchQuery, employees]);

  const toggleEmployeeStatus = async (employee: UserType): Promise<void> => {
    if (employee.role === "admin") {
      setError("لا يمكن تعطيل حساب المدير");
      return;
    }

    setIsUpdating(true);
    setError(null);
    setSuccess(null);

    try {
      const employeeRef = doc(db, "users", employee.uid);
      await updateDoc(employeeRef, { active: !employee.active });

      const updatedEmployees = employees.map((emp) =>
        emp.uid === employee.uid ? { ...emp, active: !emp.active } : emp
      );
      setEmployees(updatedEmployees);

      if (selectedEmployee?.uid === employee.uid) {
        setSelectedEmployee({ ...selectedEmployee, active: !selectedEmployee.active });
      }

      setSuccess(`تم ${employee.active ? "تعطيل" : "تفعيل"} حساب ${employee.name} بنجاح`);
    } catch (err) {
      console.error("خطأ في تحديث الحالة:", err);
      setError("حدث خطأ أثناء تحديث حالة الحساب");
    } finally {
      setIsUpdating(false);
    }
  };

  const showEmployeeDetails = (employee: UserType): void => {
    setSelectedEmployee(employee);
    setShowDetailsDialog(true);
  };

  const formatDate = (date: Date): string => {
    return date.toLocaleDateString("ar-PS", { year: "numeric", month: "long", day: "numeric" });
  };

  const openDeleteDialog = (employee: UserType): void => {
    if (employee.role === "admin") {
      setError("لا يمكن حذف حساب المدير");
      return;
    }
    setEmployeeToDelete(employee);
    setShowDeleteDialog(true);
  };

  const confirmDelete = async (): Promise<void> => {
    if (!employeeToDelete) return;

    setDeleting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await deleteEmployeeFn({ uid: employeeToDelete.uid });

      if (!res.data?.ok) {
        throw new Error(res.data?.message || "فشل حذف الحساب");
      }

      setSuccess(`تم حذف حساب ${employeeToDelete.name} وكل بياناته ✅`);
      setShowDeleteDialog(false);
      setEmployeeToDelete(null);

      if (selectedEmployee?.uid === employeeToDelete.uid) {
        setShowDetailsDialog(false);
        setSelectedEmployee(null);
      }

      await fetchEmployees();
    } catch (err: any) {
      console.error("Delete error:", err);

      const msg =
        err?.message ||
        err?.details ||
        (typeof err === "string" ? err : null) ||
        "حدث خطأ أثناء حذف الحساب";
      setError(msg);
    } finally {
      setDeleting(false);
    }
  };

  const stats = {
    total: employees.length,
    active: employees.filter((e) => e.active).length,
    inactive: employees.filter((e) => !e.active).length,
  };

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert className="bg-green-50 border-green-200">
          <CheckCircle className="h-4 w-4 text-green-600" />
          <AlertDescription className="text-green-700">{success}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <User className="w-4 h-4" />
              إجمالي الموظفين
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold">{stats.total}</span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-green-500" />
              الحسابات النشطة
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold text-green-600">{stats.active}</span>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
              <UserX className="w-4 h-4 text-red-500" />
              الحسابات المعطلة
            </CardTitle>
          </CardHeader>
          <CardContent>
            <span className="text-2xl font-bold text-red-600">{stats.inactive}</span>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>إدارة حسابات الموظفين</CardTitle>
            <CardDescription>تفعيل/تعطيل/حذف حسابات الموظفين</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={fetchEmployees} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </CardHeader>

        <CardContent>
          <div className="relative mb-4">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="البحث بالاسم أو البريد الإلكتروني..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pr-10"
            />
          </div>

          {loading ? (
            <div className="text-center py-8 text-muted-foreground">جاري التحميل...</div>
          ) : filteredEmployees.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              {searchQuery ? "لا توجد نتائج للبحث" : "لا يوجد موظفين"}
            </div>
          ) : (
            <div className="space-y-2">
              {filteredEmployees.map((employee) => (
                <div
                  key={employee.uid}
                  className={`flex items-center justify-between p-4 rounded-lg border ${
                    employee.active ? "bg-white" : "bg-slate-50"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center ${
                        employee.active ? "bg-green-100" : "bg-slate-200"
                      }`}
                    >
                      {employee.active ? (
                        <UserCheck className="w-5 h-5 text-green-600" />
                      ) : (
                        <UserX className="w-5 h-5 text-slate-500" />
                      )}
                    </div>
                    <div>
                      <div className={`font-medium ${!employee.active ? "text-slate-500" : ""}`}>{employee.name}</div>
                      <div className="text-sm text-muted-foreground">{employee.email}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Badge
                      variant={employee.active ? "default" : "secondary"}
                      className={employee.active ? "bg-green-500" : ""}
                    >
                      {employee.active ? "نشط" : "معطل"}
                    </Badge>

                    <div className="flex items-center gap-2">
                      <span className="text-sm text-muted-foreground">{employee.active ? "تعطيل" : "تفعيل"}</span>
                      <Switch
                        checked={employee.active}
                        onCheckedChange={() => toggleEmployeeStatus(employee)}
                        disabled={isUpdating || employee.role === "admin"}
                      />
                    </div>

                    <Button variant="ghost" size="sm" onClick={() => showEmployeeDetails(employee)}>
                      التفاصيل
                    </Button>

                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => openDeleteDialog(employee)}
                      disabled={employee.role === "admin" || isUpdating}
                    >
                      <Trash2 className="w-4 h-4 ml-1" />
                      حذف
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Alert className="bg-amber-50 border-amber-200">
        <ShieldAlert className="h-4 w-4 text-amber-600" />
        <AlertDescription className="text-amber-700">
          <strong>ملاحظة:</strong> تعطيل الحساب يمنع تسجيل الدخول فقط. حذف الحساب يحذف المستخدم من Firebase Auth + يحذف بياناته من Firestore (نهائي).
        </AlertDescription>
      </Alert>

      {/* تفاصيل الموظف */}
      <Dialog open={showDetailsDialog} onOpenChange={setShowDetailsDialog}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>تفاصيل الموظف</DialogTitle>
          </DialogHeader>

          {selectedEmployee && (
            <div className="space-y-4">
              <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-lg">
                <div
                  className={`w-16 h-16 rounded-full flex items-center justify-center ${
                    selectedEmployee.active ? "bg-green-100" : "bg-slate-200"
                  }`}
                >
                  {selectedEmployee.active ? (
                    <UserCheck className="w-8 h-8 text-green-600" />
                  ) : (
                    <UserX className="w-8 h-8 text-slate-500" />
                  )}
                </div>
                <div>
                  <h3 className="text-lg font-semibold">{selectedEmployee.name}</h3>
                  <Badge variant={selectedEmployee.active ? "default" : "secondary"}>
                    {selectedEmployee.active ? "نشط" : "معطل"}
                  </Badge>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-2 p-3 bg-slate-50 rounded">
                  <Mail className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">البريد الإلكتروني:</span>
                  <span className="font-medium">{selectedEmployee.email}</span>
                </div>

                <div className="flex items-center gap-2 p-3 bg-slate-50 rounded">
                  <DollarSign className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">الأجر بالساعة:</span>
                  <span className="font-medium">{selectedEmployee.hourlyRate} ₪</span>
                </div>

                <div className="flex items-center gap-2 p-3 bg-slate-50 rounded">
                  <Calendar className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">تاريخ الإنشاء:</span>
                  <span className="font-medium">{formatDate(selectedEmployee.createdAt)}</span>
                </div>

                <div className="flex items-center gap-2 p-3 bg-slate-50 rounded">
                  <User className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">معرف المستخدم:</span>
                  <span className="font-medium text-xs">{selectedEmployee.uid}</span>
                </div>
              </div>

              <div className="pt-2">
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={() => openDeleteDialog(selectedEmployee)}
                  disabled={selectedEmployee.role === "admin" || isUpdating}
                >
                  <Trash2 className="w-4 h-4 ml-2" />
                  حذف حساب الموظف نهائيًا
                </Button>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button onClick={() => setShowDetailsDialog(false)}>إغلاق</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* تأكيد الحذف */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle className="text-red-600">تأكيد حذف الحساب</DialogTitle>
            <DialogDescription>
              {employeeToDelete ? (
                <>
                  هل أنت متأكد أنك تريد حذف حساب <strong>{employeeToDelete.name}</strong>؟
                  <br />
                  هذا الإجراء <strong>نهائي</strong> وسيحذف الحساب وبياناته.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setShowDeleteDialog(false)} disabled={deleting}>
              لا
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete} disabled={deleting}>
              {deleting ? "جاري الحذف..." : "نعم، احذف"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
