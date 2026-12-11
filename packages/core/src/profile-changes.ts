import {
  factInputs,
  factKinds,
  type FactKind,
  type Profile,
  type ProfileChange,
  type ResumeParse,
} from "@ardua/shared";

// What a later Resume would add to a Profile or change in it. Only ever more: nothing is removed, and
// preferences aren't looked at.

type Fact = Record<string, unknown>;

// How a fact from a Resume is compared with the Profile's entries.
// - same: the fields that make two entries the same thing.
// - dates: changed when the Resume's say something else.
// - blanks: filled in when the Profile has nothing. The rest of an entry is left as the User has it,
//   as the AI words it a little differently each time.
const COMPARED: Record<FactKind, { same: string[]; dates: string[]; blanks: string[] }> = {
  experience: { same: ["title", "organization"], dates: ["startDate", "endDate"], blanks: [] },
  education: { same: ["school", "credential"], dates: ["endDate"], blanks: ["field"] },
  certifications: { same: ["name"], dates: ["earnedDate"], blanks: ["issuer"] },
  skills: { same: ["name"], dates: [], blanks: [] },
  projects: { same: ["name"], dates: [], blanks: ["description"] },
};

// A change to make: `id` stays the same for as long as the stored parse does. `factId` is the Profile
// entry it changes.
export interface PlannedChange extends ProfileChange {
  factId: string | null;
}

export function profileChanges(parse: ResumeParse, profile: Profile): PlannedChange[] {
  return factKinds.flatMap((kind) => {
    const facts: ({ quote: string } & Fact)[] = parse[kind];
    const entries: ({ id: string; quote: string | null } & Fact)[] = profile[kind];
    // Which entry each fact is about. One starting on the same date comes first, so that two stints at
    // a job aren't mixed up.
    const about = new Map<Fact, (typeof entries)[number]>();
    for (const alike of [isExactly, isSame]) {
      for (const fact of facts.filter((f) => !about.has(f))) {
        const spokenFor = [...about.values()];
        const entry = entries.find((e) => !spokenFor.includes(e) && alike(kind, fact, e));
        if (entry) about.set(fact, entry);
      }
    }
    return facts.flatMap((parsed, i): PlannedChange[] => {
      const { quote, ...fact } = parsed;
      const change = { id: `${kind}-${i}`, kind, quote };
      const match = about.get(parsed);
      if (match) {
        const { id: factId, quote: _quote, ...current } = match;
        const entry = updated(kind, current, fact);
        return entry ? [{ ...change, type: "change", entry, current, factId }] : [];
      }
      // The Resume says the same thing twice.
      if ([...entries, ...facts.slice(0, i)].some((e) => isExactly(kind, fact, e))) return [];
      return [{ ...change, type: "add", entry: fact, current: null, factId: null }];
    });
  });
}

const text = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : "");

function isSame(kind: FactKind, a: Fact, b: Fact): boolean {
  if (!COMPARED[kind].same.every((field) => text(a[field]) === text(b[field]))) return false;
  // The same job twice, years apart, is two entries.
  return kind !== "experience" || overlap(a, b);
}

// The same, starting on the same date as far as both say.
function isExactly(kind: FactKind, a: Fact, b: Fact): boolean {
  const [x, y] = [text(a.startDate), text(b.startDate)];
  return isSame(kind, a, b) && (x.startsWith(y) || y.startsWith(x));
}

function overlap(a: Fact, b: Fact): boolean {
  const start = (e: Fact) => text(e.startDate).slice(0, 4);
  const end = (e: Fact) => text(e.endDate).slice(0, 4) || "9999";
  return start(a) <= end(b) && start(b) <= end(a);
}

// The Profile's entry with what the Resume says differently, or null when that's nothing.
function updated(kind: FactKind, current: Fact, fact: Fact): Fact | null {
  const changed: Fact = {};
  for (const field of COMPARED[kind].dates) {
    const [now, says] = [text(current[field]), text(fact[field])];
    // A Resume that gives no date, or only the year of one the Profile knows better, says nothing new.
    if (says && !now.startsWith(says)) changed[field] = fact[field];
  }
  for (const field of COMPARED[kind].blanks) {
    if (!text(current[field]) && text(fact[field])) changed[field] = fact[field];
  }
  const entry = { ...current, ...changed };
  return Object.keys(changed).length > 0 && factInputs[kind].safeParse(entry).success ? entry : null;
}
