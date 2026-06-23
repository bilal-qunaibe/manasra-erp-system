// src/App.tsx
import React from 'react';
import { AuthProvider, useAuth } from '@/hooks/useAuth';
import LoginPage from '@/pages/LoginPage';
import AdminDashboard from '@/pages/AdminDashboard';
import EmployeeDashboard from '@/pages/EmployeeDashboard';

function LoadingScreen(): React.ReactElement {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50" dir="rtl">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-primary/30 border-t-primary rounded-full animate-spin mx-auto mb-4"></div>
        <p className="text-muted-foreground">جاري التحميل...</p>
      </div>
    </div>
  );
}

function AppRouter(): React.ReactElement {
  const { firebaseUser: currentUser, userData, role, loading, userDataLoading } = useAuth();

  if (loading || userDataLoading) {
    return <LoadingScreen />;
  }

  if (!userData || !role) {
    return <LoginPage />;
  }

  if (role === "admin") {
    if (!currentUser) return <LoginPage />;
    return <AdminDashboard />;
  }

  return <EmployeeDashboard />;
}

function App(): React.ReactElement {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}

export default App;