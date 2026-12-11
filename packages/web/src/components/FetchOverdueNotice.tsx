import { AlertTriangle } from "lucide-react";
import { useFetchStatus } from "@/lib/api";
import { postedAgo } from "@/lib/time";

// Warns, on every page, that Job Listings haven't been fetched for over a day.
export function FetchOverdueNotice() {
  const { data } = useFetchStatus();
  if (!data?.overdue || !data.lastFetchedAt) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-warn/30 bg-warn/10 px-4 py-3 text-[13px]"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
      <p>
        Job Listings may be out of date. They were last fetched{" "}
        <time dateTime={data.lastFetchedAt}>{postedAgo(data.lastFetchedAt, new Date())}</time>.
      </p>
    </div>
  );
}
