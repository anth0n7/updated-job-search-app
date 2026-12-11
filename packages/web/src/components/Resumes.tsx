import { MAX_RESUMES, type ProfileChange, type Resume } from "@ardua/shared";
import {
  Check,
  Eye,
  FileText,
  FileUp,
  Loader2,
  RefreshCw,
  RotateCw,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { Section } from "@/components/Page";
import { describeFact, FACT_FORMS, formatDate, selectClass } from "@/components/ProfileForms";
import { RedactedCopyDialog } from "@/components/RedactedCopy";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  useProfileChanges,
  useResumeActions,
  useResumes,
  useUpdateProfileFromResume,
  type FinalRefusal,
} from "@/lib/api";
import { RESUME_TYPES, useResumeIntake } from "@/lib/resume-intake";

// "Nov 2, 2026".
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// The dialog that's open, and the Resume it's about.
type Open = { what: "copy" | "delete" | "review"; resume: Resume } | { what: "add" } | null;

// The Profile page's Resumes: adding, choosing the Primary one, updating the Profile, deleting.
export function ResumesSection({ demo }: { demo: boolean }) {
  const { data: resumes, isError, refetch } = useResumes();
  const { makePrimary } = useResumeActions();
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const full = (resumes?.length ?? 0) >= MAX_RESUMES;

  const choose = (resume: Resume) => {
    const question = `Make ${resume.fileName} your Primary Resume? Your Matches will be scored again from it.`;
    if (window.confirm(question)) makePrimary.mutate(resume.id);
  };

  return (
    <Section
      icon={FileText}
      title="Resumes"
      action={
        <Button
          size="xs"
          variant="outline"
          disabled={demo || full || !resumes}
          title={demo ? "Uploads are off in the demo" : undefined}
          onClick={() => setOpen({ what: "add" })}
        >
          <Upload /> Upload
        </Button>
      }
    >
      {demo ? (
        <p className="mb-2 rounded-md bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground">
          Uploads are off in the demo. Sign in with an invite to use your own Resume.
        </p>
      ) : null}
      {full ? (
        <p className="mb-2 rounded-md bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground">
          You have {MAX_RESUMES} Resumes, the most you can keep. Delete one to add another.
        </p>
      ) : null}
      {isError ? (
        <p role="alert" className="text-[13px]">
          Couldn't load your Resumes.{" "}
          <Button size="xs" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        </p>
      ) : null}
      {resumes?.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          None yet. Until you add one, your Matches are Loose Matches.
        </p>
      ) : null}
      <ul>
        {resumes?.map((resume) => (
          <ResumeRow
            key={resume.id}
            resume={resume}
            demo={demo}
            busy={makePrimary.isPending}
            onMakePrimary={() => choose(resume)}
            onOpen={(what) => setOpen({ what, resume })}
          />
        ))}
      </ul>
      {makePrimary.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          Couldn't change your Primary Resume. Try again.
        </p>
      ) : null}

      {open?.what === "add" ? (
        <AddResumeDialog onClose={close} onReview={(resume) => setOpen({ what: "review", resume })} />
      ) : null}
      {open?.what === "copy" ? <RedactedCopyDialog resume={open.resume} onClose={close} /> : null}
      {open?.what === "review" ? <ProfileUpdateDialog resume={open.resume} onClose={close} /> : null}
      {open?.what === "delete" ? (
        <DeleteResumeDialog
          resume={open.resume}
          others={(resumes ?? []).filter((r) => r.id !== open.resume.id)}
          onClose={close}
        />
      ) : null}
    </Section>
  );
}

