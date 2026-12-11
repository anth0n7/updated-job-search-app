import type { SavedSearch } from "@ardua/shared";
import { AlertTriangle, BellPlus, ChevronRight, ListFilter, Pencil, RotateCw } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { EmptyState, Page } from "@/components/Page";
import { EMPTY_SEARCH, SavedSearchDialog } from "@/components/SavedSearchDialog";
import { checkedAgo, NewCount, NewestOnly } from "@/components/Search";
import { Button } from "@/components/ui/button";
import { useSavedSearches } from "@/lib/api";
import { describeCriteria } from "@/lib/search";

// The viewer's Saved Searches. Opening one goes to the Jobs feed, showing its results.
export function SavedSearchesPage() {
  const query = useSavedSearches();
  const navigate = useNavigate();
  // The Saved Search being edited, or the start of a new one.
  const [dialog, setDialog] = useState<SavedSearch | typeof EMPTY_SEARCH | null>(null);
  const newButton = (
    <Button onClick={() => setDialog(EMPTY_SEARCH)}>
      <BellPlus /> New Saved Search
    </Button>
  );

  return (
    <div>
      <div className="mx-auto -mb-4 w-full max-w-4xl px-4 pt-6 md:px-8 md:pt-8">
        <Link to="/jobs" className="text-[13px] text-muted-foreground hover:text-foreground">
          ← Jobs
        </Link>
      </div>
      <Page
        title="Saved Searches"
        description="Each one looks through newly fetched Job Listings and counts what's new since you last looked."
        action={query.data && query.data.savedSearches.length > 0 ? newButton : null}
      >
        {query.isPending ? (
          <div aria-label="Loading Saved Searches" className="h-40 animate-pulse rounded-xl bg-muted/60" />
        ) : query.isError ? (
          <EmptyState
            icon={<AlertTriangle />}
            title="Couldn't load Saved Searches"
            action={
              <Button variant="outline" onClick={() => query.refetch()}>
                <RotateCw /> Try again
              </Button>
            }
          >
            Something went wrong reaching Ardua. Check your connection and try again.
          </EmptyState>
        ) : query.data.savedSearches.length === 0 ? (
          <EmptyState icon={<ListFilter />} title="No Saved Searches yet" action={newButton}>
            Search on Jobs and choose Save this search, or make one here.
          </EmptyState>
        ) : (
          <ul className="overflow-hidden rounded-xl border border-border bg-card">
            {query.data.savedSearches.map((s) => (
              <SavedSearchRow
                key={s.id}
                search={s}
                checked={checkedAgo(query.data.lastCheckedAt, new Date())}
                onOpen={() => navigate(`/jobs?search=${encodeURIComponent(s.id)}`)}
                onEdit={() => setDialog(s)}
              />
            ))}
          </ul>
        )}
      </Page>
      {dialog ? <SavedSearchDialog start={dialog} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

function SavedSearchRow({
  search,
  checked,
  onOpen,
  onEdit,
}: {
  search: SavedSearch;
  checked: string;
  onOpen: () => void;
  onEdit: () => void;
}) {
  return (
    <li className="flex items-center border-b border-border/70 pr-3 last:border-0 hover:bg-muted/50">
      <button
        type="button"
        aria-label={`Open ${search.name}`}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-4 px-4 py-3.5 text-left outline-none focus-visible:bg-muted/50"
      >
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <ListFilter className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-medium">{search.name}</span>
            {search.newCount > 0 ? (
              <span className="shrink-0">
                <NewCount>{search.newCount} new</NewCount>
              </span>
            ) : null}
          </div>
          <div className="truncate text-[12.5px] text-muted-foreground">{describeCriteria(search)}</div>
          {search.usaJobsNewestOnly ? <NewestOnly /> : null}
          {search.tooBroad ? (
            <span className="text-xs text-muted-foreground">
              Too broad to count. Try fewer or simpler words.
            </span>
          ) : null}
        </div>
        <span className="hidden shrink-0 text-xs text-muted-foreground first-letter:uppercase sm:block">
          {checked}
        </span>
      </button>
      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${search.name}`} title="Edit" onClick={onEdit}>
        <Pencil />
      </Button>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
    </li>
  );
}
