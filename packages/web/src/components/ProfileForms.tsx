import {
  experienceKinds,
  factInputs,
  employmentTypes,
  levels,
  PROFILE_ENTRY_LIMITS,
  PROFILE_TEXT_LIMITS,
  preferencesInput,
  usStates,
  workModes,
  type ExperienceKind,
  type FactKind,
  type FieldTotal,
  type EmploymentType,
  type Level,
  type PreferencesInput,
  type Profile,
} from "@ardua/shared";
import { X } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { WORK_MODES } from "@/components/JobCard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// The Profile's forms, shared by setup and the Profile page.

export const LEVELS: Record<Level, string> = {
  entry: "Entry",
  mid: "Mid",
  senior: "Senior",
  lead: "Lead or manager",
};

export const EMPLOYMENT_TYPES: Record<EmploymentType, string> = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
};

export const EXPERIENCE_KINDS: Record<ExperienceKind, string> = {
  professional: "Professional",
  internship: "Internship",
  volunteer: "Volunteer",
  project: "Project",
};

export const selectClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

// Preferences ------------------------------------------------------------------

type WorkMode = (typeof workModes)[number];

// The preferences form as typed so far: the required fields may still be empty.
export interface PreferencesDraft {
  targetTitles: string[];
  level: Level | "";
  homeCity: string;
  homeState: string;
  workModes: WorkMode[];
  acceptablePlaces: string[];
  relatedRolesAllowed: boolean;
  employmentTypes: EmploymentType[];
}

export const EMPTY_PREFERENCES: PreferencesDraft = {
  targetTitles: [],
  level: "",
  homeCity: "",
  homeState: "",
  workModes: [],
  acceptablePlaces: [],
  relatedRolesAllowed: false,
  employmentTypes: ["full_time"],
};

// The preferences ready to send, or null while a required field is missing.
export function completePreferences(d: PreferencesDraft): PreferencesInput | null {
  const homeState = usStates.find((s) => s === d.homeState);
  if (
    d.targetTitles.length === 0 ||
    !d.level ||
    !d.homeCity.trim() ||
    !homeState ||
    d.workModes.length === 0 ||
    d.acceptablePlaces.length === 0 ||
    d.employmentTypes.length === 0
  ) {
    return null;
  }
  return { ...d, level: d.level, homeState, homeCity: d.homeCity.trim() };
}

// What's wrong with an entry, in the words of the first problem found, or null when it's fine.
// Checked before anything is sent so its dialog can say what's wrong; the server checks again.
export function checkFact(kind: FactKind, entry: Record<string, unknown>): string | null {
  return firstProblem(factInputs[kind].safeParse(entry));
}

// The same for the preferences.
export function checkPreferences(preferences: PreferencesInput): string | null {
  return firstProblem(preferencesInput.safeParse(preferences));
}

function firstProblem(
  checked: { success: true } | { success: false; error: { issues: { message: string }[] } },
): string | null {
  return checked.success ? null : (checked.error.issues[0]?.message ?? "Check this entry");
}

// What still has to be filled in, for the hint under Save.
export function missingPreferences(d: PreferencesDraft): string[] {
  return [
    d.targetTitles.length === 0 && "a target title",
    !d.level && "your level",
    (!d.homeCity.trim() || !d.homeState) && "your home city and state",
    d.workModes.length === 0 && "a work mode",
    d.acceptablePlaces.length === 0 && "an acceptable place",
    d.employmentTypes.length === 0 && "an employment type",
  ].filter((x): x is string => !!x);
}

