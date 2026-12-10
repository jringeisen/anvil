import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
