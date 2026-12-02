import type { JobCard as JobCardData, Stage } from "@ardua/shared";
import { AlertTriangle, Ban, BookmarkCheck, Clock, MapPin, Wallet } from "lucide-react";
import { postedAgo } from "@/lib/time";
import { CompanyLogo } from "./CompanyLogo";
import { SignalLabel } from "./SignalLabel";

const WORK_MODES = { remote: "Remote", hybrid: "Hybrid", on_site: "On-site" } as const;

const STAGES: Record<Stage, string> = {
  saved: "Saved",
  applied: "Applied",
  interviewing: "Interviewing",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

function placeLine(job: JobCardData): string | null {
  const mode = job.workMode ? WORK_MODES[job.workMode] : null;
  // "Remote (US)" already says Remote.
  if (job.locationText && mode && !job.locationText.startsWith(mode)) return `${job.locationText} · ${mode}`;
  return job.locationText ?? mode;
}

export function JobCard({ job, now }: { job: JobCardData; now: Date }) {
  const place = placeLine(job);
  return (
    <article
      aria-label={`${job.title} at ${job.companyName}`}
      className="flex gap-4 rounded-xl border border-border bg-card p-4 transition-colors hover:border-foreground/15 sm:p-5"
    >
      <CompanyLogo name={job.companyName} domain={job.companyDomain} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[15px] font-semibold tracking-tight">{job.title}</h3>
            <div className="truncate text-sm text-muted-foreground">{job.companyName}</div>
          </div>
          <SignalLabel label={job.match.label} className="shrink-0 pt-0.5" />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
          {place ? (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-3.5" />
              {place}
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
          {job.match.warnings.map((w) => (
            <span
              key={w}
              className="inline-flex items-center gap-1 rounded-md bg-warn/10 px-1.5 py-0.5 text-[11.5px] font-medium text-warn"
            >
              <AlertTriangle className="size-3" />
              {w}
            </span>
          ))}
        </div>

        {job.match.conflictQuote ? (
          <p className="mt-3 flex gap-2 text-[13px] text-muted-foreground">
            <Ban className="mt-0.5 size-3.5 shrink-0" />
            <span>“{job.match.conflictQuote}”</span>
          </p>
        ) : null}
      </div>
    </article>
  );
}
