import { factKinds, type FactKind, type Profile } from "@ardua/shared";
import {
  Briefcase,
  FolderGit2,
  GraduationCap,
  Pencil,
  Plus,
  ScrollText,
  Target,
  Trash2,
  User,
  Wrench,
  X,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { EmptyState, Page } from "@/components/Page";
import {
  checkFact,
  checkPreferences,
  completePreferences,
  describeFact,
  describeWorkModes,
  FACT_FORMS,
  FactDialog,
  formatTotal,
  EMPLOYMENT_TYPES,
  LEVELS,
  missingPreferences,
  OptionalPreferences,
  type PreferencesDraft,
  RequiredFields,
} from "@/components/ProfileForms";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProfile, useProfileEdits, useViewer } from "@/lib/api";
import { cn } from "@/lib/utils";

const ICONS: Record<FactKind, typeof Briefcase> = {
  experience: Briefcase,
  education: GraduationCap,
  certifications: ScrollText,
  skills: Wrench,
  projects: FolderGit2,
};

type Edits = ReturnType<typeof useProfileEdits>;

// An edit's error message for the open dialog, or null when it went through.
async function attempt(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Couldn't save. Try again.";
  }
}

export function ProfilePage() {
  const { data: viewer } = useViewer();
  const profile = useProfile();
  const edits = useProfileEdits();
  const description =
    viewer?.kind === "demo"
      ? "The sample Profile. Edits change later Matches only."
      : "What Ardua knows about you, used to choose which Job Listings you see and to judge Matches.";

  if (profile.isError) {
    return (
      <Page title="Profile" description={description}>
        <EmptyState
          icon={<User />}
          title="Couldn't load your Profile"
          action={<Button onClick={() => profile.refetch()}>Try again</Button>}
        >
          Check your connection and try again.
        </EmptyState>
      </Page>
    );
  }
  if (!profile.data)
    return (
      <Page title="Profile" description={description}>
        {null}
      </Page>
    );

  const p = profile.data;
  // Marking facts "From your Profile" only means something next to facts from a Resume.
  const hasResumeFacts = factKinds.some((k) => p[k].some((f) => f.quote !== null));

  return (
    <Page title="Profile" description={description}>
      <div className="space-y-4">
        <PreferencesSection profile={p} edits={edits} />
        <FactSection
          kind="experience"
          profile={p}
          edits={edits}
          action={<YearsSummary years={p.years} />}
          hasResumeFacts={hasResumeFacts}
        />
        <FactSection kind="skills" profile={p} edits={edits} chips hasResumeFacts={hasResumeFacts} />
        <div className="grid gap-4 md:grid-cols-2">
          <FactSection kind="education" profile={p} edits={edits} hasResumeFacts={hasResumeFacts} />
          <FactSection kind="certifications" profile={p} edits={edits} hasResumeFacts={hasResumeFacts} />
        </div>
        <FactSection kind="projects" profile={p} edits={edits} hasResumeFacts={hasResumeFacts} />
      </div>
    </Page>
  );
}

function Section({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: typeof Briefcase;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 px-4 py-3">
        <Icon className="size-4 text-muted-foreground" />
        <h2 id={id} className="flex-1 text-[13.5px] font-semibold">
          {title}
        </h2>
        {action}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-[13.5px]">{value}</div>
    </div>
  );
}

