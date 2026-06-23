import React, { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertCircle, Lock, User, Shield } from 'lucide-react';

export default function Login(): React.ReactElement {
  const { loginAdmin, loginEmployee } = useAuth();
  
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier || !pin) {
      setError(isAdminMode ? 'يرجى إدخال بيانات المسؤول' : 'يرجى إدخال رقم الموظف وكلمة المرور');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      if (isAdminMode) {
        await loginAdmin(identifier, pin);
      } else {
        await loginEmployee(identifier, pin);
      }
    } catch (err: any) {
      setError(err.message || 'بيانات الدخول غير صحيحة');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleMode = () => {
    setIsAdminMode(!isAdminMode);
    setIdentifier('');
    setPin('');
    setError(null);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 relative overflow-hidden" dir="rtl">
      {/* دوائر ديكور خلفية */}
      <div className="absolute top-[-10%] right-[-5%] w-96 h-96 bg-gradient-to-br from-[#D4AF37]/20 to-[#F3E5AB]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-5%] w-72 h-72 bg-gradient-to-tr from-[#B8860B]/20 to-transparent rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md p-4 relative z-10">
        <div className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.08)] border border-slate-100 overflow-hidden transition-all duration-300">
          
          {/* رأس الكارد - منطقة الشعار */}
          <div className="pt-10 pb-6 px-8 flex flex-col items-center border-b border-slate-50">
            {!logoFailed ? (
              <img 
                src="/logo.png" 
                alt="مناصرة الأولى جاليريا" 
                className="w-48 object-contain mb-4 drop-shadow-sm transition-transform duration-500 hover:scale-105"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <div className="text-center mb-4">
                <h1 className="text-2xl font-black text-slate-800 tracking-tight">مناصرة الأولى<span className="text-[#D4AF37]"> جاليريا</span></h1>
              </div>
            )}
            
            <p className="text-sm text-slate-500 mt-2 font-bold bg-slate-50 px-4 py-1 rounded-full border border-slate-100 shadow-sm transition-colors duration-300">
              {isAdminMode ? 'بوابة الإدارة (مسؤول)' : 'بوابة تسجيل الدخول'}
            </p>
          </div>

          {/* نموذج تسجيل الدخول */}
          <div className="p-8">
            {error && (
              <Alert variant="destructive" className="mb-6 bg-red-50 text-red-700 border-red-200 rounded-xl">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription className="font-medium">{error}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="identifier" className="text-slate-700 font-bold">
                  {isAdminMode ? 'البريد الإلكتروني للإدارة' : 'رقم الموظف'}
                </Label>
                <div className="relative">
                  {isAdminMode ? (
                    <Shield className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  ) : (
                    <User className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  )}
                  <Input
                    id="identifier"
                    type="text"
                    placeholder={isAdminMode ? 'أدخل حساب المسؤول...' : 'أدخل رقمك الوظيفي...'}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="pr-10 h-12 rounded-xl border-slate-200 focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 transition-all text-lg ltr placeholder:text-right font-medium"
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="pin" className="text-slate-700 font-bold">
                  {isAdminMode ? 'كلمة المرور' : 'كلمة المرور (PIN)'}
                </Label>
                <div className="relative">
                  <Lock className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <Input
                    id="pin"
                    type="password"
                    placeholder="••••"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className="pr-10 h-12 rounded-xl border-slate-200 focus:border-[#D4AF37] focus:ring-[#D4AF37]/20 transition-all text-center text-2xl tracking-widest ltr font-bold"
                    required
                  />
                </div>
              </div>

              <Button 
                type="submit" 
                className={`w-full h-12 mt-6 rounded-xl text-white font-bold text-lg shadow-md transition-all active:scale-[0.98] ${
                  isAdminMode 
                    ? 'bg-slate-900 hover:bg-slate-800 shadow-slate-900/20 text-[#D4AF37]' 
                    : 'bg-gradient-to-r from-[#C5A059] to-[#D4AF37] hover:from-[#B8860B] hover:to-[#C5A059] shadow-[#D4AF37]/30'
                }`}
                disabled={isLoading}
              >
                {isLoading ? (
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    جاري التحقق...
                  </div>
                ) : (
                  isAdminMode ? 'دخول كمسؤول' : 'تسجيل الدخول'
                )}
              </Button>

              {/* زر التبديل بين الأدمن والموظف */}
              <div className="pt-4 text-center">
                <button
                  type="button"
                  onClick={toggleMode}
                  className="text-sm font-bold text-slate-400 hover:text-[#B8860B] transition-colors flex items-center justify-center gap-2 mx-auto"
                >
                  {isAdminMode ? (
                    <><User className="w-4 h-4" /> العودة لدخول الموظفين</>
                  ) : (
                    <><Shield className="w-4 h-4" /> تسجيل دخول كأدمن</>
                  )}
                </button>
              </div>

            </form>
          </div>
          
          <div className="bg-slate-50 py-4 text-center border-t border-slate-100">
            <p className="text-xs text-slate-400 font-medium tracking-wide">
              MANASRAH AL OULA GALLERIA © {new Date().getFullYear()}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}