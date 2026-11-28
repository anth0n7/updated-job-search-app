import { useEffect, useState } from "react"
import { ArrowUpRight, Bookmark, Clock, EyeOff, FileText, MapPin, StickyNote, Wallet, X, Zap, ChevronUp, ChevronDown, Info, ArrowRightLeft } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useStore } from "@/store"
import { STAGES, posted, type Application, type Job, type Requirement } from "@/data"
import { Attribution, CompanyLogo, Flags, Kbd, LabelBadge, VerdictIcon, verdictText } from "@/components/bits"

function ReqRow({ r }: { r: Requirement }) {
  return (
    <div className="grid grid-cols-[20px_1fr] gap-x-3 border-b border-border/70 py-3 last:border-0">
      <div className="pt-0.5"><VerdictIcon v={r.verdict} unverified={r.unverified} /></div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13.5px] font-medium">{r.text}</span>
          <span className="text-xs text-muted-foreground">{verdictText(r.verdict, r.unverified)}</span>
        </div>
        <div className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed">
          <p className="text-muted-foreground"><span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">Job</span>“{r.jobQuote}”</p>
          {r.youQuote ? (
            <p className="text-muted-foreground">
              <span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">{r.fromProfile ? "From your Profile" : "You"}</span>
              <span className={cn(r.unverified && "line-through decoration-muted-foreground/50")}>“{r.youQuote}”</span>
            </p>
          ) : (
            <p className="text-muted-foreground/70"><span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider">You</span>Nothing found in your Resume or Profile</p>
          )}
          {r.note && <p className="flex gap-1.5 text-muted-foreground/80"><Info className="mt-0.5 size-3.5 shrink-0" />{r.note}</p>}
        </div>
      </div>
    </div>
  )
}

