/**
 * Cloud Functions for Attendance System
 * 
 * ⚠️ IMPORTANT: These functions require Firebase Blaze plan (paid)
 * The app works WITHOUT these functions using the free pendingUsers method
 * 
 * To deploy these functions:
 * 1. Upgrade to Blaze plan in Firebase Console
 * 2. Run: npm install
 * 3. Run: firebase deploy --only functions
 */

const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {initializeApp} = require("firebase-admin/app");
const {getFirestore} = require("firebase-admin/firestore");
const {getAuth} = require("firebase-admin/auth");

initializeApp();
const db = getFirestore();
const auth = getAuth();

/**
 * Create a new employee with automatic Firebase Auth user creation
 * Requires: Blaze plan
 * 
 * @param {Object} data - Employee data
 * @param {string} data.name - Employee name
 * @param {string} data.email - Employee email
 * @param {string} data.password - Temporary password
 * @param {number} data.hourlyRate - Hourly rate
 * @param {Object} context - Function context
 * @returns {Object} {uid: string, message: string}
 */
exports.createEmployee = onCall(async (request) => {
  // Verify caller is admin
  const callerUid = request.auth?.uid;
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "يجب تسجيل الدخول");
  }

  // Check if caller is admin
  const callerDoc = await db.collection("users").doc(callerUid).get();
  if (!callerDoc.exists || callerDoc.data().role !== "admin") {
    throw new HttpsError("permission-denied", "يجب أن تكون مديراً");
  }

  const {name, email, password, hourlyRate} = request.data;

  // Validate input
  if (!name || !email || !password) {
    throw new HttpsError("invalid-argument", "البيانات غير مكتملة");
  }

  try {
    // Create Firebase Auth user
    const userRecord = await auth.createUser({
      email: email,
      password: password,
      displayName: name,
    });

    // Create user document in Firestore
    await db.collection("users").doc(userRecord.uid).set({
      name: name,
      email: email,
      role: "employee",
      active: true,
      hourlyRate: hourlyRate || 0,
      createdAt: new Date(),
    });

    return {
      uid: userRecord.uid,
      message: "تم إنشاء الموظف بنجاح",
    };
  } catch (error) {
    console.error("Error creating employee:", error);
    throw new HttpsError("internal", `فشل إنشاء الموظف: ${error.message}`);
  }
});

/**
 * Delete an employee and their Auth account
 * Requires: Blaze plan
 */
exports.deleteEmployee = onCall(async (request) => {
  const callerUid = request.auth?.uid;
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "يجب تسجيل الدخول");
  }

  const callerDoc = await db.collection("users").doc(callerUid).get();
  if (!callerDoc.exists || callerDoc.data().role !== "admin") {
    throw new HttpsError("permission-denied", "يجب أن تكون مديراً");
  }

  const {employeeUid} = request.data;
  if (!employeeUid) {
    throw new HttpsError("invalid-argument", "معرف الموظف مطلوب");
  }

  try {
    // Delete Auth user
    await auth.deleteUser(employeeUid);
    
    // Delete Firestore document
    await db.collection("users").doc(employeeUid).delete();

    return {message: "تم حذف الموظف بنجاح"};
  } catch (error) {
    console.error("Error deleting employee:", error);
    throw new HttpsError("internal", `فشل حذف الموظف: ${error.message}`);
  }
});

/**
 * Get monthly attendance report for all employees
 * Requires: Blaze plan
 */
exports.getMonthlyReport = onCall(async (request) => {
  const callerUid = request.auth?.uid;
  if (!callerUid) {
    throw new HttpsError("unauthenticated", "يجب تسجيل الدخول");
  }

  const callerDoc = await db.collection("users").doc(callerUid).get();
  if (!callerDoc.exists || callerDoc.data().role !== "admin") {
    throw new HttpsError("permission-denied", "يجب أن تكون مديراً");
  }

  const {year, month} = request.data;
  
  try {
    const startDate = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const endDate = `${year}-${String(month + 1).padStart(2, '0')}-31`;

    const attendanceSnapshot = await db
      .collection("attendance")
      .where("date", ">=", startDate)
      .where("date", "<=", endDate)
      .get();

    const report = {};
    attendanceSnapshot.forEach((doc) => {
      const data = doc.data();
      if (!report[data.employeeId]) {
        report[data.employeeId] = {
          regularHours: 0,
          overtimeHours: 0,
          weightedHours: 0,
          presentDays: 0,
          absentDays: 0,
        };
      }
      
      if (data.status === "present") {
        report[data.employeeId].regularHours += data.regularHours || 0;
        report[data.employeeId].overtimeHours += data.overtimeHours || 0;
        report[data.employeeId].weightedHours += data.weightedHours || 0;
        report[data.employeeId].presentDays++;
      } else if (data.status === "absent") {
        report[data.employeeId].absentDays++;
      }
    });

    return {report};
  } catch (error) {
    console.error("Error generating report:", error);
    throw new HttpsError("internal", `فشل إنشاء التقرير: ${error.message}`);
  }
});
