import { TooltipProvider } from "@/components/ui/tooltip"
import { DemoStrip, MobileTabBar, MobileTopBar, Sidebar } from "@/components/Shell"
import { PrototypeBar } from "@/PrototypeBar"
import { JobDetail } from "@/screens/JobDetail"
import { Jobs, SavedSearches } from "@/screens/Jobs"
import { HowItWorks, Landing, Setup } from "@/screens/Public"
import { Applications, Profile, Settings } from "@/screens/Track"
import { StoreProvider, useStore } from "@/store"

function Screen() {
  const { route } = useStore()
  switch (route.name) {
    case "jobs": return <Jobs />
    case "saved-searches": return <SavedSearches />
    case "applications": return <Applications />
    case "profile": return <Profile />
    case "settings": return <Settings />
    case "how-it-works": return <HowItWorks />
  }
}

function Root() {
  const { mode, route, prefs, openJobId } = useStore()
  if (mode === "signedout") return route.name === "how-it-works" ? <div className="min-h-svh bg-background"><HowItWorks /></div> : <Landing />
  if (mode === "setup") return <Setup />
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <DemoStrip />
      <div className="flex flex-1">
        <Sidebar />
        <div className={`relative min-w-0 flex-1 transition-[padding] ${prefs.detail === "panel" && openJobId ? "xl:pr-[560px]" : ""}`}>
          <MobileTopBar />
          <Screen />
          <JobDetail />
        </div>
      </div>
      <MobileTabBar />
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <TooltipProvider>
        <Root />
        <PrototypeBar />
      </TooltipProvider>
    </StoreProvider>
  )
}
