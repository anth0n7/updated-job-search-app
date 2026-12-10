import { Info, LogOut, Settings } from "lucide-react";
import { EmptyState, Page } from "@/components/Page";
import { ThemeToggle } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { useAiUsage, useDemoStatus, useSignOut, useViewer } from "@/lib/api";

export function HowItWorksPage() {
  return (
    <Page title="How it works" description="How Ardua finds, ranks, and tracks Job Listings.">
      <EmptyState icon={<Info />} title="Live stats coming soon">
        This page will show the last fetch, Job Listings per source, and Matches scored this month.
      </EmptyState>
    </Page>
  );
}

export function SettingsPage() {
  return (
    <Page title="Settings">
      <section className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3">
        <div>
          <h2 className="text-sm font-medium">Theme</h2>
          <p className="text-[13px] text-muted-foreground">Follows your system unless you pick one.</p>
        </div>
        <div className="w-32">
          <ThemeToggle />
        </div>
      </section>
      <AiUsageSettings />
      <AccountSettings />
      <EmptyState icon={<Settings />} title="Nothing else to set yet">
        Hidden companies will live here.
      </EmptyState>
    </Page>
  );
}

const dollars = (microUsd: number) => {
  if (microUsd > 0 && microUsd < 10_000) return "under $0.01";
  return `$${(microUsd / 1_000_000).toFixed(2)}`;
};

// What scoring has used: this month's AI limit for a User, live Matches for a Demo Account.
function AiUsageSettings() {
  const { data: viewer } = useViewer();
  if (!viewer) return null;
  return (
    <section
      aria-labelledby="ai-usage"
      className="mb-6 rounded-xl border border-border bg-card px-4 py-3 text-[13px] text-muted-foreground"
    >
      <h2 id="ai-usage" className="text-sm font-medium text-foreground">
        {viewer.kind === "demo" ? "Live Matches" : "AI usage this month"}
      </h2>
      {viewer.kind === "demo" ? <DemoLiveMatches /> : <MonthlyAiUsage />}
    </section>
  );
}

function DemoLiveMatches() {
  const { data } = useDemoStatus(true);
  if (!data) return null;
  return (
    <p>
      {data.liveMatchesLeft} of {data.liveMatchesPerDemo} left. Each matches you with one real Job Listing
      with AI.
    </p>
  );
}

function MonthlyAiUsage() {
  const usage = useAiUsage();
  if (usage.isError) return <p role="alert">Couldn't load your AI usage.</p>;
  if (!usage.data) return <p>Loading…</p>;
  const { usedMicroUsd: used, limitMicroUsd: limit, resetsAt } = usage.data;
  const percent = limit > 0 ? Math.min(100, (used / limit) * 100) : 100;
  const resets = new Date(resetsAt).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <>
      <div className="mt-2 mb-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-foreground/60" style={{ width: `${percent}%` }} />
      </div>
      <p>
        <span className="font-medium text-foreground">{dollars(used)}</span> of {dollars(limit)} used. Starts
        again on {resets}.
      </p>
    </>
  );
}

function AccountSettings() {
  const { data: viewer } = useViewer();
  const signOut = useSignOut();
  if (!viewer) return null;
  return (
    <section className="mb-6 rounded-xl border border-border bg-card px-4 py-3">
      <h2 className="text-sm font-medium">Account</h2>
      {viewer.kind === "demo" ? (
        <p className="text-[13px] text-muted-foreground">
          Demo Accounts are deleted automatically 24 hours after they start.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex-1 text-[13px] text-muted-foreground">Signed in with Google</span>
          <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
            <LogOut /> Sign out
          </Button>
        </div>
      )}
      {signOut.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          Couldn't sign out. Try again.
        </p>
      ) : null}
    </section>
  );
}
