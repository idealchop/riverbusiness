/** Statuses a customer refill request can sit in until the station closes it. */
export const OPEN_REFILL_STATUSES = ['Requested', 'In Production', 'Out for Delivery'] as const;

export function isOpenRefillStatus(status: unknown): boolean {
  return (OPEN_REFILL_STATUSES as readonly string[]).includes(String(status));
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value === 'object') {
    const v = value as { toDate?: () => Date; seconds?: number };
    if (typeof v.toDate === 'function') return toDate(v.toDate());
    if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
  }
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Ids of open refill requests that a Delivered delivery closes.
 * `deliveryDateIso` is the delivery's stored Manila calendar day (midnight Manila as ISO).
 * A request made up to the end of that day is fulfilled by the delivery; later ones stay open.
 */
export function refillRequestsFulfilledByDelivery(
  requests: Array<{ id: string; status?: unknown; requestedAt?: unknown }>,
  deliveryDateIso: string,
): string[] {
  const dayStart = toDate(deliveryDateIso);
  if (!dayStart) return [];
  const dayEnd = dayStart.getTime() + DAY_MS;
  return requests
    .filter((request) => {
      if (!isOpenRefillStatus(request.status)) return false;
      const requestedAt = toDate(request.requestedAt);
      return !!requestedAt && requestedAt.getTime() < dayEnd;
    })
    .map((request) => request.id);
}
