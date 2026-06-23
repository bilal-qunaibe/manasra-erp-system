# نظام الحضور والانصراف

تطبيق ويب متكامل لإدارة الحضور والانصراف للموظفين، مبني باستخدام React + TypeScript + Vite + Firebase.

## المميزات الرئيسية

- ✅ واجهة عربية كاملة مع دعم RTL
- ✅ نظام مصادقة آمن باستخدام Firebase Auth
- ✅ **نظام PendingUsers المجاني** - إضافة موظفين بدون Cloud Functions
- ✅ خيار Blaze للإضافة التلقائية (اختياري)
- ✅ حساب الـ Overtime تلقائياً (1.5× بعد 6 مساءً)
- ✅ تقويم وتقارير شهرية + خيار "الكل"
- ✅ قفل الأزرار بعد التسجيل (يومياً)
- ✅ لوحة تحكم شاملة للمدير
- ✅ قواعد أمان محكمة في Firestore

## المتطلبات المسبقة

- Node.js 18+ 
- حساب Firebase (الخطة المجانية Spark كافية)
- npm أو yarn

## خطوات التشغيل

### 1. تثبيت الاعتماديات

```bash
npm install
```

### 2. إعداد Firebase

1. اذهب إلى [Firebase Console](https://console.firebase.google.com/)
2. أنشئ مشروع جديد
3. فعّل **Authentication** واختر طريقة "Email/Password"
4. فعّل **Cloud Firestore**
5. اذهب إلى إعدادات المشروع > "Your apps" > اختر "Web"
6. انسخ الإعدادات وألصقها في ملف `.env`

### 3. إعداد متغيرات البيئة

```bash
cp .env.example .env
```

ثم عدل ملف `.env`:

```env
VITE_FIREBASE_API_KEY=your_actual_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abcdef123456
```

### 4. تشغيل التطبيق محلياً

```bash
npm run dev
```

افتح المتصفح على: `http://localhost:5173`

---

## إنشاء حساب المدير الأول

### الخطوة 1: إنشاء المستخدم في Authentication
1. افتح Firebase Console
2. اذهب إلى "Authentication" > "Users"
3. اضغط "Add user"
4. أدخل البريد الإلكتروني وكلمة المرور للمدير
5. اضغط "Add user"
6. **انسخ الـ UID** للمستخدم الجديد

### الخطوة 2: إنشاء مستند المستخدم في Firestore
1. اذهب إلى "Firestore Database" > "Data"
2. اضغط "Start collection"
3. اسم المجموعة: `users`
4. معرف المستند: **الـ UID من الخطوة 1**
5. أضف الحقول التالية:

```json
{
  "name": "اسم المدير",
  "email": "admin@company.com",
  "role": "admin",
  "active": true,
  "hourlyRate": 0,
  "createdAt": (اختر Timestamp واضغط "Add to Server Value")
}
```

---

## نظام PendingUsers (المجاني)

هذا النظام يسمح بإضافة موظفين **بدون تفعيل Blaze** وبدون Cloud Functions.

### كيف يعمل:

1. **الأدمن يضيف موظف** من لوحة التحكم:
   - يدخل: الاسم، البريد، كلمة المرور المؤقتة، الأجر
   - البيانات تُحفظ في `pendingUsers/{email}`
   - **لا تُحفظ كلمة المرور في Firestore**

2. **الأدمن ينشئ حساب في Firebase Console**:
   - يفتح: Firebase Console → Authentication → Add user
   - يستخدم نفس البريد وكلمة المرور المؤقتة

3. **الموظف يدخل لأول مرة**:
   - عند تسجيل الدخول، النظام يتحقق من `pendingUsers`
   - إذا موجود، يُنشئ المستخدم في `users/{uid}` تلقائياً
   - يحذف من `pendingUsers`

### لماذا هذا النظام آمن؟
- ✅ لا يحتاج Cloud Functions
- ✅ لا يحتاج Blaze plan
- ✅ كلمات المرور لا تُخزن في Firestore
- ✅ العملية تتم مرة واحدة فقط

---

## تفعيل Blaze (اختياري)

إذا أردت الإضافة التلقائية للموظفين بدون الخطوات اليدوية:

### 1. تفعيل Blaze Plan
1. في Firebase Console، اذهب إلى "Upgrade"
2. اختر "Blaze" (الدفع حسب الاستخدام)
3. أضف بطاقة الدفع

### 2. تثبيت Firebase CLI

```bash
npm install -g firebase-tools
firebase login
```

### 3. تهيئة Functions

```bash
cd functions
npm install
cd ..
```

### 4. نشر Functions

```bash
firebase deploy --only functions
```

### 5. تفعيل في التطبيق

في لوحة التحكم، عند إضافة موظف:
- فعّل خيار "إضافة تلقائية (تحتاج Blaze)"
- سيتم استدعاء `createEmployee` تلقائياً

---

## نظام الـ Overtime

- **العمل العادي**: حتى 6:00 مساءً (ساعة عادية)
- **العمل الإضافي**: بعد 6:00 مساءً (ساعة × 1.5)
- **الساعات المرجحة**: العادي + (الإضافي × 1.5)

### مثال:
- دخول: 9:00 صباحاً
- خروج: 8:00 مساءً
- إجمالي: 11 ساعة
- عادي: 9 ساعات (9:00 ص - 6:00 م)
- إضافي: 2 ساعات (6:00 م - 8:00 م)
- مرجح: 9 + (2 × 1.5) = **12 ساعة**

---

## قواعد Firestore

انشر قواعد الأمان من ملف `firestore.rules`:

```bash
firebase deploy --only firestore:rules
```

أو انسخها يدوياً في Firebase Console → Firestore Database → Rules

---

## نشر التطبيق

### Firebase Hosting (مجاني)

```bash
# بناء التطبيق
npm run build

# تثبيت Firebase CLI
npm install -g firebase-tools
firebase login

# تهيئة Hosting
firebase init hosting
# اختر "Use an existing project"
# اجعل مجلد الإنشاء: "dist"
# اجعلها SPA: "Yes"

# النشر
firebase deploy --only hosting
```

### Netlify (مجاني)

```bash
npm run build
netlify deploy --prod --dir=dist
```

---

## استكشاف الأخطاء

### "لا يوجد ملف موظف - راجع الإدارة"
- تأكد من إضافة الموظف في pendingUsers
- أو تأكد من إنشاء المستخدم في Authentication

### "الحساب مُعطّل"
- تواصل مع المدير
- أو عدّل حقل `active` إلى `true` في Firestore

### "Permission denied"
- تأكد من نشر قواعد Firestore
- تأكد من أن المستخدم لديه الدور الصحيح

---

## التقنيات المستخدمة

- **Frontend**: React 18 + TypeScript + Vite
- **Styling**: Tailwind CSS + shadcn/ui
- **Backend**: Firebase (Auth + Firestore)
- **Icons**: Lucide React

---

## الترخيص

MIT License - مجاني للاستخدام الشخصي والتجاري.
