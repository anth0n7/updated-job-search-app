import { useState } from "react"
import { ChevronDown, FileText, Plus, Star, Upload, RefreshCw, Check, Trash2, Eye, Briefcase, GraduationCap, Wrench, FolderGit2, Target } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { useStore } from "@/store"
import { RESUMES, RESUME_UPDATES, STAGES, type Stage } from "@/data"
import { CompanyLogo, LabelBadge } from "@/components/bits"

const stageDot: Record<Stage, string> = {
  Saved: "bg-muted-foreground/60", Applied: "bg-primary", Interviewing: "bg-l-stretch", Offer: "bg-l-strong", Rejected: "bg-destructive/70", Withdrawn: "bg-muted-foreground/40",
}

function Page({ title, sub, action, children }: { title: string; sub?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pb-28 pt-6 md:px-8 md:pt-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-0.5 text-[13px] text-muted-foreground">{sub}</p>}</div>
        {action}
      </div>
      {children}
    </div>
  )
}

export function Applications() {
  const { apps, jobs, openJob, setStage } = useStore()
  const [closed, setClosed] = useState<Stage[]>(["Rejected", "Withdrawn"])
  const [adding, setAdding] = useState(false)
  return (
    <Page title="Applications" sub={`${apps.filter((a) => !["Rejected", "Withdrawn"].includes(a.stage)).length} active · ${apps.length} total`}
      action={<Button onClick={() => setAdding(true)}><Plus /> Add a job you found elsewhere</Button>}>
      <div className="space-y-5">
        {STAGES.map((st) => {
          const rows = apps.filter((a) => a.stage === st)
          const isClosed = closed.includes(st)
          return (
            <section key={st}>
              <button onClick={() => setClosed((c) => (isClosed ? c.filter((x) => x !== st) : [...c, st]))} className="mb-2 flex w-full items-center gap-2 text-[13px] font-medium">
                <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", isClosed && "-rotate-90")} />
                <span className={cn("size-2 rounded-full", stageDot[st])} />
                {st}
                <span className="text-muted-foreground tabular-nums">{rows.length}</span>
              </button>
              {!isClosed && (rows.length ? (
                <div className="overflow-hidden rounded-xl border border-border bg-card">
                  {rows.map((a) => {
                    const j = jobs.find((x) => x.id === a.jobId)!
                    const lastNote = a.timeline.find((t) => t.kind === "note")
                    return (
                      <div key={a.id} role="button" tabIndex={0} onClick={() => openJob(j.id, "application")} className="flex items-center gap-3 border-b border-border/70 px-4 py-3 last:border-0 hover:bg-muted/50">
                        <CompanyLogo name={j.company} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13.5px] font-medium">{j.title} <span className="font-normal text-muted-foreground">· {j.company}</span></div>
                          <div className="truncate text-xs text-muted-foreground">{j.handAdded ? "Added by hand · " : ""}{lastNote ? lastNote.text : j.location}</div>
                        </div>
                        <span className="hidden sm:block"><LabelBadge label={j.label} /></span>
                        <select value={a.stage} onClick={(e) => e.stopPropagation()} onChange={(e) => setStage(a.id, e.target.value as Stage)} className="h-7 rounded-md border border-input bg-transparent px-1.5 text-xs dark:bg-input/30">
                          {STAGES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                        <span className="hidden w-20 text-right text-xs text-muted-foreground md:block">{a.updated}</span>
                      </div>
                    )
                  })}
                </div>
              ) : <p className="pl-6 text-xs text-muted-foreground">None</p>)}
            </section>
          )
        })}
      </div>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add a job you found elsewhere</DialogTitle><DialogDescription>It's private to you and gets a Match like any other job.</DialogDescription></DialogHeader>
          <div className="grid gap-3">
            <Input placeholder="Job title" /><Input placeholder="Company" /><Input placeholder="Location" /><Input placeholder="Link (optional)" />
            <textarea placeholder="Paste the description (needed for a Match)" className="min-h-24 rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm dark:bg-input/30" />
          </div>
          <DialogFooter><Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={() => setAdding(false)}>Add as Saved</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

function Section({ icon: Icon, title, children, action }: { icon: typeof Briefcase; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex items-center gap-2 border-b border-border/70 px-4 py-3">
        <Icon className="size-4 text-muted-foreground" /><h2 className="flex-1 text-[13.5px] font-semibold">{title}</h2>{action}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  )
}

const Field = ({ k, v }: { k: string; v: string }) => (
  <div><div className="text-xs text-muted-foreground">{k}</div><div className="text-[13.5px]">{v}</div></div>
)

export function Profile() {
  const { mode } = useStore()
  const demo = mode === "demo"
  const [review, setReview] = useState(false)
  const [used, setUsed] = useState<string | null>(null)
  return (
    <Page title="Profile" sub={demo ? "The sample Profile. Edits change later Matches only." : "Changing what you're looking for re-scores your Matches, newest first."}>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <Section icon={Target} title="What you're looking for" action={<Button size="xs" variant="ghost">Edit</Button>}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field k="Target titles" v="Junior Software Engineer, Frontend Developer, Full-Stack Developer" />
              <Field k="Level" v="Entry" />
              <Field k="Home" v="Columbus, OH" />
              <Field k="Work modes and places" v="Remote (US) · Hybrid or on-site within 50 mi" />
              <Field k="Related roles" v="Allowed" />
              <Field k="Job types" v="Full-time" />
            </div>
          </Section>
          <Section icon={Briefcase} title="Experience" action={<span className="text-xs text-muted-foreground">1.0 professional years</span>}>
            {[["Software Developer Intern", "Acme Logistics", "Jun – Dec 2025 · Internship"], ["IT Help Desk Technician", "Ohio State University", "2023 – 2024 (approximate) · Professional"]].map(([t, c, d]) => (
              <div key={t} className="flex items-start gap-3 border-b border-border/60 py-2.5 last:border-0">
                <CompanyLogo name={c} size="sm" />
                <div className="flex-1"><div className="text-[13.5px] font-medium">{t} <span className="font-normal text-muted-foreground">· {c}</span></div><div className="text-xs text-muted-foreground">{d}</div></div>
                <Button size="xs" variant="ghost">Edit</Button>
              </div>
            ))}
          </Section>
          <Section icon={Wrench} title="Skills">
            <div className="flex flex-wrap gap-1.5">
              {["TypeScript", "React", "Node.js", "Express", "PostgreSQL", "Figma"].map((s) => <span key={s} className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[12.5px]">{s}</span>)}
              <span className="rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-0.5 text-[12.5px] text-primary" title="Not in your Resume; counts in Matches marked 'From your Profile'">Python · from your Profile</span>
            </div>
          </Section>
          <div className="grid gap-4 sm:grid-cols-2">
            <Section icon={FolderGit2} title="Projects"><div className="text-[13.5px] font-medium">Budgeting app</div><div className="text-xs text-muted-foreground">TypeScript, React, Express, Postgres</div></Section>
            <Section icon={GraduationCap} title="Education and certifications"><div className="text-[13.5px]">B.S. Computer Science · Ohio State, 2025</div><div className="text-xs text-muted-foreground">CompTIA A+</div></Section>
          </div>
        </div>

        <div className="space-y-4">
          <Section icon={FileText} title="Resumes" action={<Button size="xs" variant="outline" disabled={demo} title={demo ? "Uploads are off in the demo" : undefined}><Upload /> Upload</Button>}>
            {demo && <p className="mb-2 rounded-md bg-muted/60 px-2.5 py-2 text-xs text-muted-foreground">Uploads are off in the demo. Sign in with an invite to use your own Resume.</p>}
            {RESUMES.filter((r) => !demo || r.primary).map((r) => (
              <div key={r.id} className="border-b border-border/60 py-3 first:pt-1 last:border-0 last:pb-1">
                <div className="flex items-center gap-2">
                  <FileText className="size-4 text-muted-foreground" />
                  <span className="flex-1 truncate text-[13px] font-medium">{r.name}</span>
                  {r.primary && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"><Star className="size-3" />Primary</span>}
                </div>
                <div className="mt-1 pl-6 text-xs text-muted-foreground">
                  Uploaded {r.uploaded} · {r.usedForProfile || used ? `Profile updated from this Resume · ${r.usedForProfile ?? used}` : <span className="text-warn">Not used to update your Profile yet</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-1 pl-5">
                  {!r.primary && <Button size="xs" variant="ghost" onClick={() => alert("Make Primary: every Match is re-scored against this Resume.")}>Make Primary</Button>}
                  {!r.usedForProfile && <Button size="xs" variant="secondary" disabled={!!used} onClick={() => setReview(true)}><RefreshCw /> Update Profile from this Resume</Button>}
                  <Button size="xs" variant="ghost"><Eye /> Redacted copy</Button>
                  <Button size="xs" variant="ghost" className="text-muted-foreground"><Trash2 /></Button>
                </div>
              </div>
            ))}
          </Section>
        </div>
      </div>

      <Dialog open={review} onOpenChange={setReview}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Update Profile from this Resume</DialogTitle>
            <DialogDescription>Resume_frontend_focus.docx. Tick what to add. Nothing is removed and your preferences aren't touched.</DialogDescription>
          </DialogHeader>
          <div className="divide-y divide-border/70 rounded-lg border border-border">
            {RESUME_UPDATES.map((u) => (
              <label key={u.text} className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-muted/40">
                <Checkbox defaultChecked className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px]"><span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{u.kind}</span>{u.text}</div>
                  <div className="text-xs text-muted-foreground">“{u.quote}”</div>
                </div>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setReview(false)}>Close for now</Button>
            <Button onClick={() => { setUsed("Nov 28"); setReview(false) }}><Check /> Apply selected</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}

export function Settings() {
  const { mode, liveLeft } = useStore()
  const demo = mode === "demo"
  return (
    <Page title="Settings">
      <div className="space-y-4">
        <Section icon={RefreshCw} title="AI usage this month">
          {demo ? (
            <div className="text-[13.5px]">{5 - liveLeft} of 5 live Matches used</div>
          ) : (
            <>
              <div className="flex items-baseline justify-between text-[13.5px]"><span>$0.42 of $1.00</span><span className="text-xs text-muted-foreground">Resets Dec 1</span></div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full w-[42%] rounded-full bg-primary" /></div>
              <p className="mt-2 text-xs text-muted-foreground">At the limit, new jobs show “Not scored yet” until the month resets.</p>
            </>
          )}
        </Section>
        <Section icon={Eye} title="Hidden">
          {[["Company", "Lumen Freight"], ["Job", "Data Analyst · Orchard Analytics"]].map(([k, v]) => (
            <div key={v} className="flex items-center gap-3 border-b border-border/60 py-2 last:border-0 text-[13.5px]"><span className="w-20 text-xs text-muted-foreground">{k}</span><span className="flex-1">{v}</span><Button size="xs" variant="ghost">Undo</Button></div>
          ))}
        </Section>
        <Section icon={Trash2} title="Account">
          {demo ? <p className="text-[13.5px] text-muted-foreground">Demo Accounts are deleted automatically 24 hours after they start.</p> : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 text-[13.5px] text-muted-foreground">Signed in with Google</span>
              <Button variant="outline">Sign out</Button>
              <Button variant="destructive" onClick={() => confirm("Permanently delete your Profile, Resumes, Saved Searches, Matches, Applications, and jobs you added by hand?")}>Delete account</Button>
            </div>
          )}
        </Section>
      </div>
    </Page>
  )
}