function MatchTab({ job }: { job: Job }) {
  const { mode, liveLeft, useLiveMatch, updateJob, jobs } = useStore()
  const demo = mode === "demo"
  if (!job.label) {
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center">
        <Zap className="mx-auto mb-2 size-5 text-primary" />
        {demo ? (
          <>
            <p className="font-medium">This is a real job, fetched today.</p>
            <p className="mt-1 text-sm text-muted-foreground">Score it to see a live Match against the sample Resume. You have {liveLeft} of 5 left.</p>
            <Button className="mt-4" disabled={!liveLeft} onClick={() => { useLiveMatch(); updateJob(job.id, { label: "Good", summary: "Scored live just now · 2 partial", requirements: jobs[1].requirements }) }}>
              <Zap /> Score this job
            </Button>
          </>
        ) : (
          <>
            <p className="font-medium">Scoring now</p>
            <p className="mt-1 text-sm text-muted-foreground">Opening a job scores it right away. This usually takes a few seconds.</p>
            <Button variant="outline" className="mt-4" onClick={() => updateJob(job.id, { label: "Good", summary: "Target role · 2 partial", requirements: jobs[1].requirements })}>(prototype: finish scoring)</Button>
          </>
        )}
      </div>
    )
  }
  const must = job.requirements.filter((r) => r.must)
  const nice = job.requirements.filter((r) => !r.must)
  const count = (v: string) => must.filter((r) => r.verdict === v && !r.unverified).length
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <LabelBadge label={job.label} size="lg" />
          <span className="text-sm text-muted-foreground">{job.summary}</span>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          {[["Met", count("met"), "text-l-strong"], ["Partial", count("partial"), "text-l-stretch"], ["Not met", count("not"), "text-destructive"], ["Unknown", must.length - count("met") - count("partial") - count("not"), "text-muted-foreground"]].map(([l, n, c]) => (
            <div key={l as string} className="rounded-lg bg-muted/60 py-2">
              <div className={cn("text-lg font-semibold tabular-nums", c as string)}>{n}</div>
              <div className="text-[11px] text-muted-foreground">{l}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Judged against {demo ? "the sample Primary Resume" : <a className="underline underline-offset-2 hover:text-foreground" href="#">Resume_2026.pdf</a>} and your Profile.{" "}
          <a className="underline decoration-dotted underline-offset-2 hover:text-foreground" href="#" onClick={(e) => { e.preventDefault(); alert("Unlikely: unrelated work, 2+ must-haves not met, or 2+ years short.\nStretch: 1 not met, more partial than met, or mostly unknown.\nGood: none of the above.\nStrong: Good, plus a target role with at most 1 partial.") }}>How labels work</a>
        </p>
      </div>
      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Must-haves</h3>
        <div>{must.map((r) => <ReqRow key={r.text} r={r} />)}</div>
      </section>
      {nice.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Nice to have <span className="normal-case tracking-normal text-muted-foreground/70">· shown, never counted</span></h3>
          <div>{nice.map((r) => <ReqRow key={r.text} r={r} />)}</div>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Description</h3>
        <div className="space-y-2 text-[13.5px] leading-relaxed text-foreground/85">
          <p>{job.company} is hiring a {job.title} to join a small product team. You'll ship features end to end, pair with senior engineers, and own pieces of the customer-facing app.</p>
          <p className="text-muted-foreground">(The full Job Listing text appears here, exactly as the company posted it.)</p>
        </div>
      </section>
    </div>
  )
}

function ApplicationTab({ job, app }: { job: Job; app?: Application }) {
  const { saveJob, setStage, addNote } = useStore()
  const [note, setNote] = useState("")
  if (!app)
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center">
        <Bookmark className="mx-auto mb-2 size-5 text-primary" />
        <p className="font-medium">Not tracking this job yet</p>
        <p className="mt-1 text-sm text-muted-foreground">Save it to start an Application. You can then track its Stage, notes, and the Resume you sent.</p>
        <Button className="mt-4" onClick={() => saveJob(job.id)}><Bookmark /> Save as Application</Button>
      </div>
    )
  const frozen = app.stage !== "Saved"
  return (
    <div className="space-y-6">
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Stage</span>
          <select value={app.stage} onChange={(e) => setStage(app.id, e.target.value as Application["stage"])} className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30">
            {STAGES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Resume sent</span>
          <select defaultValue={app.resumeSent ?? ""} className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30">
            <option value="">Not recorded</option><option>Resume_2026.pdf</option><option>Resume_frontend_focus.docx</option>
          </select>
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {frozen ? "The Match and job text were frozen when this reached Applied, so they won't change if the listing does." : "The Match keeps updating while this is Saved. It freezes when you mark it Applied."}
        </p>
      </div>
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Timeline</h3>
        <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) { addNote(app.id, note.trim()); setNote("") } }}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note, e.g. “Recruiter call Friday”" />
          <Button type="submit" variant="secondary">Add</Button>
        </form>
        <ol className="relative ml-2 border-l border-border">
          {app.timeline.map((t, i) => (
            <li key={i} className="group relative pb-4 pl-5 last:pb-0">
              <span className={cn("absolute -left-[5px] top-1.5 size-2.5 rounded-full ring-4 ring-background", t.kind === "stage" ? "bg-primary" : "bg-muted-foreground/50")} />
              <div className="flex items-baseline gap-2">
                <span className="text-[13.5px]">{t.kind === "stage" ? <>Moved to <b className="font-medium">{t.text}</b></> : <span className="inline-flex gap-1.5"><StickyNote className="mt-0.5 size-3.5 text-muted-foreground" />{t.text}</span>}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{t.date}</span>
                <button className="hidden text-xs text-muted-foreground hover:text-foreground group-hover:inline">Edit</button>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

function DetailBody({ job, onClose, overlay }: { job: Job; onClose: () => void; overlay: boolean }) {
  void overlay
  const { apps, openTab, openJob, saveJob, hideJob, jobs, hidden } = useStore()
  const app = apps.find((a) => a.jobId === job.id)
  const list = jobs.filter((j) => !hidden.includes(j.id))
  const idx = list.findIndex((j) => j.id === job.id)
  const step = (d: number) => { const n = list[idx + d]; if (n) openJob(n.id, openTab) }
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea,select")) return
      if (e.key === "j") step(1)
      if (e.key === "k") step(-1)
      if (e.key === "Escape") onClose()
    }
    addEventListener("keydown", fn)
    return () => removeEventListener("keydown", fn)
  })
  return (
    <div className={cn("mx-auto w-full", overlay ? "max-w-3xl" : "")}>
      <div className="flex items-center gap-1 pb-4">
        <Button variant="ghost" size="icon-sm" onClick={onClose} title="Close (Esc)"><X /></Button>
        <Button variant="ghost" size="icon-sm" onClick={() => step(-1)} disabled={idx <= 0} title="Previous (k)"><ChevronUp /></Button>
        <Button variant="ghost" size="icon-sm" onClick={() => step(1)} disabled={idx >= list.length - 1} title="Next (j)"><ChevronDown /></Button>
        <span className="ml-1 hidden text-xs text-muted-foreground sm:inline">{idx + 1} of {list.length} · <Kbd>j</Kbd> <Kbd>k</Kbd> to move</span>
      </div>
      <div className="flex items-start gap-4">
        <CompanyLogo name={job.company} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-semibold tracking-tight">{job.title}</h2>
          <div className="mt-0.5 text-[14px] text-muted-foreground">{job.company}</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" />{job.location} · {job.workMode}</span>
        {job.salary && <span className="inline-flex items-center gap-1.5"><Wallet className="size-3.5" />{job.salary}</span>}
        <span className="inline-flex items-center gap-1.5"><Clock className="size-3.5" />{posted(job.postedHoursAgo)} · {job.source}</span>
        <Attribution job={job} />
        <Flags job={job} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {app ? (
          <Button variant="secondary" onClick={() => openJob(job.id, "application")}><ArrowRightLeft /> Application · {app.stage}</Button>
        ) : (
          <Button onClick={() => { saveJob(job.id); openJob(job.id, "application") }}><Bookmark /> Save</Button>
        )}
        <a href="#" onClick={(e) => e.preventDefault()} className={cn(buttonVariants({ variant: "outline" }), "text-foreground")}>Open original <ArrowUpRight /></a>
        <Button variant="ghost" onClick={() => { if (confirm(`Hide this job? You can undo it in Settings.\n\nTip: you can also hide every job from ${job.company}.`)) hideJob(job.id) }}><EyeOff /> Hide</Button>
      </div>
      <Tabs value={openTab} onValueChange={(v) => openJob(job.id, v as "match" | "application")} className="mt-6">
        <TabsList variant="line" className="w-full justify-start gap-4 border-b border-border px-0">
          <TabsTrigger value="match" className="flex-none px-0"><FileText /> Match</TabsTrigger>
          <TabsTrigger value="application" className="flex-none px-0"><Bookmark /> Application {app && <span className="text-xs text-muted-foreground">· {app.stage}</span>}</TabsTrigger>
        </TabsList>
        <TabsContent value="match" className="pt-5"><MatchTab job={job} /></TabsContent>
        <TabsContent value="application" className="pt-5"><ApplicationTab job={job} app={app} /></TabsContent>
      </Tabs>
    </div>
  )
}

export function JobDetail() {
  const { openJobId, openJob, jobs, prefs, mode } = useStore()
  const job = jobs.find((j) => j.id === openJobId)
  const close = () => openJob(null)
  if (prefs.detail === "overlay") {
    if (!job) return null
    // Covers the content area (not the sidebar), like a page inside the window. Closes with X or Esc.
    return (
      <div className={cn("fixed inset-0 z-30 overflow-y-auto bg-background px-4 pb-28 pt-4 animate-in fade-in-0 slide-in-from-bottom-2 duration-200 md:left-[232px] md:px-10 md:pt-6", mode === "demo" && "top-[37px]")}>
        <DetailBody job={job} onClose={close} overlay />
      </div>
    )
  }
  // Side panel: no backdrop, the list stays visible and clickable beside it (the content area narrows on wide screens).
  if (!job) return null
  return (
    <aside className={cn("fixed bottom-0 right-0 top-0 z-30 w-full overflow-y-auto border-l border-border bg-background px-5 pb-28 pt-4 shadow-[-20px_0_60px_-30px_rgb(0_0_0/0.5)] animate-in slide-in-from-right-4 fade-in-0 duration-200 sm:w-[560px]", mode === "demo" && "top-[37px]")}>
      <DetailBody job={job} onClose={close} overlay={false} />
    </aside>
  )
}
