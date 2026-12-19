import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { finishedRun, page } from "@/test/fixtures";
import { json, mockApi, renderPage } from "@/test/harness";
import { chooseOption } from "@/test/select";
import type { CaseResult, Run, RunComparison } from "@/types/api";
import { buildComparisonMarkdown } from "./run-compare-export";

const baselineRun: Run = {
  ...finishedRun,
  id: "run-base",
  name: "PG 42.7.2 Baseline",
  driver: { ...finishedRun.driver, version: "42.7.2" },
  passed: 19,
  failed: 1,
  durationMs: 12_000,
};

const candidateRun: Run = {
  ...finishedRun,
  id: "run-cand",
  name: "PG 42.7.5 Candidate",
  driver: { ...finishedRun.driver, version: "42.7.5" },
  passed: 19,
  failed: 1,
  durationMs: 11_000,
};

const comparisonFixture: RunComparison = {
  baseline: baselineRun,
  candidate: candidateRun,
  environment: {
    sameConnection: true,
    sameAdapter: true,
    sameDialect: true,
    sameDriver: false,
    sameDriverVersion: false,
    sameProfile: true,
    sameSelection: true,
  },
  summary: {
    totalScenarios: 3,
    newFailures: 1,
    fixed: 1,
    stillFailing: 0,
    changed: 0,
    added: 0,
    removed: 0,
    unchanged: 1,
    baselinePassed: 19,
    candidatePassed: 19,
    passedDelta: 0,
    baselineDurationMs: 12_000,
    candidateDurationMs: 11_000,
    durationDeltaMs: -1_000,
  },
  items: [
    {
      scenarioId: "statement.regression",
      moduleId: "statement",
      displayName: "Batch insert behavior",
      changeType: "NEW_FAILURE",
      baselineStatus: "PASSED",
      candidateStatus: "FAILED",
      baselineConclusion: "CONFORMS",
      candidateConclusion: "CONTRACT_VIOLATION",
      baselineDurationMs: 12,
      candidateDurationMs: 28,
      baselineMessage: null,
      candidateMessage: "Expected update count 1 but got 0",
    },
    {
      scenarioId: "connection.fixed",
      moduleId: "connection",
      displayName: "Connection timeout check",
      changeType: "FIXED",
      baselineStatus: "FAILED",
      candidateStatus: "PASSED",
      baselineConclusion: "CONTRACT_VIOLATION",
      candidateConclusion: "CONFORMS",
      baselineDurationMs: 40,
      candidateDurationMs: 15,
      baselineMessage: "Timed out waiting for connection",
      candidateMessage: null,
    },
    {
      scenarioId: "statement.unchanged",
      moduleId: "statement",
      displayName: "Simple select",
      changeType: "UNCHANGED",
      baselineStatus: "PASSED",
      candidateStatus: "PASSED",
      baselineConclusion: "CONFORMS",
      candidateConclusion: "CONFORMS",
      baselineDurationMs: 5,
      candidateDurationMs: 5,
      baselineMessage: null,
      candidateMessage: null,
    },
  ],
};

