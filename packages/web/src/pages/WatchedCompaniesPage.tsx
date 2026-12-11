import { COMPANIES_PER_MONTH, providerNames } from "@ardua/shared";
import { AlertTriangle, Building2, Check, ChevronRight, Plus, RotateCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { AddCompanyDialog, jobListingCount } from "@/components/AddCompanyDialog";
import { CompanyLogo } from "@/components/CompanyLogo";
import { EmptyState, Page } from "@/components/Page";
import { Button } from "@/components/ui/button";
import { useViewer, useWatchedCompanies } from "@/lib/api";

// The companies whose Job Listings are checked on a schedule, shared by every User, who may add more.
export function WatchedCompaniesPage() {
  const query = useWatchedCompanies();
  const viewer = useViewer();
  const isDemo = viewer.data?.kind === "demo";
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<{ companyName: string; jobListings: number } | null>(null);
  const left = query.data?.additionsLeft ?? 0;

  return (
    <div>
      <div className="mx-auto -mb-4 w-full max-w-4xl px-4 pt-6 md:px-8 md:pt-8">
        <Link to="/jobs" className="text-[13px] text-muted-foreground hover:text-foreground">
          ← Jobs
        </Link>
      </div>
      <Page
        title="Watched Companies"
        description="Ardua checks these companies' own Job Listings every 6 hours. Everyone shares the list."
        action={
          query.data && viewer.data ? (
            <div className="flex flex-col gap-1 sm:items-end">
              <Button disabled={isDemo || left <= 0} onClick={() => setAdding(true)}>
                <Plus /> Add a Watched Company
              </Button>
              <span className="text-xs text-muted-foreground">
                {isDemo
                  ? "Demo Accounts can't add one"
                  : `You can add ${left} more this month (up to ${COMPANIES_PER_MONTH})`}
              </span>
            </div>
          ) : null
        }
      >
        {added ? (
          <p
            role="status"
            className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px]"
          >
            <Check className="size-4" />
            {added.companyName} is now watched, with {jobListingCount(added.jobListings)}.
            <Link to={`/jobs?${feedOf(added.companyName)}`} className="font-medium underline">
              See them
            </Link>
          </p>
        ) : null}
        {query.isPending ? (
          <div aria-label="Loading Watched Companies" className="h-40 animate-pulse rounded-xl bg-muted/60" />
        ) : query.isError ? (
          <EmptyState
            icon={<AlertTriangle />}
            title="Couldn't load Watched Companies"
            action={
              <Button variant="outline" onClick={() => query.refetch()}>
                <RotateCw /> Try again
              </Button>
            }
          >
            Something went wrong reaching Ardua. Check your connection and try again.
          </EmptyState>
        ) : query.data.companies.length === 0 ? (
          <EmptyState icon={<Building2 />} title="No Watched Companies yet">
            They're added before the first fetch.
          </EmptyState>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-border bg-card">
            {query.data.companies.map((c) => (
              <li key={c.id} className="border-b border-border/70 last:border-0 hover:bg-muted/50">
                <Link to={`/jobs?${feedOf(c.companyName)}`} className="flex items-center gap-3 px-4 py-2.5">
                  <CompanyLogo name={c.companyName} domain={null} className="size-8 text-sm" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{c.companyName}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{providerNames[c.provider]}</span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Page>
      {adding ? (
        <AddCompanyDialog
          onClose={() => setAdding(false)}
          onAdded={(done) => {
            setAdded(done);
            setAdding(false);
          }}
        />
      ) : null}
    </div>
  );
}

// Its Job Listings, found by name. A comma would mean "or".
const feedOf = (companyName: string) =>
  new URLSearchParams({ keywords: companyName.replace(/,/g, " ") }).toString();
