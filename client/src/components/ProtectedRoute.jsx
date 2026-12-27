import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';

export default function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, user } = useAuth();
  const { settings, loaded } = useSettings();
  const location = useLocation();
  const isDev = import.meta.env.DEV && import.meta.env.MODE !== 'test';

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    const defaultPath = (user?.role === 'admin' || user?.role === 'manager') ? '/dashboard' : '/checkout';
    return <Navigate to={defaultPath} replace />;
  }

  if (user && user.setupComplete !== true && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  // Wait for subscription settings to finish hydrating before enforcing billing redirects.
  if (!loaded) {
    return null;
  }

  // Paywall guard: skip in development so local work is not blocked by billing state.
  if (!isDev && settings.subscriptionStatus !== 'active' && !['/plans', '/onboarding'].includes(location.pathname)) {
    return <Navigate to="/plans" replace />;
  }

  return children;
}
