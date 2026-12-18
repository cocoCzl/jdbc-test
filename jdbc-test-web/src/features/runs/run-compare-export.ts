import type { RunComparison, RunComparisonCaseDiff } from "@/types/api";
import { formatDuration } from "@/lib/format";
import { runTitle } from "@/lib/presentation";

function escapeCell(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function shortId(id: string): string {
  return id.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 8) || "run";
}

function signed(value: number): string {
  if (value > 0) return `+${value}`;
  return String(value);
}

function renderCaseTable(items: RunComparisonCaseDiff[]): string[] {
  const lines = [
    "| Scenario | Module | Baseline | Candidate | Duration | Message |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const item of items) {
    const duration =
      item.baselineDurationMs != null && item.candidateDurationMs != null
        ? `${formatDuration(item.baselineDurationMs)} -> ${formatDuration(item.candidateDurationMs)}`
        : formatDuration(item.candidateDurationMs ?? item.baselineDurationMs);
    const message = item.candidateMessage ?? item.baselineMessage;
    lines.push(
      `| \`${escapeCell(item.scenarioId)}\` | ${escapeCell(item.moduleId)} | ${item.baselineStatus ?? "—"} | ${item.candidateStatus ?? "—"} | ${escapeCell(duration)} | ${escapeCell(message)} |`,
    );
  }
  return lines;
}

export function buildComparisonMarkdown(comparison: RunComparison): string {
  const { baseline, candidate, environment, summary, items } = comparison;
  const lines: string[] = [
    "# JDBC Compatibility Run Comparison",
    "",
    `- **Baseline**: ${escapeCell(runTitle(baseline))} (\`${baseline.id}\`)`,
    `- **Candidate**: ${escapeCell(runTitle(candidate))} (\`${candidate.id}\`)`,
    "",
    "## Environment & Overview",
    "",
    "| Dimension | Baseline | Candidate | Match |",
    "| --- | --- | --- | --- |",
    `| Connection | ${escapeCell(baseline.connection.name)} (${escapeCell(baseline.connection.databaseType)}) | ${escapeCell(candidate.connection.name)} (${escapeCell(candidate.connection.databaseType)}) | ${environment.sameConnection ? "Same" : "Different"} |`,
    `| Driver | ${escapeCell(baseline.driver.name)} ${escapeCell(baseline.driver.version)} | ${escapeCell(candidate.driver.name)} ${escapeCell(candidate.driver.version)} | ${environment.sameDriverVersion ? "Same" : "Different"} |`,
    `| SQL Dialect | ${escapeCell(baseline.sqlDialect)} | ${escapeCell(candidate.sqlDialect)} | ${environment.sameDialect ? "Same" : "Different"} |`,
    `| Profile | ${escapeCell(baseline.profile)} | ${escapeCell(candidate.profile)} | ${environment.sameProfile ? "Same" : "Different"} |`,
    `| Passed / Total | ${baseline.passed} / ${baseline.totalCases} | ${candidate.passed} / ${candidate.totalCases} (${signed(summary.passedDelta)}) | ${environment.sameSelection ? "Same scope" : "Scope changed"} |`,
    `| Duration | ${formatDuration(baseline.durationMs)} | ${formatDuration(candidate.durationMs)} | — |`,
    "",
    "## Diff Summary",
    "",
    `- **New failures (Regressions)**: ${summary.newFailures}`,
    `- **Fixed**: ${summary.fixed}`,
    `- **Still failing**: ${summary.stillFailing}`,
    `- **Status changed**: ${summary.changed}`,
    `- **Added / Removed**: +${summary.added} / -${summary.removed}`,
    `- **Unchanged**: ${summary.unchanged}`,
  ];

  const sections: [string, RunComparisonCaseDiff[]][] = [
    ["New Failures", items.filter((item) => item.changeType === "NEW_FAILURE")],
    ["Still Failing", items.filter((item) => item.changeType === "STILL_FAILING")],
    ["Fixed", items.filter((item) => item.changeType === "FIXED")],
    [
      "Other Changes",
      items.filter((item) =>
        item.changeType === "CHANGED" || item.changeType === "ADDED" || item.changeType === "REMOVED",
      ),
    ],
  ];

  for (const [heading, rows] of sections) {
    if (!rows.length) continue;
    lines.push("", `## ${heading} (${rows.length})`, "", ...renderCaseTable(rows));
  }

  lines.push("");
  return lines.join("\n");
}

export function comparisonFilename(comparison: RunComparison, ext: "md" | "json"): string {
  return `jdbc-compare-${shortId(comparison.baseline.id)}-vs-${shortId(comparison.candidate.id)}.${ext}`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
