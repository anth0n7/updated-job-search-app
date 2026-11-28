import { useState } from "react"
import { Bookmark, BookmarkCheck, EyeOff, Search, MapPin, Wallet, BellPlus, ListFilter, X, Pencil, ChevronRight, Sparkles, Ban } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { useStore } from "@/store"
import { NOT_FOR_YOU, SAVED_SEARCHES, posted, type Job, type Label } from "@/data"
import { Attribution, CompanyLogo, Flags, LabelBadge } from "@/components/bits"

const ORDER: (Label | null)[] = ["Strong", "Good", "Possible", "Stretch", "Unlikely", null]

function CardActions({ job }: { job: Job }) {
  const { apps, saveJob, hideJob } = useStore()
  const saved = apps.some((a) => a.jobId === job.id)
  return (
    <div className="flex items-center gap-1 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100" onClick={(e) => e.stopPropagation()}>
      <Button size="icon-sm" variant="ghost" title={saved ? "Saved as an Application" : "Save"} onClick={() => saveJob(job.id)}>
        {saved ? <BookmarkCheck className="text-primary" /> : <Bookmark />}
      </Button>
      <Button size="icon-sm" variant="ghost" title="Hide" onClick={() => hideJob(job.id)}><EyeOff /></Button>
    </div>
  )
}

// Card size (prototype variant): compact was the first build; large adds the match summary line.
const SIZES = {
  compact: { card: "gap-4 p-4", logo: "md", title: "text-[14.5px]", co: "text-[13px]", meta: "mt-2.5 text-[12.5px] gap-x-3.5", icon: "size-3.5" },
  comfortable: { card: "gap-4 p-5", logo: "lg", title: "text-base", co: "text-sm", meta: "mt-3 text-[13.5px] gap-x-4", icon: "size-4" },
  large: { card: "gap-5 p-6", logo: "lg", title: "text-[17px]", co: "text-[15px]", meta: "mt-3.5 text-sm gap-x-4", icon: "size-4" },
} as const

function JobCard({ job }: { job: Job }) {
  const { openJob, openJobId, apps, prefs } = useStore()
  const app = apps.find((a) => a.jobId === job.id)
  const z = SIZES[prefs.size]
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => openJob(job.id)}
      onKeyDown={(e) => e.key === "Enter" && openJob(job.id)}
      className={cn(
        "group relative flex rounded-xl border border-border bg-card transition-all hover:border-foreground/15 hover:shadow-[0_1px_0_0_var(--border),0_8px_24px_-12px_rgb(0_0_0/0.25)]",
        z.card,
        openJobId === job.id && "border-primary/40 ring-1 ring-primary/30",
      )}
    >
      <CompanyLogo name={job.company} size={z.logo} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className={cn("truncate font-semibold tracking-tight", z.title)}>{job.title}</h3>
              {job.isNew && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="New since your last visit" />}
            </div>
            <div className={cn("text-muted-foreground", z.co)}>{job.company}</div>
          </div>
          <LabelBadge label={job.label} size={prefs.size === "compact" ? "sm" : "lg"} />
        </div>
        {prefs.size === "large" && job.label && (
          <div className="mt-3 text-sm text-foreground/80">{job.summary}</div>
        )}
        <div className={cn("flex flex-wrap items-center gap-y-1.5 text-muted-foreground", z.meta)}>
          <span className="inline-flex items-center gap-1.5"><MapPin className={z.icon} />{job.location} · {job.workMode}</span>
          {job.salary && <span className="inline-flex items-center gap-1.5"><Wallet className={z.icon} />{job.salary}</span>}
          <span>{posted(job.postedHoursAgo)}</span>
          {app && <span className="inline-flex items-center gap-1.5 text-primary"><BookmarkCheck className={z.icon} />{app.stage}</span>}
          <Flags job={job} />
          <Attribution job={job} />
        </div>
      </div>
      <span className="absolute bottom-3 right-3"><CardActions job={job} /></span>
    </div>
  )
}

