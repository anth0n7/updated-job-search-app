import { providerNames, type JobDetails, type MatchRequirement } from "@ardua/shared";
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  Archive,
  Ban,
  Bookmark,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CircleX,
  Clock,
  EyeOff,
  FileText,
  History,
  MapPin,
  RotateCw,
  ShieldQuestion,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useJobDetails, useSaveApplication } from "@/lib/api";
import { onDate, postedAgo } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ApplicationTab } from "./ApplicationTab";
import { CompanyLogo } from "./CompanyLogo";
import { HiddenBanner, type HideTarget } from "./Hiding";
import { placeLine, STAGES, warningsOf, WarningTags } from "./JobCard";
import { SignalLabel } from "./SignalLabel";
import { PasteDescription, Rescoring, UnscoredJob } from "./UnscoredJob";

const KINDS: Record<MatchRequirement["kind"], string> = {
  skill: "Skill",
  experience: "Experience",
  credential: "Credential",
  eligibility: "Eligibility",
  soft: "Soft trait",
};

const VERDICTS: Record<MatchRequirement["verdict"], string> = {
  met: "Met",
  partial: "Partial",
  not_met: "Not met",
  unknown: "Unknown",
};

function VerdictIcon({ r }: { r: MatchRequirement }) {
  if (!r.verified) return <ShieldQuestion className="size-4 text-muted-foreground" />;
  if (r.verdict === "met") return <CircleCheck className="size-4 text-l-strong" />;
  if (r.verdict === "partial") return <CircleDot className="size-4 text-l-stretch" />;
  if (r.verdict === "not_met") return <CircleX className="size-4 text-destructive" />;
  return <CircleHelp className="size-4 text-muted-foreground" />;
}

function QuoteTag({ children }: { children: string }) {
  return (
    <span className="mr-1.5 text-[10.5px] font-semibold tracking-wider text-muted-foreground/70 uppercase">
      {children}
    </span>
  );
}

