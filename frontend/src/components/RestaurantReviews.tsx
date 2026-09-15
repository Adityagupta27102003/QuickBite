import { useInfiniteQuery } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { getRestaurantReviews } from '../api/reviews';
import { Stars } from './StarRating';
import { Button, Card, Spinner } from './ui';

const PAGE_SIZE = 5;

function relativeDate(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 30) return `${days} days ago`;
  return new Date(iso).toLocaleDateString();
}

export function RestaurantReviews({ restaurantId }: { restaurantId: string }) {
  const { data, isLoading, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['reviews', 'restaurant', restaurantId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getRestaurantReviews(restaurantId, pageParam, PAGE_SIZE),
    getNextPageParam: (lastPage) => (lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined),
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const reviews = data?.pages.flatMap((p) => p.data) ?? [];
  // The average comes straight from the review rows, so it is exact even if the
  // restaurant's cached aggregate hasn't caught up with the Kafka consumer yet.
  const { total = 0, averageRating = 0 } = data?.pages[0] ?? {};

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-ink-900">
          Reviews
          {total > 0 && <span className="ml-2 text-sm font-medium text-ink-400">{total}</span>}
        </h2>
        {total > 0 && (
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink-700">
            <Stars value={averageRating} size={15} />
            {averageRating.toFixed(1)} out of 5
          </span>
        )}
      </div>

      {total === 0 ? (
        <Card className="flex items-center gap-3 p-5 text-sm text-ink-500">
          <MessageSquare className="h-5 w-5 shrink-0 text-ink-300" />
          No reviews yet — be the first to order and rate this place.
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {reviews.map((review) => (
              <Card key={review.id} className="p-5">
                <div className="flex items-center justify-between gap-3">
                  <Stars value={review.rating} size={15} />
                  <span className="text-xs font-medium text-ink-400">{relativeDate(review.created_at)}</span>
                </div>
                {review.comment && (
                  <p className="mt-2.5 text-sm leading-relaxed text-ink-700">{review.comment}</p>
                )}
              </Card>
            ))}
          </div>

          {hasNextPage && (
            <div className="mt-4 flex justify-center">
              <Button variant="outline" size="sm" loading={isFetchingNextPage} onClick={() => fetchNextPage()}>
                Show more reviews
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
