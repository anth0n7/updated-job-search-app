import { Briefcase, FolderKanban, Info, LogOut, Monitor, Moon, RotateCcw, Settings, Sun, Timer, User, Sparkles } from "lucide-react"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { useStore, type Route } from "@/store"
import { ArduaMark } from "./bits"

const NAV: { name: Route["name"]; label: string; icon: typeof Briefcase }[] = [
  { name: "jobs", label: "Jobs", icon: Briefcase },
  { name: "applications", label: "Applications", icon: FolderKanban },
  { name: "profile", label: "Profile", icon: User },
]

function NavItem({ active, onClick, icon: Icon, children, count }: { active: boolean; onClick: () => void; icon: typeof Briefcase; children: ReactNode; count?: number }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "group flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
        active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon className={cn("size-4", active ? "text-primary" : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground")} />
      <span className="flex-1 text-left">{children}</span>
      {count ? <span className="text-[11px] tabular-nums text-sidebar-foreground/50">{count}</span> : null}
    </button>
  )
}

export function ThemeToggle() {
  const { prefs, setPref } = useStore()
  const opts = [
    { v: "light", icon: Sun, label: "Light" },
    { v: "system", icon: Monitor, label: "System" },
    { v: "dark", icon: Moon, label: "Dark" },
  ] as const
  return (
    <div className="flex rounded-md bg-sidebar-accent/50 p-0.5">
      {opts.map((o) => (
        <button
          key={o.v}
          title={o.label}
          onClick={() => setPref("theme", o.v)}
          className={cn("grid h-6 flex-1 place-items-center rounded-[5px] text-sidebar-foreground/60 transition-colors", prefs.theme === o.v && "bg-background text-foreground shadow-sm")}
        >
          <o.icon className="size-3.5" />
        </button>
      ))}
    </div>
  )
}

export function Sidebar() {
  const { route, go, apps, mode, setMode } = useStore()
  const demo = mode === "demo"
  return (
    <aside className={cn("sticky hidden w-[232px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-3 md:flex", demo ? "top-[37px] h-[calc(100svh-37px)]" : "top-0 h-svh")}>
      <div className="flex items-center gap-2 px-1.5 pb-4 pt-1">
        <ArduaMark />
        <span className="text-[15px] font-semibold tracking-tight">Ardua</span>
      </div>
      <nav className="flex flex-col gap-0.5">
        {NAV.map((n) => (
          <NavItem key={n.name} icon={n.icon} active={route.name === n.name || (n.name === "jobs" && route.name === "saved-searches")} onClick={() => go({ name: n.name } as Route)} count={n.name === "applications" ? apps.length : undefined}>
            {n.label}
          </NavItem>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-2">
        <NavItem icon={Info} active={route.name === "how-it-works"} onClick={() => go({ name: "how-it-works" })}>How it works</NavItem>
        <NavItem icon={Settings} active={route.name === "settings"} onClick={() => go({ name: "settings" })}>Settings</NavItem>
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 text-left hover:bg-sidebar-accent/60">
                <div className={cn("grid size-7 place-items-center rounded-full text-xs font-semibold", demo ? "bg-primary/15 text-primary" : "bg-sidebar-accent")}>{demo ? "SR" : "Y"}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{demo ? "Sam Rivera" : "You"}</div>
                  <div className="truncate text-[11px] text-sidebar-foreground/55">{demo ? "Demo Account" : "Signed in with Google"}</div>
                </div>
              </button>
            }
          />
          <DropdownMenuContent side="top" align="start" className="w-52">
            <DropdownMenuItem onClick={() => go({ name: "settings" })}><Settings /> Settings</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setMode("signedout")}><LogOut /> {demo ? "Leave demo" : "Sign out"}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  )
}

export function MobileTopBar() {
  return (
    <div className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur md:hidden">
      <ArduaMark className="size-5" />
      <span className="text-sm font-semibold">Ardua</span>
    </div>
  )
}

export function MobileTabBar() {
  const { route, go } = useStore()
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {NAV.map((n) => {
        const active = route.name === n.name || (n.name === "jobs" && route.name === "saved-searches") || (n.name === "profile" && route.name === "settings")
        return (
          <button key={n.name} onClick={() => go({ name: n.name } as Route)} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}>
            <n.icon className="size-5" />
            {n.label}
          </button>
        )
      })}
    </nav>
  )
}

export function DemoStrip() {
  const { mode, liveLeft, setMode, go } = useStore()
  if (mode !== "demo") return null
  return (
    <div className="sticky top-0 z-40 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-primary/20 bg-primary/10 px-4 py-1.5 text-[12.5px]">
      <span className="inline-flex items-center gap-1.5 font-medium text-primary">
        <Sparkles className="size-3.5" /> Demo Account
      </span>
      <span className="inline-flex items-center gap-1.5 text-foreground/80">
        <Timer className="size-3.5 text-muted-foreground" /> Deleted in <b className="font-semibold tabular-nums">17h 42m</b>
      </span>
      <span className="text-foreground/80">
        Live Matches left <b className="font-semibold tabular-nums">{liveLeft} of 5</b>
      </span>
      <span className="flex-1" />
      <Button size="xs" variant="ghost" onClick={() => { if (confirm("Reset the demo? Your edits are replaced with fresh sample data. Live Matches don't refill.")) go({ name: "jobs" }) }}>
        <RotateCcw /> Reset demo
      </Button>
      <Button size="xs" variant="outline" onClick={() => { if (confirm("Signing in with Google deletes this demo. Nothing carries over.")) setMode("signedout") }}>
        Sign in with Google
      </Button>
    </div>
  )
}
