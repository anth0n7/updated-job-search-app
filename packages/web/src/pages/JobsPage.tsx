import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Briefcase, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Page } from "@/components/Page";
import { fetchJobListings } from "@/lib/api";

function JobListings() {
  const tab = "for-you";
  const query = useQuery({ queryKey: ["job-listings", tab], queryFn: () => fetchJobListings(tab) });

  if (query.isPending) {
    return (
      <div aria-label="Loading Job Listings" className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[72px] animate-pulse rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }

  if (query.isError) {
    return (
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
    );
  }

  if (query.data.jobListings.length === 0) {
    return (
      <EmptyState icon={<Briefcase />} title="No Job Listings yet">
        Ardua fetches new Job Listings every 6 hours. They'll show up here.
      </EmptyState>
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {query.data.jobListings.map((job) => (
        <li key={job.id} className="rounded-xl border border-border bg-card px-4 py-3">
          <div className="text-sm font-medium">{job.title}</div>
          <div className="text-[13px] text-muted-foreground">{job.companyName}</div>
        </li>
      ))}
    </ul>
  );
}

export function JobsPage() {
  return (
    <Page title="Jobs" description="Job Listings ranked by how well you match.">
      <JobListings />
    </Page>
  );
}
