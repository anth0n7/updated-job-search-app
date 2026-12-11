import {
  factKinds,
  MAX_RESUME_BYTES,
  MAX_RESUME_CHARS,
  PROFILE_ENTRY_LIMITS,
  RESUME_TOO_BIG,
  type FactKind,
  type Resume,
  type ResumeParse,
  type SetupProfileRequest,
} from "@ardua/shared";
import {
  Check,
  ClipboardPaste,
  FileText,
  FileUp,
  Loader2,
  Pencil,
  PenLine,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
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
  type PreferencesDraft,
} from "@/components/ProfileForms";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  useAddResume,
  useFinishSetup,
  useReadResume,
  useResumes,
  useSetUpProfile,
  type FinalRefusal,
} from "@/lib/api";
import { cn } from "@/lib/utils";

const STEPS = ["Resume", "Review", "Done"];

type Entries = Record<FactKind, Record<string, unknown>[]>;
const NO_ENTRIES: Entries = { experience: [], education: [], certifications: [], skills: [], projects: [] };

// What the Review step starts from: a Resume and what the AI read from it, or nothing (skipped).
interface Review {
  resume: Resume | null;
  parse: ResumeParse | null;
  // Why the AI couldn't read the Resume.
  refusal: FinalRefusal | null;
}
const BY_HAND: Review = { resume: null, parse: null, refusal: null };

// Full-screen setup for a new User (Resume · Review · Done), without the sidebar.
export function SetupPage({ onFinished }: { onFinished: () => void }) {
  const [step, setStep] = useState(0);
  const [review, setReview] = useState(BY_HAND);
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
        {step === 0 ? (
          <ResumeStep
            onReview={(next) => {
              setReview(next);
              setStep(1);
            }}
          />
        ) : null}
        {step === 1 ? (
          <ReviewStep review={review} onBack={() => setStep(0)} onSaved={() => setStep(2)} />
        ) : null}
        {step === 2 ? <DoneStep onFinished={onFinished} /> : null}
      </main>
    </div>
  );
}

const RESUME_TYPES = ".pdf,.docx,application/pdf";

function ResumeStep({ onReview }: { onReview: (review: Review) => void }) {
  const resumes = useResumes();
  const add = useAddResume();
  const read = useReadResume();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = resumes.data?.[0];

  const review = async (resume: Resume) => onReview({ resume, ...(await read.mutateAsync(resume.id)) });
  const start = async (from: File | string) => {
    setError(null);
    if (from instanceof File && from.size > MAX_RESUME_BYTES) {
      setError(RESUME_TOO_BIG);
      return;
    }
    let resume: Resume;
    try {
      resume = await add.mutateAsync(from);
    } catch (err) {
      const said = err instanceof ApiError ? err.serverMessage : null;
      setError(said ?? "We couldn't add your Resume. Check your connection and try again.");
      return;
    }
    await review(resume);
  };

  if (add.isPending || read.isPending || read.isSuccess) return <ReadingResume added={!add.isPending} />;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Start with your Resume</h1>
      <p className="mt-2 max-w-xl text-[14px] text-muted-foreground">
        Ardua reads it to fill in your Profile, then compares every Job Listing with it. Contact details we
        can detect are removed before any AI sees it.
      </p>
      {error ? (
        <p
          role="alert"
          className="mt-6 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-[13px] text-destructive"
        >
          {error}
        </p>
      ) : null}
      {latest ? (
        <div className="mt-6 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-4 py-3">
          <FileText className="size-5 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-medium">{latest.fileName}</div>
            <div className="text-[12.5px] text-muted-foreground">Already added</div>
          </div>
          <Button size="sm" onClick={() => void review(latest)}>
            Continue with this Resume
          </Button>
        </div>
      ) : null}
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <input
          ref={fileInput}
          type="file"
          accept={RESUME_TYPES}
          aria-label="Resume file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // So that choosing the same file again counts as a change.
            e.target.value = "";
            if (file) void start(file);
          }}
        />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file) void start(file);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-card px-6 py-10 text-center transition-colors hover:border-primary/50 hover:bg-primary/5 sm:row-span-2",
            dragging && "border-primary/50 bg-primary/5",
          )}
        >
          <div className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary">
            <FileUp className="size-5" />
          </div>
          <div>
            <div className="font-medium">Drop your Resume here</div>
            <div className="text-[13px] text-muted-foreground">PDF or DOCX, up to 4 MB</div>
          </div>
          <span className="text-[13px] font-medium text-primary">or choose a file</span>
        </button>
        <button
          type="button"
          aria-expanded={pasting}
          onClick={() => setPasting(!pasting)}
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40"
        >
          <ClipboardPaste className="size-5 text-muted-foreground" />
          <div>
            <div className="text-[14px] font-medium">Paste the text</div>
            <div className="text-[12.5px] text-muted-foreground">Copy it from anywhere</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => onReview(BY_HAND)}
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40"
        >
          <PenLine className="size-5 text-muted-foreground" />
          <div>
            <div className="text-[14px] font-medium">Skip, I'll fill it in</div>
            <div className="text-[12.5px] text-muted-foreground">
              {latest
                ? "Your Matches will still use the Resume you added"
                : "You'll get Loose Matches until you add a Resume"}
            </div>
          </div>
        </button>
      </div>
      {pasting ? (
        <form
          className="mt-3 rounded-xl border border-border bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void start(text);
          }}
        >
          <Textarea
            aria-label="Resume text"
            autoFocus
            placeholder="Paste all of your Resume's text"
            className="max-h-96 min-h-48"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="mt-3 flex items-center justify-end gap-3">
            {text.length > MAX_RESUME_CHARS ? (
              <span className="text-xs text-muted-foreground">
                {`${text.length.toLocaleString()} of ${MAX_RESUME_CHARS.toLocaleString()} characters`}
              </span>
            ) : null}
            <Button type="submit" disabled={!text.trim()}>
              Use this text
            </Button>
          </div>
        </form>
      ) : null}
    </>
  );
}

