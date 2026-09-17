import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ShoppingCart, UtensilsCrossed, LogOut, User } from 'lucide-react';
import { UserRole } from '@quickbite/shared';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { getUnreadCount } from '../api/notifications';
import { logout as logoutRequest } from '../api/auth';
import { useNotificationSocket } from '../hooks/useNotificationSocket';
import { LocationPicker } from './LocationPicker';

const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.CUSTOMER]: 'Customer',
  [UserRole.RESTAURANT_OWNER]: 'Partner',
  [UserRole.DRIVER]: 'Driver',
};

function NavLink({ to, children }: { to: string; children: React.ReactNode }) {
  const { pathname } = useLocation();
  const active = to === '/' ? pathname === '/' : pathname.startsWith(to);
  return (
    <Link
      to={to}
      className={`rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${
        active ? 'bg-ink-100 text-ink-900' : 'text-ink-500 hover:bg-ink-50 hover:text-ink-800'
      }`}
    >
      {children}
    </Link>
  );
}

function IconButton({
  to,
  label,
  count,
  countClass,
  children,
}: {
  to: string;
  label: string;
  count?: number;
  countClass?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      title={label}
      aria-label={label}
      className="relative rounded-xl p-2.5 text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900"
    >
      {children}
      {!!count && (
        <span
          className={`absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold text-white ${countClass}`}
        >
          {count > 9 ? '9+' : count}
        </span>
      )}
    </Link>
  );
}

export function Layout() {
  const { user, logout } = useAuthStore();
  const cartCount = useCartStore((s) => s.items.reduce((sum, i) => sum + i.quantity, 0));
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useNotificationSocket();

  const { data: unread } = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: getUnreadCount,
    enabled: !!user,
    refetchInterval: 30000,
  });

  async function handleLogout() {
    // Revoke the refresh token before dropping the access token that
    // authenticates the call. A failure here must not trap the user in a
    // signed-in state, so sign out locally either way.
    try {
      await logoutRequest();
    } catch {
      /* ignore - local sign-out still proceeds */
    }
    logout();
    queryClient.clear();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="sticky top-0 z-20 border-b border-ink-100 bg-white/85 shadow-header backdrop-blur-lg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" className="flex shrink-0 items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm">
              <UtensilsCrossed className="h-5 w-5" strokeWidth={2.25} />
            </span>
            <span className="hidden text-lg font-extrabold tracking-tight text-ink-900 sm:inline">QuickBite</span>
          </Link>

          {/* Only customers order, so only they browse by city. */}
          {user?.role === UserRole.CUSTOMER && <LocationPicker />}

          <nav className="flex items-center gap-1">
            {user?.role === UserRole.CUSTOMER && (
              <>
                <NavLink to="/">Restaurants</NavLink>
                <NavLink to="/orders">Orders</NavLink>
              </>
            )}
            {user?.role === UserRole.RESTAURANT_OWNER && <NavLink to="/owner/restaurants">My Restaurants</NavLink>}
            {user?.role === UserRole.DRIVER && <NavLink to="/driver/deliveries">Deliveries</NavLink>}
          </nav>

          <div className="flex shrink-0 items-center gap-1">
            <IconButton to="/notifications" label="Notifications" count={unread?.count} countClass="bg-red-500">
              <Bell className="h-5 w-5" />
            </IconButton>

            {user?.role === UserRole.CUSTOMER && (
              <IconButton to="/cart" label="Cart" count={cartCount} countClass="bg-brand-600">
                <ShoppingCart className="h-5 w-5" />
              </IconButton>
            )}

            <Link
              to="/profile"
              title="Your account"
              className="ml-1 hidden items-center gap-2.5 rounded-xl border-l border-ink-200 py-1 pl-3 pr-2 transition-colors hover:bg-ink-50 sm:flex"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                {user?.name?.charAt(0).toUpperCase()}
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-semibold text-ink-800">{user?.name}</span>
                <span className="block text-xs text-ink-400">{user ? ROLE_LABELS[user.role] : ''}</span>
              </span>
            </Link>

            {/* The avatar link is hidden on small screens, so keep a reachable entry point. */}
            <Link
              to="/profile"
              title="Your account"
              aria-label="Your account"
              className="rounded-xl p-2.5 text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900 sm:hidden"
            >
              <User className="h-5 w-5" />
            </Link>

            <button
              onClick={handleLogout}
              className="rounded-xl p-2.5 text-ink-500 transition-colors hover:bg-red-50 hover:text-red-600"
              title="Log out"
              aria-label="Log out"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