function RequirementRow({ r }: { r: MatchRequirement }) {
  const meta = [KINDS[r.kind], r.mustHave ? "Must-have" : "Nice to have"];
  if (!r.countsTowardLabel) meta.push("Doesn't count");
  return (
    <li className="grid grid-cols-[20px_1fr] gap-x-3 border-b border-border/70 py-3 last:border-0">
      <div className="pt-0.5">
        <VerdictIcon r={r} />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13.5px] font-medium">
            {r.verified ? VERDICTS[r.verdict] : "Couldn't verify"}
          </span>
          <span className="text-xs text-muted-foreground">{meta.join(" · ")}</span>
        </div>
        <div className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-muted-foreground">
          <p>
            <QuoteTag>Listing</QuoteTag>“{r.listingQuote}”
          </p>
          {r.evidenceQuote ? (
            <p>
              <QuoteTag>{r.evidenceSource === "profile" ? "From your Profile" : "You"}</QuoteTag>
              <span className={cn(!r.verified && "line-through decoration-muted-foreground/50")}>
                “{r.evidenceQuote}”
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground/70">
              <QuoteTag>You</QuoteTag>Nothing found in your Resume or Profile
            </p>
          )}
          {!r.verified ? (
            <p className="text-muted-foreground/80">
              This quote wasn't found in your Resume or Profile, so it counts as unknown.
            </p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function MatchTab({ job }: { job: JobDetails }) {
  return (
    <div className="space-y-6">
      {job.match?.outOfDate ? <Rescoring key={`${job.id} rescoring`} job={job} /> : null}
      {job.match ? <Match match={job.match} /> : <UnscoredJob key={job.id} job={job} />}
      <Description key={`${job.id} description`} job={job} />
    </div>
  );
}

function Match({ match }: { match: NonNullable<JobDetails["match"]> }) {
  const counted = match.requirements.filter((r) => r.countsTowardLabel);
  const notCounted = match.requirements.filter((r) => !r.countsTowardLabel);
  const tiles = [
    ["Met", match.counts.met, "text-l-strong"],
    ["Partial", match.counts.partial, "text-l-stretch"],
    ["Not met", match.counts.notMet, "text-destructive"],
    ["Unknown", match.counts.unknown, "text-muted-foreground"],
  ] as const;
  // The listing's own words about where the job is, when the place needs a closer look.
  const placeQuote =
    match.conflictQuote ?? (match.warnings.includes("Check location") ? match.locationQuote : null);

  return (
    <>
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <SignalLabel label={match.label} className="text-sm" />
          <span className="text-sm text-muted-foreground">{match.summary}</span>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          {tiles.map(([name, n, color]) => (
            <div key={name} className="rounded-lg bg-muted/60 py-2">
              <div className={cn("text-lg font-semibold tabular-nums", color)}>{n}</div>
              <div className="text-[11px] text-muted-foreground">{name}</div>
            </div>
          ))}
        </div>
        {placeQuote ? (
          <p className="mt-3 flex gap-2 text-[12.5px] text-muted-foreground">
            {match.conflictQuote ? (
              <Ban className="mt-0.5 size-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warn" />
            )}
            <span>
              <QuoteTag>Location</QuoteTag>“{placeQuote}”
            </span>
          </p>
        ) : null}
        <p className="mt-3 text-xs text-muted-foreground">
          {match.isLoose
            ? `A Loose Match, judged from your Profile alone.${match.outOfDate ? "" : " Add a Resume for a full Match."}`
            : match.outOfDate
              ? "Judged against your Resume and Profile as they were."
              : "Judged against your Primary Resume and your Profile."}{" "}
          The counts cover must-haves only.
        </p>
      </div>

      {counted.length > 0 ? (
        <section>
          <h3 className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Must-haves
          </h3>
          <ul>
            {counted.map((r, i) => (
              <RequirementRow key={i} r={r} />
            ))}
          </ul>
        </section>
      ) : null}
      {notCounted.length > 0 ? (
        <section>
          <h3 className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Nice to have and soft traits{" "}
            <span className="tracking-normal normal-case text-muted-foreground/70">
              · shown, never counted
            </span>
          </h3>
          <ul>
            {notCounted.map((r, i) => (
              <RequirementRow key={i} r={r} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Description({ job }: { job: JobDetails }) {
  const [replacing, setReplacing] = useState(false);
  if (!job.description) return null;
  const stop = () => setReplacing(false);
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Description</h3>
        {job.descriptionPasted && !replacing ? (
          <Button variant="outline" size="xs" onClick={() => setReplacing(true)}>
            Replace description
          </Button>
        ) : null}
      </div>
      {replacing ? (
        <PasteDescription job={job} onCancel={stop} onSaved={stop} />
      ) : (
        <p className="text-[13.5px] leading-relaxed whitespace-pre-line text-foreground/85">
          {job.description}
        </p>
      )}
    </section>
  );
}

export type PanelTab = "match" | "application";

function Details({
  job,
  now,
  tab,
  onTab,
  onHide,
  onDeleted,
}: {
  job: JobDetails;
  now: Date;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  onHide: (job: HideTarget) => void;
  onDeleted: () => void;
}) {
  const save = useSaveApplication();
  const saveAndShow = () => save.mutate(job.id, { onSuccess: () => onTab("application") });
  const place = placeLine(job);
  return (
    <>
      <div className="flex items-start gap-4">
        <CompanyLogo name={job.companyName} domain={job.companyDomain} className="size-12" />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{job.title}</h2>
          <div className="mt-0.5 text-[14px] text-muted-foreground">{job.companyName}</div>
        </div>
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
        <WarningTags warnings={warningsOf(job)} />
        {job.closedAt ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">
            <Archive className="size-3.5" /> No longer listed
          </span>
        ) : null}
        {/* Also the credit remoteProviders ask for, so not "nofollow" or "noreferrer". */}
        {job.sources.map((s) => (
          <span key={s.url}>
            From{" "}
            <a
              href={s.url}
              target="_blank"
              rel="noopener"
              className="underline decoration-dotted underline-offset-2 hover:text-foreground"
            >
              {providerNames[s.provider]}
            </a>
            , last checked <time dateTime={s.lastSeenAt}>{postedAgo(s.lastSeenAt, now)}</time>
          </span>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {job.applicationStage ? (
          <Button variant="secondary" onClick={() => onTab("application")}>
            <ArrowRightLeft /> Application · {STAGES[job.applicationStage]}
          </Button>
        ) : (
          <Button disabled={save.isPending} onClick={saveAndShow}>
            <Bookmark /> Save
          </Button>
        )}
        {job.originalUrl ? (
          <a
            href={job.originalUrl}
            target="_blank"
            rel="noopener"
            className={cn(buttonVariants({ variant: "outline" }), "text-foreground")}
          >
            Open original <ArrowUpRight />
          </a>
        ) : null}
        {job.hiddenBy ? null : (
          <Button variant="ghost" onClick={() => onHide(job)}>
            <EyeOff /> Hide
          </Button>
        )}
      </div>
      {job.hiddenBy ? <HiddenBanner job={job} /> : null}
      {job.listingChangedAt ? (
        <p className="mt-4 flex gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
          <History className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <span className="font-medium text-foreground">
              The listing changed on{" "}
              <time dateTime={job.listingChangedAt}>{onDate(job.listingChangedAt)}</time>
            </span>
            . You're seeing it as it was when you applied.
          </span>
        </p>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => onTab(v as PanelTab)} className="mt-6">
        <TabsList variant="line" className="w-full justify-start gap-4 border-b border-border px-0">
          <TabsTrigger value="match" className="flex-none px-0">
            <FileText /> Match
          </TabsTrigger>
          <TabsTrigger value="application" className="flex-none px-0">
            <Bookmark /> Application
            {job.applicationStage ? (
              <span className="text-xs text-muted-foreground">· {STAGES[job.applicationStage]}</span>
            ) : null}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="match" className="pt-5">
          <MatchTab job={job} />
        </TabsContent>
        <TabsContent value="application" className="pt-5">
          <ApplicationTab
            applicationId={job.applicationId}
            onSave={saveAndShow}
            saving={save.isPending}
            onDeleted={onDeleted}
          />
        </TabsContent>
      </Tabs>
    </>
  );
}

// Keys typed into a field are text, not shortcuts.
function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable]");
}

// The job details panel (one Job Listing): beside the list, which stays visible and clickable.
// j / k move to the next / previous Job Listing in the list, Esc closes.
export function JobDetailsPanel({
  jobId,
  jobIds,
  onOpen,
  onClose,
  onHide,
  initialTab = "match",
}: {
  jobId: string;
  // The list's order, for j / k.
  jobIds: string[];
  onOpen: (id: string) => void;
  onClose: () => void;
  // From useHiding, on the page the panel is beside.
  onHide: (job: HideTarget) => void;
  initialTab?: PanelTab;
}) {
  const query = useJobDetails(jobId);
  // Kept while moving with j / k, so reviewing Applications stays on the Application tab.
  const [tab, setTab] = useState<PanelTab>(initialTab);
  const index = jobIds.indexOf(jobId);
  const prev = index > 0 ? jobIds[index - 1] : undefined;
  const next = index >= 0 && index < jobIds.length - 1 ? jobIds[index + 1] : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "j" && next) onOpen(next);
      else if (e.key === "k" && prev) onOpen(prev);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onOpen, onClose]);

  return (
    <aside
      aria-label="Job details"
      className="fixed top-(--demo-strip-h) right-0 bottom-0 z-30 w-full overflow-y-auto border-l border-border bg-background px-5 pt-4 pb-28 shadow-[-20px_0_60px_-30px_rgb(0_0_0/0.5)] duration-200 animate-in fade-in-0 slide-in-from-right-4 sm:w-[560px] md:pb-10"
    >
      <div className="flex items-center gap-1 pb-4">
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close" title="Close (Esc)">
          <X />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => prev && onOpen(prev)}
          disabled={!prev}
          aria-label="Previous Job Listing"
          title="Previous (k)"
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => next && onOpen(next)}
          disabled={!next}
          aria-label="Next Job Listing"
          title="Next (j)"
        >
          <ChevronDown />
        </Button>
        {index >= 0 ? (
          <span className="ml-1 hidden text-xs text-muted-foreground sm:inline">
            {index + 1} of {jobIds.length} · <Kbd>j</Kbd> <Kbd>k</Kbd> to move
          </span>
        ) : null}
      </div>

      {query.isPending ? (
        <div aria-label="Loading the Job Listing" className="space-y-3">
          <div className="h-12 animate-pulse rounded-lg bg-muted/60" />
          <div className="h-40 animate-pulse rounded-xl bg-muted/60" />
        </div>
      ) : query.isError ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <p className="font-medium">Couldn't load this Job Listing</p>
          <Button variant="outline" className="mt-4" onClick={() => query.refetch()}>
            <RotateCw /> Try again
          </Button>
        </div>
      ) : (
        <Details
          job={query.data}
          now={new Date()}
          tab={tab}
          onTab={setTab}
          onHide={onHide}
          onDeleted={onClose}
        />
      )}
    </aside>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
      {children}
    </kbd>
  );
}