// While a Resume is read. `added`: the server has its text, and the AI is reading it.
function ReadingResume({ added }: { added: boolean }) {
  const stage = (label: string, state: "done" | "now" | "next") => (
    <li className={cn("flex items-center gap-2", state === "next" && "opacity-50")}>
      {state === "done" ? (
        <Check className="size-3.5 text-l-strong" />
      ) : (
        <Loader2 className={cn("size-3.5", state === "now" ? "animate-spin" : "invisible")} />
      )}
      {label}
    </li>
  );
  return (
    <div className="mx-auto max-w-md py-16 text-center" role="status">
      <Loader2 className="mx-auto size-6 animate-spin text-primary" />
      <h1 className="mt-4 text-lg font-semibold">Reading your Resume</h1>
      <ul className="mx-auto mt-4 w-fit space-y-1.5 text-left text-[13px] text-muted-foreground">
        {stage("Getting its text", added ? "done" : "now")}
        {stage("Removing contact details", added ? "done" : "next")}
        {stage("Filling in your Profile, quoting your Resume for every fact", added ? "now" : "next")}
      </ul>
    </div>
  );
}

const REFUSALS: Record<FinalRefusal, string> = {
  capped: "You've reached this month's AI limit, so we couldn't fill this in from your Resume.",
  paused: "AI is paused right now, so we couldn't fill this in from your Resume.",
  daily_limit: "You've had 5 Resumes read today, so we couldn't fill this in from this one.",
  failed: "We couldn't fill this in from your Resume.",
};

