import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { normalizeEnabledModules, resolveUserPermissions } from '../config/industries';
import { hasSubscriptionAccess } from '../lib/subscriptions';

export default function ProtectedRoute({ children, allowedRoles, permission, module }) {
  const { isAuthenticated, user } = useAuth();
  const { settings, loaded } = useSettings();
  const location = useLocation();
  const isDev = import.meta.env.DEV && import.meta.env.MODE !== 'test';

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const permissions = resolveUserPermissions(user, settings);
  const enabledModules = normalizeEnabledModules(settings?.businessType, settings?.enabledModules);
  const restaurantEnabled = enabledModules.includes('restaurant');
  const pharmacyEnabled = enabledModules.includes('pharmacy');
  const servicesEnabled = enabledModules.includes('services');
  const defaultPath = permissions.includes('dashboard')
    ? '/dashboard'
    : user?.role === 'waiter' && restaurantEnabled && permissions.includes('restaurant_orders')
      ? '/restaurant/orders'
      : user?.role === 'pharmacist' && pharmacyEnabled && permissions.includes('pharmacy_dispense')
        ? '/pharmacy'
        : user?.role === 'stylist' && servicesEnabled && permissions.includes('services_manage')
          ? '/services/appointments'
          : permissions.includes('pos') && enabledModules.includes('pos')
            ? '/checkout'
            : permissions.includes('restaurant_kitchen') && restaurantEnabled
              ? '/restaurant/kitchen'
              : permissions.includes('restaurant_orders') && restaurantEnabled
                ? '/restaurant/orders'
                : '/profile';

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    return <Navigate to={defaultPath} replace />;
  }

  if (permission && !permissions.includes(permission)) {
    return <Navigate to={defaultPath} replace />;
  }

  if (module && !enabledModules.includes(module)) {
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
  if (!isDev && !hasSubscriptionAccess(settings) && !['/plans', '/onboarding'].includes(location.pathname)) {
    return <Navigate to="/plans" replace />;
  }

  return children;
}
