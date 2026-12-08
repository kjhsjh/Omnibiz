import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/lib/auth';
import AuthPage from '@/pages/AuthPage';
import PlatformAdmin from '@/pages/PlatformAdmin';
import WorkspacePage from '@/pages/WorkspacePage';
import Home from '@/pages/Home';

function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
    </div>
  );
}

function Root() {
  const { profile, memberships } = useAuth();
  if (!profile) return <Navigate to="/signin" replace />;
  if (profile.is_super_admin) return <PlatformAdmin />;
  if (memberships.length > 0) {
    return <Navigate to={`/ws/${memberships[0].tenant_id}`} replace />;
  }
  return <Home />;
}

function Shell() {
  const { loading, profile } = useAuth();
  if (loading) return <FullScreenLoader />;
  return (
    <Routes>
      <Route path="/signin" element={!profile ? <AuthPage mode="signin" /> : <Navigate to="/" replace />} />
      <Route path="/signup" element={!profile ? <AuthPage mode="signup" /> : <Navigate to="/" replace />} />
      <Route
        path="/ws/:tenantId"
        element={!profile ? <Navigate to="/signin" replace /> : <WorkspacePage />}
      />
      <Route path="/*" element={!profile ? <Navigate to="/signin" replace /> : <Root />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </AuthProvider>
  );
}