function ResumeRow({
  resume,
  demo,
  busy,
  onMakePrimary,
  onOpen,
}: {
  resume: Resume;
  demo: boolean;
  busy: boolean;
  onMakePrimary: () => void;
  onOpen: (what: "copy" | "delete" | "review") => void;
}) {
  const used = resume.profileUpdatedAt;
  return (
    <li
      aria-label={resume.fileName}
      className="border-b border-border/60 py-3 first:pt-1 last:border-0 last:pb-1"
    >
      <div className="flex items-center gap-2">
        <FileText className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={resume.fileName}>
          {resume.fileName}
        </span>
        {resume.isPrimary ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
            <Star className="size-3" />
            Primary
          </span>
        ) : null}
      </div>
      <div className="mt-1 pl-6 text-xs text-muted-foreground">
        Added {day(resume.createdAt)} ·{" "}
        {used ? (
          `Profile updated ${day(used)}`
        ) : (
          <span className="text-warn">Not used to update your Profile yet</span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1 pl-5">
        {resume.isPrimary ? null : (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onMakePrimary}>
            Make Primary
          </Button>
        )}
        <Button
          size="xs"
          variant="secondary"
          disabled={!!used || demo}
          onClick={() => onOpen("review")}
          className="h-auto min-h-6 whitespace-normal"
        >
          {used ? (
            <>
              <Check /> Profile updated from this Resume
            </>
          ) : (
            <>
              <RefreshCw /> Update Profile from this Resume
            </>
          )}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => onOpen("copy")}>
          <Eye /> Redacted copy
        </Button>
        {demo ? null : (
          <Button
            size="icon-xs"
            variant="ghost"
            className="text-muted-foreground"
            aria-label={`Delete ${resume.fileName}`}
            onClick={() => onOpen("delete")}
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </li>
  );
}

// Adds a Resume, then offers to update the Profile from it.
function AddResumeDialog({ onClose, onReview }: { onClose: () => void; onReview: (resume: Resume) => void }) {
  const { take, error, isPending } = useResumeIntake();
  const [added, setAdded] = useState<Resume | null>(null);
  const [text, setText] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const start = async (from: File | string) => setAdded(await take(from));

  if (added) {
    return (
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update your Profile?</DialogTitle>
            <DialogDescription>
              {added.fileName} is saved{added.isPrimary ? " as your Primary Resume" : ""}. See what it would
              add to your Profile, and choose what to keep. You can also do this later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Not now
            </Button>
            <Button onClick={() => onReview(added)}>Review changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a Resume</DialogTitle>
          <DialogDescription>
            Contact details we can detect are removed before any AI sees it.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-[13px] text-destructive">
            {error}
          </p>
        ) : null}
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
        <Button variant="outline" disabled={isPending} onClick={() => fileInput.current?.click()}>
          <FileUp /> Choose a PDF or DOCX, up to 4 MB
        </Button>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void start(text);
          }}
        >
          <Textarea
            aria-label="Resume text"
            placeholder="Or paste all of your Resume's text"
            className="max-h-72 min-h-28"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim() || isPending}>
              {isPending ? <Loader2 className="animate-spin" /> : null} Use this text
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Why the AI couldn't read the Resume. Only a failure is worth trying again at once.
const REFUSALS: Record<FinalRefusal, string> = {
  capped: "You've reached this month's AI limit, so we can't read this Resume until it resets.",
  paused: "AI is paused right now, so we can't read this Resume. Try again later.",
  daily_limit: "You've had 5 Resumes read today. Try this one again tomorrow.",
  failed: "We couldn't read this Resume.",
};

