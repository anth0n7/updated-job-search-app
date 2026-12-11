const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// "2h ago", for when a Job Listing was posted or last fetched.
export function postedAgo(iso: string, now: Date): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < MIN) return "Just now";
  if (ms < HOUR) return `${Math.floor(ms / MIN)}m ago`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h ago`;
  if (ms < 30 * DAY) return `${Math.floor(ms / DAY)}d ago`;
  return `${Math.floor(ms / (30 * DAY))}mo ago`;
}

const fullDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

// "Dec 3, 2026", for the day something happened.
export function onDate(iso: string): string {
  return fullDate.format(new Date(iso));
}

// "17h 42m", for how long until a Demo Account is deleted.
export function timeLeft(iso: string, now: Date): string {
  const ms = Math.max(0, new Date(iso).getTime() - now.getTime());
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.floor((ms % HOUR) / MIN);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}
