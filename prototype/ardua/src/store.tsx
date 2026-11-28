// PROTOTYPE state: everything in memory, mirrored to the URL so a view is shareable.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { APPLICATIONS, JOBS, type Application, type Job, type Stage } from "./data"

export type Mode = "signedout" | "setup" | "real" | "demo"
export type Route =
  | { name: "jobs" }
  | { name: "saved-searches" }
  | { name: "applications" }
  | { name: "profile" }
  | { name: "settings" }
  | { name: "how-it-works" }

export type Prefs = {
  detail: "panel" | "overlay"
  density: "cards" | "rows"
  badge: "pill" | "chip" | "ring" | "signal" | "solid"
  accent: "indigo" | "teal" | "amber"
  theme: "system" | "dark" | "light"
  font: "geist" | "inter" | "plex" | "manrope" | "dmsans"
  size: "compact" | "comfortable" | "large"
  bg: "cool" | "neutral" | "warm" | "navy" | "deep"
}

const params = new URLSearchParams(location.search)
const pick = <T extends string>(k: string, opts: readonly T[], d: T): T => {
  const v = params.get(k) as T
  return opts.includes(v) ? v : d
}

type Store = {
  mode: Mode
  setMode: (m: Mode) => void
  route: Route
  go: (r: Route) => void
  prefs: Prefs
  setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void
  jobs: Job[]
  updateJob: (id: number, patch: Partial<Job>) => void
  apps: Application[]
  saveJob: (jobId: number) => Application
  setStage: (appId: number, s: Stage) => void
  addNote: (appId: number, text: string) => void
  openJobId: number | null
  openTab: "match" | "application"
  openJob: (id: number | null, tab?: "match" | "application") => void
  hidden: number[]
  hideJob: (id: number) => void
  activeSearch: number | null
  setActiveSearch: (id: number | null) => void
  liveLeft: number
  useLiveMatch: () => void
  isDark: boolean
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [mode, setModeRaw] = useState<Mode>(pick("mode", ["signedout", "setup", "real", "demo"] as const, "real"))
  const [route, setRoute] = useState<Route>({ name: (params.get("screen") as Route["name"]) || "jobs" } as Route)
  const [prefs, setPrefs] = useState<Prefs>({
    detail: pick("detail", ["panel", "overlay"] as const, "panel"),
    density: pick("density", ["cards", "rows"] as const, "cards"),
    badge: pick("badge", ["pill", "chip", "ring", "signal", "solid"] as const, "signal"),
    accent: pick("accent", ["indigo", "teal", "amber"] as const, "amber"),
    theme: pick("theme", ["system", "dark", "light"] as const, "system"),
    font: pick("font", ["geist", "inter", "plex", "manrope", "dmsans"] as const, "geist"),
    size: pick("size", ["compact", "comfortable", "large"] as const, "comfortable"),
    bg: pick("bg", ["cool", "neutral", "warm", "navy", "deep"] as const, "cool"),
  })
  const [jobs, setJobs] = useState(JOBS)
  const [apps, setApps] = useState(APPLICATIONS)
  const [openJobId, setOpenJobId] = useState<number | null>(params.get("job") ? Number(params.get("job")) : null)
  const [openTab, setOpenTab] = useState<"match" | "application">(params.get("tab") === "application" ? "application" : "match")
  const [hidden, setHidden] = useState<number[]>([])
  const [activeSearch, setActiveSearch] = useState<number | null>(null)
  const [liveLeft, setLiveLeft] = useState(3)
  const [systemDark, setSystemDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches)

  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)")
    const fn = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener("change", fn)
    return () => mq.removeEventListener("change", fn)
  }, [])

  const isDark = prefs.theme === "dark" || (prefs.theme === "system" && systemDark)
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark)
    document.documentElement.dataset.accent = prefs.accent
    document.documentElement.dataset.font = prefs.font
    document.documentElement.dataset.bg = prefs.bg
  }, [isDark, prefs.accent, prefs.font, prefs.bg])

  useEffect(() => {
    const u = new URL(location.href)
    u.searchParams.set("mode", mode)
    u.searchParams.set("screen", route.name)
    for (const [k, v] of Object.entries(prefs)) u.searchParams.set(k, v)
    history.replaceState(null, "", u)
  }, [mode, route, prefs])

  const store: Store = {
    mode,
    setMode: (m) => { setModeRaw(m); setRoute({ name: "jobs" }); setOpenJobId(null) },
    route,
    go: (r) => { setRoute(r); setOpenJobId(null); window.scrollTo(0, 0) },
    prefs,
    setPref: (k, v) => setPrefs((p) => ({ ...p, [k]: v })),
    jobs,
    updateJob: (id, patch) => setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j))),
    apps,
    saveJob: (jobId) => {
      const existing = apps.find((a) => a.jobId === jobId)
      if (existing) return existing
      const a: Application = { id: Date.now(), jobId, stage: "Saved", updated: "Just now", timeline: [{ date: "Just now", kind: "stage", text: "Saved" }] }
      setApps((as) => [a, ...as])
      return a
    },
    setStage: (appId, s) => setApps((as) => as.map((a) => (a.id === appId ? { ...a, stage: s, updated: "Just now", timeline: [{ date: "Just now", kind: "stage", text: s }, ...a.timeline] } : a))),
    addNote: (appId, text) => setApps((as) => as.map((a) => (a.id === appId ? { ...a, updated: "Just now", timeline: [{ date: "Just now", kind: "note", text }, ...a.timeline] } : a))),
    openJobId,
    openTab,
    openJob: (id, tab = "match") => { setOpenJobId(id); setOpenTab(tab) },
    hidden,
    hideJob: (id) => { setHidden((h) => [...h, id]); if (openJobId === id) setOpenJobId(null) },
    activeSearch,
    setActiveSearch,
    liveLeft,
    useLiveMatch: () => setLiveLeft((n) => Math.max(0, n - 1)),
    isDark,
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}
