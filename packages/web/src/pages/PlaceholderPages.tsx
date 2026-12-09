import { Info, LogOut, Settings, User } from "lucide-react";
import { EmptyState, Page } from "@/components/Page";
import { ThemeToggle } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import { useSignOut, useViewer } from "@/lib/api";

export function ProfilePage() {
  return (
    <Page
      title="Profile"
      description="What Ardua knows about you, used to choose which Job Listings you see and to judge Matches."
    >
      <EmptyState icon={<User />} title="No Profile yet">
        Your Profile is built from your Resume during setup.
      </EmptyState>
    </Page>
  );
}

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
      <AccountSettings />
      <EmptyState icon={<Settings />} title="Nothing else to set yet">
        Hidden companies will live here.
      </EmptyState>
    </Page>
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