describe("Run comparison, search, and failure copy actions", () => {
  it("loads comparison from query params, filters differences, swaps runs, and opens detail dialog", async () => {
    const user = userEvent.setup();
    const api = mockApi((url) => {
      if (url.pathname === "/api/runs") return json(page([baselineRun, candidateRun]));
      if (url.pathname === "/api/runs/compare") return json(comparisonFixture);
      return undefined;
    });
    renderPage("/runs/compare?baseline=run-base&candidate=run-cand");

    expect(await screen.findByText("statement.regression")).toBeVisible();
    expect(screen.getByText("connection.fixed")).toBeVisible();
    // Default filter hides unchanged scenarios.
    expect(screen.queryByText("statement.unchanged")).not.toBeInTheDocument();

    // Filter to only new failures.
    await chooseOption(user, screen.getByLabelText("Change type"), "NEW_FAILURE");
    expect(screen.getByText("statement.regression")).toBeVisible();
    expect(screen.queryByText("connection.fixed")).not.toBeInTheDocument();

    // Open side-by-side detail dialog.
    await user.click(screen.getByRole("button", { name: "View details" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Expected update count 1 but got 0")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Swap baseline and candidate.
    await user.click(screen.getByRole("button", { name: "Swap baseline and candidate" }));
    await waitFor(() => {
      const compareCalls = api.mock.calls.filter(([u]) => String(u).includes("/api/runs/compare"));
      expect(String(compareCalls.at(-1)![0])).toContain("baselineId=run-cand&candidateId=run-base");
    });
  });

  it("warns when choosing the same run for baseline and candidate", async () => {
    mockApi((url) => {
      if (url.pathname === "/api/runs") return json(page([baselineRun, candidateRun]));
      return undefined;
    });
    renderPage("/runs/compare?baseline=run-base&candidate=run-base");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Choose two different runs to compare.",
    );
  });

  it("sends debounced search query on runs list and provides copy buttons in FailureDetail", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const failedCase: CaseResult = {
      id: "case-1",
      scenarioId: "statement.batch",
      moduleId: "statement",
      displayName: "Batch execution",
      status: "FAILED",
      durationMs: 42,
      message: "Batch failed",
      stackTrace: "java.sql.SQLException: Batch failed\n\tat test.Main(Main.java:10)",
      startedAt: "2026-04-12T00:00:00Z",
      finishedAt: "2026-04-12T00:00:01Z",
      executionEvidence: { conclusion: "CONTRACT_VIOLATION", phase: "EXECUTION" },
    };
    const api = mockApi((url) => {
      if (url.pathname === "/api/runs/run-1/results") return json(page([failedCase]));
      return undefined;
    });

    renderPage("/runs");
    const searchBox = await screen.findByRole("searchbox");
    await user.type(searchBox, "postgres");
    await waitFor(() => {
      expect(api.mock.calls.some(([u]) => String(u).includes("q=postgres"))).toBe(true);
    });

    renderPage("/runs/run-1");
    await user.click(await screen.findByRole("tab", { name: "Test cases" }));
    await user.click(await screen.findByRole("button", { name: "View details" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Copy Stack trace" }));
    expect(writeText).toHaveBeenCalledWith(failedCase.stackTrace);
    await user.click(within(dialog).getByRole("button", { name: "Copy Raw evidence" }));
    expect(writeText).toHaveBeenCalledWith(JSON.stringify(failedCase.executionEvidence, null, 2));
  });

  it("generates Markdown comparison export and copies it from /runs/compare", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const markdown = buildComparisonMarkdown(comparisonFixture);
    expect(markdown).toContain("# JDBC Compatibility Run Comparison");
    expect(markdown).toContain("## New Failures (1)");
    expect(markdown).toContain("`statement.regression`");
    expect(markdown).toContain("## Fixed (1)");

    mockApi((url) => {
      if (url.pathname === "/api/runs") return json(page([baselineRun, candidateRun]));
      if (url.pathname === "/api/runs/compare") return json(comparisonFixture);
      return undefined;
    });
    renderPage("/runs/compare?baseline=run-base&candidate=run-cand");
    await user.click(await screen.findByRole("button", { name: "Copy Markdown" }));
    expect(writeText).toHaveBeenCalledWith(markdown);
  });

  it("deletes a finished run from run detail and navigates back to /runs", async () => {
    const user = userEvent.setup();
    const api = mockApi((url, options) => {
      if (url.pathname === "/api/runs/run-1" && options.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      return undefined;
    });
    const { router } = renderPage("/runs/run-1");
    await user.click(await screen.findByRole("button", { name: "Delete run record" }));
    const confirmDialog = await screen.findByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete run record" }));
    await waitFor(() => {
      expect(
        api.mock.calls.some(
          ([u, opts]) => String(u).endsWith("/api/runs/run-1") && opts?.method === "DELETE",
        ),
      ).toBe(true);
      expect(router.state.location.pathname).toBe("/runs");
    });
  });

  it("prefills connection, driver, selection, and budget when re-running from a historical run", async () => {
    const user = userEvent.setup();
    const sourceRun: Run = {
      ...finishedRun,
      id: "run-source",
      name: "Original PG Run",
      connection: { ...finishedRun.connection, id: "connection-1" },
      selectionSnapshot: {
        ...finishedRun.selectionSnapshot,
        budgetMs: 900_000,
      },
      accounting: {
        ...finishedRun.accounting!,
        scenarios: [
          {
            scenarioId: "statement.case_0",
            moduleId: "statement",
            state: "PASSED",
            startedAt: "2026-04-12T00:00:00Z",
            finishedAt: "2026-04-12T00:00:01Z",
          },
        ],
      },
    };
    mockApi((url) => {
      if (url.pathname === "/api/runs/run-source") return json(sourceRun);
      return undefined;
    });
    renderPage("/runs/new?fromRun=run-source");
    expect(await screen.findByText(/Original PG Run/)).toBeVisible();
    // Connection is already preselected, so Step 0 continue is immediately enabled.
    await user.click(screen.getByRole("button", { name: "Next: Choose driver" }));
    // Driver & saved password are ready, advance to Step 2.
    await user.click(await screen.findByRole("button", { name: "Next: Select tests" }));
    expect(await screen.findByText("1 scenario selected")).toBeVisible();
    expect(screen.getByRole("spinbutton")).toHaveValue(900);
  });

  it("prefills only failed/aborted scenarios when re-running failed cases only", async () => {
    const user = userEvent.setup();
    const sourceRun: Run = {
      ...finishedRun,
      id: "run-source",
      name: "Failed PG Run",
      failed: 2,
      connection: { ...finishedRun.connection, id: "connection-1" },
    };
    const failures: CaseResult[] = [
      {
        id: "fail-1",
        scenarioId: "statement.case_0",
        moduleId: "statement",
        displayName: "Statement case 0",
        status: "FAILED",
        durationMs: 25,
        message: "Assertion failed",
        stackTrace: null,
        startedAt: "2026-04-12T00:00:00Z",
        finishedAt: "2026-04-12T00:00:01Z",
        executionEvidence: { conclusion: "CONTRACT_VIOLATION" },
      },
      {
        id: "fail-2",
        scenarioId: "connection.case_1",
        moduleId: "connection",
        displayName: "Connection case 1",
        status: "ABORTED",
        durationMs: 12,
        message: "Aborted",
        stackTrace: null,
        startedAt: "2026-04-12T00:00:00Z",
        finishedAt: "2026-04-12T00:00:01Z",
      },
    ];
    mockApi((url) => {
      if (url.pathname === "/api/runs/run-source") return json(sourceRun);
      if (url.pathname === "/api/runs/run-source/report") {
        return json({ summary: sourceRun, failures });
      }
      return undefined;
    });
    renderPage("/runs/new?fromRun=run-source&onlyFailed=true");
    expect(await screen.findByText(/Prefilled 2 failed or aborted cases/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next: Choose driver" }));
    await user.click(await screen.findByRole("button", { name: "Next: Select tests" }));
    expect(await screen.findByText("2 scenarios selected")).toBeVisible();
  });

  it("links to re-run failed cases from RunDetail and RunCompare when failures exist", async () => {
    const failedRun: Run = {
      ...finishedRun,
      id: "run-failed",
      failed: 2,
      passed: 18,
    };
    mockApi((url) => {
      if (url.pathname === "/api/runs/run-failed") return json(failedRun);
      if (url.pathname === "/api/runs") return json(page([baselineRun, candidateRun]));
      if (url.pathname === "/api/runs/compare") return json(comparisonFixture);
      return undefined;
    });

    const detailRender = renderPage("/runs/run-failed");
    const detailLink = await screen.findByRole("link", { name: "Re-run failed cases" });
    expect(detailLink).toHaveAttribute("href", "/runs/new?fromRun=run-failed&onlyFailed=true");
    detailRender.unmount();

    renderPage("/runs/compare?baseline=run-base&candidate=run-cand");
    const compareLink = await screen.findByRole("link", { name: "Re-run failed cases" });
    expect(compareLink).toHaveAttribute(
      "href",
      "/runs/new?fromRun=run-cand&onlyFailed=true",
    );
  });
});
