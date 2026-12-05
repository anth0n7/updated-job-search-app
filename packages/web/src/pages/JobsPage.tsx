import { jobListingTabs, type JobListingTab } from "@ardua/shared";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Briefcase, RotateCw, Sparkles } from "lucide-react";
import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { JobCard } from "@/components/JobCard";
import { JobDetailsPanel } from "@/components/JobDetailsPanel";
import { EmptyState, Page } from "@/components/Page";
import { Button } from "@/components/ui/button";
import { ApiError, fetchJobListings, useSaveApplication, useStartDemo, useViewer } from "@/lib/api";
import { cn } from "@/lib/utils";

const TAB_NAMES: Record<JobListingTab, string> = {
  "for-you": "For you",
  new: "New",
  "not-for-you": "Probably not for you",
};

const EMPTY_TAB: Record<JobListingTab, { title: string; body: string }> = {
  "for-you": {
    title: "No Job Listings yet",
    body: "Ardua fetches new Job Listings every 6 hours. They'll show up here.",
  },
  new: { title: "Nothing new", body: "No Job Listings were posted in the last 3 days." },
  "not-for-you": {
    title: "Nothing here",
    body: "Job Listings that conflict with your Profile, such as one that requires a place you can't work, land here.",
  },
};

// The feed tab and the open Job Listing live in the address (?tab=new&job=<id>),
// so a reload or a shared link reopens the same view.
function useFeedParams() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab = jobListingTabs.find((t) => t === raw) ?? "for-you";
  const openJobId = params.get("job");

  const update = useCallback(
    (changes: { tab?: JobListingTab; job?: string | null }) =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (changes.tab) {
            if (changes.tab === "for-you") next.delete("tab");
            else next.set("tab", changes.tab);
          }
          if (changes.job !== undefined) {
            if (changes.job) next.set("job", changes.job);
            else next.delete("job");
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  // A new tab is a new list, so j / k would have nothing to move through: close the panel.
  const setTab = useCallback((t: JobListingTab) => update({ tab: t, job: null }), [update]);
  const openJob = useCallback((id: string) => update({ job: id }), [update]);
  const closeJob = useCallback(() => update({ job: null }), [update]);
  return { tab, setTab, openJobId, openJob, closeJob };
}

export function TryTheDemo() {
  const startDemo = useStartDemo();
  return (
    <EmptyState
      icon={<Sparkles />}
      title="See Ardua with sample data"
      action={
        <div className="flex flex-col items-center gap-2">
          <Button
            size="lg"
            className="px-4"
            disabled={startDemo.isPending}
            onClick={() => startDemo.mutate()}
          >
            {startDemo.isPending ? "Setting up your demo…" : "Try the demo"}
            {startDemo.isPending ? null : <ArrowRight />}
          </Button>
          {startDemo.isError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {startDemo.error instanceof ApiError && startDemo.error.status === 429
                ? startDemo.error.serverMessage
                : "Couldn't start the demo. Try again in a moment."}
            </p>
          ) : null}
        </div>
      }
    >
      Get your own private copy of a junior developer's job search: about 30 ranked Job Listings and their
      Applications. No sign-up. It's deleted after 24 hours.
    </EmptyState>
  );
}

function Feed() {
  const { tab, setTab, openJobId, openJob, closeJob } = useFeedParams();
  const query = useQuery({ queryKey: ["job-listings", tab], queryFn: () => fetchJobListings(tab) });
  const save = useSaveApplication();
  const now = new Date();

  return (
    <>
      <div
        role="tablist"
        aria-label="Jobs feed"
        className="mb-4 flex gap-5 overflow-x-auto border-b border-border"
      >
        {jobListingTabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 pt-1 pb-2.5 text-[13px] font-medium transition-colors",
              tab === t
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {TAB_NAMES[t]}
            {query.data ? (
              <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums">
                {query.data.counts[t]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div role="tabpanel" aria-label={TAB_NAMES[tab]}>
        {query.isPending ? (
          <div aria-label="Loading Job Listings" className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[104px] animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : query.isError ? (
          <EmptyState
            icon={<AlertTriangle />}
            title="Couldn't load Job Listings"
            action={
              <Button variant="outline" onClick={() => query.refetch()}>
                <RotateCw /> Try again
              </Button>
            }
          >
            Something went wrong reaching Ardua. Check your connection and try again.
          </EmptyState>
        ) : query.data.jobListings.length === 0 ? (
          <EmptyState icon={<Briefcase />} title={EMPTY_TAB[tab].title}>
            {EMPTY_TAB[tab].body}
          </EmptyState>
        ) : (
          <>
            {tab === "not-for-you" ? (
              <p className="mb-4 text-[13px] text-muted-foreground">
                Something in these listings conflicts with your Profile. They're kept here, with the reason,
                in case it's wrong.
              </p>
            ) : null}
            <ul className="flex flex-col gap-3">
              {query.data.jobListings.map((job) => (
                <li key={job.id}>
                  <JobCard
                    job={job}
                    now={now}
                    selected={job.id === openJobId}
                    onOpen={() => openJob(job.id)}
                    onSave={() => save.mutate(job.id)}
                    saving={save.isPending && save.variables === job.id}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {openJobId ? (
        <JobDetailsPanel
          jobId={openJobId}
          jobIds={query.data?.jobListings.map((j) => j.id) ?? []}
          onOpen={openJob}
          onClose={closeJob}
        />
      ) : null}
    </>
  );
}

export function JobsPage() {
  const viewer = useViewer();
  const [params] = useSearchParams();
  // On wide screens the list moves aside, so the panel sits beside it rather than over it.
  const panelOpen = params.has("job");
  const description =
    viewer.data?.kind === "demo"
      ? "Sample Job Listings, ranked by how well the sample User matches."
      : "Job Listings ranked by how well you match.";

  return (
    <div className={cn(panelOpen && "xl:pr-[560px]")}>
      <Page title="Jobs" description={description}>
        {viewer.isPending ? (
          <div aria-label="Loading" className="h-40 animate-pulse rounded-xl bg-muted/60" />
        ) : viewer.isError ? (
          <EmptyState
            icon={<AlertTriangle />}
            title="Couldn't reach Ardua"
            action={
              <Button variant="outline" onClick={() => viewer.refetch()}>
                <RotateCw /> Try again
              </Button>
            }
          >
            Check your connection and try again.
          </EmptyState>
        ) : viewer.data ? (
          <Feed />
        ) : (
          <TryTheDemo />
        )}
      </Page>
    </div>
  );
}
