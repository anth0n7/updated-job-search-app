import { useState } from "react"
import { ArrowRight, Check, ClipboardPaste, FileUp, Loader2, PenLine, Quote, Clock, ShieldCheck, ListChecks, ArrowUpRight, Activity, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useStore } from "@/store"
import { JOBS } from "@/data"
import { ArduaMark, CompanyLogo, LabelBadge } from "@/components/bits"

function MiniPreview() {
  // A static screenshot-like preview of the Jobs feed with a job open.
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_30px_80px_-30px_rgb(0_0_0/0.5)]">
      <div className="flex h-8 items-center gap-1.5 border-b border-border px-3">
        {[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-muted-foreground/25" />)}
      </div>
      <div className="grid grid-cols-[1fr_1.1fr]">
        <div className="space-y-2 border-r border-border p-3">
          {JOBS.slice(0, 4).map((j, i) => (
            <div key={j.id} className={cn("flex items-center gap-2.5 rounded-lg border border-border p-2.5", i === 0 && "border-primary/40 ring-1 ring-primary/30")}>
              <CompanyLogo name={j.company} size="sm" />
              <div className="min-w-0 flex-1"><div className="truncate text-[12px] font-medium">{j.title}</div><div className="truncate text-[11px] text-muted-foreground">{j.company}</div></div>
              <LabelBadge label={j.label} />
            </div>
          ))}
        </div>
        <div className="space-y-2.5 p-4">
          <div className="text-[13px] font-semibold">Junior Software Engineer</div>
          <LabelBadge label="Strong" />
          {JOBS[0].requirements.slice(0, 4).map((r) => (
            <div key={r.text} className="flex gap-2 text-[11px]">
              <Check className={cn("mt-0.5 size-3 shrink-0", r.verdict === "met" ? "text-l-strong" : "text-l-stretch")} />
              <div className="min-w-0"><div className="font-medium">{r.text}</div><div className="truncate text-muted-foreground">“{r.youQuote}”</div></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Landing() {
  const { setMode, go } = useStore()
  const [rejected, setRejected] = useState(false)
  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-6xl items-center gap-2 px-5 py-5">
        <ArduaMark /><span className="text-[15px] font-semibold tracking-tight">Ardua</span>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => go({ name: "how-it-works" })}>How it works</Button>
        <Button variant="outline" size="sm" onClick={() => setRejected(true)}>Sign in</Button>
      </header>
      <main className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-24 pt-10 lg:grid-cols-[1fr_1.05fr] lg:pt-20">
        <div>
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground"><Activity className="size-3.5 text-l-strong" /> 8,412 jobs from 103 companies, fetched every 6 hours</div>
          <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Find the jobs you'd actually get.</h1>
          <p className="mt-5 max-w-lg text-[16px] leading-relaxed text-muted-foreground">
            Ardua checks company job boards on a schedule, compares every listing with your Resume requirement by requirement, and tracks your Applications from Saved to Offer.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" className="h-10 px-5" onClick={() => setMode("demo")}>Try the demo <ArrowRight /></Button>
            <Button size="lg" variant="outline" className="h-10 px-5" onClick={() => setRejected(true)}>
              <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="currentColor" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3Z" /><path fill="currentColor" opacity=".7" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22Z" /><path fill="currentColor" opacity=".5" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2L6.4 14Z" /><path fill="currentColor" opacity=".85" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6Z" /></svg>
              Sign in with Google
            </Button>
          </div>
          {rejected && (
            <div className="mt-4 flex max-w-lg items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-[13px]">
              <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div className="flex-1">Signup is invite-only. <b className="font-medium">stranger@gmail.com</b> isn't on the list. <button className="font-medium text-primary hover:underline" onClick={() => setMode("demo")}>Try the demo</button> instead.
                <div className="mt-1"><button className="text-xs text-muted-foreground underline" onClick={() => setMode("setup")}>(prototype: pretend I'm invited)</button></div>
              </div>
            </div>
          )}
          <p className="mt-4 text-xs text-muted-foreground">The demo is a private copy with a fictional junior developer. It's deleted after 24 hours.</p>
          <div className="mt-12 grid gap-5 sm:grid-cols-3">
            {[[ListChecks, "Evidence, not a score", "Each label comes with the requirements it's based on."], [Quote, "Quotes are checked", "Code confirms every quote exists before you see it."], [Clock, "Jobs come to you", "Saved Searches rerun after every fetch."]].map(([Icon, t, d]) => {
              const I = Icon as typeof ListChecks
              return <div key={t as string}><I className="mb-2 size-4 text-primary" /><div className="text-[13.5px] font-medium">{t as string}</div><div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{d as string}</div></div>
            })}
          </div>
        </div>
        <MiniPreview />
      </main>
    </div>
  )
}

const STEPS = ["Resume", "Review", "Done"]

export function Setup() {
  const { setMode, go } = useStore()
  const [step, setStep] = useState(0)
  const [parsing, setParsing] = useState(false)
  const [byHand, setByHand] = useState(false)
  const [modes, setModes] = useState<string[]>([])
  const finish = (to: "jobs" | "saved-searches") => { setMode("real"); setTimeout(() => go({ name: to }), 0) }

  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-3xl items-center gap-2 px-5 py-5">
        <ArduaMark /><span className="text-[15px] font-semibold tracking-tight">Ardua</span>
        <span className="flex-1" />
        <ol className="flex items-center gap-2 text-[12.5px]">
          {STEPS.map((s, i) => (
            <li key={s} className={cn("flex items-center gap-2", i <= step ? "text-foreground" : "text-muted-foreground")}>
              <span className={cn("grid size-5 place-items-center rounded-full text-[11px] font-semibold", i < step ? "bg-primary text-primary-foreground" : i === step ? "bg-primary/15 text-primary ring-1 ring-primary/40" : "bg-muted")}>{i < step ? <Check className="size-3" /> : i + 1}</span>
              <span className="hidden sm:inline">{s}</span>
              {i < STEPS.length - 1 && <span className="h-px w-6 bg-border" />}
            </li>
          ))}
        </ol>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-24 pt-8">
        {step === 0 && !parsing && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Start with your Resume</h1>
            <p className="mt-2 max-w-xl text-[14px] text-muted-foreground">Ardua reads it to fill in your Profile, then compares every job with it. Contact details we can detect are removed before any AI sees it.</p>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              <button onClick={() => setParsing(true)} className="group flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-card px-6 py-10 text-center transition-colors hover:border-primary/50 hover:bg-primary/5 sm:row-span-2">
                <div className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary"><FileUp className="size-5" /></div>
                <div><div className="font-medium">Drop your Resume here</div><div className="text-[13px] text-muted-foreground">PDF or DOCX, up to 4 MB</div></div>
                <span className="text-[13px] font-medium text-primary">or choose a file</span>
              </button>
              <button onClick={() => setParsing(true)} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40">
                <ClipboardPaste className="size-5 text-muted-foreground" /><div><div className="text-[14px] font-medium">Paste the text</div><div className="text-[12.5px] text-muted-foreground">Copy it from anywhere</div></div>
              </button>
              <button onClick={() => { setByHand(true); setStep(1) }} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left hover:bg-muted/40">
                <PenLine className="size-5 text-muted-foreground" /><div><div className="text-[14px] font-medium">Skip, I'll fill it in</div><div className="text-[12.5px] text-muted-foreground">You'll get Loose Matches until you add a Resume</div></div>
              </button>
            </div>
          </>
        )}
        {step === 0 && parsing && (
          <div className="mx-auto max-w-md py-16 text-center">
            <Loader2 className="mx-auto size-6 animate-spin text-primary" />
            <h1 className="mt-4 text-lg font-semibold">Reading your Resume</h1>
            <ul className="mx-auto mt-4 w-fit space-y-1.5 text-left text-[13px] text-muted-foreground">
              <li className="flex items-center gap-2"><Check className="size-3.5 text-l-strong" /> Extracted text</li>
              <li className="flex items-center gap-2"><Check className="size-3.5 text-l-strong" /> Removed contact details</li>
              <li className="flex items-center gap-2"><Loader2 className="size-3.5 animate-spin" /> Filling in your Profile, quoting your Resume for every fact</li>
            </ul>
            <Button className="mt-8" variant="outline" onClick={() => { setParsing(false); setByHand(false); setStep(1) }}>(prototype: done)</Button>
          </div>
        )}
        {step === 1 && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">{byHand ? "Tell us what you're looking for" : "Check your Profile"}</h1>
            <p className="mt-2 text-[14px] text-muted-foreground">{byHand ? "We need these four to find and judge jobs for you. The rest is optional." : "Pre-filled from your Resume. We need the four at the top to find and judge jobs for you; nothing is saved until you press Save."}</p>
            <div className="mt-6 rounded-xl border border-primary/30 bg-card">
              <div className="flex items-center gap-2 border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-primary"><ShieldCheck className="size-4" /> Required</div>
              <div className="grid gap-4 p-4 sm:grid-cols-2">
                <label className="space-y-1.5 sm:col-span-2"><span className="text-xs text-muted-foreground">Target titles {!byHand && "· suggested"}</span><Input defaultValue={byHand ? "" : "Junior Software Engineer, Frontend Developer"} placeholder="e.g. Junior Software Engineer" /></label>
                <label className="space-y-1.5"><span className="text-xs text-muted-foreground">Level {!byHand && "· suggested"}</span>
                  <select className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"><option>Entry</option><option>Mid</option><option>Senior</option><option>Lead or manager</option></select></label>
                <label className="space-y-1.5"><span className="text-xs text-muted-foreground">Home (city, state)</span><Input defaultValue={byHand ? "" : "Columbus, OH"} placeholder="e.g. Columbus, OH" /></label>
                <div className="space-y-1.5 sm:col-span-2"><span className="text-xs text-muted-foreground">Work modes and acceptable places</span>
                  <div className="flex flex-wrap gap-2">
                    {["Remote", "Hybrid", "On-site"].map((m) => (
                      <button key={m} type="button" onClick={() => setModes((ms) => (ms.includes(m) ? ms.filter((x) => x !== m) : [...ms, m]))} className={cn("rounded-full border px-3 py-1 text-[13px]", modes.includes(m) ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground")}>{m}</button>
                    ))}
                    <Input className="min-w-48 flex-1" placeholder="Places, e.g. within 50 mi, Chicago, Remote (US)" />
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-border bg-card">
              <div className="border-b border-border/70 px-4 py-2.5 text-[12.5px] font-medium text-muted-foreground">{byHand ? "Optional: add your background" : "From your Resume · edit anything"}</div>
              {byHand ? (
                <div className="flex flex-wrap gap-2 p-4">{["Experience", "Skills", "Education", "Certifications", "Projects"].map((s) => <Button key={s} size="sm" variant="outline">+ {s}</Button>)}</div>
              ) : (
                <div className="divide-y divide-border/70">
                  {[["Software Developer Intern · Acme Logistics · Jun–Dec 2025", "Software Developer Intern … June 2025 – December 2025"], ["Skills: TypeScript, React, Node.js, PostgreSQL", "Skills: TypeScript, React, Node.js, PostgreSQL"], ["B.S. Computer Science · Ohio State · 2025", "B.S. in Computer Science"]].map(([f, q]) => (
                    <div key={f} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-center sm:gap-4"><span className="flex-1 text-[13.5px]">{f}</span><span className="truncate text-xs text-muted-foreground sm:max-w-[45%]">“{q}”</span></div>
                  ))}
                  <div className="px-4 py-2.5 text-xs text-muted-foreground">2 facts were left out because we couldn't find them word for word in your Resume.</div>
                </div>
              )}
            </div>
            <div className="mt-6 flex justify-end gap-2"><Button variant="ghost" onClick={() => setStep(0)}>Back</Button><Button disabled={!modes.length} onClick={() => setStep(2)}>Save Profile</Button></div>
            {!modes.length && <p className="mt-2 text-right text-xs text-muted-foreground">Pick at least one work mode to continue.</p>}
          </>
        )}
        {step === 2 && (
          <div className="mx-auto max-w-md py-12 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-full bg-l-strong/15 text-l-strong"><Check className="size-6" /></div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">You're set up</h1>
            <p className="mt-2 text-[14px] text-muted-foreground">{byHand ? "We're finding jobs for you now. They'll be Loose Matches until you add a Resume." : "We're scoring your first 20 Matches now. The rest arrive within the hour."} Next, add a Saved Search so new jobs come to you.</p>
            <div className="mt-6 flex justify-center gap-2"><Button onClick={() => finish("saved-searches")}>Create a Saved Search</Button><Button variant="outline" onClick={() => finish("jobs")}>See my jobs</Button></div>
          </div>
        )}
      </main>
    </div>
  )
}

export function HowItWorks() {
  const { mode, go, setMode } = useStore()
  const sources = [["Greenhouse", "64 companies", 3910, 140, true], ["Lever", "21 companies", 1102, 41, true], ["Ashby", "12 companies", 640, 22, true], ["SmartRecruiters", "6 companies", 488, 10, false], ["USAJobs", "search API", 1830, 61, true], ["Remotive", "feed", 290, 25, true], ["RemoteOK", "feed", 152, 13, true]] as const
  const steps = ["Fetch boards", "Clean up and merge duplicates", "Filter by Profile (code)", "Compare requirements (Claude Haiku, batched)", "Verify quotes (code)", "Pick label (fixed rules)"]
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pb-28 pt-6 md:px-8 md:pt-8">
      {mode === "signedout" && <button onClick={() => setMode("signedout")} className="mb-3 text-[13px] text-muted-foreground hover:text-foreground">← Ardua</button>}
      <h1 className="text-[22px] font-semibold tracking-tight">How it works</h1>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Live numbers from the pipeline. This page is public and shows no personal data.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {[["Last fetch", "Today, 12:04 UTC", "View the GitHub Actions run"], ["Active Job Listings", "8,412", "+312 new today"], ["Matches scored this month", "2,907", "about $0.65 per 1,000"]].map(([k, v, s]) => (
          <div key={k} className="rounded-xl border border-border bg-card p-4"><div className="text-xs text-muted-foreground">{k}</div><div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{v}</div><div className="mt-0.5 text-xs text-muted-foreground">{s}</div></div>
        ))}
      </div>
      <h2 className="mb-3 mt-8 text-[13.5px] font-semibold">Pipeline · every 6 hours</h2>
      <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {steps.map((s, i) => (
          <li key={s} className="relative rounded-lg border border-border bg-card p-3 text-[12.5px]"><div className="mb-1 font-mono text-[10.5px] text-primary">0{i + 1}</div>{s}</li>
        ))}
      </ol>
      <h2 className="mb-3 mt-8 text-[13.5px] font-semibold">Sources</h2>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Source</th><th className="px-4 py-2 text-right font-medium">Active</th><th className="px-4 py-2 text-right font-medium">New today</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
          <tbody>
            {sources.map(([n, d, a, nw, ok]) => (
              <tr key={n} className="border-b border-border/60 last:border-0"><td className="px-4 py-2.5"><span className="font-medium">{n}</span> <span className="text-muted-foreground">· {d}</span></td><td className="px-4 py-2.5 text-right tabular-nums">{a.toLocaleString()}</td><td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">+{nw}</td>
                <td className="px-4 py-2.5"><span className={cn("inline-flex items-center gap-1.5 text-xs", ok ? "text-l-strong" : "text-warn")}><span className="size-1.5 rounded-full bg-current" />{ok ? "OK" : "1 board failed"}</span></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Remote jobs from <a href="#" className="underline">Remotive</a> and <a href="#" className="underline">RemoteOK</a>, credited as their terms require.</p>
      <div className="mt-6 flex gap-2"><Button variant="outline" className="text-foreground" nativeButton={false} render={<a href="#" />}>Source code <ArrowUpRight /></Button>{mode !== "signedout" && <Button variant="ghost" onClick={() => go({ name: "jobs" })}>Back to Jobs</Button>}</div>
    </div>
  )
}
