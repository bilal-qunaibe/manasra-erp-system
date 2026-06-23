import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signOut,
  signInWithEmailAndPassword,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db } from "@/firebase";

type Role = "admin" | "employee";

type AuthCtx = {
  firebaseUser: User | null;
  userData: any | null;
  role: Role | null;
  loading: boolean;
  userDataLoading: boolean;
  error: string | null;
  clearError: () => void;
  loginAdmin: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  loginEmployee: (employeeId: string, pin: string) => Promise<void>;
  logoutEmployee: () => Promise<void>;
  changeEmployeePin: (newPin: string) => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);
const EMP_SESSION_KEY = "emp_session_v1";

function friendlyAuthError(err: any): string {
  const code = String(err?.code || "");
  if (code.includes("auth/wrong-password")) return "كلمة المرور غير صحيحة.";
  if (code.includes("auth/user-not-found")) return "هذا الإيميل غير موجود.";
  if (code.includes("auth/invalid-credential")) return "بيانات الدخول غير صحيحة.";
  return err?.message || "حدث خطأ غير متوقع.";
}

function normalizeEmployeeId(raw: string): string {
  return String(raw || "").trim();
}

async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  const arr = Array.from(new Uint8Array(buf));
  return arr.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);
  const [userDataLoading, setUserDataLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const employeeDocIdRef = useRef<string | null>(null);
  const clearError = () => setError(null);

  const loadEmployeeSession = async () => {
    const raw = localStorage.getItem(EMP_SESSION_KEY);
    if (!raw) return false;
    try {
      const sess = JSON.parse(raw) as { employeeDocId: string; employeeId: string; pinHash: string };
      if (!sess?.employeeDocId || !sess?.pinHash) return false;
      setUserDataLoading(true);
      const ref = doc(db, "users", sess.employeeDocId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return false;
      const data = snap.data();
      if (!data?.active) return false;
      if (String(data?.pinHash || "") !== String(sess.pinHash || "")) return false;
      employeeDocIdRef.current = sess.employeeDocId;
      setUserData({ id: snap.id, ...data });
      setRole("employee");
      return true;
    } catch {
      return false;
    } finally {
      setUserDataLoading(false);
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setLoading(true);
      setError(null);
      try {
        if (u) {
          setUserDataLoading(true);
          setRole("admin");
          const ref = doc(db, "users", u.uid);
          const snap = await getDoc(ref);
          if (snap.exists()) {
            setUserData({ uid: u.uid, ...snap.data() });
          } else {
            const payload = {
              name: u.displayName || "",
              email: u.email || "",
              phone: u.phoneNumber || "",
              role: "admin",
              active: true,
              createdAt: serverTimestamp(),
            };
            await setDoc(ref, payload, { merge: true });
            setUserData({ uid: u.uid, ...payload });
          }
          localStorage.removeItem(EMP_SESSION_KEY);
          employeeDocIdRef.current = null;
          return;
        }
        setUserData(null);
        setRole(null);
        const ok = await loadEmployeeSession();
        if (!ok) {
          setUserData(null);
          setRole(null);
        }
      } catch (e: any) {
        setError(friendlyAuthError(e));
        setUserData(null);
        setRole(null);
      } finally {
        setLoading(false);
        setUserDataLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const loginAdmin = async (email: string, password: string) => {
    try {
      setError(null);
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e: any) {
      setError(friendlyAuthError(e));
      throw e;
    }
  };

  const loginEmployee = async (employeeIdRaw: string, pinRaw: string) => {
    try {
      setError(null);
      const employeeId = normalizeEmployeeId(employeeIdRaw);
      const pin = String(pinRaw || "").trim();
      if (!employeeId) throw new Error("رقم الموظف مطلوب.");
      if (!pin) throw new Error("PIN مطلوب.");
      if (auth.currentUser) {
        throw new Error("أنت مسجل كأدمن. اعمل Logout أولاً لتسجيل موظف.");
      }
      setUserDataLoading(true);
      const q = query(collection(db, "users"), where("employeeId", "==", employeeId), limit(1));
      const qs = await getDocs(q);
      if (qs.empty) throw new Error("رقم الموظف غير موجود.");
      const docSnap = qs.docs[0];
      const data = docSnap.data();
      if (!data?.active) throw new Error("هذا الحساب غير مفعل.");
      const pinHash = await sha256Hex(pin);
      if (String(data?.pinHash || "") !== pinHash) {
        throw new Error("PIN غير صحيح.");
      }
      localStorage.setItem(EMP_SESSION_KEY, JSON.stringify({ employeeDocId: docSnap.id, employeeId, pinHash }));
      employeeDocIdRef.current = docSnap.id;
      setUserData({ id: docSnap.id, ...data });
      setRole("employee");
    } catch (e: any) {
      setError(friendlyAuthError(e));
      throw e;
    } finally {
      setUserDataLoading(false);
      setLoading(false);
    }
  };

  const logoutEmployee = async () => {
    localStorage.removeItem(EMP_SESSION_KEY);
    employeeDocIdRef.current = null;
    setUserData(null);
    setRole(null);
  };

  const changeEmployeePin = async (newPinRaw: string) => {
    try {
      setError(null);
      if (role !== "employee") throw new Error("هذه العملية للموظفين فقط.");
      const docId = employeeDocIdRef.current;
      if (!docId) throw new Error("لا يوجد موظف مسجل.");
      const newPin = String(newPinRaw || "").trim();
      if (newPin.length < 4) throw new Error("PIN لازم يكون 4 أرقام أو أكثر.");
      const newHash = await sha256Hex(newPin);
      await updateDoc(doc(db, "users", docId), { pinHash: newHash, mustChangePin: false, updatedAt: serverTimestamp() });
      const raw = localStorage.getItem(EMP_SESSION_KEY);
      if (raw) {
        const sess = JSON.parse(raw);
        sess.pinHash = newHash;
        localStorage.setItem(EMP_SESSION_KEY, JSON.stringify(sess));
      }
      setUserData((prev: any) => (prev ? { ...prev, pinHash: newHash, mustChangePin: false } : prev));
    } catch (e: any) {
      setError(friendlyAuthError(e));
      throw e;
    }
  };

  const logout = async () => {
    if (auth.currentUser) {
      await signOut(auth);
    }
    await logoutEmployee();
  };

  const value = useMemo(
    () => ({ firebaseUser, userData, role, loading, userDataLoading, error, clearError, loginAdmin, loginEmployee, logoutEmployee, changeEmployeePin, logout }),
    [firebaseUser, userData, role, loading, userDataLoading, error]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used within AuthProvider");
  return v;
}