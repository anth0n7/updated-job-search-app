import type { MatchLabel } from "@ardua/shared";
import { ArrowRight, Check, Clock, ListChecks, Minus, Quote } from "lucide-react";
import { Link } from "react-router";
import { ArduaMark } from "@/components/ArduaMark";
import { CompanyLogo } from "@/components/CompanyLogo";
import { GoogleSignInForm, SignInRefusalNotice } from "@/components/GoogleSignIn";
import { SignalLabel } from "@/components/SignalLabel";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError, useStartDemo } from "@/lib/api";
import { cn } from "@/lib/utils";

// A picture of the Jobs feed with one Match open, drawn from the demo's sample data.
const PREVIEW_CARDS: { title: string; company: string; label: MatchLabel }[] = [
  { title: "Junior Software Engineer", company: "Brightline Health", label: "strong" },
  { title: "Software Developer", company: "Granite Ridge Consulting", label: "good" },
  { title: "Junior Mobile Developer", company: "Bluegill Apps", label: "stretch" },
  { title: "Data Engineer", company: "Lumen Freight", label: "unlikely" },
];

const PREVIEW_CHECKLIST = [
  { met: true, requirement: "JavaScript or TypeScript", quote: "Built a React and TypeScript dashboard" },
  { met: true, requirement: "Works with REST APIs", quote: "Wrote Express endpoints for a class project" },
  { met: true, requirement: "0–2 years of experience", quote: "Software intern, 2024–2025" },
  { met: false, requirement: "Familiar with cloud hosting", quote: "Deployed a side project to Vercel" },
];

function ProductPreview() {
  return (
    <figure
      aria-label="A preview of the Jobs page"
      className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_30px_80px_-30px_rgb(0_0_0/0.5)]"
    >
      <div className="flex h-8 items-center gap-1.5 border-b border-border px-3" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-2.5 rounded-full bg-muted-foreground/25" />
        ))}
      </div>
      <div className="grid grid-cols-[1fr_1.1fr]" aria-hidden>
        <div className="space-y-2 border-r border-border p-3">
          {PREVIEW_CARDS.map((c, i) => (
            <div
              key={c.title}
              className={cn(
                "flex items-center gap-2.5 rounded-lg border border-border p-2.5",
                i === 0 && "border-primary/40 ring-1 ring-primary/30",
              )}
            >
              <CompanyLogo name={c.company} domain={null} className="size-7" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12px] font-medium">{c.title}</div>
                <div className="truncate text-[11px] text-muted-foreground">{c.company}</div>
              </div>
              <SignalLabel label={c.label} className="hidden sm:inline-flex" />
            </div>
          ))}
        </div>
        <div className="space-y-2.5 p-4">
          <div className="text-[13px] font-semibold">Junior Software Engineer</div>
          <SignalLabel label="strong" />
          {PREVIEW_CHECKLIST.map((r) => (
            <div key={r.requirement} className="flex gap-2 text-[11px]">
              {r.met ? (
                <Check className="mt-0.5 size-3 shrink-0 text-l-strong" />
              ) : (
                <Minus className="mt-0.5 size-3 shrink-0 text-l-stretch" />
              )}
              <div className="min-w-0">
                <div className="font-medium">{r.requirement}</div>
                <div className="truncate text-muted-foreground">“{r.quote}”</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

const POINTS = [
  {
    icon: ListChecks,
    title: "Evidence behind every Match",
    body: "Each label comes with the requirements it's based on.",
  },
  { icon: Quote, title: "Quotes are checked", body: "Code confirms every quote exists before you see it." },
  { icon: Clock, title: "Jobs come to you", body: "Saved Searches rerun after every fetch." },
];

function TryTheDemoButton({ size = "lg" }: { size?: "lg" | "inline" }) {
  const startDemo = useStartDemo();
  const label = startDemo.isPending ? "Setting up your demo…" : "Try the demo";
  if (size === "inline") {
    return (
      <button
        type="button"
        className="font-medium text-primary hover:underline"
        disabled={startDemo.isPending}
        onClick={() => startDemo.mutate()}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        size="lg"
        className="h-10 px-5"
        disabled={startDemo.isPending}
        onClick={() => startDemo.mutate()}
      >
        {label}
        {startDemo.isPending ? null : <ArrowRight />}
      </Button>
      {startDemo.isError ? (
        <p role="status" className="text-[13px] text-destructive">
          {startDemo.error instanceof ApiError && startDemo.error.status === 429
            ? startDemo.error.serverMessage
            : "Couldn't start the demo. Try again in a moment."}
        </p>
      ) : null}
    </div>
  );
}

// What a signed-out visitor sees at every page except How it works and Privacy.
export function LandingPage() {
  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-6xl items-center gap-2 px-5 py-5">
        <ArduaMark />
        <span className="text-[15px] font-semibold tracking-tight">Ardua</span>
        <span className="flex-1" />
        <Link to="/how-it-works" className={buttonVariants({ variant: "ghost", size: "sm" })}>
          How it works
        </Link>
      </header>
      <main className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-10 pb-24 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
        <div>
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight sm:text-5xl">
            Find the roles you'd actually get.
          </h1>
          <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-muted-foreground">
            Ardua checks company career pages on a schedule, compares every Job Listing with your Resume
            requirement by requirement, and tracks your Applications from Saved to Offer.
          </p>
          <div className="mt-8 flex flex-wrap items-start gap-3">
            <TryTheDemoButton />
            <GoogleSignInForm size="lg" className="h-10 px-5" />
          </div>
          <div className="mt-4">
            <SignInRefusalNotice
              demoOffer={
                <>
                  <TryTheDemoButton size="inline" /> instead.
                </>
              }
            />
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            The demo is a private copy with a fictional junior developer. It's deleted after 24 hours.
          </p>
          <div className="mt-12 grid gap-5 sm:grid-cols-3">
            {POINTS.map(({ icon: Icon, title, body }) => (
              <div key={title}>
                <Icon className="mb-2 size-4 text-primary" />
                <div className="text-[13.5px] font-medium">{title}</div>
                <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{body}</div>
              </div>
            ))}
          </div>
        </div>
        <ProductPreview />
      </main>
      <footer className="mx-auto max-w-6xl px-5 pb-10 text-xs text-muted-foreground">
        <Link to="/privacy" className="underline-offset-2 hover:underline">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
