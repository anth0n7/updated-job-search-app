import {
  APPLICATION_TEXT_LIMITS,
  stages,
  type ApplicationDetails,
  type Stage,
  type TimelineEntry,
} from "@ardua/shared";
import { Bookmark, Pencil, RotateCw, StickyNote, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApplication, useApplicationEdits, useDeleteApplication } from "@/lib/api";
import { onDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import { STAGES } from "./JobCard";

const SELECT =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

// A Stage dropdown, as on the Applications page and in the Application tab.
export function StageSelect({
  stage,
  onChange,
  className,
  label = "Stage",
  disabled,
}: {
  stage: Stage;
  onChange: (stage: Stage) => void;
  className?: string;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={stage}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Stage)}
      className={cn(SELECT, className)}
    >
      {stages.map((s) => (
        <option key={s} value={s}>
          {STAGES[s]}
        </option>
      ))}
    </select>
  );
}

// yyyy-mm-dd in local time, for a date field.
function toDateField(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A date field's day, keeping the entry's original time of day so same-day order holds.
function fromDateField(day: string, original: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const at = new Date(original);
  at.setFullYear(y!, m! - 1, d!);
  return at;
}

// Why the first of these edits that failed didn't save.
function FailedEdit({ edits }: { edits: { isError: boolean; error: Error | null }[] }) {
  const failed = edits.find((edit) => edit.isError);
  if (!failed) return null;
  return (
    <p role="alert" className="text-[13px] text-destructive">
      {failed.error?.message ?? "That didn't save. Try again."}
    </p>
  );
}

export const DELETE_CONFIRMATION = "Delete this Application, with its Stage history and notes?";
export const DELETE_HAND_ADDED_CONFIRMATION =
  "Delete this Application? The Job Listing you added by hand is deleted with it, along with its Stage history and notes.";

function TimelineItem({ entry, application }: { entry: TimelineEntry; application: ApplicationDetails }) {
  const edits = useApplicationEdits(application.id);
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(entry.kind === "note" ? entry.body : "");
  const [day, setDay] = useState(toDateField(entry.at));
  const [stage, setStage] = useState<Stage>(entry.kind === "stage" ? entry.stage : "saved");
  const pending = edits.editNote.isPending || edits.editStageChange.isPending || edits.deleteNote.isPending;

  const save = (e: FormEvent) => {
    e.preventDefault();
    const date = fromDateField(day, entry.at);
    const now = new Date();
    // On today, its old time of day may not have come yet, and a Stage change can't be in the future.
    const isLaterToday = date > now && day === toDateField(now.toISOString());
    const at = (entry.kind === "stage" && isLaterToday ? now : date).toISOString();
    const done = { onSuccess: () => setEditing(false) };
    if (entry.kind === "note") {
      if (!body.trim()) return;
      edits.editNote.mutate({ noteId: entry.id, body: body.trim(), at }, done);
    } else {
      edits.editStageChange.mutate({ changeId: entry.id, stage, at }, done);
    }
  };

  const cancel = () => {
    setEditing(false);
    edits.editNote.reset();
    edits.editStageChange.reset();
  };

  const noun = entry.kind === "note" ? "note" : "Stage change";
  return (
    <li className="group relative pb-4 pl-5 last:pb-0">
      <span
        className={cn(
          "absolute top-1.5 -left-[5px] size-2.5 rounded-full ring-4 ring-background",
          entry.kind === "stage" ? "bg-primary" : "bg-muted-foreground/50",
        )}
      />
      {editing ? (
        <form onSubmit={save} className="space-y-2">
          {entry.kind === "note" ? (
            <Textarea
              aria-label="Note"
              value={body}
              maxLength={APPLICATION_TEXT_LIMITS.note}
              onChange={(e) => setBody(e.target.value)}
              className="min-h-16"
            />
          ) : (
            <StageSelect stage={stage} onChange={setStage} label="Stage of this change" />
          )}
          <div className="flex items-center gap-2">
            <Input
              type="date"
              aria-label="Date"
              value={day}
              // A future-dated Stage change would stay current whatever came next; the server refuses it.
              max={entry.kind === "stage" ? toDateField(new Date().toISOString()) : undefined}
              onChange={(e) => setDay(e.target.value)}
              className="w-40"
              required
            />
            <span className="flex-1" />
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending} aria-label={`Save ${noun}`}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 text-[13.5px]">
            {entry.kind === "stage" ? (
              <>
                Moved to <b className="font-medium">{STAGES[entry.stage]}</b>
              </>
            ) : (
              <span className="inline-flex gap-1.5">
                <StickyNote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <span className="break-words whitespace-pre-line">{entry.body}</span>
              </span>
            )}
          </span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            <time dateTime={entry.at}>{onDate(entry.at)}</time>
          </span>
          <span className="flex shrink-0 gap-0.5 opacity-100 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:opacity-0">
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`Edit ${noun}`}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
            {entry.kind === "note" ? (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Delete note"
                disabled={pending}
                onClick={() => {
                  if (window.confirm("Delete this note?")) edits.deleteNote.mutate(entry.id);
                }}
              >
                <Trash2 />
              </Button>
            ) : null}
          </span>
        </div>
      )}
      <FailedEdit edits={[edits.editNote, edits.editStageChange, edits.deleteNote]} />
    </li>
  );
}

