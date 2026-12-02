import { Briefcase, FolderKanban, Info, Monitor, Moon, Settings, Sun, User } from "lucide-react";
import { NavLink, Outlet } from "react-router";
import { useViewer } from "@/lib/api";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { ArduaMark } from "./ArduaMark";

const MAIN_NAV = [
  { to: "/jobs", label: "Jobs", icon: Briefcase },
  { to: "/applications", label: "Applications", icon: FolderKanban },
  { to: "/profile", label: "Profile", icon: User },
] as const;

const MORE_NAV = [
  { to: "/how-it-works", label: "How it works", icon: Info },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function SidebarLink({ to, label, icon: Icon }: { to: string; label: string; icon: typeof Briefcase }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          "group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
          isActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn(
              "size-4",
              isActive ? "text-primary" : "text-sidebar-foreground/55 group-hover:text-sidebar-foreground",
            )}
          />
          {label}
        </>
      )}
    </NavLink>
  );
}

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light theme", icon: Sun },
  { value: "system", label: "Match system theme", icon: Monitor },
  { value: "dark", label: "Dark theme", icon: Moon },
];

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-md bg-sidebar-accent/50 p-0.5">
      {THEME_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => setTheme(o.value)}
          className={cn(
            "grid h-6 flex-1 place-items-center rounded-[5px] text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground",
            theme === o.value && "bg-background text-foreground shadow-sm",
          )}
        >
          <o.icon className="size-3.5" />
        </button>
      ))}
    </div>
  );
}

// Google sign-in arrives with its own ticket; until then an account is either a Demo Account or none.
function AccountButton() {
  const { data: viewer } = useViewer();
  const demo = viewer?.kind === "demo";
  const initials = viewer?.name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
  return (
    <div className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5">
      <div
        className={cn(
          "grid size-7 place-items-center rounded-full text-xs font-semibold",
          demo ? "bg-primary/15 text-primary" : "bg-sidebar-accent text-sidebar-foreground/70",
        )}
      >
        {viewer ? initials : <User className="size-3.5" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{viewer ? viewer.name : "Not signed in"}</div>
        <div className="truncate text-[11px] text-sidebar-foreground/55">
          {demo ? "Demo Account" : "Account"}
        </div>
      </div>
    </div>
  );
}

function Sidebar() {
  return (
    <aside
      aria-label="Sidebar"
      className="sticky top-0 hidden h-svh w-[232px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-3 md:flex"
    >
      <div className="flex items-center gap-2 px-1.5 pt-1 pb-4">
        <ArduaMark />
        <span className="text-[15px] font-semibold tracking-tight">Ardua</span>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        {MAIN_NAV.map((n) => (
          <SidebarLink key={n.to} {...n} />
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-2">
        <nav aria-label="More" className="flex flex-col gap-0.5">
          {MORE_NAV.map((n) => (
            <SidebarLink key={n.to} {...n} />
          ))}
        </nav>
        <ThemeToggle />
        <AccountButton />
      </div>
    </aside>
  );
}

function MobileTopBar() {
  return (
    <div className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur md:hidden">
      <ArduaMark className="size-5" />
      <span className="text-sm font-semibold">Ardua</span>
      <nav aria-label="Shortcuts" className="ml-auto flex items-center gap-1">
        {MORE_NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            aria-label={n.label}
            title={n.label}
            className={({ isActive }) =>
              cn(
                "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground",
                isActive && "text-primary",
              )
            }
          >
            <n.icon className="size-4" />
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function MobileTabBar() {
  return (
    <nav
      aria-label="Tabs"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {MAIN_NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) =>
            cn(
              "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium",
              isActive ? "text-primary" : "text-muted-foreground",
            )
          }
        >
          <n.icon className="size-5" />
          {n.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Shell() {
  return (
    <div className="flex min-h-svh bg-background">
      <Sidebar />
      <div className="min-w-0 flex-1 pb-16 md:pb-0">
        <MobileTopBar />
        <main>
          <Outlet />
        </main>
      </div>
      <MobileTabBar />
    </div>
  );
}
