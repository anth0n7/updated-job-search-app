import { SEARCH_LIMITS, workModes, type SavedSearch, type SearchCriteria } from "@ardua/shared";
import { BellPlus, ListFilter, MapPin, Pencil, Search, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { WORK_MODES } from "@/components/JobCard";
import { PostedWithinSelect } from "@/components/PostedWithinSelect";
import { SavedSearchDialog } from "@/components/SavedSearchDialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOpenSavedSearch, useSavedSearches } from "@/lib/api";
import { describeCriteria } from "@/lib/search";
import { postedAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

// Searching, on the Jobs page: the search bar, and the strips above the feed while a search or a
// Saved Search is open.

const BARE_INPUT = "h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent";
const SELECT =
  "h-9 min-w-0 flex-1 rounded-lg bg-muted/60 px-2 text-[13px] text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @2xl:flex-none";

export function SearchBar({
  criteria,
  onSearch,
}: {
  // The search being shown, if there is one.
  criteria: SearchCriteria | null;
  onSearch: (criteria: SearchCriteria) => void;
}) {
  const [keywords, setKeywords] = useState(criteria?.keywords ?? "");
  // One place box; a Saved Search can have several.
  const [place, setPlace] = useState(criteria?.places[0] ?? "");
  const [mode, setMode] = useState<string>(criteria?.workModes[0] ?? "");
  const [within, setWithin] = useState(criteria?.postedWithinDays ?? null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch({
      keywords: keywords.trim(),
      places: place.trim() ? [place.trim()] : [],
      workModes: workModes.filter((m) => m === mode),
      postedWithinDays: within,
    });
  };

  return (
    // Laid out by its own width, not the screen's: an open job details panel takes much of a wide screen.
    <div className="@container mb-5">
      <form
        role="search"
        aria-label="Search Job Listings"
        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-1.5 shadow-sm @2xl:flex-row @2xl:items-center"
        onSubmit={submit}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-2 @sm:flex-row @sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2 px-2.5">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <Input
              aria-label="Keywords"
              placeholder="Search titles, skills, or companies"
              maxLength={SEARCH_LIMITS.keywords}
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              className={BARE_INPUT}
            />
          </div>
          <div className="hidden h-6 w-px bg-border @sm:block" />
          <div className="flex min-w-0 items-center gap-2 px-2.5 @sm:flex-1 @2xl:w-52 @2xl:flex-none">
            <MapPin className="size-4 shrink-0 text-muted-foreground" />
            <Input
              aria-label="Place"
              placeholder="Anywhere or Remote"
              maxLength={SEARCH_LIMITS.place}
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              className={BARE_INPUT}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2 @sm:flex-row">
          <div className="flex min-w-0 flex-1 gap-2">
            <select
              aria-label="Work mode"
              className={SELECT}
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="">Any work mode</option>
              {workModes.map((m) => (
                <option key={m} value={m}>
                  {WORK_MODES[m]}
                </option>
              ))}
            </select>
            <PostedWithinSelect className={SELECT} value={within} onChange={setWithin} />
          </div>
          <Button type="submit" className="h-9 px-4">
            Search
          </Button>
        </div>
      </form>
    </div>
  );
}

// A count of new Job Listings.
export function NewCount({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-foreground px-1.5 text-[11px] font-semibold text-background tabular-nums">
      {children}
    </span>
  );
}

// Above the results of a search that isn't saved.
export function SearchResultsStrip({
  criteria,
  found,
  onSaved,
  onClose,
}: {
  criteria: SearchCriteria;
  found: number;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <section
      aria-label="Search results"
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px]"
    >
      <span className="min-w-0 flex-1">
        <b className="font-medium">{found === 1 ? "1 result" : `${found} results`}</b>{" "}
        <span className="text-muted-foreground">for {describeCriteria(criteria)}</span>
      </span>
      <Button size="sm" onClick={() => setSaving(true)}>
        <BellPlus /> Save this search
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Clear search" title="Clear search" onClick={onClose}>
        <X />
      </Button>
      {saving ? (
        <SavedSearchDialog
          start={{ ...criteria, name: suggestedName(criteria) }}
          onClose={() => setSaving(false)}
          onSaved={(s) => onSaved(s.id)}
        />
      ) : null}
    </section>
  );
}

const suggestedName = (c: SearchCriteria) =>
  describeCriteria({ ...c, postedWithinDays: null }).slice(0, SEARCH_LIMITS.name);

// Above a Saved Search's results: its criteria, and what's new.
export function SavedSearchStrip({ id, onClose }: { id: string; onClose: () => void }) {
  const list = useSavedSearches();
  const opened = useOpenSavedSearch(id);
  const [editing, setEditing] = useState<SavedSearch | null>(null);
  const search = list.data?.savedSearches.find((s) => s.id === id);
  if (!search || !list.data) return null;
  const newCount = opened.data?.newCount ?? 0;
  return (
    <section
      aria-label={`Saved Search: ${search.name}`}
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px]"
    >
      <ListFilter className="size-4 shrink-0 text-muted-foreground" />
      <b className="font-medium">{search.name}</b>
      <span className="text-muted-foreground">
        {describeCriteria(search)} · {checkedAgo(list.data.lastCheckedAt, new Date())}
      </span>
      {newCount > 0 ? <span className="font-medium">{newCount} new since your last visit</span> : null}
      {search.usaJobsNewestOnly ? <NewestOnly /> : null}
      <span className="flex-1" />
      <Button size="xs" variant="ghost" onClick={() => setEditing(search)}>
        <Pencil /> Edit
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label="Close Saved Search"
        title="Close Saved Search"
        onClick={onClose}
      >
        <X />
      </Button>
      {editing ? (
        <SavedSearchDialog start={editing} onClose={() => setEditing(null)} onDeleted={onClose} />
      ) : null}
    </section>
  );
}

// For a search USAJobs has more for than the app fetches.
export function NewestOnly() {
  return <span className="text-xs text-muted-foreground">USAJobs: Showing the newest 500</span>;
}

// "checked 2h ago": when there were last newly fetched Job Listings to look through.
export function checkedAgo(lastCheckedAt: string | null, now: Date): string {
  return lastCheckedAt ? `checked ${postedAgo(lastCheckedAt, now).toLowerCase()}` : "not checked yet";
}

// The way to the Saved Searches page, with how many Job Listings are new across them.
export function SavedSearchesLink() {
  const { data } = useSavedSearches();
  const total = data?.savedSearches.reduce((sum, s) => sum + s.newCount, 0) ?? 0;
  return (
    <Link
      to="/jobs/saved-searches"
      aria-label={total > 0 ? `Saved Searches, ${total} new` : "Saved Searches"}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mb-1.5")}
    >
      <ListFilter /> <span className="hidden sm:inline">Saved Searches</span>
      {total > 0 ? <NewCount>{total}</NewCount> : null}
    </Link>
  );
}
