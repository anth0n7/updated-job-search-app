const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// "2h ago", for when a Job Listing was posted.
export function postedAgo(iso: string, now: Date): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < MIN) return "Just now";
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`;
  if (ms < 30 * DAY) return `${Math.floor(ms / DAY)}d ago`;
  return `${Math.floor(ms / (30 * DAY))}mo ago`;
}
