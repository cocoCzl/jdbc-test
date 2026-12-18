import { expect, test } from "@playwright/test";
import {
  adapters,
  catalog,
  connection,
  driver,
  finishedRun,
  page as paged,
  result,
  run as runningRun,
} from "../src/test/fixtures";
import type { Run, RunComparison } from "../src/types/api";
import { chooseOption } from "./select";

const baselineRun: Run = {
  ...finishedRun,
  id: "run-base",
  name: "PG 42.7.2 Baseline",
  connection: { ...finishedRun.connection, id: connection.id },
  driver: { ...finishedRun.driver, id: driver.id, version: "42.7.2" },
  passed: 19,
  failed: 1,
  durationMs: 12_000,
  selectionSnapshot: { catalogVersion: catalog.catalogVersion, budgetMs: 900_000 },
  accounting: {
    selected: 1,
    started: 1,
    completed: 1,
    passed: 1,
    failed: 0,
    skipped: 0,
    aborted: 0,
    pending: 0,
    running: 0,
    notRun: 0,
    incomplete: 0,
    scenarios: [
      {
        scenarioId: "statement.case_0",
        moduleId: "statement",
        state: "PASSED",
        startedAt: finishedRun.startedAt,
        finishedAt: finishedRun.finishedAt,
      },
    ],
  },
};

const candidateRun: Run = {
  ...finishedRun,
  id: "run-cand",
  name: "PG 42.7.5 Candidate",
  connection: { ...finishedRun.connection, id: connection.id },
  driver: { ...finishedRun.driver, id: driver.id, version: "42.7.5" },
  passed: 19,
  failed: 1,
  durationMs: 11_000,
};

