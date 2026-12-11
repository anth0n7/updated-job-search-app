import { COMPANY_LIMITS, providerNames, type FindCompanyResponse, type FoundBoard } from "@ardua/shared";
import { Check, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Field } from "@/components/ProfileForms";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAddCompany, useFindCompany } from "@/lib/api";

const PROBLEMS: Record<NonNullable<FindCompanyResponse["problem"]>, string> = {
  unsupported: "Ardua can't watch companies on that site: only ones on Greenhouse, Lever or Ashby.",
  not_found:
    "Couldn't find that company on Greenhouse, Lever or Ashby. A link to its careers page there may help.",
  unreachable: "Couldn't reach that company's Job Listings. Try again in a few minutes.",
};

export const jobListingCount = (n: number) => `${n} Job ${n === 1 ? "Listing" : "Listings"}`;

// Adds a Watched Company: finds its Job Listings by its name or a link, then asks whether that's the
// one. Open while mounted.
export function AddCompanyDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (added: { companyName: string; jobListings: number }) => void;
}) {
  const find = useFindCompany();
  const [query, setQuery] = useState("");
  const { boards, problem } = find.data ?? { boards: [], problem: null };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    find.mutate(query);
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a Watched Company</DialogTitle>
          <DialogDescription>
            Ardua checks its Job Listings every 6 hours, for everyone. Nobody sees who added it.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit}>
          <Field label="Company name, or a link to its Job Listings">
            <div className="flex gap-2">
              <Input
                aria-label="Company name or link"
                placeholder="e.g. Acme Robotics"
                required
                maxLength={COMPANY_LIMITS.query}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button type="submit" variant="outline" disabled={find.isPending}>
                {find.isPending ? "Finding…" : "Find"}
              </Button>
            </div>
          </Field>
        </form>
        {find.isError ? (
          <p role="alert" className="text-[13px] text-destructive">
            {find.error.message}
          </p>
        ) : null}
        {boards.map((board) => (
          <FoundCompany key={`${board.provider} ${board.board}`} found={board} onAdded={onAdded} />
        ))}
        {problem ? (
          <div
            role="status"
            className="space-y-3 rounded-lg border border-border bg-muted/40 p-3 text-[13px]"
          >
            <p>{PROBLEMS[problem]}</p>
            {problem === "unreachable" ? null : (
              <Link to="/applications?add=1" className={buttonVariants({ variant: "outline", size: "sm" })}>
                <Plus /> Add a job you found elsewhere
              </Link>
            )}
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// One place a company's Job Listings were found, to confirm. Lever and Ashby don't say the company's
// name, so it can be corrected.
function FoundCompany({
  found,
  onAdded,
}: {
  found: FoundBoard;
  onAdded: (added: { companyName: string; jobListings: number }) => void;
}) {
  const add = useAddCompany();
  const [companyName, setCompanyName] = useState(found.companyName);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { provider, board } = found;
    add.mutate({ provider, board, companyName }, { onSuccess: onAdded });
  };

  return (
    <form
      onSubmit={submit}
      aria-label={`${found.companyName} on ${providerNames[found.provider]}`}
      className="space-y-3 rounded-lg border border-border p-3"
    >
      <p className="text-xs text-muted-foreground">
        Found on {providerNames[found.provider]}: {jobListingCount(found.jobListings)} in the US or remote
      </p>
      {found.alreadyWatched ? (
        <p className="text-sm font-medium">{found.companyName}</p>
      ) : (
        <Input
          aria-label="Company name"
          required
          maxLength={COMPANY_LIMITS.name}
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
        />
      )}
      {found.sampleTitles.length > 0 ? (
        <ul aria-label="Some of its Job Listings" className="list-disc space-y-0.5 pl-4 text-[13px]">
          {found.sampleTitles.map((title, i) => (
            <li key={i}>{title}</li>
          ))}
        </ul>
      ) : null}
      {add.isError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {add.error.message}
        </p>
      ) : null}
      {found.alreadyWatched ? (
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Check className="size-4" /> Already a Watched Company
        </p>
      ) : (
        <Button type="submit" size="sm" disabled={add.isPending}>
          <Plus /> {add.isPending ? "Adding…" : "Add this company"}
        </Button>
      )}
    </form>
  );
}
