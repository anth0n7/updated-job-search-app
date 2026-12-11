import type { JobCard as JobCardData, Stage, WarningTag } from "@ardua/shared";
import {
  AlertTriangle,
  Ban,
  Bookmark,
  BookmarkCheck,
  Clock,
  CloudDownload,
  EyeOff,
  MapPin,
  Wallet,
} from "lucide-react";
import { postedAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { CompanyLogo } from "./CompanyLogo";
import { SignalLabel } from "./SignalLabel";
import { SourceCredit } from "./SourceCredit";
import { Button } from "./ui/button";

export const WORK_MODES = { remote: "Remote", hybrid: "Hybrid", on_site: "On-site" } as const;

export const STAGES: Record<Stage, string> = {
  saved: "Saved",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

export function placeLine(job: Pick<JobCardData, "locationText" | "workMode">): string | null {
  const mode = job.workMode ? WORK_MODES[job.workMode] : null;
  // "Remote (US)" already says Remote.
  if (job.locationText && mode && !job.locationText.startsWith(mode)) return `${job.locationText} · ${mode}`;
  return job.locationText ?? mode;
}

// The warnings a Job Listing shows: its Match's, and "Check location" when it doesn't say where it is.
export function warningsOf(job: {
  checkLocation: boolean;
  match: { warnings: WarningTag[] } | null;
}): WarningTag[] {
  const warnings = job.match?.warnings ?? [];
  return job.checkLocation && !warnings.includes("Check location")
    ? ["Check location", ...warnings]
    : warnings;
}

// Warning tags such as Check location, on a card or in the job details panel.
export function WarningTags({ warnings }: { warnings: WarningTag[] }) {
  return warnings.map((w) => (
    <span
      key={w}
      className="inline-flex items-center gap-1 rounded-md bg-warn/10 px-1.5 py-0.5 text-[11.5px] font-medium text-warn"
    >
      <AlertTriangle className="size-3" />
      {w}
    </span>
  ));
}

// When a fetched Job Listing was fetched, where from, and its original page, as far as known.
export function SourceNote({ source, now }: { source: JobCardData["source"]; now: Date }) {
  if (!source) return null;
  const ago = postedAgo(source.fetchedAt, now).replace("Just now", "just now");
  return (
    <>
      <span className="inline-flex items-center gap-1.5">
        <CloudDownload className="size-3.5" />
        <span>
          Fetched {source.name ? `from ${source.name} ` : ""}
          <time dateTime={source.fetchedAt}>{ago}</time>
        </span>
      </span>
      {source.url ? (
        <a
          href={source.url}
          target="_blank"
          rel="noopener"
          className="underline decoration-dotted underline-offset-2 hover:text-foreground"
          // Inside a card, which opens the panel on click and on Enter or Space.
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          Original listing
        </a>
      ) : null}
    </>
  );
}

// A job card. Clicking it (or Enter or Space) opens the job details panel. Save and Hide
// show on hover or focus on wide screens, always on phones.
export function JobCard({
  job,
  now,
  selected,
  onOpen,
  onSave,
  onHide,
  saving = false,
}: {
  job: JobCardData;
  now: Date;
  selected: boolean;
  onOpen: () => void;
  onSave: () => void;
  onHide: () => void;
  saving?: boolean;
}) {
  const place = placeLine(job);
  return (
    // A div, not a <button>: the card holds a heading, which a button can't.
    <div
      role="button"
      tabIndex={0}
      aria-label={`${job.title} at ${job.companyName}`}
      aria-current={selected || undefined}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        "group flex cursor-pointer gap-4 rounded-xl border border-border bg-card p-4 transition-all outline-none hover:border-foreground/15 hover:shadow-[0_1px_0_0_var(--border),0_8px_24px_-12px_rgb(0_0_0/0.25)] focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:p-5",
        selected && "border-primary/40 ring-1 ring-primary/30",
      )}
    >
      <CompanyLogo name={job.companyName} domain={job.companyDomain} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold tracking-tight">{job.title}</h3>
            <div className="truncate text-sm text-muted-foreground">{job.companyName}</div>
          </div>
          <div
            className="-my-1 flex opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:opacity-0"
            // The card opens the panel on click and on Enter or Space; these buttons shouldn't.
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {job.applicationStage ? null : (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Save"
                title="Save as an Application"
                disabled={saving}
                onClick={onSave}
              >
                <Bookmark />
              </Button>
            )}
            <Button size="icon-sm" variant="ghost" aria-label="Hide" title="Hide" onClick={onHide}>
              <EyeOff />
            </Button>
          </div>
          {job.match ? (
            <SignalLabel label={job.match.label} className="shrink-0 pt-0.5" />
          ) : (
            <span className="shrink-0 pt-0.5 text-[13px] text-muted-foreground">Not scored yet</span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
          {place ? (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-3.5 shrink-0" />
              {/* A federal Job Listing can have dozens of places. */}
              <span className="line-clamp-2">{place}</span>
            </span>
          ) : null}
          {job.salaryText ? (
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="size-3.5" />
              {job.salaryText}
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" />
            <time dateTime={job.postedAt}>{postedAgo(job.postedAt, now)}</time>
          </span>
          {job.applicationStage ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
              <BookmarkCheck className="size-3.5" />
              {STAGES[job.applicationStage]}
            </span>
          ) : null}
          <SourceNote source={job.source} now={now} />
          {job.credits.map((credit) => (
            <SourceCredit key={credit.url} credit={credit} />
          ))}
          <WarningTags warnings={warningsOf(job)} />
        </div>

        {job.match?.conflictQuote ? (
          <p className="mt-3 flex gap-2 text-[13px] text-muted-foreground">
            <Ban className="mt-0.5 size-3.5 shrink-0" />
            <span>
              <span className="font-medium">Location conflict:</span> “{job.match.conflictQuote}”
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
