import { Navigate, type RouteObject } from "react-router";
import { Shell } from "@/components/Shell";
import { ApplicationsPage } from "@/pages/ApplicationsPage";
import { JobsPage } from "@/pages/JobsPage";
import { HowItWorksPage } from "@/pages/HowItWorksPage";
import { SettingsPage } from "@/pages/PlaceholderPages";
import { PrivacyPage } from "@/pages/PrivacyPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { SavedSearchesPage } from "@/pages/SavedSearchesPage";
import { WatchedCompaniesPage } from "@/pages/WatchedCompaniesPage";

// Every page. The Shell shows a signed-out visitor the landing page instead (or How it works, or Privacy).
export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/jobs" replace /> },
      { path: "jobs", element: <JobsPage /> },
      { path: "jobs/saved-searches", element: <SavedSearchesPage /> },
      { path: "jobs/companies", element: <WatchedCompaniesPage /> },
      { path: "applications", element: <ApplicationsPage /> },
      { path: "profile", element: <ProfilePage /> },
      { path: "how-it-works", element: <HowItWorksPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "privacy", element: <PrivacyPage /> },
      { path: "*", element: <Navigate to="/jobs" replace /> },
    ],
  },
];
