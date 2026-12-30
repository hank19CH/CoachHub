/**
 * Calendar dates (YYYY-MM-DD) in the user's own timezone.
 *
 * Never use `date.toISOString().split('T')[0]` for a calendar day: that is the UTC day, so in the
 * US every evening already counts as tomorrow (and in Australia every morning is still yesterday).
 * Likewise `new Date('2026-12-28')` is UTC midnight; use parseIsoDate for a stored date.
 */
import { isoDate } from '../../supabase/functions/_shared/planDelivery'

export { addDays, isoDate, mondayOf, nextMonday, parseIsoDate, sessionDate } from '../../supabase/functions/_shared/planDelivery'

/** Today's date where the user is. */
export function today(): string {
  return isoDate(new Date())
}
