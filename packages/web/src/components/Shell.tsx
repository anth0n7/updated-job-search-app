import { useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  FolderKanban,
  Info,
  Monitor,
  Moon,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Timer,
  User,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useDemoStatus, useResetDemo, useViewer } from "@/lib/api";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { timeLeft } from "@/lib/time";
import { cn } from "@/lib/utils";
import { LandingPage } from "@/pages/LandingPage";
import { SetupPage } from "@/pages/SetupPage";
import { ArduaMark } from "./ArduaMark";
import { FetchOverdueNotice } from "./FetchOverdueNotice";
import { GoogleSignInForm, SignInRefusalNotice } from "./GoogleSignIn";
import { Button } from "./ui/button";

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

// Who is signed in, linking to Settings (where Sign out is).
function AccountButton() {
  const { data: viewer } = useViewer();
  const demo = viewer?.kind === "demo";
  const initials = viewer?.name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
  return (
    <Link
      to="/settings"
      className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-sidebar-accent/60"
    >
      <div
        className={cn(
          "grid size-7 place-items-center rounded-full text-xs font-semibold",
          demo ? "bg-primary/15 text-primary" : "bg-sidebar-accent text-sidebar-foreground/70",
        )}
      >
        {initials}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{viewer?.name}</div>
        <div className="truncate text-[11px] text-sidebar-foreground/55">
          {demo ? "Demo Account" : "Signed in with Google"}
        </div>
      </div>
    </Link>
  );
}

function Sidebar() {
  return (
    <aside
      aria-label="Sidebar"
      className="sticky top-(--demo-strip-h) hidden h-[calc(100svh-var(--demo-strip-h))] w-[232px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-3 py-3 md:flex"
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
    <div className="sticky top-(--demo-strip-h) z-30 flex h-12 items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur md:hidden">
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

// The current time, updated every minute.
function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const RESET_CONFIRMATION =
  "Reset the demo? Your edits are replaced with fresh sample data. Live Matches don't refill.";
const SIGN_IN_FROM_DEMO_CONFIRMATION = "Signing in with Google deletes this demo. Nothing carries over.";

// A thin strip across the top of every page in a Demo Account: what's left, and the way out.
function DemoStrip() {
  const status = useDemoStatus(true);
  const reset = useResetDemo();
  const queryClient = useQueryClient();
  const now = useMinuteClock();
  const ended = status.data ? new Date(status.data.expiresAt) <= now : false;

  // Once the demo ends the API refuses it: refetch the viewer, which brings back the landing page.
  useEffect(() => {
    if (ended || status.isError) void queryClient.invalidateQueries({ queryKey: ["viewer"] });
  }, [ended, status.isError, queryClient]);

  return (
    <div
      role="region"
      aria-label="Demo Account"
      className="sticky top-0 z-40 flex h-(--demo-strip-h) items-center gap-x-3 border-b border-primary/20 bg-primary/10 px-3 text-[12.5px] sm:gap-x-4 sm:px-4 whitespace-nowrap"
    >
      <span className="hidden items-center gap-1.5 font-medium text-primary sm:inline-flex">
        <Sparkles className="size-3.5" /> Demo Account{" "}
      </span>
      {status.data ? (
        <>
          <span className="inline-flex items-center gap-1.5 text-foreground/80">
            <Timer className="size-3.5 text-muted-foreground" />
            <span>
              <span className="hidden sm:inline">Deleted in </span>
              <b className="font-semibold tabular-nums">{timeLeft(status.data.expiresAt, now)}</b>
            </span>
          </span>
          <span className="text-foreground/80">
            Live<span className="hidden sm:inline"> Matches left</span>{" "}
            <b className="font-semibold tabular-nums">
              {status.data.liveMatchesLeft} of {status.data.liveMatchesPerDemo}
            </b>
          </span>
        </>
      ) : null}
      <span className="flex-1" />
      <Button
        size="xs"
        variant="ghost"
        disabled={reset.isPending}
        onClick={() => {
          if (window.confirm(RESET_CONFIRMATION)) reset.mutate();
        }}
      >
        <RotateCcw />
        {reset.isPending ? (
          "Resetting…"
        ) : (
          <span>
            Reset<span className="hidden sm:inline"> demo</span>
          </span>
        )}
      </Button>
      <GoogleSignInForm size="xs" icon={false} confirmFirst={SIGN_IN_FROM_DEMO_CONFIRMATION} />
    </div>
  );
}

// Pages anyone may read without signing in.
const PUBLIC_PATHS = new Set(["/how-it-works", "/privacy"]);

// Signed out: the landing page, except the pages anyone may read.
function SignedOut() {
  const { pathname } = useLocation();
  if (!PUBLIC_PATHS.has(pathname)) return <LandingPage />;
  return (
    <div className="min-h-svh bg-background">
      <header className="mx-auto flex max-w-6xl items-center gap-2 px-5 py-5">
        <Link to="/" className="flex items-center gap-2">
          <ArduaMark />
          <span className="text-[15px] font-semibold tracking-tight">Ardua</span>
        </Link>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}

export function Shell() {
  const viewerQuery = useViewer();
  const viewer = viewerQuery.data;
  const demo = viewer?.kind === "demo";
  // A new User finishes setup before anything else. Once open, setup stays up until its last
  // step's Go to Jobs, even when a refetched session already says the Profile is saved.
  const needsSetup = !!viewer && !viewer.hasProfile;
  const [setupOpen, setSetupOpen] = useState(false);
  if (needsSetup && !setupOpen) setSetupOpen(true);
  if (viewer === null && setupOpen) setSetupOpen(false);
  // Until the session is known, show nothing rather than flash the wrong screen.
  if (viewerQuery.isPending) return <div className="min-h-svh bg-background" />;
  // If the session can't be read, the pages say so and offer to try again.
  if (viewer === null) return <SignedOut />;
  if (needsSetup || setupOpen) return <SetupPage onFinished={() => setSetupOpen(false)} />;
  return (
    <div
      className={cn(
        "flex min-h-svh flex-col bg-background",
        demo ? "[--demo-strip-h:2.25rem]" : "[--demo-strip-h:0px]",
      )}
    >
      {demo ? <DemoStrip /> : null}
      <div className="flex flex-1">
        <Sidebar />
        <div className="min-w-0 flex-1 pb-16 md:pb-0">
          <MobileTopBar />
          <div className="space-y-3 px-4 pt-4 empty:hidden md:px-8">
            <SignInRefusalNotice />
            <FetchOverdueNotice />
          </div>
          <main>
            <Outlet />
          </main>
        </div>
      </div>
      <MobileTabBar />
    </div>
  );
}
