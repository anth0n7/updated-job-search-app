import { factKinds, PROFILE_ENTRY_LIMITS, type FactKind, type SetupProfileRequest } from "@ardua/shared";
import { Check, ClipboardPaste, FileUp, PenLine, Plus, ShieldCheck, X } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { ArduaMark } from "@/components/ArduaMark";
import {
  checkFact,
  completePreferences,
  describeFact,
  EMPTY_PREFERENCES,
  FACT_FORMS,
  FactDialog,
  missingPreferences,
  OptionalPreferences,
  RequiredFields,
} from "@/components/ProfileForms";
import { Button } from "@/components/ui/button";
import { ApiError, useFinishSetup, useSetUpProfile } from "@/lib/api";
import { cn } from "@/lib/utils";

const STEPS = ["Resume", "Review", "Done"];

type Entries = Record<FactKind, Record<string, unknown>[]>;
const NO_ENTRIES: Entries = { experience: [], education: [], certifications: [], skills: [], projects: [] };

// Full-screen setup for a new User (Resume · Review · Done), without the sidebar. Until
// Resume upload arrives, the Resume step can only be skipped, and the Profile is filled in by hand.
export function SetupPage({ onFinished }: { onFinished: () => void }) {
  const [step, setStep] = useState(0);
  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-3xl items-center gap-2 px-5 py-5">
        <ArduaMark />
        <span className="text-[15px] font-semibold tracking-tight">Ardua</span>
        <span className="flex-1" />
        <ol aria-label="Setup progress" className="flex items-center gap-2 text-[12.5px]">
          {STEPS.map((s, i) => (
            <li
              key={s}
              aria-current={i === step ? "step" : undefined}
              className={cn(
                "flex items-center gap-2",
                i <= step ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-5 place-items-center rounded-full text-[11px] font-semibold",
                  i < step
                    ? "bg-primary text-primary-foreground"
                    : i === step
                      ? "bg-primary/15 text-primary ring-1 ring-primary/40"
                      : "bg-muted",
                )}
              >
                {i < step ? <Check className="size-3" /> : i + 1}
              </span>
              <span className="hidden sm:inline">{s}</span>
              {i < STEPS.length - 1 ? <span className="h-px w-6 bg-border" /> : null}
            </li>
          ))}
        </ol>
      </header>
      <main className="mx-auto max-w-3xl px-5 pt-8 pb-24">
        {step === 0 ? <ResumeStep onSkip={() => setStep(1)} /> : null}
        {step === 1 ? <ReviewStep onBack={() => setStep(0)} onSaved={() => setStep(2)} /> : null}
        {step === 2 ? <DoneStep onFinished={onFinished} /> : null}
      </main>
    </div>
  );
}

function ResumeStep({ onSkip }: { onSkip: () => void }) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Start with your Resume</h1>
      <p className="mt-2 max-w-xl text-[14px] text-muted-foreground">
        Ardua reads it to fill in your Profile, then compares every Job Listing with it. Reading a Resume is
        coming soon; for now, fill in your Profile by hand.
      </p>
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled
          className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-card px-6 py-10 text-center opacity-60 sm:row-span-2"
        >
          <div className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary">
            <FileUp className="size-5" />
          </div>
          <div>
            <div className="font-medium">Upload your Resume</div>
            <div className="text-[13px] text-muted-foreground">PDF or DOCX · coming soon</div>
          </div>
        </button>
        <button
          type="button"
          disabled
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left opacity-60"
        >
          <ClipboardPaste className="size-5 text-muted-foreground" />
          <div>
            <div className="text-[14px] font-medium">Paste the text</div>
            <div className="text-[12.5px] text-muted-foreground">Coming soon</div>
          </div>
        </button>
        <button
          type="button"
          onClick={onSkip}
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40"
        >
          <PenLine className="size-5 text-muted-foreground" />
          <div>
            <div className="text-[14px] font-medium">Skip, I'll fill it in</div>
            <div className="text-[12.5px] text-muted-foreground">
              You'll get Loose Matches until you add a Resume
            </div>
          </div>
        </button>
      </div>
    </>
  );
}

