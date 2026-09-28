import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserRole } from '@quickbite/shared';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { useAuthStore } from './store/authStore';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { RestaurantsPage } from './pages/RestaurantsPage';
import { RestaurantDetailPage } from './pages/RestaurantDetailPage';
import { CartPage } from './pages/CartPage';
import { OrdersPage } from './pages/OrdersPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { PaymentPage } from './pages/PaymentPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ProfilePage } from './pages/ProfilePage';
import { MyRestaurantsPage } from './pages/owner/MyRestaurantsPage';
import { CreateRestaurantPage } from './pages/owner/CreateRestaurantPage';
import { RestaurantMenuPage } from './pages/owner/RestaurantMenuPage';
import { RestaurantOrdersPage } from './pages/owner/RestaurantOrdersPage';
import { AvailableOrdersPage } from './pages/driver/AvailableOrdersPage';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function RoleHome() {
  const user = useAuthStore((s) => s.user);
  if (user?.role === UserRole.RESTAURANT_OWNER) return <Navigate to="/owner/restaurants" replace />;
  if (user?.role === UserRole.DRIVER) return <Navigate to="/driver/deliveries" replace />;
  return <RestaurantsPage />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route element={<Layout />}>
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <RoleHome />
                </ProtectedRoute>
              }
            />

            <Route
              path="/restaurants/:id"
              element={
                <ProtectedRoute roles={[UserRole.CUSTOMER]}>
                  <RestaurantDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cart"
              element={
                <ProtectedRoute roles={[UserRole.CUSTOMER]}>
                  <CartPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/orders"
              element={
                <ProtectedRoute roles={[UserRole.CUSTOMER]}>
                  <OrdersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/orders/:id"
              element={
                <ProtectedRoute>
                  <OrderDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/orders/:id/pay"
              element={
                <ProtectedRoute roles={[UserRole.CUSTOMER]}>
                  <PaymentPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/notifications"
              element={
                <ProtectedRoute>
                  <NotificationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/owner/restaurants"
              element={
                <ProtectedRoute roles={[UserRole.RESTAURANT_OWNER]}>
                  <MyRestaurantsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/owner/restaurants/new"
              element={
                <ProtectedRoute roles={[UserRole.RESTAURANT_OWNER]}>
                  <CreateRestaurantPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/owner/restaurants/:id/menu"
              element={
                <ProtectedRoute roles={[UserRole.RESTAURANT_OWNER]}>
                  <RestaurantMenuPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/owner/restaurants/:id/orders"
              element={
                <ProtectedRoute roles={[UserRole.RESTAURANT_OWNER]}>
                  <RestaurantOrdersPage />
                </ProtectedRoute>
              }
            />

            <Route
              path="/driver/deliveries"
              element={
                <ProtectedRoute roles={[UserRole.DRIVER]}>
                  <AvailableOrdersPage />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
