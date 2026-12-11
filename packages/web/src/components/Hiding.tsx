import type { HiddenCompany, JobDetails } from "@ardua/shared";
import { EyeOff, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { useHidden, useHidingActions } from "@/lib/api";

export interface HideTarget {
  id: string;
  title: string;
  companyName: string;
}

// Hiding from a list of Job Listings: `hide` hides one, and `notice` (which the page renders) then
// offers to undo it or to hide the whole company. `onHidden` runs once it's hidden.
export function useHiding(onHidden: (id: string) => void): {
  hide: (job: HideTarget) => void;
  notice: ReactNode;
} {
  const actions = useHidingActions();
  const [job, setJob] = useState<HideTarget | null>(null);
  const [company, setCompany] = useState<HiddenCompany | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = Object.values(actions).some((a) => a.isPending);

  const close = () => setJob(null);
  const onError = () => setFailed(true);
  const start = () => setFailed(false);

  const hide = (target: HideTarget) => {
    start();
    setCompany(null);
    actions.hideJobListing.mutate(target.id, {
      onSuccess: () => {
        setJob(target);
        onHidden(target.id);
      },
      onError: () => {
        setJob(null);
        setFailed(true);
      },
    });
  };
  const hideCompany = () => {
    start();
    actions.hideCompany.mutate(job!.id, { onSuccess: setCompany, onError });
  };
  const undo = () => {
    start();
    if (company) actions.unhideCompany.mutate(company.id, { onSuccess: close, onError });
    else actions.unhideJobListing.mutate(job!.id, { onSuccess: close, onError });
  };

  const notice =
    job || failed ? (
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-6 md:left-[232px]">
        <div
          role={failed ? "alert" : "status"}
          className="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border border-border bg-popover py-2 pr-2 pl-4 text-[13px] text-popover-foreground shadow-lg"
        >
          <EyeOff className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words">
            {failed
              ? "Something went wrong. Try again."
              : company
                ? `${company.companyName} hidden`
                : `${job!.title} hidden`}
          </span>
          {job ? (
            <>
              <Button size="xs" variant="outline" disabled={pending} onClick={undo}>
                Undo
              </Button>
              {company ? null : (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={pending}
                  onClick={hideCompany}
                  className="h-auto min-h-6 shrink whitespace-normal"
                >
                  Hide all jobs from {job.companyName}?
                </Button>
              )}
            </>
          ) : null}
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Dismiss"
            onClick={() => {
              close();
              start();
            }}
          >
            <X />
          </Button>
        </div>
      </div>
    ) : null;

  return { hide, notice };
}

// In the job details panel, for a Job Listing that's hidden.
export function HiddenBanner({ job }: { job: JobDetails }) {
  const { unhideJobListing } = useHidingActions();
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
      <EyeOff className="size-4 shrink-0" />
      {job.hiddenBy === "job_listing" ? (
        <>
          <span className="flex-1">You hid this Job Listing.</span>
          <Button
            size="xs"
            variant="outline"
            disabled={unhideJobListing.isPending}
            onClick={() => unhideJobListing.mutate(job.id)}
          >
            Undo
          </Button>
          {unhideJobListing.isError ? <UndoFailed /> : null}
        </>
      ) : (
        <span>
          You hid {job.companyName}.{" "}
          <Link className="underline underline-offset-2 hover:text-foreground" to="/settings">
            Undo in Settings
          </Link>
        </span>
      )}
    </div>
  );
}

function UndoFailed() {
  return (
    <p role="alert" className="w-full text-destructive">
      Couldn't undo that. Try again.
    </p>
  );
}

// Settings: the companies and Job Listings the viewer has hidden, each with an undo.
export function HiddenSettings() {
  const hidden = useHidden();
  return (
    <section aria-labelledby="hidden" className="mb-6 rounded-xl border border-border bg-card px-4 py-3">
      <h2 id="hidden" className="text-sm font-medium">
        Hidden
      </h2>
      {hidden.isError ? (
        <p role="alert" className="text-[13px] text-muted-foreground">
          Couldn't load what you've hidden.
        </p>
      ) : !hidden.data ? (
        <p className="text-[13px] text-muted-foreground">Loading…</p>
      ) : hidden.data.companies.length + hidden.data.jobListings.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          Job Listings and companies you hide show up here, so you can undo it.
        </p>
      ) : (
        <ul className="mt-1">
          {hidden.data.companies.map((c) => (
            <HiddenRow key={c.id} id={c.id} kind="Company" name={c.companyName} />
          ))}
          {hidden.data.jobListings.map((j) => (
            <HiddenRow key={j.id} id={j.id} kind="Job Listing" name={`${j.title} · ${j.companyName}`} />
          ))}
        </ul>
      )}
    </section>
  );
}

function HiddenRow({ id, kind, name }: { id: string; kind: "Company" | "Job Listing"; name: string }) {
  const actions = useHidingActions();
  const undo = kind === "Company" ? actions.unhideCompany : actions.unhideJobListing;
  return (
    <li className="flex flex-wrap items-center gap-x-3 border-b border-border/60 py-2 text-[13.5px] last:border-0">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{kind}</span>
      <span className="min-w-0 flex-1 break-words">{name}</span>
      <Button
        size="xs"
        variant="ghost"
        aria-label={`Undo hiding ${name}`}
        disabled={undo.isPending}
        onClick={() => undo.mutate(id)}
      >
        Undo
      </Button>
      {undo.isError ? <UndoFailed /> : null}
    </li>
  );
}