function ReviewStep({ onBack, onSaved }: { onBack: () => void; onSaved: () => void }) {
  const setUp = useSetUpProfile();
  const [draft, setDraft] = useState(EMPTY_PREFERENCES);
  const [entries, setEntries] = useState<Entries>(NO_ENTRIES);
  const [adding, setAdding] = useState<FactKind | null>(null);
  const preferences = completePreferences(draft);
  const missing = missingPreferences(draft);

  const save = () => {
    if (!preferences) return;
    const body = { ...preferences, ...entries } as SetupProfileRequest;
    setUp.mutate(body, {
      onSuccess: onSaved,
      // 409 here means the Profile was already saved, in another tab or on another device.
      onError: (err) => {
        if (err instanceof ApiError && err.status === 409) onSaved();
      },
    });
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Tell us what you're looking for</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        We need these four to find and judge Job Listings for you. The rest is optional, and you can change
        anything later on your Profile.
      </p>
      <section className="mt-6 rounded-xl border border-primary/30 bg-card">
        <h2 className="flex items-center gap-2 border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-primary">
          <ShieldCheck className="size-4" /> Required
        </h2>
        <div className="p-4">
          <RequiredFields draft={draft} onChange={setDraft} />
        </div>
      </section>
      <section className="mt-4 rounded-xl border border-border bg-card">
        <h2 className="border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground">
          Optional: what else you'd take, and your background
        </h2>
        <div className="space-y-4 p-4">
          <OptionalPreferences draft={draft} onChange={setDraft} />
          {factKinds.some((k) => entries[k].length > 0) ? (
            <ul className="divide-y divide-border/70 rounded-lg border border-border/70">
              {factKinds.flatMap((kind) =>
                entries[kind].map((entry, i) => {
                  const [main, detail] = describeFact(kind, entry);
                  return (
                    <li key={`${kind}-${i}`} className="flex items-center gap-3 px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px]">{main}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {[FACT_FORMS[kind].title, detail].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`Remove ${main}`}
                        onClick={() =>
                          setEntries((all) => ({ ...all, [kind]: all[kind].filter((_, j) => j !== i) }))
                        }
                      >
                        <X />
                      </Button>
                    </li>
                  );
                }),
              )}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {factKinds.map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant="outline"
                aria-label={`Add ${FACT_FORMS[kind].noun}`}
                onClick={() => setAdding(kind)}
              >
                <Plus /> {FACT_FORMS[kind].title}
              </Button>
            ))}
          </div>
        </div>
      </section>
      {adding ? (
        <FactDialog
          key={adding}
          kind={adding}
          open
          onOpenChange={(open) => !open && setAdding(null)}
          onSave={async (entry) => {
            // Nothing is sent until Save Profile, so each entry is checked here, where its
            // dialog can say what's wrong with it.
            const limit = PROFILE_ENTRY_LIMITS[adding];
            if (entries[adding].length >= limit)
              return `You can add at most ${limit} ${FACT_FORMS[adding].noun} entries.`;
            const problem = checkFact(adding, entry);
            if (problem) return problem;
            setEntries((all) => ({ ...all, [adding]: [...all[adding], entry] }));
            return null;
          }}
        />
      ) : null}
      {setUp.isError ? (
        <p role="alert" className="mt-4 text-right text-[13px] text-destructive">
          Couldn't save your Profile: {setUp.error.message}
        </p>
      ) : null}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button disabled={!preferences || setUp.isPending} onClick={save}>
          Save Profile
        </Button>
      </div>
      {missing.length > 0 ? (
        <p className="mt-2 text-right text-xs text-muted-foreground">Still needed: {missing.join(", ")}.</p>
      ) : null}
    </>
  );
}

function DoneStep({ onFinished }: { onFinished: () => void }) {
  const finish = useFinishSetup();
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-l-strong/15 text-l-strong">
        <Check className="size-6" />
      </div>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">You're set up</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        Your Profile is saved. Your Matches will be Loose Matches until you add a Resume. You can change your
        Profile any time.
      </p>
      <div className="mt-6 flex justify-center gap-2">
        <Button
          onClick={async () => {
            await finish();
            onFinished();
            navigate("/jobs", { replace: true });
          }}
        >
          Go to Jobs
        </Button>
      </div>
    </div>
  );
}