function JobRow({ job }: { job: Job }) {
  const { openJob, openJobId, apps } = useStore()
  const app = apps.find((a) => a.jobId === job.id)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => openJob(job.id)}
      onKeyDown={(e) => e.key === "Enter" && openJob(job.id)}
      className={cn("group flex h-11 items-center gap-3 border-b border-border/70 px-3 text-[13px] transition-colors hover:bg-muted/50", openJobId === job.id && "bg-muted/70")}
    >
      <span className="w-[104px] shrink-0 whitespace-nowrap"><LabelBadge label={job.label} /></span>
      <CompanyLogo name={job.company} size="sm" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">{job.title}</span>
        <span className="text-muted-foreground"> · {job.company}</span>
        {job.isNew && <span className="ml-2 inline-block size-1.5 rounded-full bg-primary align-middle" />}
      </span>
      <span className="hidden shrink-0 items-center gap-2 lg:flex"><Flags job={job} /><Attribution job={job} /></span>
      {app && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-primary" title="Application Stage"><BookmarkCheck className="size-3.5" />{app.stage}</span>}
      <span className="hidden w-40 shrink-0 truncate text-muted-foreground sm:block">{job.location} · {job.workMode}</span>
      <span className="hidden w-28 shrink-0 truncate text-right text-muted-foreground md:block">{job.salary ?? ""}</span>
      <span className="w-14 shrink-0 text-right text-xs text-muted-foreground">{posted(job.postedHoursAgo)}</span>
      <span className="hidden md:block"><CardActions job={job} /></span>
    </div>
  )
}

function NotForYouList() {
  return (
    <div className="space-y-2">
      <p className="mb-4 text-[13px] text-muted-foreground">These passed the first checks, but something in the listing conflicts with your Profile. They're kept here, with the reason, in case it's wrong.</p>
      {NOT_FOR_YOU.map((j) => (
        <div key={j.id} className="flex gap-4 rounded-xl border border-border bg-card p-4">
          <CompanyLogo name={j.company} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-3">
              <div className="flex-1"><div className="text-[14.5px] font-semibold">{j.title}</div><div className="text-[13px] text-muted-foreground">{j.company} · {j.location}</div></div>
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"><Ban className="size-3" />{j.reason}</span>
            </div>
            <p className="mt-2 text-[12.5px] text-muted-foreground"><span className="mr-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground/70">{j.byFilter ? "Profile filter" : "Job"}</span>“{j.quote}”</p>
          </div>
          <Button variant="ghost" size="sm" className="self-center">Show anyway</Button>
        </div>
      ))}
    </div>
  )
}

