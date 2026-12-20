import { currentLocale, tt } from '~~/modules/locales/runtime'
import { formatAge } from '~/utils/format'

/**
 * @param iso Account or device timestamp, empty when unknown.
 * @param locale Directory locale, omitted for the viewer's own profile.
 * @returns A calendar date in local time or a dash.
 */
export function formatAccountDate(iso: string, locale?: string): string {
  return iso ? new Date(iso).toLocaleDateString(locale ?? (currentLocale() === 'en' ? undefined : currentLocale()), { year: 'numeric', month: 'short', day: 'numeric' }) : '—'
}

/** @returns The directory's compact age for a sign-in or device timestamp, or "never" when absent. */
export function formatDirectoryAge(iso: string): string {
  return iso ? formatAge(Date.now() - Date.parse(iso)) : tt('never')
}

/**
 * @param iso Last activity timestamp.
 * @param view Profiles switch to a calendar date after 30 days. Usage rows always show elapsed time.
 * @returns The view's activity label with rounded minutes, hours or days.
 */
export function formatAccountActivity(iso: string, view: 'profile' | 'usage'): string {
  if (!iso) return view === 'profile' ? tt('never') : '—'
  const seconds = (Date.now() - Date.parse(iso)) / 1000
  if (view === 'profile' && seconds < 90) return tt('just now')
  if (seconds < 3600) return tt('{0} min ago', [Math.max(1, Math.round(seconds / 60))])
  if (seconds < 86400) return tt('{0} h ago', [Math.round(seconds / 3600)])
  if (view === 'usage' || seconds < 30 * 86400) return tt('{0} d ago', [Math.round(seconds / 86400)])
  return formatAccountDate(iso)
}