// "Update Profile from this Resume": what it would add and change, with a checkbox each.
function ProfileUpdateDialog({ resume, onClose }: { resume: Resume; onClose: () => void }) {
  const found = useProfileChanges(resume.id);
  const update = useUpdateProfileFromResume();
  // Everything starts ticked.
  const [unticked, setUnticked] = useState<string[]>([]);
  const changes = found.data?.changes ?? null;
  const refusal = found.isError ? "failed" : (found.data?.refusal ?? null);
  const accept = (changes ?? []).map((c) => c.id).filter((id) => !unticked.includes(id));
  const nothingNew = changes?.length === 0;
  const apply = () => update.mutate({ id: resume.id, accept }, { onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Update Profile from this Resume</DialogTitle>
          <DialogDescription>
            {resume.fileName}. Tick what to keep. Nothing is removed and your preferences aren't touched.
          </DialogDescription>
        </DialogHeader>
        {found.isFetching ? (
          <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Reading your Resume
          </p>
        ) : refusal ? (
          <p role="alert" className="text-[13px]">
            {REFUSALS[refusal]}
          </p>
        ) : nothingNew ? (
          <p className="text-[13px] text-muted-foreground">Your Profile already has everything in it.</p>
        ) : (
          <ul className="max-h-[50vh] divide-y divide-border/70 overflow-y-auto rounded-lg border border-border">
            {changes?.map((change) => (
              <ChangeRow
                key={change.id}
                change={change}
                ticked={!unticked.includes(change.id)}
                onTick={(on) =>
                  setUnticked((ids) => (on ? ids.filter((id) => id !== change.id) : [...ids, change.id]))
                }
              />
            ))}
          </ul>
        )}
        {update.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            Couldn't update your Profile: {update.error.message}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Close for now
          </Button>
          {found.isFetching ? null : refusal === "failed" ? (
            <Button onClick={() => void found.refetch()}>
              <RotateCw /> Try again
            </Button>
          ) : changes ? (
            <Button disabled={update.isPending || (!nothingNew && accept.length === 0)} onClick={apply}>
              <Check /> {nothingNew ? "Mark as used" : "Apply selected"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ChangeRow({
  change: { kind, type, entry, current, quote },
  ticked,
  onTick,
}: {
  change: ProfileChange;
  ticked: boolean;
  onTick: (ticked: boolean) => void;
}) {
  const form = FACT_FORMS[kind];
  const [main, detail] = describeFact(kind, entry);
  const shown = (value: unknown, isDate: boolean) =>
    typeof value === "string" && value ? (isDate ? formatDate(value) : value) : "none";
  const edits = form.fields
    .filter((f) => current && current[f.name] !== entry[f.name])
    .map((f) => {
      const isDate = f.type === "date";
      return `${f.label}: ${shown(current![f.name], isDate)} → ${shown(entry[f.name], isDate)}`;
    });
  return (
    <li>
      <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/40">
        <input
          type="checkbox"
          className="mt-1 accent-primary"
          checked={ticked}
          onChange={(e) => onTick(e.target.checked)}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px]">
            <span className="mr-1.5 text-[10.5px] font-semibold tracking-wider text-muted-foreground uppercase">
              {type === "add" ? "Add" : "Change"} {form.noun}
            </span>
            {main}
          </span>
          {edits.length > 0 || detail ? (
            <span className="block text-xs">{edits.length > 0 ? edits.join(" · ") : detail}</span>
          ) : null}
          <span className="block text-xs text-muted-foreground">“{quote}”</span>
        </span>
      </label>
    </li>
  );
}

function DeleteResumeDialog({
  resume,
  others,
  onClose,
}: {
  resume: Resume;
  others: Resume[];
  onClose: () => void;
}) {
  const { remove } = useResumeActions();
  const [newPrimary, setNewPrimary] = useState("");
  const selectId = useId();
  const mustChoose = resume.isPrimary && others.length > 0;
  const confirm = () =>
    remove.mutate({ id: resume.id, newPrimary: mustChoose ? newPrimary : undefined }, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this Resume?</DialogTitle>
          <DialogDescription>
            {resume.fileName} and its file will be gone for good. Your Profile keeps what came from it.
            {others.length === 0
              ? " It's your only Resume, so its Matches are deleted too. You'll get Loose Matches until you add another."
              : " Matches judged from it stay, marked, until they're scored again."}
          </DialogDescription>
        </DialogHeader>
        {mustChoose ? (
          <div className="space-y-1.5">
            <label htmlFor={selectId} className="text-xs text-muted-foreground">
              New Primary Resume
            </label>
            <select
              id={selectId}
              className={selectClass}
              value={newPrimary}
              onChange={(e) => setNewPrimary(e.target.value)}
            >
              <option value="">Choose</option>
              {others.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fileName} · added {day(r.createdAt)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {remove.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            Couldn't delete it: {remove.error.message}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending || (mustChoose && !newPrimary)}
            onClick={confirm}
          >
            Delete Resume
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
