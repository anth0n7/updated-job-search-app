import { providerNames, type JobCard } from "@ardua/shared";

// The credit Remotive and Remote OK ask for (see remoteProviders): their name, linked to the Job
// Listing's page there. Not "nofollow" or "noreferrer", so they can see where their visitors come from.
export function SourceCredit({ credit }: { credit: JobCard["credits"][number] }) {
  return (
    <span>
      via{" "}
      <a
        href={credit.url}
        target="_blank"
        rel="noopener"
        className="underline decoration-dotted underline-offset-2 hover:text-foreground"
        // Inside a card, which opens the panel on click and on Enter or Space.
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {providerNames[credit.provider]}
      </a>
    </span>
  );
}
