import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BellOff, Bell } from 'lucide-react';
import { getNotifications, markNotificationRead } from '../api/notifications';
import { Card, PageLoader, EmptyState } from '../components/ui';

function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => getNotifications() });

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (isLoading) return <PageLoader />;
  if (!data || data.data.length === 0) {
    return <EmptyState title="No notifications yet" subtitle="Order updates will appear here" icon={BellOff} />;
  }

  const unreadCount = data.data.filter((n) => !n.read).length;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-ink-900">Notifications</h1>
        <p className="mt-0.5 text-sm text-ink-500">
          {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        </p>
      </div>

      <div className="space-y-2.5">
        {data.data.map((n) => (
          <Card
            key={n.id}
            className={`flex cursor-pointer items-start gap-3.5 p-4 transition-all hover:shadow-card-hover ${
              n.read ? '' : 'ring-1 ring-inset ring-brand-200'
            }`}
            onClick={() => !n.read && markRead.mutate(n.id)}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                n.read ? 'bg-ink-100 text-ink-400' : 'bg-brand-100 text-brand-600'
              }`}
            >
              <Bell className="h-4 w-4" />
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className={`font-bold ${n.read ? 'text-ink-700' : 'text-ink-900'}`}>{n.title}</p>
                <span className="shrink-0 text-xs text-ink-400">{timeAgo(n.createdAt)}</span>
              </div>
              <p className="mt-0.5 text-sm text-ink-600">{n.message}</p>
            </div>

            {!n.read && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
          </Card>
        ))}
      </div>
    </div>
  );
}