export function Jobs() {
  const { jobs, hidden, activeSearch, setActiveSearch, go, mode } = useStore()
  const { prefs } = useStore()
  const [tab, setTab] = useState<"for-you" | "new" | "not">("for-you")
  const [q, setQ] = useState("")
  const [place, setPlace] = useState("")
  const [searched, setSearched] = useState(false)
  const search = SAVED_SEARCHES.find((s) => s.id === activeSearch)
  const newTotal = jobs.filter((j) => j.isNew && !j.handAdded).length

  let list = jobs.filter((j) => !hidden.includes(j.id) && !j.handAdded)
  if (search) list = list.filter((j) => j.searchIds.includes(search.id))
  if (tab === "new") list = list.filter((j) => j.isNew)
  if (searched && q) list = list.filter((j) => (j.title + j.company).toLowerCase().includes(q.toLowerCase().split(" ")[0]))
  list = [...list].sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label) || (a.role === "target" ? -1 : 1) - (b.role === "target" ? -1 : 1) || a.postedHoursAgo - b.postedHoursAgo)

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 pb-28 pt-6 md:px-8 md:pt-8">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Jobs</h1>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {mode === "demo" ? "Sample jobs plus real ones fetched today" : "Last fetched 12:04 · next in 3h 56m"}
          </p>
        </div>
      </div>

      <form
        className="mb-5 flex flex-col gap-2 rounded-xl border border-border bg-card p-1.5 shadow-sm sm:flex-row sm:items-center"
        onSubmit={(e) => { e.preventDefault(); setSearched(true) }}
      >
        <div className="flex flex-1 items-center gap-2 px-2.5">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setSearched(false) }} placeholder="Search titles, skills, or companies" className="h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent" />
        </div>
        <div className="hidden h-6 w-px bg-border sm:block" />
        <div className="flex items-center gap-2 px-2.5 sm:w-52">
          <MapPin className="size-4 shrink-0 text-muted-foreground" />
          <Input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Anywhere or Remote" className="h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent" />
        </div>
        <select className="h-9 rounded-lg border-0 bg-muted/60 px-2 text-[13px] text-muted-foreground"><option>Any work mode</option><option>Remote</option><option>Hybrid</option><option>On-site</option></select>
        <Button type="submit" className="h-9 px-4">Search</Button>
      </form>

      {searched && q && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-[13px]">
          <span className="flex-1"><b className="font-medium">{list.length} results</b> for “{q}”{place && ` in ${place}`}</span>
          <Button size="sm" onClick={() => alert("Saved Search created. It reruns after every fetch and shows how many are new since your last visit.")}><BellPlus /> Save this search</Button>
          <Button size="icon-sm" variant="ghost" onClick={() => { setQ(""); setSearched(false) }}><X /></Button>
        </div>
      )}

      <div className="mb-4 flex items-center gap-3 overflow-x-auto border-b border-border">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList variant="line" className="h-10 gap-5 px-0">
            <TabsTrigger value="for-you" className="flex-none px-0 text-[13px]">For you</TabsTrigger>
            <TabsTrigger value="new" className="flex-none px-0 text-[13px]">New <span className="rounded-full bg-primary/15 px-1.5 text-[11px] font-semibold text-primary tabular-nums">{newTotal}</span></TabsTrigger>
            <TabsTrigger value="not" className="flex-none px-0 text-[13px]">Probably not for you <span className="text-[11px] text-muted-foreground tabular-nums">{NOT_FOR_YOU.length}</span></TabsTrigger>
          </TabsList>
        </Tabs>
        <span className="flex-1" />
        <Button variant="outline" size="sm" className="mb-1.5" onClick={() => go({ name: "saved-searches" })}>
          <ListFilter /> <span className="hidden sm:inline">Saved Searches</span>
          <span className="rounded-full bg-primary px-1.5 text-[10.5px] font-semibold text-primary-foreground tabular-nums">{SAVED_SEARCHES.reduce((a, s) => a + s.newCount, 0)}</span>
        </Button>
      </div>

      {search && tab !== "not" && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px]">
          <ListFilter className="size-4 text-primary" />
          <b className="font-medium">{search.name}</b>
          <span className="text-muted-foreground">{search.keywords} · {search.places} · {search.workModes} · posted within {search.postedWithin}</span>
          <span className="text-muted-foreground">· checked {search.lastChecked}</span>
          <span className="flex-1" />
          <Button size="xs" variant="ghost" onClick={() => go({ name: "saved-searches" })}><Pencil /> Edit</Button>
          <Button size="icon-xs" variant="ghost" title="Show all jobs" onClick={() => setActiveSearch(null)}><X /></Button>
        </div>
      )}

      {tab === "not" ? (
        <NotForYouList />
      ) : list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          <Sparkles className="mx-auto mb-2 size-5" /> Nothing new right now. The next fetch is in about 4 hours.
        </div>
      ) : prefs.density === "cards" ? (
        <div className={cn("flex flex-col", prefs.size === "compact" ? "gap-2.5" : "gap-3")}>{list.map((j) => <JobCard key={j.id} job={j} />)}</div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">{list.map((j) => <JobRow key={j.id} job={j} />)}</div>
      )}
    </div>
  )
}

export function SavedSearches() {
  const { go, setActiveSearch } = useStore()
  return (
    <div className="mx-auto w-full max-w-[880px] px-4 pb-28 pt-6 md:px-8 md:pt-8">
      <button onClick={() => go({ name: "jobs" })} className="mb-3 text-[13px] text-muted-foreground hover:text-foreground">← Jobs</button>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Saved Searches</h1>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Each one reruns after every fetch and counts what's new since you last looked.</p>
        </div>
        <Button onClick={() => alert("New Saved Search: name, keywords, places, work modes, posted within.")}><BellPlus /> New Saved Search</Button>
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {SAVED_SEARCHES.map((s) => (
          <button key={s.id} onClick={() => { setActiveSearch(s.id); go({ name: "jobs" }) }} className="group flex w-full items-center gap-4 border-b border-border/70 px-4 py-3.5 text-left last:border-0 hover:bg-muted/50">
            <div className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary"><ListFilter className="size-4" /></div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[14px] font-medium">{s.name}</span>
                {s.newCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">{s.newCount} new</span>}
              </div>
              <div className="truncate text-[12.5px] text-muted-foreground">{s.keywords} · {s.places} · {s.workModes} · within {s.postedWithin}</div>
            </div>
            <span className="hidden text-xs text-muted-foreground sm:block">Checked {s.lastChecked}</span>
            <span onClick={(e) => { e.stopPropagation(); alert("Edit Saved Search") }} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"><Pencil className="size-4" /></span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </button>
        ))}
      </div>
    </div>
  )
}