// A list of short texts, typed one at a time (Enter or leaving the box adds it).
export function ListInput({
  label,
  values,
  onChange,
  placeholder,
  max,
  itemMax,
}: {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  // The most items in the list, and the most characters in each.
  max: number;
  itemMax: number;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const value = text.trim();
    setText("");
    if (!value || values.some((v) => v.toLowerCase() === value.toLowerCase()) || values.length >= max) return;
    onChange([...values, value]);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    } else if (e.key === "Backspace" && !text && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  };
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-lg border border-input px-1.5 py-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
      {values.map((v) => (
        <span
          key={v}
          className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[12.5px] text-foreground"
        >
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            className="text-muted-foreground hover:text-foreground"
            onClick={() => onChange(values.filter((x) => x !== v))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <input
        aria-label={label}
        value={text}
        maxLength={itemMax}
        placeholder={values.length === 0 ? placeholder : "Add another"}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={add}
        className="h-6 min-w-32 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

// Buttons that each switch one choice on or off.
export function Toggles<T extends string>({
  options,
  labels,
  selected,
  onChange,
}: {
  options: readonly T[];
  labels: Record<T, string>;
  selected: T[];
  onChange: (selected: T[]) => void;
}) {
  return (
    <>
      {options.map((o) => {
        const on = selected.includes(o);
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() =>
              onChange(
                on ? selected.filter((x) => x !== o) : options.filter((x) => x === o || selected.includes(x)),
              )
            }
            className={cn(
              "rounded-full border px-3 py-1 text-[13px]",
              on
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {labels[o]}
          </button>
        );
      })}
    </>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

// The four required fields. `suggested` marks the two a Resume can only hint at.
export function RequiredFields({
  draft,
  onChange,
  suggested = false,
}: {
  draft: PreferencesDraft;
  onChange: (draft: PreferencesDraft) => void;
  suggested?: boolean;
}) {
  const hint = suggested ? " · suggested" : "";
  const set = <K extends keyof PreferencesDraft>(key: K, value: PreferencesDraft[K]) =>
    onChange({ ...draft, [key]: value });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={`Target titles${hint}`} className="sm:col-span-2">
        <ListInput
          label="Target titles"
          values={draft.targetTitles}
          onChange={(v) => set("targetTitles", v)}
          placeholder="e.g. Registered Nurse, then Enter"
          max={PROFILE_ENTRY_LIMITS.targetTitles}
          itemMax={PROFILE_TEXT_LIMITS.name}
        />
      </Field>
      <Field label={`Level${hint}`}>
        <select
          aria-label="Level"
          className={selectClass}
          value={draft.level}
          onChange={(e) => set("level", e.target.value as Level | "")}
        >
          <option value="">Choose</option>
          {levels.map((l) => (
            <option key={l} value={l}>
              {LEVELS[l]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Home (city, state)">
        <div className="grid grid-cols-[1fr_5.5rem] gap-2">
          <Input
            aria-label="Home city"
            placeholder="e.g. Columbus"
            maxLength={PROFILE_TEXT_LIMITS.short}
            value={draft.homeCity}
            onChange={(e) => set("homeCity", e.target.value)}
          />
          <select
            aria-label="Home state"
            className={selectClass}
            value={draft.homeState}
            onChange={(e) => set("homeState", e.target.value)}
          >
            <option value="">State</option>
            {usStates.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </Field>
      <Field label="Work modes and acceptable places" className="sm:col-span-2">
        <div className="flex flex-wrap items-center gap-2">
          <Toggles
            options={workModes}
            labels={WORK_MODES}
            selected={draft.workModes}
            onChange={(v) => set("workModes", v)}
          />
        </div>
        <ListInput
          label="Acceptable places"
          values={draft.acceptablePlaces}
          onChange={(v) => set("acceptablePlaces", v)}
          placeholder="Places, e.g. Remote (US) or Chicago, IL, then Enter"
          max={PROFILE_ENTRY_LIMITS.acceptablePlaces}
          itemMax={PROFILE_TEXT_LIMITS.short}
        />
      </Field>
    </div>
  );
}

// Related roles and employment types: optional, with defaults.
export function OptionalPreferences({
  draft,
  onChange,
}: {
  draft: PreferencesDraft;
  onChange: (draft: PreferencesDraft) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Employment types">
        <div className="flex flex-wrap gap-2">
          <Toggles
            options={employmentTypes}
            labels={EMPLOYMENT_TYPES}
            selected={draft.employmentTypes}
            onChange={(v) => onChange({ ...draft, employmentTypes: v })}
          />
        </div>
      </Field>
      <label className="flex items-start gap-2 self-end text-[13px]">
        <input
          type="checkbox"
          className="mt-0.5 accent-primary"
          checked={draft.relatedRolesAllowed}
          onChange={(e) => onChange({ ...draft, relatedRolesAllowed: e.target.checked })}
        />
        <span>
          Also show related roles
          <span className="block text-xs text-muted-foreground">
            Close to your target titles, ranked after them
          </span>
        </span>
      </label>
    </div>
  );
}

// Entries ---------------------------------------------------------------------

type FieldSpec = {
  name: string;
  label: string;
  type: "text" | "textarea" | "date" | "kind" | "checkbox";
  required?: boolean;
  placeholder?: string;
  max?: number;
};

// What each kind of entry asks for, and how it's named on screen.
export const FACT_FORMS: Record<FactKind, { title: string; noun: string; fields: FieldSpec[] }> = {
  experience: {
    title: "Experience",
    noun: "experience",
    fields: [
      { name: "title", label: "Job title", type: "text", required: true, max: PROFILE_TEXT_LIMITS.name },
      {
        name: "organization",
        label: "Organization",
        type: "text",
        required: true,
        max: PROFILE_TEXT_LIMITS.name,
      },
      {
        name: "field",
        label: "Field",
        type: "text",
        required: true,
        placeholder: "e.g. Software development, Nursing",
        max: PROFILE_TEXT_LIMITS.short,
      },
      { name: "kind", label: "Kind", type: "kind" },
      { name: "startDate", label: "Start", type: "date", required: true },
      { name: "endDate", label: "End", type: "date", placeholder: "Blank if ongoing" },
      { name: "partTime", label: "Part-time", type: "checkbox" },
    ],
  },
  education: {
    title: "Education",
    noun: "education",
    fields: [
      { name: "school", label: "School", type: "text", required: true, max: PROFILE_TEXT_LIMITS.name },
      {
        name: "credential",
        label: "Degree or diploma",
        type: "text",
        required: true,
        placeholder: "e.g. B.S., Associate degree",
        max: PROFILE_TEXT_LIMITS.name,
      },
      { name: "field", label: "Field of study", type: "text", max: PROFILE_TEXT_LIMITS.short },
      { name: "endDate", label: "Finished", type: "date" },
    ],
  },
  certifications: {
    title: "Certifications",
    noun: "certification",
    fields: [
      { name: "name", label: "Certification", type: "text", required: true, max: PROFILE_TEXT_LIMITS.name },
      { name: "issuer", label: "Issued by", type: "text", max: PROFILE_TEXT_LIMITS.name },
      { name: "earnedDate", label: "Earned", type: "date" },
    ],
  },
  skills: {
    title: "Skills",
    noun: "skill",
    fields: [{ name: "name", label: "Skill", type: "text", required: true, max: PROFILE_TEXT_LIMITS.short }],
  },
  projects: {
    title: "Projects",
    noun: "project",
    fields: [
      { name: "name", label: "Project", type: "text", required: true, max: PROFILE_TEXT_LIMITS.name },
      { name: "description", label: "Description", type: "textarea", max: PROFILE_TEXT_LIMITS.description },
    ],
  },
};

type FormValues = Record<string, string | boolean>;

// An entry as the form holds it: every text field a string, blank when not given.
function valuesOf(kind: FactKind, entry?: Record<string, unknown>): FormValues {
  const values: FormValues = {};
  for (const f of FACT_FORMS[kind].fields) {
    const v = entry?.[f.name];
    if (f.type === "checkbox") values[f.name] = v === true;
    else if (f.type === "kind") values[f.name] = typeof v === "string" ? v : "professional";
    else values[f.name] = typeof v === "string" ? v : "";
  }
  return values;
}

// The form's values as the API takes them: blank optional fields sent as null.
function entryOf(kind: FactKind, values: FormValues): Record<string, unknown> {
  const entry: Record<string, unknown> = {};
  for (const f of FACT_FORMS[kind].fields) {
    const v = values[f.name];
    entry[f.name] = typeof v === "string" ? v.trim() || (f.required ? "" : null) : v;
  }
  return entry;
}

// Add or edit one entry, in a dialog. `onSave` returns an error message to show, or null.
export function FactDialog({
  kind,
  entry,
  open,
  onOpenChange,
  onSave,
  saving,
  onDelete,
}: {
  kind: FactKind;
  // The entry being edited; absent when adding.
  entry?: Record<string, unknown>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (entry: Record<string, unknown>) => Promise<string | null>;
  saving?: boolean;
  // Shows a Delete button when editing; for skills, whose chips have no delete button on phones.
  onDelete?: () => void;
}) {
  const form = FACT_FORMS[kind];
  const [values, setValues] = useState(() => valuesOf(kind, entry));
  const [error, setError] = useState<string | null>(null);
  const set = (name: string, value: string | boolean) => setValues((v) => ({ ...v, [name]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const message = await onSave(entryOf(kind, values));
    setError(message);
    if (!message) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{entry ? `Edit ${form.noun}` : `Add ${form.noun}`}</DialogTitle>
            {kind === "experience" ? (
              <DialogDescription>
                Only professional entries count as years. Use YYYY-MM, or just the year.
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {form.fields.map((f) => {
              const value = values[f.name];
              if (f.type === "checkbox") {
                return (
                  <label key={f.name} className="flex items-center gap-2 self-end text-[13px]">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={value === true}
                      onChange={(e) => set(f.name, e.target.checked)}
                    />
                    {f.label}
                  </label>
                );
              }
              const wide = f.type === "text" || f.type === "textarea";
              return (
                <Field
                  key={f.name}
                  label={f.required ? f.label : `${f.label} (optional)`}
                  className={wide ? "sm:col-span-2" : ""}
                >
                  {f.type === "kind" ? (
                    <select
                      aria-label={f.label}
                      className={selectClass}
                      value={String(value)}
                      onChange={(e) => set(f.name, e.target.value)}
                    >
                      {experienceKinds.map((k) => (
                        <option key={k} value={k}>
                          {EXPERIENCE_KINDS[k]}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "textarea" ? (
                    <Textarea
                      aria-label={f.label}
                      className="min-h-20"
                      maxLength={f.max}
                      value={String(value)}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  ) : (
                    <Input
                      aria-label={f.label}
                      required={f.required}
                      maxLength={f.type === "date" ? 7 : f.max}
                      placeholder={f.placeholder ?? (f.type === "date" ? "YYYY-MM or YYYY" : undefined)}
                      pattern={f.type === "date" ? "\\d{4}(-(0[1-9]|1[0-2]))?" : undefined}
                      title={f.type === "date" ? "YYYY-MM, or just the year" : undefined}
                      value={String(value)}
                      onChange={(e) => set(f.name, e.target.value)}
                    />
                  )}
                </Field>
              );
            })}
          </div>
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            {entry && onDelete ? (
              <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={onDelete}>
                Delete
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {entry ? "Save" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// How entries read on screen -------------------------------------------------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2025-06" → "Jun 2025"; "2025" → "2025".
export function formatDate(date: string): string {
  const [year, month] = date.split("-");
  return month ? `${MONTHS[Number(month) - 1]} ${year}` : year!;
}

// 21 → "1 yr 9 mo"; 7 → "7 mo"; 24 → "2 yrs".
export function formatMonths(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const parts = [
    years > 0 && `${years} ${years === 1 ? "yr" : "yrs"}`,
    (rest > 0 || years === 0) && `${rest} mo`,
  ];
  return parts.filter(Boolean).join(" ");
}

export function formatTotal(t: FieldTotal): string {
  return `${t.field}: ${formatMonths(t.months)}${t.approximate ? " (approximate)" : ""}`;
}

type Entry<K extends FactKind> = Profile[K][number];

// The entry's main line and its detail line.
export function describeFact(kind: FactKind, entry: Record<string, unknown>): [string, string] {
  switch (kind) {
    case "experience": {
      const e = entry as Entry<"experience">;
      const dates = `${formatDate(e.startDate)} – ${e.endDate ? formatDate(e.endDate) : "now"}`;
      const approximate = !e.startDate.includes("-") || (e.endDate !== null && !e.endDate.includes("-"));
      const detail = [
        approximate ? `${dates} (approximate)` : dates,
        EXPERIENCE_KINDS[e.kind],
        e.field,
        e.partTime && "Part-time",
      ];
      return [`${e.title} · ${e.organization}`, detail.filter(Boolean).join(" · ")];
    }
    case "education": {
      const e = entry as Entry<"education">;
      const what = [e.credential, e.field].filter(Boolean).join(" ");
      return [what, [e.school, e.endDate && formatDate(e.endDate)].filter(Boolean).join(", ")];
    }
    case "certifications": {
      const e = entry as Entry<"certifications">;
      return [e.name, [e.issuer, e.earnedDate && formatDate(e.earnedDate)].filter(Boolean).join(", ")];
    }
    case "skills":
      return [(entry as Entry<"skills">).name, ""];
    case "projects": {
      const e = entry as Entry<"projects">;
      return [e.name, e.description];
    }
  }
}

// Work modes with the places each applies to, as the prototype words it:
// "Remote (US) · Hybrid or on-site in Columbus, OH". Places that start with "Remote" go with
// remote work; the rest go with hybrid and on-site work, which falls back to the home city.
export function describeWorkModes(prefs: Profile["preferences"]): string {
  const remotePlaces = prefs.acceptablePlaces.filter((p) => /^remote\b/i.test(p));
  const otherPlaces = prefs.acceptablePlaces.filter((p) => !remotePlaces.includes(p));
  const inPerson = prefs.workModes.filter((m) => m !== "remote");
  const parts: string[] = [];
  if (prefs.workModes.includes("remote") || remotePlaces.length > 0)
    parts.push(remotePlaces.length > 0 ? remotePlaces.join(" or ") : WORK_MODES.remote);
  if (inPerson.length > 0) {
    const modes = inPerson.map((m, i) => (i === 0 ? WORK_MODES[m] : WORK_MODES[m].toLowerCase()));
    const where = otherPlaces.length > 0 ? otherPlaces.join(" or ") : `${prefs.homeCity}, ${prefs.homeState}`;
    parts.push(`${modes.join(" or ")} ${otherPlaces.length > 0 ? "in" : "near"} ${where}`);
  } else if (otherPlaces.length > 0) {
    parts.push(otherPlaces.join(" or "));
  }
  return parts.join(" · ");
}