const activeRun: Run = {
  ...runningRun,
  id: "run-active",
  name: "Active PG Run",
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

for (const locale of ["en", "zh-CN"] as const) {
  test(`TEST FIXTURE: search, compare export, rerun prefill, and delete flows in ${locale}`, async ({
    page,
    context,
  }) => {
    const zh = locale === "zh-CN";
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(
      (language) => localStorage.setItem("jdbc-test.locale", language),
      locale,
    );

    const runQueries: URL[] = [];
    const deletedIds: string[] = [];
    let runsList = [activeRun, baselineRun, candidateRun];

    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname === "/api/adapters") return route.fulfill({ json: adapters });
      if (url.pathname === "/api/test-catalog") return route.fulfill({ json: catalog });
      if (url.pathname === "/api/connections") return route.fulfill({ json: paged([connection]) });
      if (url.pathname === `/api/connections/${connection.id}`) {
        return route.fulfill({ json: connection });
      }
      if (url.pathname === "/api/drivers") return route.fulfill({ json: paged([driver]) });
      if (url.pathname === `/api/drivers/${driver.id}`) return route.fulfill({ json: driver });
      if (url.pathname === "/api/runs" && method === "GET") {
        runQueries.push(url);
        const q = (url.searchParams.get("q") ?? "").toLowerCase();
        const filtered = q
          ? runsList.filter(
              (item) =>
                (item.name ?? "").toLowerCase().includes(q) ||
                item.driver.version.toLowerCase().includes(q),
            )
          : runsList;
        return route.fulfill({ json: paged(filtered) });
      }
      if (url.pathname === "/api/runs/compare") {
        return route.fulfill({ json: comparisonFixture });
      }
      if (method === "DELETE" && url.pathname.startsWith("/api/runs/")) {
        const id = url.pathname.split("/")[3];
        deletedIds.push(id);
        runsList = runsList.filter((item) => item.id !== id);
        return route.fulfill({ status: 204 });
      }
      if (url.pathname === `/api/runs/${baselineRun.id}`) {
        return route.fulfill({ json: baselineRun });
      }
      if (url.pathname === `/api/runs/${candidateRun.id}`) {
        return route.fulfill({ json: candidateRun });
      }
      if (url.pathname.endsWith("/results")) {
        return route.fulfill({
          json: paged([
            {
              ...result,
              executionEvidence: { conclusion: "CONTRACT_VIOLATION", phase: "EXECUTION" },
            },
          ]),
        });
      }
      if (url.pathname.endsWith("/report")) {
        return route.fulfill({ json: { summary: baselineRun, failures: [result] } });
      }
      return route.fulfill({ json: paged([]) });
    });

    // 1. Search on /runs and verify active run delete is disabled while finished run delete works.
    await page.goto("/runs");
    await expect(page.locator("tbody tr")).toHaveCount(3);
    const activeDelete = page
      .locator("tbody tr")
      .first()
      .getByRole("button", { name: zh ? `删除${activeRun.name}` : `Delete ${activeRun.name}` });
    await expect(activeDelete).toBeDisabled();

    await page.getByRole("searchbox").fill("42.7.5");
    await expect.poll(() => runQueries.at(-1)?.searchParams.get("q")).toBe("42.7.5");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.getByText(candidateRun.name!)).toBeVisible();
    await page.getByRole("button", { name: zh ? "清空搜索" : "Clear search" }).click();
    await expect(page.locator("tbody tr")).toHaveCount(3);

    // 2. Navigate to /runs/compare, filter, inspect side-by-side detail, copy & export Markdown/JSON.
    await page.getByRole("link", { name: zh ? "对比运行" : "Compare runs" }).click();
    await expect(page).toHaveURL(/\/runs\/compare$/);
    await chooseOption(
      page,
      page.getByRole("combobox", { name: zh ? "基线运行" : "Baseline run" }),
      baselineRun.id,
    );
    await chooseOption(
      page,
      page.getByRole("combobox", { name: zh ? "对比运行" : "Candidate run" }),
      candidateRun.id,
    );
    await expect(page.getByText("statement.regression")).toBeVisible();
    await expect(page.getByText("connection.fixed")).toBeVisible();
    await expect(page.getByText("statement.unchanged")).toHaveCount(0);

    // Responsive overflow check at 1440px and 390px.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
    await page.setViewportSize({ width: 1440, height: 1000 });

    await page
      .getByRole("button", { name: zh ? "查看详情" : "View details" })
      .first()
      .click();
    const diffDialog = page.getByRole("dialog");
    await expect(diffDialog).toContainText("Expected update count 1 but got 0");
    await diffDialog.getByRole("button", { name: zh ? "关闭弹窗" : "Close dialog" }).click();

    await page.getByRole("button", { name: zh ? "复制 Markdown" : "Copy Markdown" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "## New Failures (1)",
    );

    const mdDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: zh ? "导出 Markdown" : "Export Markdown" }).click();
    expect((await mdDownload).suggestedFilename()).toMatch(/^jdbc-compare-.*\.md$/);

    const jsonDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: zh ? "导出 JSON" : "Export JSON" }).click();
    expect((await jsonDownload).suggestedFilename()).toMatch(/^jdbc-compare-.*\.json$/);

    // 3. FailureDetail copy buttons + Re-run prefill from /runs/run-base.
    await page.goto(`/runs/${baselineRun.id}`);
    await page.getByRole("tab", { name: zh ? "测试用例" : "Test cases", exact: true }).click();
    await page.getByRole("button", { name: zh ? "查看详情" : "View details" }).click();
    const caseDialog = page.getByRole("dialog");
    await caseDialog.locator("summary", { hasText: zh ? "堆栈" : "Stack trace" }).click();
    await caseDialog
      .getByRole("button", { name: zh ? "复制堆栈" : "Copy Stack trace" })
      .click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("sanitized trace");
    await caseDialog.getByRole("button", { name: zh ? "关闭弹窗" : "Close dialog" }).click();

    await page.getByRole("link", { name: zh ? "复用配置重跑" : "Re-run with same config" }).click();
    await expect(page).toHaveURL(`/runs/new?fromRun=${baselineRun.id}`);
    await expect(page.getByRole("status")).toContainText(baselineRun.name!);
    await page.getByRole("button", { name: zh ? "下一步：选择驱动" : "Next: Choose driver" }).click();
    await page.getByRole("button", { name: zh ? "下一步：选择测试" : "Next: Select tests" }).click();
    await expect(page.getByRole("spinbutton")).toHaveValue("900");

    // 4. Delete finished run from /runs/run-cand detail page.
    await page.goto(`/runs/${candidateRun.id}`);
    await page.getByRole("button", { name: zh ? "删除运行记录" : "Delete run record" }).click();
    const confirm = page.getByRole("alertdialog");
    await confirm.getByRole("button", { name: zh ? "删除运行记录" : "Delete run record" }).click();
    await expect(page).toHaveURL(/\/runs$/);
    expect(deletedIds).toEqual([candidateRun.id]);
    await expect(page.locator("tbody tr")).toHaveCount(2);
  });
}
