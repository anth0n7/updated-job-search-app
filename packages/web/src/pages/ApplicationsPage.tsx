import {
  APPLICATION_TEXT_LIMITS,
  stages,
  workModes,
  type AddElsewhereRequest,
  type ApplicationRow,
  type Stage,
} from "@ardua/shared";
import { AlertTriangle, ChevronDown, FolderKanban, Plus, RotateCw } from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { StageSelect } from "@/components/ApplicationTab";
import { CompanyLogo } from "@/components/CompanyLogo";
import { STAGES, WORK_MODES } from "@/components/JobCard";
import { useHiding } from "@/components/Hiding";
import { JobDetailsPanel } from "@/components/JobDetailsPanel";
import { EmptyState, Page } from "@/components/Page";
import { SignalLabel } from "@/components/SignalLabel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAddFoundElsewhere, useApplicationEdits, useApplications, useViewer } from "@/lib/api";
import { onDate } from "@/lib/time";
import { cn } from "@/lib/utils";

const STAGE_DOT: Record<Stage, string> = {
  saved: "bg-muted-foreground/60",
  applied: "bg-primary",
  interviewing: "bg-l-stretch",
  offer: "bg-l-strong",
  rejected: "bg-destructive/70",
  withdrawn: "bg-muted-foreground/40",
};

// Ended pursuits start collapsed, so active ones stand out.
const COLLAPSED_AT_FIRST: Stage[] = ["rejected", "withdrawn"];

const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function ApplicationRowItem({ row, onOpen }: { row: ApplicationRow; onOpen: () => void }) {
  const { moveStage } = useApplicationEdits(row.id);
  const { jobListing } = row;
  const detail = [
    jobListing.handAdded ? "Added by hand" : null,
    jobListing.closedAt ? "No longer listed" : null,
    jobListing.listingChangedAt ? `The listing changed on ${onDate(jobListing.listingChangedAt)}` : null,
    row.lastNote ?? jobListing.locationText,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="border-b border-border/70 last:border-0">
      <div
        role="button"
        tabIndex={0}
        aria-label={`${jobListing.title} at ${jobListing.companyName}`}
        onClick={onOpen}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpen();
          }
        }}
        className="flex cursor-pointer items-center gap-3 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:bg-muted/50"
      >
        <CompanyLogo name={jobListing.companyName} domain={jobListing.companyDomain} className="size-8" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium">
            {jobListing.title}{" "}
            <span className="font-normal text-muted-foreground">· {jobListing.companyName}</span>
          </div>
          {detail ? <div className="truncate text-xs text-muted-foreground">{detail}</div> : null}
        </div>
        {row.matchLabel ? (
          <SignalLabel label={row.matchLabel} className="hidden shrink-0 sm:inline-flex" />
        ) : null}
        <StageSelect
          stage={row.stage}
          label={`Stage of ${jobListing.title}`}
          disabled={moveStage.isPending}
          onChange={(stage) => moveStage.mutate({ stage })}
          className="h-7 w-auto shrink-0 px-1.5 text-xs"
        />
        <time
          dateTime={row.updatedAt}
          className="hidden w-14 shrink-0 text-right text-xs text-muted-foreground md:block"
        >
          {dayFormat.format(new Date(row.updatedAt))}
        </time>
      </div>
    </li>
  );
}

function StageGroup({
  stage,
  rows,
  open,
  onToggle,
  onOpenJob,
}: {
  stage: Stage;
  rows: ApplicationRow[];
  open: boolean;
  onToggle: () => void;
  onOpenJob: (jobListingId: string) => void;
}) {
  return (
    <section aria-label={STAGES[stage]}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="mb-2 flex w-full items-center gap-2 text-[13px] font-medium"
      >
        <ChevronDown
          className={cn("size-4 text-muted-foreground transition-transform", !open && "-rotate-90")}
        />
        <span className={cn("size-2 rounded-full", STAGE_DOT[stage])} />
        {STAGES[stage]}
        <span className="text-muted-foreground tabular-nums">{rows.length}</span>
      </button>
      {open ? (
        rows.length > 0 ? (
          <ul className="overflow-hidden rounded-xl border border-border bg-card">
            {rows.map((row) => (
              <ApplicationRowItem key={row.id} row={row} onOpen={() => onOpenJob(row.jobListing.id)} />
            ))}
          </ul>
        ) : (
          <p className="pl-6 text-xs text-muted-foreground">None</p>
        )
      ) : null}
    </section>
  );
}

const EMPTY_JOB = {
  title: "",
  companyName: "",
  locationText: "",
  workMode: "",
  salaryText: "",
  description: "",
};

function AddElsewhereDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: viewer } = useViewer();
  const add = useAddFoundElsewhere();
  const [job, setJob] = useState(EMPTY_JOB);
  const field = (name: keyof typeof EMPTY_JOB) => ({
    value: job[name],
    onChange: (e: { target: { value: string } }) => setJob((j) => ({ ...j, [name]: e.target.value })),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: AddElsewhereRequest = {
      title: job.title,
      companyName: job.companyName,
      locationText: job.locationText || null,
      workMode: (job.workMode || null) as AddElsewhereRequest["workMode"],
      salaryText: job.salaryText || null,
      description: job.description || null,
    };
    add.mutate(body, {
      onSuccess: () => {
        setJob(EMPTY_JOB);
        onOpenChange(false);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a job you found elsewhere</DialogTitle>
            <DialogDescription>
              {viewer?.kind === "demo"
                ? "It's private to you and starts at Saved. Not scored in the demo."
                : "It's private to you and starts at Saved."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Input
              aria-label="Job title"
              placeholder="Job title"
              required
              maxLength={APPLICATION_TEXT_LIMITS.title}
              {...field("title")}
            />
            <Input
              aria-label="Company"
              placeholder="Company"
              required
              maxLength={APPLICATION_TEXT_LIMITS.companyName}
              {...field("companyName")}
            />
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Input
                aria-label="Location"
                placeholder="Location (optional)"
                maxLength={APPLICATION_TEXT_LIMITS.locationText}
                {...field("locationText")}
              />
              <select
                aria-label="Work mode"
                className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
                {...field("workMode")}
              >
                <option value="">Work mode</option>
                {workModes.map((m) => (
                  <option key={m} value={m}>
                    {WORK_MODES[m]}
                  </option>
                ))}
              </select>
            </div>
            <Input
              aria-label="Salary"
              placeholder="Salary, as listed (optional)"
              maxLength={APPLICATION_TEXT_LIMITS.salaryText}
              {...field("salaryText")}
            />
            <Textarea
              aria-label="Description"
              placeholder="Paste the description (optional)"
              className="min-h-24"
              maxLength={APPLICATION_TEXT_LIMITS.description}
              {...field("description")}
            />
          </div>
          {add.isError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {add.error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={add.isPending}>
              Add as Saved
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// The open Job Listing lives in the address (?job=<id>), as on the Jobs page.
function useOpenJob() {
  const [params, setParams] = useSearchParams();
  const openJobId = params.get("job");
  const setJob = useCallback(
    (id: string | null) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id) next.set("job", id);
          else next.delete("job");
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  return { openJobId, openJob: setJob, closeJob: useCallback(() => setJob(null), [setJob]) };
}

function ApplicationsList({ onAdd }: { onAdd: () => void }) {
  const query = useApplications();
  const { openJobId, openJob, closeJob } = useOpenJob();
  const { hide, notice } = useHiding((id) => {
    if (id === openJobId) closeJob();
  });
  const [collapsed, setCollapsed] = useState<Stage[]>(COLLAPSED_AT_FIRST);

  if (query.isPending) {
    return <div aria-label="Loading Applications" className="h-40 animate-pulse rounded-xl bg-muted/60" />;
  }
  if (query.isError) {
    return (
      <EmptyState
        icon={<AlertTriangle />}
        title="Couldn't load Applications"
        action={
          <Button variant="outline" onClick={() => query.refetch()}>
            <RotateCw /> Try again
          </Button>
        }
      >
        Something went wrong reaching Ardua. Check your connection and try again.
      </EmptyState>
    );
  }
  const rows = query.data;
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<FolderKanban />}
        title="No Applications yet"
        action={
          <Button variant="outline" onClick={onAdd}>
            <Plus /> Add a job you found elsewhere
          </Button>
        }
      >
        Save a Job Listing from Jobs to start tracking it here.
      </EmptyState>
    );
  }

  // In Stage order, as each group shows them, for j / k in the panel.
  const visibleJobIds = stages
    .filter((s) => !collapsed.includes(s))
    .flatMap((s) => rows.filter((r) => r.stage === s).map((r) => r.jobListing.id));

  return (
    <>
      <div className="space-y-5">
        {stages.map((stage) => (
          <StageGroup
            key={stage}
            stage={stage}
            rows={rows.filter((r) => r.stage === stage)}
            open={!collapsed.includes(stage)}
            onToggle={() =>
              setCollapsed((c) => (c.includes(stage) ? c.filter((s) => s !== stage) : [...c, stage]))
            }
            onOpenJob={openJob}
          />
        ))}
      </div>
      {openJobId ? (
        <JobDetailsPanel
          jobId={openJobId}
          jobIds={visibleJobIds}
          onOpen={openJob}
          onClose={closeJob}
          onHide={hide}
          initialTab="application"
        />
      ) : null}
      {notice}
    </>
  );
}

export function ApplicationsPage() {
  const viewer = useViewer();
  const applications = useApplications(!!viewer.data);
  const [params] = useSearchParams();
  // ?add is the way here from Watched Companies, for a company that can't be watched.
  const [adding, setAdding] = useState(params.has("add"));
  const rows = applications.data ?? [];
  const active = rows.filter((r) => !COLLAPSED_AT_FIRST.includes(r.stage)).length;
  const description = applications.data
    ? `${active} active · ${rows.length} total`
    : "Every Job Listing you've saved or applied to, by Stage.";

  return (
    <div className={cn(params.has("job") && "xl:pr-[560px]")}>
      <Page
        title="Applications"
        description={description}
        action={
          viewer.data ? (
            <Button onClick={() => setAdding(true)}>
              <Plus /> Add a job you found elsewhere
            </Button>
          ) : null
        }
      >
        {viewer.isPending ? (
          <div aria-label="Loading" className="h-40 animate-pulse rounded-xl bg-muted/60" />
        ) : viewer.data ? (
          <ApplicationsList onAdd={() => setAdding(true)} />
        ) : null}
      </Page>
      <AddElsewhereDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
