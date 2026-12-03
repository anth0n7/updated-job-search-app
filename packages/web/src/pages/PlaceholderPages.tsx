import { FolderKanban, Info, Settings, User } from "lucide-react";
import { EmptyState, Page } from "@/components/Page";
import { ThemeToggle } from "@/components/Shell";

export function ApplicationsPage() {
  return (
    <Page title="Applications" description="Every Job Listing you've saved or applied to, by Stage.">
      <EmptyState icon={<FolderKanban />} title="No Applications yet">
        Save a Job Listing from Jobs to start tracking it here.
      </EmptyState>
    </Page>
  );
}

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
      <EmptyState icon={<Settings />} title="Nothing to set yet">
        Account and hidden-company settings will live here.
      </EmptyState>
    </Page>
  );
}
