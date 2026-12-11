import { useQueryClient } from "@tanstack/react-query";
import { Hourglass, PauseCircle, RotateCw } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useScoring } from "@/lib/api";

// Above the Jobs feed: how many new Job Listings aren't in it yet, because they haven't been scored.
export function BeingChecked() {
  const { data } = useScoring();
  const queryClient = useQueryClient();
  if (!data || data.waiting === 0) return null;
  const { waiting, standing } = data;
  const found = waiting === 1 ? "1 new Job Listing" : `${waiting.toLocaleString("en-US")} new Job Listings`;
  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] text-muted-foreground"
    >
      {standing === "ok" ? <Hourglass className="size-4" /> : <PauseCircle className="size-4" />}
      <span className="flex-1">
        {standing === "ok" ? (
          `${found} ${waiting === 1 ? "is" : "are"} being checked`
        ) : standing === "capped" ? (
          <>
            {found} not scored yet. You've reached your AI limit for this month; the newest are scored first
            when it starts again.{" "}
            <Link className="underline underline-offset-2 hover:text-foreground" to="/settings">
              See your usage
            </Link>
          </>
        ) : (
          `${found} not scored yet. AI scoring is paused.`
        )}
      </span>
      {standing === "ok" ? (
        <Button
          size="xs"
          variant="ghost"
          onClick={() => void queryClient.invalidateQueries({ queryKey: ["job-listings", "feed"] })}
        >
          <RotateCw /> Refresh
        </Button>
      ) : null}
    </div>
  );
}
