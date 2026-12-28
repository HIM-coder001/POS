import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ThemeProvider } from './context/ThemeContext';
import { SettingsProvider } from './context/SettingsContext';
import ProtectedRoute from './components/ProtectedRoute';

const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Landing = lazy(() => import('./pages/LandingExperience'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Checkout = lazy(() => import('./pages/Checkout'));
const Products = lazy(() => import('./pages/Products'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Customers = lazy(() => import('./pages/Customers'));
const Reports = lazy(() => import('./pages/Reports'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Finance = lazy(() => import('./pages/Finance'));
const Purchases = lazy(() => import('./pages/Purchases'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Plans = lazy(() => import('./pages/Plans'));
const Payments = lazy(() => import('./pages/Payments'));
const Settings = lazy(() => import('./pages/Settings'));
const Suppliers = lazy(() => import('./pages/Suppliers'));
const Profile = lazy(() => import('./pages/Profile'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const Onboarding = lazy(() => import('./pages/Onboarding'));

function AppFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-canvas text-muted">
      <div className="flex items-center gap-3 rounded-xl bg-surface px-5 py-4 border border-line">
        <img src="/logo-mark.svg" alt="" className="duka-logo h-9 w-9" />
        <span className="text-[13px] font-medium">Loading Duka...</span>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
      <ThemeProvider>
      <SettingsProvider>
      <CartProvider>
          <Toaster
            position="top-right"
            toastOptions={{
              duration: 3000,
              style: {
                background: 'var(--color-surface)',
                color: 'var(--color-ink)',
                border: '1px solid var(--color-line)',
                borderRadius: '12px',
                fontSize: '14px',
                fontFamily: 'Manrope, sans-serif',
              },
              success: { iconTheme: { primary: '#006B4F', secondary: '#FFFFFF' } },
              error: { iconTheme: { primary: '#BA1A1A', secondary: '#FFFFFF' } },
            }}
          />
          <Suspense fallback={<AppFallback />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
              <Route path="/dashboard" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Dashboard /></ProtectedRoute>} />
              <Route path="/checkout" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Checkout /></ProtectedRoute>} />
              <Route path="/products" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Products /></ProtectedRoute>} />
              <Route path="/inventory" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Inventory /></ProtectedRoute>} />
              <Route path="/customers" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Customers /></ProtectedRoute>} />
              <Route path="/reports" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Reports /></ProtectedRoute>} />
              <Route path="/transactions" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Transactions /></ProtectedRoute>} />
              <Route path="/finance" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Finance /></ProtectedRoute>} />
              <Route path="/purchases" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Purchases /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Settings /></ProtectedRoute>} />
              <Route path="/suppliers" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Suppliers /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Profile /></ProtectedRoute>} />
              <Route path="/expenses" element={<ProtectedRoute allowedRoles={['admin', 'manager']}><Expenses /></ProtectedRoute>} />
              <Route path="/payments" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Payments /></ProtectedRoute>} />
              <Route path="/plans" element={<ProtectedRoute allowedRoles={['admin', 'manager', 'cashier']}><Plans /></ProtectedRoute>} />
              <Route path="/reset-password/:token" element={<ResetPassword />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
      </CartProvider>
      </SettingsProvider>
      </ThemeProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
