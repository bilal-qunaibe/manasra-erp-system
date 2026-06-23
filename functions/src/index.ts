import { onCall, HttpsError } from "firebase-functions/v2/https";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

initializeApp();

type CreateEmployeePayload = {
  email: string;
  password: string;
  name: string;
  hourlyRate: number;
};

type DeleteEmployeePayload = {
  uid: string;
};

const REGION = "us-central1";

async function assertAdmin(request: any) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "لازم تسجل دخول كأدمن.");
  }

  const db = getFirestore();
  const adminUid = request.auth.uid;

  const adminDoc = await db.collection("users").doc(adminUid).get();
  const isAdmin = adminDoc.exists && adminDoc.data()?.role === "admin";

  if (!isAdmin) {
    throw new HttpsError("permission-denied", "صلاحيات غير كافية (Admin فقط).");
  }

  return { db, adminUid };
}

// ✅ الاسم لازم يطابق اللي بالفرونت: "createEmployee"
export const createEmployee = onCall({ region: REGION }, async (request) => {
  const { db } = await assertAdmin(request);

  const data = request.data as Partial<CreateEmployeePayload>;
  const email = (data.email || "").trim().toLowerCase();
  const password = (data.password || "").trim();
  const name = (data.name || "").trim();
  const hourlyRate = Number(data.hourlyRate);

  if (!email || !password || !name || !Number.isFinite(hourlyRate)) {
    throw new HttpsError("invalid-argument", "بيانات ناقصة أو غير صحيحة.");
  }
  if (password.length < 6) {
    throw new HttpsError("invalid-argument", "كلمة السر لازم تكون 6 أحرف على الأقل.");
  }

  const auth = getAuth();

  // إذا الإيميل موجود مسبقاً → نرجع خطأ واضح
  try {
    await auth.getUserByEmail(email);
    throw new HttpsError("already-exists", "هذا الإيميل موجود مسبقاً.");
  } catch (e: any) {
    if (e?.code !== "auth/user-not-found" && e?.code !== "already-exists") {
      // أي خطأ غير متوقع
      throw new HttpsError("internal", e?.message || "خطأ أثناء فحص الإيميل");
    }
    if (e?.code === "already-exists") throw e;
  }

  const userRecord = await auth.createUser({
    email,
    password,
    displayName: name,
    disabled: false,
  });

  const uid = userRecord.uid;

  await db.collection("users").doc(uid).set(
    {
      email,
      name,
      role: "employee",
      hourlyRate,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { ok: true, uid };
});

// ✅ دالة الحذف اللي بتناديها من الفرونت: "deleteEmployee"
export const deleteEmployee = onCall({ region: REGION }, async (request) => {
  const { db, adminUid } = await assertAdmin(request);

  const data = request.data as Partial<DeleteEmployeePayload>;
  const uid = (data.uid || "").trim();

  if (!uid) {
    throw new HttpsError("invalid-argument", "uid مطلوب");
  }

  // حماية: لا تحذف نفسك
  if (uid === adminUid) {
    throw new HttpsError("failed-precondition", "لا يمكن حذف حسابك أنت كمدير.");
  }

  // تأكد أنه موظف
  const userRef = db.collection("users").doc(uid);
  const userSnap = await userRef.get();
  if (!userSnap.exists) {
    throw new HttpsError("not-found", "المستخدم غير موجود.");
  }

  const userData = userSnap.data();
  if (userData?.role === "admin") {
    throw new HttpsError("permission-denied", "لا يمكن حذف حساب مدير.");
  }

  // 1) حذف بيانات مرتبطة (attendance/withdrawals/leaveRequests/notifications)
  // حذف على دفعات لتجنب limits
  const deleteByEmployeeId = async (colName: string, field: string) => {
    const col = db.collection(colName);
    while (true) {
      const snap = await col.where(field, "==", uid).limit(200).get();
      if (snap.empty) break;

      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  };

  try {
    await deleteByEmployeeId("attendance", "employeeId");
    await deleteByEmployeeId("withdrawals", "employeeId");
    await deleteByEmployeeId("leaveRequests", "employeeId");
    await deleteByEmployeeId("notifications", "userId");
  } catch (e: any) {
    throw new HttpsError("internal", e?.message || "فشل حذف بيانات المستخدم من Firestore");
  }

  // 2) حذف وثيقة user نفسها
  try {
    await userRef.delete();
  } catch (e: any) {
    throw new HttpsError("internal", e?.message || "فشل حذف وثيقة المستخدم");
  }

  // 3) حذف المستخدم من Firebase Auth
  try {
    await getAuth().deleteUser(uid);
  } catch (e: any) {
    // لو المستخدم مش موجود في Auth لا توقف كل العملية
    if (e?.code !== "auth/user-not-found") {
      throw new HttpsError("internal", e?.message || "فشل حذف المستخدم من Auth");
    }
  }

  return { ok: true, message: "Deleted" };
});
