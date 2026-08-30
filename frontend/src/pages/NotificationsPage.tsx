import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BellOff } from 'lucide-react';
import { getNotifications, markNotificationRead } from '../api/notifications';
import { Card, Spinner, EmptyState } from '../components/ui';

export function NotificationsPage() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['notifications', 'list'], queryFn: () => getNotifications() });

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner />
      </div>
    );
  }
  if (!data || data.data.length === 0) return <EmptyState title="No notifications yet" icon={BellOff} />;

  return (
    <div className="mx-auto max-w-lg space-y-2">
      <h1 className="text-xl font-bold">Notifications</h1>
      {data.data.map((n) => (
        <Card
          key={n.id}
          className={`cursor-pointer p-4 ${n.read ? '' : 'border-brand-200 bg-brand-50'}`}
          onClick={() => !n.read && markRead.mutate(n.id)}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium">{n.title}</p>
            {!n.read && <span className="mt-1 h-2 w-2 flex-shrink-0 rounded-full bg-brand-600" />}
          </div>
          <p className="text-sm text-neutral-600">{n.message}</p>
          <p className="mt-1 text-xs text-neutral-400">{new Date(n.createdAt).toLocaleString()}</p>
        </Card>
      ))}
    </div>
  );
}
