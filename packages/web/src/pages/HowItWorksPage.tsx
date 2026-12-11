import {
  MAX_BOARD_LISTINGS,
  needsCredit,
  providerNames,
  remoteProviders,
  remoteProviderSites,
  type HowItWorksResponse,
} from "@ardua/shared";
import { AlertTriangle, ArrowUpRight, RotateCw } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { EmptyState, Page } from "@/components/Page";
import { Button, buttonVariants } from "@/components/ui/button";
import { useHowItWorks } from "@/lib/api";
import { postedAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const CODE_URL = "https://github.com/anth0n7/updated-job-search-app";
const RUNS_URL = `${CODE_URL}/actions/workflows/fetch.yml`;

const PIPELINE = [
  "Fetch Job Listings from every Job Source (every 6 hours)",
  "Keep US and remote ones; close those that are gone",
  "Set aside what a Profile rules out (code)",
  "Compare requirements (Claude Haiku)",
  "Verify quotes (code)",
  "Pick the label (fixed rules)",
];

// How the app works, with live numbers. Anyone may read it without signing in, so it shows no
// personal data.
export function HowItWorksPage() {
  const query = useHowItWorks();
  return (
    <Page
      title="How it works"
      description="Live numbers from the pipeline. This page is public and shows no personal data."
    >
      {query.isPending ? (
        <div aria-label="Loading" className="h-24 animate-pulse rounded-xl bg-muted/60" />
      ) : query.isError ? (
        <EmptyState
          icon={<AlertTriangle />}
          title="Couldn't load the numbers"
          action={
            <Button variant="outline" onClick={() => query.refetch()}>
              <RotateCw /> Try again
            </Button>
          }
        >
          Check your connection and try again.
        </EmptyState>
      ) : (
        <Numbers stats={query.data} />
      )}

      <Heading>Pipeline</Heading>
      <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {PIPELINE.map((step, i) => (
          <li key={step} className="rounded-lg border border-border bg-card p-3 text-[12.5px]">
            <div className="mb-1 font-mono text-[10.5px] text-primary">0{i + 1}</div>
            {step}
          </li>
        ))}
      </ol>

      {query.data ? <Sources sources={query.data.sources} cutOff={query.data.cutOffCompanies} /> : null}

      <div className="mt-6 flex flex-wrap gap-2">
        <OutsideLink href={CODE_URL}>Source code</OutsideLink>
        <OutsideLink href={RUNS_URL}>Fetch runs on GitHub Actions</OutsideLink>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Remote Job Listings from{" "}
        {remoteProviders.map((provider, i) => (
          <Fragment key={provider}>
            {i > 0 ? " and " : null}
            <a className="underline underline-offset-2" href={remoteProviderSites[provider]}>
              {providerNames[provider]}
            </a>
          </Fragment>
        ))}
        , credited as their terms ask.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Place names come from{" "}
        <a className="underline underline-offset-2" href="https://www.geonames.org/">
          GeoNames
        </a>{" "}
        (CC BY 4.0).
      </p>
    </Page>
  );
}

function Heading({ children }: { children: string }) {
  return <h2 className="mt-8 mb-3 text-[13.5px] font-semibold">{children}</h2>;
}

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className={cn(buttonVariants({ variant: "outline" }), "text-foreground")}>
      {children} <ArrowUpRight />
    </a>
  );
}

function Numbers({ stats }: { stats: HowItWorksResponse }) {
  const { lastFetch } = stats;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Tile
        name="Last fetch"
        value={
          lastFetch ? <time dateTime={lastFetch.at}>{postedAgo(lastFetch.at, new Date())}</time> : "Not yet"
        }
        warn={stats.overdue}
      >
        {stats.overdue ? "Over 24 hours ago. " : null}
        {lastFetch?.runUrl ? (
          <a className="underline underline-offset-2" href={lastFetch.runUrl}>
            View the GitHub Actions run
          </a>
        ) : null}
      </Tile>
      <Tile name="Active Job Listings" value={stats.activeJobListings.toLocaleString("en-US")}>
        +{stats.newToday.toLocaleString("en-US")} in the last 24 hours
      </Tile>
      <Tile name="Matches scored this month" value={stats.matchesThisMonth.toLocaleString("en-US")} />
    </div>
  );
}

function Tile({
  name,
  value,
  warn = false,
  children,
}: {
  name: string;
  value: ReactNode;
  warn?: boolean;
  children?: ReactNode;
}) {
  return (
    <div role="group" aria-label={name} className="rounded-xl border border-border bg-card p-4">
      <div className="text-xs text-muted-foreground">{name}</div>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className={cn("mt-0.5 text-xs", warn ? "text-warn" : "text-muted-foreground")}>{children}</div>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// What a Job Source's Job Listings are found by.
function reach({ provider, companies }: HowItWorksResponse["sources"][number]): string {
  if (provider === "usajobs") return "from Saved Searches";
  return needsCredit(provider) ? "remote work" : plural(companies, "company", "companies");
}

function Sources({ sources, cutOff }: { sources: HowItWorksResponse["sources"]; cutOff: string[] }) {
  return (
    <>
      <Heading>Job Sources</Heading>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="px-4 py-2 font-medium">Job Source</th>
              <th className="px-4 py-2 text-right font-medium">Active</th>
              <th className="px-4 py-2 text-right font-medium">New today</th>
              <th className="px-4 py-2 font-medium">Last fetch</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <tr key={s.provider} className="border-b border-border/60 last:border-0">
                <td className="px-4 py-2.5">
                  <span className="font-medium">{providerNames[s.provider]}</span>{" "}
                  <span className="text-muted-foreground">· {reach(s)}</span>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">{s.active.toLocaleString("en-US")}</td>
                <td className="px-4 py-2.5 text-right text-muted-foreground tabular-nums">
                  +{s.newToday.toLocaleString("en-US")}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs",
                      s.failedBoards > 0 ? "text-warn" : "text-l-strong",
                    )}
                  >
                    <span className="size-1.5 rounded-full bg-current" />
                    {s.failedBoards > 0 && s.provider === "usajobs"
                      ? "Failed"
                      : s.failedBoards > 0
                        ? plural(s.failedBoards, "board failed", "boards failed")
                        : "OK"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {cutOff.length > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          Only the newest {MAX_BOARD_LISTINGS.toLocaleString("en-US")} Job Listings are kept from each
          company. Cut off: {cutOff.join(", ")}.
        </p>
      ) : null}
    </>
  );
}
