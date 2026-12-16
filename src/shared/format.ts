// Shared, pure formatting helpers used across Glidepath and its sibling
// plugins (pullRequests, ...) - extracted out of GlidepathPage.tsx
// specifically so a shared "3 days is stale" convention and shared
// relative/absolute time formatting stay in exactly one place rather than
// drifting into near-identical copies. Anything with UI dependencies
// (styles, React components) stays local to each module instead - a
// consistent *look* is worth more shared code than these three are, but
// pulling a whole styling system into a "shared" grab-bag tends to make it
// a dumping ground instead.

export const STALE_THRESHOLD_MS = 3 * 24 * 60 * 60 * 1000;

export function relativeTime(when?: string | Date): string {
  if (!when) return '—';
  const ms = Date.now() - new Date(when).getTime();
  if (Number.isNaN(ms)) return '—';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/**
 * How long until a moment still to come: "in 40 minutes", "in 5 hours", "in 3 days" (days, to the nearest, from 48 hours
 * on). Undefined once it has passed: say that with relativeTime, which knows only the past.
 */
export function timeUntil(when: string | Date, now: number = Date.now()): string | undefined {
  const ms = new Date(when).getTime() - now;
  if (Number.isNaN(ms) || ms <= 0) return undefined;
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'in less than a minute';
  if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  return `in ${Math.round(ms / 86_400_000)} days`;
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}
