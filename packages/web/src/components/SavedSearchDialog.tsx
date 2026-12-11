import {
  savedSearchInput,
  SEARCH_LIMITS,
  workModes,
  type SavedSearch,
  type SavedSearchInput,
} from "@ardua/shared";
import { Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { WORK_MODES } from "@/components/JobCard";
import { Field, ListInput, selectClass, Toggles } from "@/components/ProfileForms";
import { PostedWithinSelect } from "@/components/PostedWithinSelect";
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
import { useDeleteSavedSearch, useSaveSavedSearch } from "@/lib/api";

export const EMPTY_SEARCH: SavedSearchInput = {
  name: "",
  keywords: "",
  places: [],
  workModes: [],
  postedWithinDays: null,
};

// Creates a Saved Search, or edits (or deletes) the one it starts from. Open while mounted.
export function SavedSearchDialog({
  start,
  onClose,
  onSaved,
  onDeleted,
}: {
  // With an id, the Saved Search to edit.
  start: SavedSearchInput & { id?: string };
  onClose: () => void;
  onSaved?: (saved: SavedSearch) => void;
  onDeleted?: () => void;
}) {
  const { id } = start;
  const save = useSaveSavedSearch();
  const remove = useDeleteSavedSearch();
  const [draft, setDraft] = useState<SavedSearchInput>({
    name: start.name,
    keywords: start.keywords,
    places: start.places,
    workModes: start.workModes,
    postedWithinDays: start.postedWithinDays,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof SavedSearchInput>(key: K, value: SavedSearchInput[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const error = problem ?? (save.error ?? remove.error)?.message;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const checked = savedSearchInput.safeParse(draft);
    setProblem(checked.success ? null : (checked.error.issues[0]?.message ?? "Check this Saved Search"));
    if (!checked.success) return;
    save.mutate(
      { ...checked.data, id },
      {
        onSuccess: (saved) => {
          onClose();
          onSaved?.(saved);
        },
      },
    );
  };
  const deleteIt = () => {
    if (!id || !window.confirm(`Delete the Saved Search “${start.name}”?`)) return;
    remove.mutate(id, {
      onSuccess: () => {
        onClose();
        onDeleted?.();
      },
    });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{id ? "Edit Saved Search" : "New Saved Search"}</DialogTitle>
            <DialogDescription>
              Counts the Job Listings that are new since you last opened it.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label="Name">
              <Input
                aria-label="Name"
                placeholder="e.g. Nursing near home"
                required
                maxLength={SEARCH_LIMITS.name}
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </Field>
            <Field label="Keywords (commas mean “or”)">
              <Input
                aria-label="Keywords"
                placeholder="e.g. registered nurse, care manager"
                maxLength={SEARCH_LIMITS.keywords}
                value={draft.keywords}
                onChange={(e) => set("keywords", e.target.value)}
              />
            </Field>
            <Field label="Places">
              <ListInput
                label="Places"
                values={draft.places}
                onChange={(v) => set("places", v)}
                placeholder="e.g. Remote or Columbus, OH, then Enter"
                max={SEARCH_LIMITS.places}
                itemMax={SEARCH_LIMITS.place}
              />
            </Field>
            <Field label="Work modes">
              <div className="flex flex-wrap gap-2">
                <Toggles
                  options={workModes}
                  labels={WORK_MODES}
                  selected={draft.workModes}
                  onChange={(v) => set("workModes", v)}
                />
              </div>
            </Field>
            <Field label="Posted within">
              <PostedWithinSelect
                className={selectClass}
                value={draft.postedWithinDays}
                onChange={(v) => set("postedWithinDays", v)}
              />
            </Field>
          </div>
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            {id ? (
              <Button
                type="button"
                variant="destructive"
                className="sm:mr-auto"
                disabled={remove.isPending}
                onClick={deleteIt}
              >
                <Trash2 /> Delete
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