function PreferencesSection({ profile, edits }: { profile: Profile; edits: Edits }) {
  const [editing, setEditing] = useState(false);
  const prefs = profile.preferences;
  return (
    <Section
      icon={Target}
      title="What you're looking for"
      action={
        <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Detail label="Target titles" value={prefs.targetTitles.join(", ")} />
        <Detail label="Level" value={LEVELS[prefs.level]} />
        <Detail label="Home" value={`${prefs.homeCity}, ${prefs.homeState}`} />
        <Detail label="Work modes and places" value={describeWorkModes(prefs)} />
        <Detail label="Related roles" value={prefs.relatedRolesAllowed ? "Allowed" : "Not allowed"} />
        <Detail
          label="Employment types"
          value={prefs.employmentTypes.map((t) => EMPLOYMENT_TYPES[t]).join(", ")}
        />
      </div>
      {editing ? (
        <PreferencesDialog profile={profile} edits={edits} onClose={() => setEditing(false)} />
      ) : null}
    </Section>
  );
}

function PreferencesDialog({
  profile,
  edits,
  onClose,
}: {
  profile: Profile;
  edits: Edits;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<PreferencesDraft>(() => ({ ...profile.preferences }));
  const [error, setError] = useState<string | null>(null);
  const preferences = completePreferences(draft);
  const missing = missingPreferences(draft);

  const save = async () => {
    if (!preferences) return;
    const message =
      checkPreferences(preferences) ?? (await attempt(() => edits.savePreferences.mutateAsync(preferences)));
    setError(message);
    if (!message) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>What you're looking for</DialogTitle>
          <DialogDescription>The first four are required.</DialogDescription>
        </DialogHeader>
        <RequiredFields draft={draft} onChange={setDraft} />
        <OptionalPreferences draft={draft} onChange={setDraft} />
        {error ? (
          <p role="alert" className="text-[13px] text-destructive">
            {error}
          </p>
        ) : missing.length > 0 ? (
          <p className="text-xs text-muted-foreground">Still needed: {missing.join(", ")}.</p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!preferences || edits.savePreferences.isPending} onClick={save}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Years per field, worked out from the entries. Users edit entries, not totals.
function YearsSummary({ years }: { years: Profile["years"] }) {
  if (years.professional.length === 0 && years.internships.length === 0) return null;
  return (
    <div className="w-full space-y-0.5 text-xs text-muted-foreground sm:w-auto sm:text-right">
      {years.professional.map((t) => (
        <div key={t.field}>{formatTotal(t)}</div>
      ))}
      {years.internships.length > 0 ? (
        <div>{`Internships · ${years.internships.map(formatTotal).join(", ")}`}</div>
      ) : null}
    </div>
  );
}

function FromYourProfile() {
  return (
    <span
      className="rounded bg-primary/10 px-1.5 text-[11px] text-primary"
      title="Not from a Resume; counts in Matches marked 'From your Profile'"
    >
      From your Profile
    </span>
  );
}

// A skill: click to edit. With a mouse or keyboard, a small × on its corner shows on hover or
// focus; on touch screens there's no hover, so Delete is in the edit dialog. Skills not from a
// Resume get a dashed chip, explained by a key line under the chips.
function SkillChip({
  name,
  fromProfile,
  onEdit,
  onDelete,
}: {
  name: string;
  fromProfile: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li
      className={cn(
        "group relative inline-flex items-center rounded-md border px-2 py-0.5 text-[12.5px] hover:border-foreground/30",
        fromProfile
          ? "border-dashed border-primary/50 bg-primary/5 text-primary"
          : "border-border bg-muted/50",
      )}
      title={fromProfile ? "From your Profile, not a Resume" : undefined}
    >
      <button type="button" aria-label={`Edit ${name}`} onClick={onEdit}>
        {name}
      </button>
      {fromProfile ? <span className="sr-only"> (from your Profile)</span> : null}
      <button
        type="button"
        className="absolute -top-1.5 -right-1.5 grid size-4 place-items-center rounded-full border border-border bg-card text-muted-foreground opacity-0 shadow-sm group-focus-within:opacity-100 group-hover:opacity-100 hover:text-destructive [@media(hover:none)]:hidden"
        aria-label={`Delete ${name}`}
        onClick={onDelete}
      >
        <X className="size-3" />
      </button>
    </li>
  );
}

// One list of entries, each editable and removable, with an Add button.
function FactSection({
  kind,
  profile,
  edits,
  action,
  chips = false,
  hasResumeFacts,
}: {
  kind: FactKind;
  profile: Profile;
  edits: Edits;
  action?: ReactNode;
  // Show entries as a row of chips (skills).
  chips?: boolean;
  hasResumeFacts: boolean;
}) {
  const form = FACT_FORMS[kind];
  const entries = profile[kind] as (Record<string, unknown> & { id: string; quote: string | null })[];
  // The entry being edited, "new" while adding, or null.
  const [open, setOpen] = useState<string | null>(null);
  const editing = entries.find((e) => e.id === open);

  // True when the person confirmed.
  const remove = (id: string, main: string) => {
    const confirmed = window.confirm(`Delete ${main}?`);
    if (confirmed) edits.deleteFact.mutate({ kind, id });
    return confirmed;
  };
  const save = async (entry: Record<string, unknown>) =>
    checkFact(kind, entry) ??
    (await attempt(() =>
      editing
        ? edits.editFact.mutateAsync({ kind, id: editing.id, entry })
        : edits.addFact.mutateAsync({ kind, entry }),
    ));

  return (
    <Section
      icon={ICONS[kind]}
      title={form.title}
      action={
        <>
          {action}
          <Button size="xs" variant="outline" aria-label={`Add ${form.noun}`} onClick={() => setOpen("new")}>
            <Plus /> Add
          </Button>
        </>
      }
    >
      {entries.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">None yet</p>
      ) : (
        <ul className={chips ? "flex flex-wrap gap-1.5" : undefined}>
          {entries.map((entry) => {
            const [main, detail] = describeFact(kind, entry);
            const marked = hasResumeFacts && entry.quote === null;
            const marker = marked ? <FromYourProfile /> : null;
            return chips ? (
              <SkillChip
                key={entry.id}
                name={main}
                fromProfile={marked}
                onEdit={() => setOpen(entry.id)}
                onDelete={() => void remove(entry.id, main)}
              />
            ) : (
              <li
                key={entry.id}
                className="flex items-start gap-3 border-b border-border/60 py-2.5 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium">
                    {main}
                    {marker}
                  </div>
                  {detail ? <div className="text-xs text-muted-foreground">{detail}</div> : null}
                </div>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Edit ${main}`}
                  onClick={() => setOpen(entry.id)}
                >
                  <Pencil />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="text-muted-foreground"
                  aria-label={`Delete ${main}`}
                  onClick={() => remove(entry.id, main)}
                >
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {chips && hasResumeFacts && entries.some((e) => e.quote === null) ? (
        <p className="mt-2.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="inline-block h-3 w-5 rounded-sm border border-dashed border-primary/60 bg-primary/5" />
          From your Profile, not a Resume
        </p>
      ) : null}
      {edits.deleteFact.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-destructive">
          Couldn't delete: {edits.deleteFact.error.message}
        </p>
      ) : null}
      {open ? (
        <FactDialog
          key={open}
          kind={kind}
          entry={editing}
          open
          onOpenChange={(o) => !o && setOpen(null)}
          onSave={save}
          saving={edits.addFact.isPending || edits.editFact.isPending}
          onDelete={
            chips && editing
              ? () => {
                  if (remove(editing.id, describeFact(kind, editing)[0])) setOpen(null);
                }
              : undefined
          }
        />
      ) : null}
    </Section>
  );
}
