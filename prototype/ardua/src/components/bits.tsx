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

export function LabelBadge({ label, size = "sm" }: { label: Label | null; size?: "sm" | "lg" }) {
  const { prefs } = useStore()
  if (!label)
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-muted-foreground", size === "lg" ? "text-sm" : "text-xs")}>
        <CircleDashed className="size-3.5" /> Not scored yet
      </span>
    )
  const color = labelColor[label]
  if (prefs.badge === "dot")
    return (
      <span className={cn("inline-flex items-center gap-1.5 font-medium", size === "lg" ? "text-sm" : "text-xs", color)}>
        <span className="size-2 rounded-full bg-current" />
        <span className="text-foreground">{label}</span>
      </span>
    )
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-medium ring-1 ring-inset ring-current/25 bg-current/10",
        size === "lg" ? "px-3 py-1 text-sm" : "px-2 py-0.5 text-xs",
        color,
      )}
    >
      {label}
    </span>
  )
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
