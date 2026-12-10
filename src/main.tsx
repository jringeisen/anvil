import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { shouldPersist } from "./lib/persist";
import { createHashRouter, Navigate, RouterProvider } from "react-router";
import "./index.css";
import { Layout } from "./routes/Layout";
import { Welcome } from "./routes/Welcome";
import { AccountHome } from "./routes/AccountHome";
import { Servers } from "./routes/Servers";
import { ServerLayout } from "./routes/server/ServerLayout";
import { Overview } from "./routes/server/Overview";
import { Services } from "./routes/server/Services";
import { Php } from "./routes/server/Php";
import { Updates } from "./routes/server/Updates";
import { Processes } from "./routes/server/resources/Processes";
import { Scheduler } from "./routes/server/resources/Scheduler";
import { Databases } from "./routes/server/resources/Databases";
import { Backups } from "./routes/server/resources/Backups";
import { Monitoring } from "./routes/server/resources/Monitoring";
import { Firewall } from "./routes/server/resources/Firewall";
import { Recipes } from "./routes/Recipes";
import { Explorer } from "./routes/Explorer";
import { AccountSettings } from "./routes/AccountSettings";
import { SiteDetail } from "./routes/site/SiteDetail";
import { Deployments } from "./routes/site/Deployments";
import { Script } from "./routes/site/Script";
import { Environment } from "./routes/site/Environment";
import { Commands } from "./routes/site/Commands";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Forge allows 60 req/min: lean on cached data and refresh deliberately.
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
// Lists that are persisted between launches must stay in memory long enough to
// be saved; everything else (env files, logs) keeps the short default lifetime.
for (const root of ["orgs", "servers", "server"]) {
  queryClient.setQueryDefaults([root], { gcTime: 24 * 60 * 60_000 });
}

// Restore server/site lists on launch so the app opens instantly; they then
// refresh in the background. Only lists are kept, never env files or logs.
const persister = createSyncStoragePersister({ storage: window.localStorage, key: "anvil-query-cache" });

const router = createHashRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Welcome /> },
      { path: "accounts/:accountId", element: <AccountHome /> },
      { path: "accounts/:accountId/orgs/:org/servers", element: <Servers /> },
      {
        path: "accounts/:accountId/orgs/:org/servers/:serverId",
        element: <ServerLayout />,
        children: [
          { index: true, element: <Navigate replace to="overview" /> },
          { path: "overview", element: <Overview /> },
          { path: "services", element: <Services /> },
          { path: "php", element: <Php /> },
          { path: "updates", element: <Updates /> },
          { path: "processes", element: <Processes /> },
          { path: "scheduler", element: <Scheduler /> },
          { path: "databases", element: <Databases /> },
          { path: "backups", element: <Backups /> },
          { path: "monitoring", element: <Monitoring /> },
          { path: "firewall", element: <Firewall /> },
        ],
      },
      { path: "accounts/:accountId/orgs/:org/recipes", element: <Recipes /> },
      {
        path: "accounts/:accountId/orgs/:org/servers/:serverId/sites/:siteId",
        element: <SiteDetail />,
        children: [
          { index: true, element: <Navigate replace to="deployments" /> },
          { path: "deployments", element: <Deployments /> },
          { path: "script", element: <Script /> },
          { path: "environment", element: <Environment /> },
          { path: "commands", element: <Commands /> },
        ],
      },
      { path: "accounts/:accountId/settings", element: <AccountSettings /> },
      // Rendered by Layout's always-mounted terminal dock.
      { path: "terminals", element: null },
      { path: "accounts/:accountId/explorer", element: <Explorer /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 24 * 60 * 60_000,
        // Bump when cached shapes change so stale data from an older build is discarded.
        buster: "1",
        dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === "success" && shouldPersist(q.queryKey) },
      }}
    >
      <RouterProvider router={router} />
    </PersistQueryClientProvider>
  </StrictMode>,
);