function NoteForm({ applicationId }: { applicationId: string }) {
  const { addNote } = useApplicationEdits(applicationId);
  const [note, setNote] = useState("");
  return (
    <form
      className="mb-4 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const body = note.trim();
        if (body) addNote.mutate({ body }, { onSuccess: () => setNote("") });
      }}
    >
      <Input
        aria-label="New note"
        value={note}
        maxLength={APPLICATION_TEXT_LIMITS.note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Add a note, e.g. “Recruiter call Friday”"
      />
      <Button type="submit" variant="secondary" aria-label="Add note" disabled={addNote.isPending}>
        Add
      </Button>
    </form>
  );
}

function ApplicationEditor({
  application,
  onDeleted,
}: {
  application: ApplicationDetails;
  onDeleted: () => void;
}) {
  const edits = useApplicationEdits(application.id);
  const remove = useDeleteApplication();
  // Newest first.
  const timeline = [...application.timeline].reverse();

  return (
    <div className="space-y-6">
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Stage</span>
          <StageSelect
            stage={application.stage}
            disabled={edits.moveStage.isPending}
            onChange={(stage) => edits.moveStage.mutate({ stage })}
          />
        </label>
        <label className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Resume sent</span>
          <select
            aria-label="Resume sent"
            value={application.resumeSentId ?? ""}
            onChange={(e) => edits.setResumeSent.mutate({ resumeSentId: e.target.value || null })}
            className={SELECT}
          >
            <option value="">Not recorded</option>
            {application.resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.fileName}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {application.stage === "saved"
            ? "The Match keeps updating while this is Saved. It freezes when you mark it Applied."
            : "The Match and Job Listing were frozen when you applied, so they won't change if the listing does."}{" "}
          Move the Stage in any order. Each change is dated, and you can correct the date in the timeline.
        </p>
      </div>
      <FailedEdit edits={[edits.moveStage, edits.setResumeSent, edits.addNote, remove]} />

      <section>
        <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          Timeline
        </h3>
        <NoteForm applicationId={application.id} />
        <ol aria-label="Timeline" className="relative ml-2 border-l border-border">
          {timeline.map((entry) => (
            <TimelineItem key={entry.id} entry={entry} application={application} />
          ))}
        </ol>
      </section>

      <div className="border-t border-border pt-4">
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          disabled={remove.isPending}
          onClick={() => {
            const message = application.handAdded ? DELETE_HAND_ADDED_CONFIRMATION : DELETE_CONFIRMATION;
            if (window.confirm(message)) remove.mutate(application.id, { onSuccess: onDeleted });
          }}
        >
          <Trash2 /> Delete Application
        </Button>
      </div>
    </div>
  );
}

// The job details panel's Application tab: Stage, Resume sent, notes and the timeline,
// or a way to start tracking the Job Listing.
export function ApplicationTab({
  applicationId,
  onSave,
  saving,
  onDeleted,
}: {
  applicationId: string | null;
  onSave: () => void;
  saving: boolean;
  onDeleted: () => void;
}) {
  if (!applicationId) {
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center">
        <Bookmark className="mx-auto mb-2 size-5 text-primary" />
        <p className="font-medium">Not tracking this Job Listing yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Save it to start an Application. You can then track its Stage, notes, and the Resume you sent.
        </p>
        <Button className="mt-4" disabled={saving} onClick={onSave}>
          <Bookmark /> Save as Application
        </Button>
      </div>
    );
  }
  return <LoadedApplication id={applicationId} onDeleted={onDeleted} />;
}

function LoadedApplication({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const query = useApplication(id);
  if (query.isPending)
    return <div aria-label="Loading the Application" className="h-40 animate-pulse rounded-xl bg-muted/60" />;
  if (query.isError) {
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center">
        <p className="font-medium">Couldn't load this Application</p>
        <Button variant="outline" className="mt-4" onClick={() => query.refetch()}>
          <RotateCw /> Try again
        </Button>
      </div>
    );
  }
  // Keyed, so nothing being written about one Application is left in the form for the next.
  return <ApplicationEditor key={id} application={query.data} onDeleted={onDeleted} />;
}