// The Resume as any AI sees it.
function RedactedCopy({ resume }: { resume: Resume }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="text-primary underline underline-offset-2"
        onClick={() => setOpen(true)}
      >
        View the redacted copy
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Your Resume, redacted</DialogTitle>
            <DialogDescription>
              This is the copy AI sees. We remove contact details we can detect, so some may be left.
            </DialogDescription>
          </DialogHeader>
          <div
            tabIndex={0}
            role="region"
            aria-label="Redacted copy"
            className="max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-muted/40 p-3 text-[12.5px] whitespace-pre-wrap"
          >
            {resume.redactedText}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// The entry whose dialog is open: one being edited, or (without an index) one being added.
type OpenEntry = { kind: FactKind; index?: number };

function ReviewStep({
  review: { resume, parse, refusal },
  onBack,
  onSaved,
}: {
  review: Review;
  onBack: () => void;
  onSaved: () => void;
}) {
  const setUp = useSetUpProfile();
  const [draft, setDraft] = useState<PreferencesDraft>(() =>
    parse
      ? {
          ...EMPTY_PREFERENCES,
          targetTitles: parse.targetTitles,
          level: parse.level ?? "",
          homeCity: parse.homeCity,
          homeState: parse.homeState,
        }
      : EMPTY_PREFERENCES,
  );
  const [entries, setEntries] = useState<Entries>(() => {
    if (!parse) return NO_ENTRIES;
    const { experience, education, certifications, skills, projects } = parse;
    return { experience, education, certifications, skills, projects };
  });
  const [openEntry, setOpenEntry] = useState<OpenEntry | null>(null);
  const preferences = completePreferences(draft);
  const missing = missingPreferences(draft);
  const remove = (kind: FactKind, index: number) =>
    setEntries((all) => ({ ...all, [kind]: all[kind].filter((_, i) => i !== index) }));

  const save = () => {
    if (!preferences) return;
    const from = resume ? { resumeId: resume.id } : {};
    const body = { ...preferences, ...entries, ...from } as SetupProfileRequest;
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
      <h1 className="text-2xl font-semibold tracking-tight">
        {parse ? "Check your Profile" : "Tell us what you're looking for"}
      </h1>
      {refusal ? (
        <p role="status" className="mt-3 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-[13px]">
          {REFUSALS[refusal]} Your Resume is saved and your Matches will use it. Fill in your Profile by hand.
        </p>
      ) : null}
      <p className="mt-2 text-[14px] text-muted-foreground">
        {parse
          ? "Pre-filled from your Resume. We need the four at the top to find and judge Job Listings for you; nothing is saved until you press Save."
          : "We need these four to find and judge Job Listings for you. The rest is optional, and you can change anything later on your Profile."}
      </p>
      {resume ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          We removed the contact details we can detect. <RedactedCopy resume={resume} />
        </p>
      ) : null}
      <section className="mt-6 rounded-xl border border-primary/30 bg-card">
        <h2 className="flex items-center gap-2 border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-primary">
          <ShieldCheck className="size-4" /> Required
        </h2>
        <div className="p-4">
          <RequiredFields draft={draft} onChange={setDraft} suggested={!!parse} />
        </div>
      </section>
      <section className="mt-4 rounded-xl border border-border bg-card">
        <h2 className="border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground">
          {parse ? "From your Resume · edit anything" : "Optional: what else you'd take, and your background"}
        </h2>
        <div className="space-y-4 p-4">
          {parse ? null : <OptionalPreferences draft={draft} onChange={setDraft} />}
          <EntryList entries={entries} onEdit={setOpenEntry} onRemove={remove} />
          {parse ? <LeftOut {...parse.leftOut} /> : null}
          <div className="flex flex-wrap gap-2">
            {factKinds.map((kind) => (
              <Button
                key={kind}
                size="sm"
                variant="outline"
                aria-label={`Add ${FACT_FORMS[kind].noun}`}
                onClick={() => setOpenEntry({ kind })}
              >
                <Plus /> {FACT_FORMS[kind].title}
              </Button>
            ))}
          </div>
        </div>
      </section>
      {parse ? (
        <section className="mt-4 rounded-xl border border-border bg-card">
          <h2 className="border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground">
            Optional: what else you'd take
          </h2>
          <div className="p-4">
            <OptionalPreferences draft={draft} onChange={setDraft} />
          </div>
        </section>
      ) : null}
      {openEntry ? (
        <EntryDialog
          open={openEntry}
          entries={entries}
          onChange={(kind, list) => setEntries((all) => ({ ...all, [kind]: list }))}
          onClose={() => setOpenEntry(null)}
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

// The entries so far: skills as chips, the rest as rows beside the Resume's words.
function EntryList({
  entries,
  onEdit,
  onRemove,
}: {
  entries: Entries;
  onEdit: (entry: OpenEntry) => void;
  onRemove: (kind: FactKind, index: number) => void;
}) {
  const rows = factKinds
    .filter((kind) => kind !== "skills")
    .flatMap((kind) => entries[kind].map((entry, index) => ({ kind, index, entry })));
  return (
    <>
      {rows.length > 0 ? (
        <ul className="divide-y divide-border/70 rounded-lg border border-border/70">
          {rows.map(({ kind, index, entry }) => {
            const [main, detail] = describeFact(kind, entry);
            return (
              <li key={`${kind}-${index}`} className="flex items-center gap-1 px-3 py-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px]">{main}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {[FACT_FORMS[kind].title, detail].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {typeof entry.quote === "string" ? (
                    <div
                      className="truncate text-xs text-muted-foreground sm:max-w-[40%]"
                      title={entry.quote}
                    >{`“${entry.quote}”`}</div>
                  ) : null}
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Edit ${main}`}
                  onClick={() => onEdit({ kind, index })}
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Remove ${main}`}
                  onClick={() => onRemove(kind, index)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {entries.skills.length > 0 ? (
        <ul aria-label="Skills" className="flex flex-wrap gap-1.5">
          {entries.skills.map((skill, index) => {
            const [name] = describeFact("skills", skill);
            return (
              <li
                key={index}
                title={typeof skill.quote === "string" ? `“${skill.quote}”` : undefined}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[12.5px]"
              >
                <button
                  type="button"
                  aria-label={`Edit ${name}`}
                  onClick={() => onEdit({ kind: "skills", index })}
                >
                  {name}
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => onRemove("skills", index)}
                >
                  <X className="size-3" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}

// What the AI read that code didn't keep, and why.
function LeftOut({ unverified, incomplete }: ResumeParse["leftOut"]) {
  const were = (n: number) => (n === 1 ? "1 fact was" : `${n} facts were`);
  const said = [
    unverified > 0 &&
      `${were(unverified)} left out because we couldn't find ${unverified === 1 ? "it" : "them"} word for word in your Resume.`,
    incomplete > 0 &&
      `${were(incomplete)} left out because details such as dates were missing. You can add ${incomplete === 1 ? "it" : "them"} here.`,
  ].filter(Boolean);
  return said.length > 0 ? <p className="text-xs text-muted-foreground">{said.join(" ")}</p> : null;
}

// Adds or edits one entry. An edited one keeps its quote: it shows where the entry came from.
function EntryDialog({
  open: { kind, index },
  entries,
  onChange,
  onClose,
}: {
  open: OpenEntry;
  entries: Entries;
  onChange: (kind: FactKind, list: Entries[FactKind]) => void;
  onClose: () => void;
}) {
  const list = entries[kind];
  const editing = index === undefined ? undefined : list[index];
  return (
    <FactDialog
      key={`${kind}-${index}`}
      kind={kind}
      entry={editing}
      open
      onOpenChange={(open) => !open && onClose()}
      onSave={async (entry) => {
        // Nothing is sent until Save Profile, so each entry is checked here, where its dialog can
        // say what's wrong with it.
        const limit = PROFILE_ENTRY_LIMITS[kind];
        if (!editing && list.length >= limit)
          return `You can add at most ${limit} ${FACT_FORMS[kind].noun} entries.`;
        const problem = checkFact(kind, entry);
        if (problem) return problem;
        onChange(
          kind,
          editing
            ? list.map((e, i) => (i === index ? { ...entry, ...(e.quote ? { quote: e.quote } : {}) } : e))
            : [...list, entry],
        );
        return null;
      }}
    />
  );
}

function DoneStep({ onFinished }: { onFinished: () => void }) {
  const finish = useFinishSetup();
  const resumes = useResumes();
  const hasResume = (resumes.data ?? []).length > 0;
  const navigate = useNavigate();
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-l-strong/15 text-l-strong">
        <Check className="size-6" />
      </div>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">You're set up</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        Your Profile is saved.{" "}
        {hasResume
          ? "Your Matches will be judged from your Primary Resume."
          : "Your Matches will be Loose Matches until you add a Resume."}{" "}
        You can change your Profile any time.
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
