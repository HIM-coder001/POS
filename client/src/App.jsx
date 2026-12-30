import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Suspense, lazy } from 'react';
import { Toaster } from 'react-hot-toast';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ThemeProvider } from './context/ThemeContext';
import { SettingsProvider } from './context/SettingsContext';
import { DeviceProvider } from './context/DeviceContext';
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
const RestaurantMenu = lazy(() => import('./pages/RestaurantMenu'));
const RestaurantTables = lazy(() => import('./pages/RestaurantTables'));
const RestaurantOrders = lazy(() => import('./pages/RestaurantOrders'));
const KitchenDisplay = lazy(() => import('./pages/KitchenDisplay'));
const Pharmacy = lazy(() => import('./pages/Pharmacy'));
const Liquor = lazy(() => import('./pages/Liquor'));
const ServicesCatalog = lazy(() => import('./pages/ServicesCatalog'));
const ServicesStaff = lazy(() => import('./pages/ServicesStaff'));
const ServicesAppointments = lazy(() => import('./pages/ServicesAppointments'));
const Serials = lazy(() => import('./pages/Serials'));
const Variants = lazy(() => import('./pages/Variants'));
const Wholesale = lazy(() => import('./pages/Wholesale'));
const Branches = lazy(() => import('./pages/Branches'));
const Devices = lazy(() => import('./pages/Devices'));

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
      <DeviceProvider>
      <CartProvider>
          <Toaster
            position="top-right"
            gutter={8}
            containerStyle={{ top: 16, right: 16, left: 16, alignItems: 'flex-end' }}
            toastOptions={{
              duration: 3000,
              style: {
                background: 'var(--color-surface)',
                color: 'var(--color-ink)',
                border: '1px solid var(--color-line)',
                borderRadius: '10px',
                boxShadow: '0 12px 32px -14px rgba(16, 24, 40, 0.28), 0 2px 6px rgba(16, 24, 40, 0.06)',
                padding: '10px 12px',
                fontSize: '13px',
                lineHeight: 1.4,
                fontWeight: 500,
                fontFamily: 'Inter, sans-serif',
                maxWidth: 'min(360px, calc(100vw - 32px))',
              },
              success: {
                duration: 2800,
                style: { borderLeft: '3px solid var(--color-primary)' },
                iconTheme: { primary: 'var(--color-primary)', secondary: 'var(--color-surface)' },
              },
              error: {
                duration: 4000,
                style: { borderLeft: '3px solid var(--color-error)' },
                iconTheme: { primary: 'var(--color-error)', secondary: 'var(--color-surface)' },
              },
              loading: {
                iconTheme: { primary: 'var(--color-muted)', secondary: 'var(--color-surface)' },
              },
            }}
          />
          <Suspense fallback={<AppFallback />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/onboarding" element={<ProtectedRoute><Onboarding /></ProtectedRoute>} />
              <Route path="/dashboard" element={<ProtectedRoute permission="dashboard"><Dashboard /></ProtectedRoute>} />
              <Route path="/checkout" element={<ProtectedRoute permission="pos" module="pos"><Checkout /></ProtectedRoute>} />
              <Route path="/restaurant/menu" element={<ProtectedRoute permission="products_edit" module="restaurant"><RestaurantMenu /></ProtectedRoute>} />
              <Route path="/restaurant/tables" element={<ProtectedRoute permission="restaurant_tables" module="restaurant"><RestaurantTables /></ProtectedRoute>} />
              <Route path="/restaurant/orders" element={<ProtectedRoute permission="restaurant_orders" module="restaurant"><RestaurantOrders /></ProtectedRoute>} />
              <Route path="/restaurant/kitchen" element={<ProtectedRoute permission="restaurant_kitchen" module="restaurant"><KitchenDisplay /></ProtectedRoute>} />
              <Route path="/pharmacy" element={<ProtectedRoute permission="pharmacy_dispense" module="pharmacy"><Pharmacy /></ProtectedRoute>} />
              <Route path="/liquor" element={<ProtectedRoute permission="sales_view" module="age_verification"><Liquor /></ProtectedRoute>} />
              <Route path="/services/catalog" element={<ProtectedRoute permission="services_manage" module="services"><ServicesCatalog /></ProtectedRoute>} />
              <Route path="/services/staff" element={<ProtectedRoute permission="services_manage" module="services"><ServicesStaff /></ProtectedRoute>} />
              <Route path="/services/appointments" element={<ProtectedRoute permission="services_manage" module="services"><ServicesAppointments /></ProtectedRoute>} />
              <Route path="/serials" element={<ProtectedRoute permission="serials_manage" module="serials"><Serials /></ProtectedRoute>} />
              <Route path="/variants" element={<ProtectedRoute permission="products_view" module="variants"><Variants /></ProtectedRoute>} />
              <Route path="/wholesale" element={<ProtectedRoute permission="wholesale_manage" module="wholesale"><Wholesale /></ProtectedRoute>} />
              <Route path="/products" element={<ProtectedRoute permission="products_view" module="products"><Products /></ProtectedRoute>} />
              <Route path="/inventory" element={<ProtectedRoute permission="inventory" module="inventory"><Inventory /></ProtectedRoute>} />
              <Route path="/customers" element={<ProtectedRoute permission="customers" module="customers"><Customers /></ProtectedRoute>} />
              <Route path="/reports" element={<ProtectedRoute permission="reports" module="reports"><Reports /></ProtectedRoute>} />
              <Route path="/transactions" element={<ProtectedRoute permission="sales_view" module="transactions"><Transactions /></ProtectedRoute>} />
              <Route path="/finance" element={<ProtectedRoute permission="finance" module="finance"><Finance /></ProtectedRoute>} />
              <Route path="/purchases" element={<ProtectedRoute permission="purchases" module="purchases"><Purchases /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute permission="settings"><Settings /></ProtectedRoute>} />
              <Route path="/branches" element={<ProtectedRoute permission="branches"><Branches /></ProtectedRoute>} />
              <Route path="/devices" element={<ProtectedRoute permission="devices"><Devices /></ProtectedRoute>} />
              <Route path="/suppliers" element={<ProtectedRoute permission="suppliers" module="suppliers"><Suppliers /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
              <Route path="/expenses" element={<ProtectedRoute permission="expenses" module="expenses"><Expenses /></ProtectedRoute>} />
              <Route path="/payments" element={<ProtectedRoute permission="payments_view" module="payments"><Payments /></ProtectedRoute>} />
              <Route path="/plans" element={<ProtectedRoute><Plans /></ProtectedRoute>} />
              <Route path="/reset-password/:token" element={<ResetPassword />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
      </CartProvider>
      </DeviceProvider>
      </SettingsProvider>
      </ThemeProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
