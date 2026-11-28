import { AlertTriangle, CircleCheck, CircleDashed, CircleHelp, CircleX, CircleDot, ShieldQuestion } from "lucide-react"
import { cn } from "@/lib/utils"
import { useStore } from "@/store"
import type { Job, Label, Verdict } from "@/data"

const labelColor: Record<Label, string> = {
  Strong: "text-l-strong",
  Good: "text-l-good",
  Stretch: "text-l-stretch",
  Unlikely: "text-l-unlikely",
  Possible: "text-l-possible",
}

// How strong each label is, for the meter and ring styles. Possible (Loose Match) has no strength.
const strength: Record<Label, number> = { Strong: 4, Good: 3, Stretch: 2, Unlikely: 1, Possible: 0 }

function SignalBars({ n }: { n: number }) {
  return (
    <span className="inline-flex h-3 items-end gap-[2px]" aria-hidden>
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={cn("w-[3px] rounded-[1px]", i <= n ? "bg-current" : "bg-current/20")} style={{ height: `${i * 25}%` }} />
      ))}
    </span>
  )
}

function RingIcon({ n }: { n: number }) {
  // Linear-style status circle: filled in quarters by strength; dashed when there's no strength (Possible)
  const r = 5, c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 14 14" className="size-3.5 shrink-0" aria-hidden>
      <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={n ? undefined : "2.2 1.8"} />
      {n > 0 && (
        <circle cx="7" cy="7" r={r / 2} fill="none" stroke="currentColor" strokeWidth={r} strokeDasharray={`${(c / 2) * (n / 4)} ${c}`} transform="rotate(-90 7 7)" />
      )}
    </svg>
  )
}

const labelBg: Record<Label, string> = {
  Strong: "bg-l-strong",
  Good: "bg-l-good",
  Stretch: "bg-l-stretch",
  Unlikely: "bg-l-unlikely",
  Possible: "bg-l-possible",
}

export function LabelBadge({ label, size = "sm" }: { label: Label | null; size?: "sm" | "lg" }) {
  const { prefs } = useStore()
  const lg = size === "lg"
  if (!label)
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-muted-foreground", lg ? "text-sm" : "text-xs")}>
        <CircleDashed className="size-3.5" /> Not scored yet
      </span>
    )
  const color = labelColor[label]
  const n = strength[label]
  const text = lg ? "text-sm" : "text-xs"
  switch (prefs.badge) {
    case "chip": // neutral chip, colored dot: the color is a hint, the word does the work
      return (
        <span className={cn("inline-flex items-center gap-1.5 rounded-md border border-border bg-background font-medium text-foreground", lg ? "px-2.5 py-1" : "px-2 py-0.5", text)}>
          <span className={cn("size-2 rounded-full bg-current", color)} />
          {label}
        </span>
      )
    case "solid": // loudest: filled with the label color
      return (
        <span className={cn("inline-flex items-center rounded-md font-semibold text-background", lg ? "px-2.5 py-1" : "px-2 py-0.5", text, labelBg[label])}>
          {label}
        </span>
      )
    case "signal": // strength bars + word, no box at all
      return (
        <span className={cn("inline-flex items-center gap-1.5 font-medium", text, color)}>
          {n ? <SignalBars n={n} /> : <CircleDashed className="size-3.5" />}
          <span className="text-foreground">{label}</span>
        </span>
      )
    case "ring": // tinted tag with a Linear-style progress circle
      return (
        <span className={cn("inline-flex items-center gap-1.5 rounded-md font-medium ring-1 ring-inset ring-current/20 bg-current/10", lg ? "px-2.5 py-1" : "px-2 py-0.5", text, color)}>
          <RingIcon n={n} />
          {label}
        </span>
      )
    default: // pill
      return (
        <span className={cn("inline-flex items-center rounded-full font-medium ring-1 ring-inset ring-current/25 bg-current/10", lg ? "px-3 py-1" : "px-2 py-0.5", text, color)}>
          {label}
        </span>
      )
  }
}

// Logo.dev in the real app; fictional companies fall back to the letter tile, which is what this shows.
const tileHues = [275, 190, 155, 30, 330, 240, 70, 0]
export function CompanyLogo({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  const hue = tileHues[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % tileHues.length]
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-md font-semibold ring-1 ring-inset ring-white/10",
        size === "sm" && "size-6 text-[11px]",
        size === "md" && "size-9 text-sm",
        size === "lg" && "size-12 text-lg",
      )}
      style={{ background: `oklch(0.42 0.09 ${hue} / 0.9)`, color: `oklch(0.96 0.03 ${hue})` }}
      aria-hidden
    >
      {name.replace(/^(The|U\.S\.)\s+/, "")[0]}
    </div>
  )
}

export function Flags({ job }: { job: Job }) {
  if (!job.flags?.length) return null
  return (
    <>
      {job.flags.map((f) => (
        <span key={f} className="inline-flex items-center gap-1 rounded-md bg-warn/10 px-1.5 py-0.5 text-[11px] font-medium text-warn">
          <AlertTriangle className="size-3" />
          {f}
        </span>
      ))}
    </>
  )
}

export function Attribution({ job }: { job: Job }) {
  if (job.source !== "Remotive" && job.source !== "RemoteOK") return null
  return (
    <span className="text-[11px] text-muted-foreground">
      via{" "}
      <a className="underline decoration-dotted underline-offset-2 hover:text-foreground" href="#" onClick={(e) => e.preventDefault()}>
        {job.source}
      </a>
    </span>
  )
}

export function VerdictIcon({ v, unverified }: { v: Verdict; unverified?: boolean }) {
  if (unverified) return <ShieldQuestion className="size-4 text-muted-foreground" />
  if (v === "met") return <CircleCheck className="size-4 text-l-strong" />
  if (v === "partial") return <CircleDot className="size-4 text-l-stretch" />
  if (v === "not") return <CircleX className="size-4 text-destructive" />
  return <CircleHelp className="size-4 text-muted-foreground" />
}

export const verdictText = (v: Verdict, unverified?: boolean) =>
  unverified ? "Couldn't verify" : { met: "Met", partial: "Partial", not: "Not met", unknown: "Unknown" }[v]

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{children}</kbd>
}

export function ArduaMark({ className }: { className?: string }) {
  // Placeholder mark: a rising chevron toward a star (per ardua ad astra)
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect width="24" height="24" rx="6" className="fill-primary" />
      <path d="M6 16.5 12 8l6 8.5" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="5.2" r="1.3" fill="white" />
    </svg>
  )
}
