import { hasCriteria, jobListingTabs, type JobListingTab } from "@ardua/shared";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Briefcase, Building2, RotateCw, SearchX } from "lucide-react";
import { useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { BeingChecked } from "@/components/BeingChecked";
import { useHiding } from "@/components/Hiding";
import { JobCard } from "@/components/JobCard";
import { JobDetailsPanel } from "@/components/JobDetailsPanel";
import { EmptyState, Page } from "@/components/Page";
import { SavedSearchesLink, SavedSearchStrip, SearchBar, SearchResultsStrip } from "@/components/Search";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError, fetchJobListings, useSaveApplication, useViewer, type FeedSearch } from "@/lib/api";
import { criteriaFromParams, criteriaToParams } from "@/lib/search";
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
  new: { title: "Nothing new", body: "No Job Listings have arrived since your last visit." },
  "not-for-you": {
    title: "Nothing here",
    body: "Job Listings that conflict with your Profile, such as one that requires a place you can't work, land here.",
  },
};

// The feed tab, the open Job Listing, and the search live in the address (?tab=new&job=<id>,
// ?keywords=nurse, or ?search=<a Saved Search's id>), so a reload reopens the same view.
function useFeedParams() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab = jobListingTabs.find((t) => t === raw) ?? "for-you";
  const openJobId = params.get("job");
  const savedSearchId = params.get("search");
  const criteria = useMemo(() => criteriaFromParams(params), [params]);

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
  // A search, or leaving one, starts a new visit to the feed: For you, with no panel open.
  const setSearch = useCallback(
    (search: FeedSearch | null) => {
      if (search && "criteria" in search) setParams(criteriaToParams(search.criteria));
      else setParams(search ? { search: search.savedSearchId } : {});
    },
    [setParams],
  );
  const search: FeedSearch | null = savedSearchId
    ? { savedSearchId }
    : hasCriteria(criteria)
      ? { criteria }
      : null;
  return { tab, setTab, openJobId, openJob, closeJob, search, setSearch };
}

function Feed() {
  const { tab, setTab, openJobId, openJob, closeJob, search, setSearch } = useFeedParams();
  const query = useQuery({
    queryKey: ["job-listings", "feed", tab, search],
    queryFn: () => fetchJobListings(tab, search),
  });
  const criteria = search && "criteria" in search ? search.criteria : null;
  const savedSearchId = search && "savedSearchId" in search ? search.savedSearchId : null;
  const showAll = () => setSearch(null);
  const savedSearchGone = !!savedSearchId && query.error instanceof ApiError && query.error.status === 404;
  // The server gave up on it: too many words it can't look up quickly.
  const searchTooBroad =
    query.error instanceof ApiError && query.error.status === 422 ? query.error.serverMessage : null;
  const save = useSaveApplication();
  const { hide, notice } = useHiding((id) => {
    if (id === openJobId) closeJob();
  });
  const now = new Date();

  return (
    <>
      <SearchBar
        // Starts over with the address: Back, or leaving a search, changes what it shows.
        key={JSON.stringify(criteria)}
        criteria={criteria}
        onSearch={(c) => setSearch(hasCriteria(c) ? { criteria: c } : null)}
      />
      {criteria && query.data ? (
        <SearchResultsStrip
          criteria={criteria}
          found={query.data.counts["for-you"] + query.data.counts["not-for-you"]}
          onSaved={(id) => setSearch({ savedSearchId: id })}
          onClose={showAll}
        />
      ) : null}
      <div className="mb-4 flex items-end gap-3 border-b border-border">
        <div
          role="tablist"
          aria-label="Jobs feed"
          className="-mb-px flex min-w-0 flex-1 gap-5 overflow-x-auto"
        >
          {jobListingTabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 border-b-2 pt-1 pb-2.5 text-[13px] font-medium transition-colors",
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
        <div className="flex gap-1.5">
          <Link
            to="/jobs/companies"
            aria-label="Watched Companies"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mb-1.5")}
          >
            <Building2 /> <span className="hidden lg:inline">Watched Companies</span>
          </Link>
          <SavedSearchesLink />
        </div>
      </div>

      {savedSearchId ? <SavedSearchStrip key={savedSearchId} id={savedSearchId} onClose={showAll} /> : null}

      {search || tab === "not-for-you" ? null : <BeingChecked />}

      <div role="tabpanel" aria-label={TAB_NAMES[tab]}>
        {query.isPending ? (
          <div aria-label="Loading Job Listings" className="flex flex-col gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-[104px] animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
        ) : savedSearchGone ? (
          <EmptyState
            icon={<SearchX />}
            title="This Saved Search is gone"
            action={
              <Button variant="outline" onClick={showAll}>
                Back to Jobs
              </Button>
            }
          >
            It was deleted, or it isn't yours.
          </EmptyState>
        ) : searchTooBroad !== null ? (
          <EmptyState icon={<SearchX />} title="Search too broad">
            {searchTooBroad}
          </EmptyState>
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
          search && tab === "for-you" ? (
            <EmptyState icon={<SearchX />} title="No Job Listings found">
              Try fewer keywords, or more places and work modes.
            </EmptyState>
          ) : (
            <EmptyState icon={<Briefcase />} title={EMPTY_TAB[tab].title}>
              {EMPTY_TAB[tab].body}
            </EmptyState>
          )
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
                    onHide={() => hide(job)}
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
          onHide={hide}
        />
      ) : null}
      {notice}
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
        ) : null}
      </Page>
    </div>
  );
}
