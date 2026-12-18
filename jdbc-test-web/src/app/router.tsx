import { lazy } from "react";
import { NotFound } from "@/components/not-found";
import { RouteErrorBoundary } from "@/components/route-error-boundary";
import { createBrowserRouter, Outlet } from "react-router-dom";
import { AppShell } from "@/components/layout/app-shell";
import Dashboard from "@/features/dashboard/dashboard";
import Drivers from "@/features/drivers/drivers";
import Connections from "@/features/connections/connections";
import Runs from "@/features/runs/runs";

const DriverForm = lazy(() => import("@/features/drivers/driver-form"));
const DriverDetail = lazy(() => import("@/features/drivers/driver-detail"));
const ConnectionForm = lazy(() => import("@/features/connections/connection-form"));
const NewRun = lazy(() => import("@/features/runs/new-run"));
const RunCompare = lazy(() => import("@/features/runs/run-compare"));
const RunDetail = lazy(() => import("@/features/runs/run-detail"));

export const routes = [
  {
    element: <AppShell />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: (
          <Outlet />
        ),
        children: [
          { index: true, element: <Dashboard /> },
          { path: "drivers", element: <Drivers /> },
          { path: "drivers/new", element: <DriverForm /> },
          { path: "drivers/:id", element: <DriverDetail /> },
          { path: "connections", element: <Connections /> },
          { path: "connections/new", element: <ConnectionForm /> },
          { path: "connections/:id", element: <ConnectionForm /> },
          { path: "runs", element: <Runs /> },
          { path: "runs/new", element: <NewRun /> },
          { path: "runs/compare", element: <RunCompare /> },
          { path: "runs/:id", element: <RunDetail /> },
          {
            path: "*",
            element: <NotFound />,
          },
        ],
      },
    ],
  },
];
export const router = createBrowserRouter(routes);
