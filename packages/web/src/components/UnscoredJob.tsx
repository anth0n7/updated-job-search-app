import {
  LIVE_MATCHES_PER_DEMO,
  MAX_DESCRIPTION_LENGTH,
  MIN_FULL_DESCRIPTION_LENGTH,
  type JobDetails,
  type ScoreRefusal,
} from "@ardua/shared";
import { CircleSlash, EyeOff, FileText, LoaderCircle, PauseCircle, RotateCw, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, useDemoStatus, usePasteDescription, useScoreJobListing, useViewer } from "@/lib/api";

function Notice({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground"
    >
      <div className="mb-2 flex justify-center [&_svg]:size-5">{icon}</div>
      <p className="font-medium text-foreground">{title}</p>
      {children ? <div className="mt-1">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

// The Match tab of a Job Listing without a Match: scores it, or says why it can't be scored.
export function UnscoredJob({ job }: { job: JobDetails }) {
  switch (job.unscored?.reason) {
    case "not_enough_detail":
      return <NotEnoughDetail job={job} />;
    case "outside_profile":
      return (
        <Notice icon={<CircleSlash />} title="Outside your Profile">
          {job.unscored.detail}
        </Notice>
      );
    case "hidden":
      return (
        <Notice icon={<EyeOff />} title="Hidden">
          Undo hiding it to get a Match.
        </Notice>
      );
    case "not_in_demo":
      return (
        <Notice icon={<CircleSlash />} title="Not scored in the demo">
          {job.handAdded
            ? "Job Listings you add by hand get a Match in a real account."
            : "Only Job Listings fetched from real companies can be scored here."}
        </Notice>
      );
    default:
      return <Scoring job={job} />;
  }
}

function Scoring({ job }: { job: JobDetails }) {
  const { data: viewer } = useViewer();
  const demo = viewer?.kind === "demo";
  // Opening a Job Listing scores it. A demo visitor chooses to, as they only have a few.
  const score = useScoreJobListing(job.id, viewer?.kind === "real");
  const tryAgain = (
    <Button variant="outline" onClick={() => void score.refetch()}>
      <RotateCw /> Try again
    </Button>
  );

  if (score.isFetching) {
    return (
      <Notice icon={<LoaderCircle className="animate-spin" />} title="Scoring now">
        This usually takes a few seconds.
      </Notice>
    );
  }
  if (score.isError) return <Refused refusal="failed" tryAgain={tryAgain} />;
  if (score.data?.refusal) return <Refused refusal={score.data.refusal} tryAgain={tryAgain} />;
  return demo ? <ScoreThisJob onScore={() => void score.refetch()} /> : null;
}

// Above a Match that's out of date: scores it again, and says so if it can't be.
export function Rescoring({ job }: { job: JobDetails }) {
  const { data: viewer } = useViewer();
  const score = useScoreJobListing(job.id, viewer?.kind === "real");
  const refusal = score.isError ? "failed" : score.data?.refusal;
  const why =
    refusal === "capped"
      ? " You've reached your AI limit for this month."
      : refusal
        ? " We couldn't get a new one just now."
        : "";
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-[13px] text-muted-foreground"
    >
      {score.isFetching ? <LoaderCircle className="size-4 animate-spin" /> : null}
      <span className="flex-1">
        This Match is out of date.{score.isFetching ? " Scoring it again…" : why}
      </span>
      {refusal && !score.isFetching ? (
        <Button size="xs" variant="outline" onClick={() => void score.refetch()}>
          <RotateCw /> Try again
        </Button>
      ) : null}
    </div>
  );
}

function ScoreThisJob({ onScore }: { onScore: () => void }) {
  const { data: status } = useDemoStatus(true);
  if (status?.liveMatchesLeft === 0) return <Refused refusal="demo_used_up" />;
  return (
    <Notice
      icon={<Zap className="text-primary" />}
      title="This is a real Job Listing"
      action={
        <Button disabled={!status} onClick={onScore}>
          <Zap /> Score this job
        </Button>
      }
    >
      Get a live Match against the sample Resume.
      {status ? ` You have ${status.liveMatchesLeft} of ${status.liveMatchesPerDemo} left.` : null}
    </Notice>
  );
}

// A Job Listing that's already being scored shows as Scoring instead.
type ShownRefusal = Exclude<ScoreRefusal, "in_progress">;

function Refused({ refusal, tryAgain }: { refusal: ShownRefusal; tryAgain?: ReactNode }) {
  switch (refusal) {
    case "capped":
      return (
        <Notice icon={<PauseCircle />} title="Not scored yet" action={tryAgain}>
          You've reached your AI limit for this month. It starts again next month.{" "}
          <Link className="underline underline-offset-2 hover:text-foreground" to="/settings">
            See your usage
          </Link>
        </Notice>
      );
    case "paused":
      return (
        <Notice icon={<PauseCircle />} title="AI scoring is paused" action={tryAgain}>
          Ardua can't use AI right now. Everything else still works.
        </Notice>
      );
    case "demo_used_up":
      return (
        <Notice icon={<PauseCircle />} title="No live Matches left">
          You've used all {LIVE_MATCHES_PER_DEMO} in this demo.
        </Notice>
      );
    case "demo_address_limit":
      return (
        <Notice icon={<PauseCircle />} title="No live Matches left today">
          Your network has used its live Matches for the day. Try again tomorrow.
        </Notice>
      );
    case "failed":
      return (
        <Notice icon={<CircleSlash />} title="Couldn't get a Match" action={tryAgain}>
          Something went wrong.
        </Notice>
      );
  }
}

function NotEnoughDetail({ job }: { job: JobDetails }) {
  const { data: viewer } = useViewer();
  const [pasting, setPasting] = useState(false);
  if (pasting) return <PasteDescription job={job} onCancel={() => setPasting(false)} />;
  const demo = viewer?.kind === "demo";
  return (
    <Notice
      icon={<FileText />}
      title="Not enough detail to match"
      action={
        <Button
          variant="outline"
          disabled={demo}
          title={demo ? "Not available in the demo" : undefined}
          onClick={() => setPasting(true)}
        >
          Paste full description
        </Button>
      }
    >
      This Job Listing came without its full description. Copy it from the company's site to get a Match.
    </Notice>
  );
}

// Also how a description pasted before is replaced.
export function PasteDescription({
  job,
  onCancel,
  onSaved,
}: {
  job: JobDetails;
  onCancel: () => void;
  onSaved?: () => void;
}) {
  const [text, setText] = useState("");
  const paste = usePasteDescription(job.id);
  const tooShort = text.trim().length < MIN_FULL_DESCRIPTION_LENGTH;
  return (
    <form
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        paste.mutate(text, { onSuccess: onSaved });
      }}
    >
      <Textarea
        aria-label="Full description"
        placeholder="Paste the whole description here"
        autoFocus
        rows={10}
        maxLength={MAX_DESCRIPTION_LENGTH}
        className="max-h-96"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {paste.isError ? (
        <p role="alert" className="text-[13px] text-destructive">
          {(paste.error instanceof ApiError && paste.error.serverMessage) ||
            "Couldn't save the description. Try again."}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={tooShort || paste.isPending}>
          Save and get a Match
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        {tooShort ? (
          <span className="text-xs text-muted-foreground">
            At least {MIN_FULL_DESCRIPTION_LENGTH} characters
          </span>
        ) : null}
      </div>
    </form>
  );
}
