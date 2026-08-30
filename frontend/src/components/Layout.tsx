import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, ShoppingCart, UtensilsCrossed, LogOut } from 'lucide-react';
import { UserRole } from '@quickbite/shared';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { getUnreadCount } from '../api/notifications';
import { useNotificationSocket } from '../hooks/useNotificationSocket';

export function Layout() {
  const { user, logout } = useAuthStore();
  const cartCount = useCartStore((s) => s.items.reduce((sum, i) => sum + i.quantity, 0));
  const navigate = useNavigate();

  useNotificationSocket();

  const { data: unread } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: getUnreadCount,
    enabled: !!user,
    refetchInterval: 30000,
  });

  function handleLogout() {
    logout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-bold text-brand-600">
            <UtensilsCrossed className="h-6 w-6" />
            QuickBite
          </Link>

          <nav className="flex items-center gap-1 text-sm font-medium text-neutral-600">
            {user?.role === UserRole.CUSTOMER && (
              <>
                <Link to="/" className="rounded-lg px-3 py-2 hover:bg-neutral-100">
                  Restaurants
                </Link>
                <Link to="/orders" className="rounded-lg px-3 py-2 hover:bg-neutral-100">
                  Orders
                </Link>
              </>
            )}
            {user?.role === UserRole.RESTAURANT_OWNER && (
              <Link to="/owner/restaurants" className="rounded-lg px-3 py-2 hover:bg-neutral-100">
                My Restaurants
              </Link>
            )}
            {user?.role === UserRole.DRIVER && (
              <Link to="/driver/deliveries" className="rounded-lg px-3 py-2 hover:bg-neutral-100">
                Deliveries
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-3">
            <Link to="/notifications" className="relative rounded-lg p-2 hover:bg-neutral-100">
              <Bell className="h-5 w-5 text-neutral-700" />
              {!!unread?.count && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                  {unread.count > 9 ? '9+' : unread.count}
                </span>
              )}
            </Link>

            {user?.role === UserRole.CUSTOMER && (
              <Link to="/cart" className="relative rounded-lg p-2 hover:bg-neutral-100">
                <ShoppingCart className="h-5 w-5 text-neutral-700" />
                {cartCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                    {cartCount}
                  </span>
                )}
              </Link>
            )}

            <span className="hidden text-sm text-neutral-500 sm:inline">{user?.name}</span>
            <button onClick={handleLogout} className="rounded-lg p-2 hover:bg-neutral-100" title="Log out">
              <LogOut className="h-5 w-5 text-neutral-700" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
