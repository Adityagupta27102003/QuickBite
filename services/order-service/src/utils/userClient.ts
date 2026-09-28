import { DriverContact } from '@quickbite/shared';

const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';

/**
 * A user's name and phone from user-service's internal API. Returns null when
 * the user does not exist or user-service cannot answer; callers decide what
 * that means for the person asking.
 */
export async function getUserContact(userId: string): Promise<DriverContact | null> {
  const res = await fetch(`${USER_SERVICE_URL}/internal/users/${encodeURIComponent(userId)}/contact`, {
    headers: { 'x-internal-token': process.env.INTERNAL_API_TOKEN ?? '' },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { data: DriverContact };
  return body.data;
}
