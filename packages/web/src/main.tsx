import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router";
import { Shell } from "@/components/Shell";
import { ThemeProvider } from "@/lib/theme";
import { JobsPage } from "@/pages/JobsPage";
import { ApplicationsPage } from "@/pages/ApplicationsPage";
import { HowItWorksPage, ProfilePage, SettingsPage } from "@/pages/PlaceholderPages";

const router = createBrowserRouter([
  {
    element: <Shell />,
    children: [
      { index: true, element: <Navigate to="/jobs" replace /> },
      { path: "jobs", element: <JobsPage /> },
      { path: "applications", element: <ApplicationsPage /> },
      { path: "profile", element: <ProfilePage /> },
      { path: "how-it-works", element: <HowItWorksPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "*", element: <Navigate to="/jobs" replace /> },
    ],
  },
]);

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
