import { Loader2, LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { HiddenSettings } from "@/components/Hiding";
import { Page } from "@/components/Page";
import { ThemeToggle } from "@/components/Shell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAiUsage, useDeleteAccount, useDemoStatus, useSignOut, useViewer } from "@/lib/api";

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
      <HiddenSettings />
      <AccountSettings />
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
  const [deleting, setDeleting] = useState(false);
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
          <Button variant="destructive" onClick={() => setDeleting(true)}>
            <Trash2 /> Delete account
          </Button>
        </div>
      )}
      {signOut.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          Couldn't sign out. Try again.
        </p>
      ) : null}
      {deleting ? <DeleteAccountDialog onClose={() => setDeleting(false)} /> : null}
    </section>
  );
}

// Deleting it signs them out too, which takes them from here to the landing page.
function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const remove = useDeleteAccount();
  return (
    <Dialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete your account?</DialogTitle>
          <DialogDescription>
            This permanently deletes your Profile, Resumes, hand-added Job Listings, Saved Searches, Matches
            and Applications. You can't undo it.
          </DialogDescription>
        </DialogHeader>
        {remove.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            Couldn't delete your account. Try again.
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" disabled={remove.isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? <Loader2 className="animate-spin" /> : null} Delete account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
