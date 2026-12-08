import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter } from "react-router";
import { ThemeProvider } from "@/lib/theme";
import { App } from "./App";
import { routes } from "./routes";

const router = createBrowserRouter(routes);
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <App router={router} />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
