import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { normalizeEnabledModules, resolveUserPermissions } from '../config/industries';

export default function ProtectedRoute({ children, allowedRoles, permission, module }) {
  const { isAuthenticated, user } = useAuth();
  const { settings, loaded } = useSettings();
  const location = useLocation();
  const isDev = import.meta.env.DEV && import.meta.env.MODE !== 'test';

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const permissions = resolveUserPermissions(user, settings);
  const defaultPath = permissions.includes('dashboard')
    ? '/dashboard'
    : permissions.includes('pos')
      ? '/checkout'
      : '/profile';

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    return <Navigate to={defaultPath} replace />;
  }

  if (permission && !permissions.includes(permission)) {
    return <Navigate to={defaultPath} replace />;
  }

  if (module) {
    const enabledModules = normalizeEnabledModules(settings?.businessType, settings?.enabledModules);
    if (!enabledModules.includes(module)) {
      return <Navigate to={defaultPath} replace />;
    }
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
