import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { t } from "i18next";
import { useTranslation } from "react-i18next";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ArrowLeft,
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  Download,
  GitCompareArrows,
  RotateCcw,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { runsApi, runsKeys } from "@/api/runs";
import { copyText } from "@/lib/clipboard";
import {
  buildComparisonMarkdown,
  comparisonFilename,
  downloadTextFile,
} from "./run-compare-export";
import type {
  ResultStatus,
  Run,
  RunComparisonCaseDiff,
  RunComparisonChangeType,
} from "@/types/api";
import { isTerminal, resultPresentation, type Tone } from "@/lib/status";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { moduleName, profileName, runTitle } from "@/lib/presentation";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DataTable } from "@/components/data-table";
import { SearchInput } from "@/components/search-input";
import {
  CopyButton,
  EmptyState,
  ErrorState,
  Loading,
  Metric,
  PageHeader,
  StatusBadge,
} from "@/components/common";
import "./run-detail.scss";
import "./run-compare.scss";

type ChangeFilter = "CHANGES" | "ALL" | RunComparisonChangeType;

const CHANGE_TONES: Record<RunComparisonChangeType, Tone> = {
  NEW_FAILURE: "danger",
  STILL_FAILING: "warning",
  FIXED: "success",
  CHANGED: "active",
  ADDED: "active",
  REMOVED: "neutral",
  UNCHANGED: "neutral",
};

function runOptionLabel(run: Run) {
  return `${runTitle(run)} · ${run.driver.name} ${run.driver.version} (${formatDateTime(run.createdAt)})`;
}

function signedNumber(value: number) {
  if (value > 0) return `+${formatNumber(value)}`;
  if (value < 0) return `-${formatNumber(Math.abs(value))}`;
  return "0";
}

function signedDuration(deltaMs: number | null) {
  if (deltaMs == null) return "—";
  if (deltaMs === 0) return "0 ms";
  const prefix = deltaMs > 0 ? "+" : "-";
  return `${prefix}${formatDuration(Math.abs(deltaMs))}`;
}

function CaseStatusPill({ status }: { status: ResultStatus | null }) {
  const { t } = useTranslation();
  if (!status) {
    return <span className="text-xs text-muted-foreground">{t("compare.notInRun")}</span>;
  }
  return <StatusBadge {...resultPresentation[status]} />;
}

function DiffDetailDialog({
  item,
  baselineTitle,
  candidateTitle,
  close,
}: {
  item: RunComparisonCaseDiff | null;
  baselineTitle: string;
  candidateTitle: string;
  close: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={item?.displayName ?? t("compare.detailTitle")}
      description={item ? `${item.scenarioId} · ${moduleName(item.moduleId)}` : ""}
    >
      {item ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge
              label={t(`compare.change.${item.changeType}`)}
              tone={CHANGE_TONES[item.changeType]}
            />
          </div>
          <div className="run-compare-detail-grid">
            {(
              [
                {
                  key: "baseline",
                  heading: t("compare.baseline"),
                  runName: baselineTitle,
                  status: item.baselineStatus,
                  conclusion: item.baselineConclusion,
                  durationMs: item.baselineDurationMs,
                  message: item.baselineMessage,
                },
                {
                  key: "candidate",
                  heading: t("compare.candidate"),
                  runName: candidateTitle,
                  status: item.candidateStatus,
                  conclusion: item.candidateConclusion,
                  durationMs: item.candidateDurationMs,
                  message: item.candidateMessage,
                },
              ] as const
            ).map((side) => (
              <section key={side.key} className="run-compare-detail-card">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {side.heading}
                </p>
                <p className="mt-1 truncate text-sm font-medium" title={side.runName}>
                  {side.runName}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <CaseStatusPill status={side.status} />
                  <span className="text-xs text-muted-foreground">
                    {formatDuration(side.durationMs)}
                  </span>
                </div>
                {side.conclusion ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t(`selection.${side.conclusion}`, { defaultValue: side.conclusion })}
                  </p>
                ) : null}
                <div className="mt-3 border-t pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("compare.message")}
                    </span>
                    {side.message ? (
                      <CopyButton value={side.message} label={t("compare.message")} />
                    ) : null}
                  </div>
                  {side.message ? (
                    <pre className="run-evidence mt-2">{side.message}</pre>
                  ) : (
                    <p className="mt-2 text-xs text-muted-foreground">{t("compare.noMessage")}</p>
                  )}
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}

export default function RunCompare() {
  useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const baselineId = searchParams.get("baseline") ?? "";
  const candidateId = searchParams.get("candidate") ?? "";
  const [changeFilter, setChangeFilter] = useState<ChangeFilter>("CHANGES");
  const [moduleFilter, setModuleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<RunComparisonCaseDiff | null>(null);

  const listParams = { page: 0, size: 100, sort: "createdAt,desc" };
  const runsQuery = useQuery({
    queryKey: runsKeys.list(listParams),
    queryFn: ({ signal }) => runsApi.list(listParams, signal),
  });

  const finishedRuns = useMemo(
    () => (runsQuery.data?.items ?? []).filter((item) => isTerminal(item.status)),
    [runsQuery.data?.items],
  );

  const sameRun = Boolean(baselineId && candidateId && baselineId === candidateId);
  const canCompare = Boolean(baselineId && candidateId && !sameRun);

  const compareQuery = useQuery({
    queryKey: runsKeys.compare(baselineId, candidateId),
    queryFn: ({ signal }) => runsApi.compare(baselineId, candidateId, signal),
    enabled: canCompare,
  });

  const setSelection = (nextBaseline: string, nextCandidate: string) => {
    const next = new URLSearchParams();
    if (nextBaseline) next.set("baseline", nextBaseline);
    if (nextCandidate) next.set("candidate", nextCandidate);
    setSearchParams(next, { replace: true });
  };

  const modules = useMemo(() => {
    const items = compareQuery.data?.items ?? [];
    return [...new Set(items.map((item) => item.moduleId))].sort();
  }, [compareQuery.data?.items]);

  const filteredItems = useMemo(() => {
    const items = compareQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (changeFilter === "CHANGES" && item.changeType === "UNCHANGED") return false;
      if (changeFilter !== "CHANGES" && changeFilter !== "ALL" && item.changeType !== changeFilter) {
        return false;
      }
      if (moduleFilter && item.moduleId !== moduleFilter) return false;
      if (
        term &&
        !item.scenarioId.toLowerCase().includes(term) &&
        !item.displayName.toLowerCase().includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [compareQuery.data?.items, changeFilter, moduleFilter, search]);

  const columns = useMemo<ColumnDef<RunComparisonCaseDiff>[]>(
    () => [
      {
        id: "change",
        header: () => t("compare.columnChange"),
        cell: ({ row }) => (
          <StatusBadge
            label={t(`compare.change.${row.original.changeType}`)}
            tone={CHANGE_TONES[row.original.changeType]}
          />
        ),
      },
      {
        id: "module",
        header: () => t("ui.module"),
        cell: ({ row }) => moduleName(row.original.moduleId),
      },
      {
        id: "scenario",
        header: () => t("ui.scenario"),
        cell: ({ row }) => <code className="text-xs">{row.original.scenarioId}</code>,
      },
      {
        id: "displayName",
        header: () => t("ui.displayName"),
        accessorKey: "displayName",
      },
      {
        id: "baseline",
        header: () => t("compare.columnBaseline"),
        cell: ({ row }) => <CaseStatusPill status={row.original.baselineStatus} />,
      },
      {
        id: "candidate",
        header: () => t("compare.columnCandidate"),
        cell: ({ row }) => <CaseStatusPill status={row.original.candidateStatus} />,
      },
      {
        id: "duration",
        header: () => t("compare.durationDelta"),
        cell: ({ row }) => {
          const base = row.original.baselineDurationMs;
          const cand = row.original.candidateDurationMs;
          return (
            <span className="font-mono text-xs text-muted-foreground">
              {base != null && cand != null ? signedDuration(cand - base) : "—"}
            </span>
          );
        },
      },
      {
        id: "detail",
        header: () => t("ui.detail"),
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="sm"
            className="text-primary"
            onClick={() => setSelected(row.original)}
          >
            {t("record.viewDetails")}
          </Button>
        ),
      },
    ],
    [setSelected],
  );

  const comparison = compareQuery.data;
  const otherChangeCount = comparison
    ? comparison.summary.changed + comparison.summary.added + comparison.summary.removed
    : 0;
  const hasFilters = Boolean(moduleFilter || search.trim() || changeFilter !== "CHANGES");

  return (
    <div className="workspace-page run-compare">
      <nav className="run-breadcrumb" aria-label={t("record.breadcrumb")}>
        <Link to="/runs">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("record.back")}
        </Link>
        <span aria-hidden="true">/</span>
        <span>{t("compare.title")}</span>
      </nav>
      <PageHeader
        title={t("compare.title")}
        description={t("compare.description")}
        action={
          comparison ? (
            <div className="flex flex-wrap items-center gap-2">
              {comparison.summary.newFailures + comparison.summary.stillFailing > 0 ? (
                <Button asChild variant="outline" size="sm">
                  <Link
                    to={`/runs/new?fromRun=${encodeURIComponent(comparison.candidate.id)}&onlyFailed=true`}
                  >
                    <RotateCcw aria-hidden="true" />
                    {t("run.rerunFailed")}
                  </Link>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  copyText(
                    buildComparisonMarkdown(comparison),
                    t("compare.markdownReport"),
                  )
                }
              >
                <Copy aria-hidden="true" />
                {t("compare.copyMarkdown")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  downloadTextFile(
                    comparisonFilename(comparison, "md"),
                    buildComparisonMarkdown(comparison),
                    "text/markdown;charset=utf-8",
                  );
                  toast.success(t("compare.exported"));
                }}
              >
                <Download aria-hidden="true" />
                {t("compare.exportMarkdown")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  downloadTextFile(
                    comparisonFilename(comparison, "json"),
                    JSON.stringify(comparison, null, 2),
                    "application/json;charset=utf-8",
                  );
                  toast.success(t("compare.exported"));
                }}
              >
                <Download aria-hidden="true" />
                {t("compare.exportJson")}
              </Button>
            </div>
          ) : null
        }
      />

      <Card as="section" className="panel mb-5">
        <div className="run-compare-picker">
          <label className="run-compare-field">
            <span className="text-sm font-medium">{t("compare.baseline")}</span>
            <Select
              aria-label={t("compare.baseline")}
              value={baselineId}
              disabled={runsQuery.isPending}
              onValueChange={(value) => setSelection(value, candidateId)}
            >
              <option value="">{t("compare.selectRun")}</option>
              {finishedRuns.map((item) => (
                <option key={item.id} value={item.id}>
                  {runOptionLabel(item)}
                </option>
              ))}
            </Select>
          </label>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="run-compare-swap"
            aria-label={t("compare.swap")}
            disabled={!baselineId && !candidateId}
            onClick={() => setSelection(candidateId, baselineId)}
          >
            <ArrowLeftRight className="size-4" aria-hidden="true" />
          </Button>
          <label className="run-compare-field">
            <span className="text-sm font-medium">{t("compare.candidate")}</span>
            <Select
              aria-label={t("compare.candidate")}
              value={candidateId}
              disabled={runsQuery.isPending}
              onValueChange={(value) => setSelection(baselineId, value)}
            >
              <option value="">{t("compare.selectRun")}</option>
              {finishedRuns.map((item) => (
                <option key={item.id} value={item.id}>
                  {runOptionLabel(item)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {sameRun ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {t("compare.sameRunWarning")}
          </p>
        ) : null}
        {runsQuery.data && finishedRuns.length < 2 ? (
          <p className="mt-3 text-xs text-muted-foreground">{t("compare.notEnoughRuns")}</p>
        ) : null}
      </Card>

      {runsQuery.isError ? (
        <ErrorState error={runsQuery.error} retry={() => void runsQuery.refetch()} />
      ) : !canCompare ? (
        <Card className="panel p-0">
          <EmptyState
            title={t("compare.emptyTitle")}
            description={t("compare.emptyDescription")}
          />
        </Card>
      ) : compareQuery.isPending ? (
        <Loading />
      ) : compareQuery.isError || !comparison ? (
        <ErrorState error={compareQuery.error} retry={() => void compareQuery.refetch()} />
      ) : (
        <>
          <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Metric
              tone={comparison.summary.newFailures > 0 ? "danger" : "neutral"}
              label={t("compare.newFailures")}
              value={comparison.summary.newFailures}
              icon={<ShieldAlert className="size-4" aria-hidden="true" />}
              subdued={comparison.summary.newFailures === 0}
            />
            <Metric
              tone={comparison.summary.fixed > 0 ? "success" : "neutral"}
              label={t("compare.fixed")}
              value={comparison.summary.fixed}
              icon={<CheckCircle2 className="size-4" aria-hidden="true" />}
              subdued={comparison.summary.fixed === 0}
            />
            <Metric
              tone={comparison.summary.stillFailing > 0 ? "warning" : "neutral"}
              label={t("compare.stillFailing")}
              value={comparison.summary.stillFailing}
              icon={<TriangleAlert className="size-4" aria-hidden="true" />}
              subdued={comparison.summary.stillFailing === 0}
            />
            <Metric
              tone="active"
              label={t("compare.otherChanges")}
              value={otherChangeCount}
              note={t("compare.unchangedNote", {
                count: comparison.summary.unchanged,
              })}
              icon={<GitCompareArrows className="size-4" aria-hidden="true" />}
              subdued={otherChangeCount === 0}
            />
          </section>

          <Card as="section" className="panel mb-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">{t("compare.environment")}</h2>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["compare.connectionDiff", comparison.environment.sameConnection],
                    ["compare.driverDiff", comparison.environment.sameDriverVersion],
                    ["compare.dialectDiff", comparison.environment.sameDialect],
                    ["compare.profileDiff", comparison.environment.sameProfile],
                    ["compare.selectionDiff", comparison.environment.sameSelection],
                  ] as const
                ).map(([labelKey, same]) => (
                  <StatusBadge
                    key={labelKey}
                    label={`${t(labelKey)}: ${t(same ? "compare.same" : "compare.changed")}`}
                    tone={same ? "neutral" : "warning"}
                  />
                ))}
              </div>
            </div>
            <div className="run-compare-env-grid">
              {(
                [
                  {
                    key: "baseline",
                    label: t("compare.baseline"),
                    run: comparison.baseline,
                  },
                  {
                    key: "candidate",
                    label: t("compare.candidate"),
                    run: comparison.candidate,
                  },
                ] as const
              ).map(({ key, label, run }) => (
                <div key={key} className="run-compare-env-card">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {label}
                    </span>
                    <Link className="subtle-link text-xs" to={`/runs/${run.id}`}>
                      {runTitle(run)}
                    </Link>
                  </div>
                  <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">{t("ui.connection")}</dt>
                      <dd className="mt-0.5 font-medium">
                        {run.connection.name} ({run.connection.databaseType})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("ui.driver")}</dt>
                      <dd className="mt-0.5 font-medium">
                        {run.driver.name} · {run.driver.version}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("compare.passedDelta")}</dt>
                      <dd className="mt-0.5 font-mono font-medium">
                        {formatNumber(run.passed)} / {formatNumber(run.totalCases)}
                        {key === "candidate" ? ` (${signedNumber(comparison.summary.passedDelta)})` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("compare.durationDelta")}</dt>
                      <dd className="mt-0.5 font-mono font-medium">
                        {formatDuration(run.durationMs)}
                        {key === "candidate" && comparison.summary.durationDeltaMs != null
                          ? ` (${signedDuration(comparison.summary.durationDeltaMs)})`
                          : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("connection.sqlDialect")}</dt>
                      <dd className="mt-0.5">{run.sqlDialect ?? t("record.notRecorded")}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{t("compare.profileDiff")}</dt>
                      <dd className="mt-0.5">{profileName(run.profile)}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          </Card>

          <Card as="section" className="panel overflow-hidden p-0">
            <div className="run-history-toolbar">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder={t("search.resultsPlaceholder")}
                label={t("search.resultsPlaceholder")}
              />
              <label>
                {t("compare.filterChange")}
                <Select
                  aria-label={t("compare.filterChange")}
                  value={changeFilter}
                  onValueChange={(value) => setChangeFilter(value as ChangeFilter)}
                >
                  <option value="CHANGES">{t("compare.allChanges")}</option>
                  <option value="ALL">{t("compare.allScenarios")}</option>
                  <option value="NEW_FAILURE">{t("compare.change.NEW_FAILURE")}</option>
                  <option value="STILL_FAILING">{t("compare.change.STILL_FAILING")}</option>
                  <option value="FIXED">{t("compare.change.FIXED")}</option>
                  <option value="CHANGED">{t("compare.change.CHANGED")}</option>
                  <option value="ADDED">{t("compare.change.ADDED")}</option>
                  <option value="REMOVED">{t("compare.change.REMOVED")}</option>
                  <option value="UNCHANGED">{t("compare.change.UNCHANGED")}</option>
                </Select>
              </label>
              <label>
                {t("ui.module")}
                <Select
                  aria-label={t("ui.filterResultModule")}
                  value={moduleFilter}
                  onValueChange={setModuleFilter}
                >
                  <option value="">{t("ui.allModules")}</option>
                  {modules.map((module) => (
                    <option key={module} value={module}>
                      {moduleName(module)}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <DataTable
              rows={filteredItems}
              columns={columns}
              className="run-case-table"
              empty={
                <EmptyState
                  title={
                    changeFilter === "CHANGES" && !moduleFilter && !search.trim()
                      ? t("compare.noDifferences")
                      : t("compare.noMatchingItems")
                  }
                  description={
                    changeFilter === "CHANGES" && !moduleFilter && !search.trim()
                      ? t("compare.noDifferencesHint")
                      : t("compare.noMatchingItemsHint")
                  }
                  action={
                    hasFilters ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setChangeFilter("CHANGES");
                          setModuleFilter("");
                          setSearch("");
                        }}
                      >
                        {t("results.clearFilters")}
                      </Button>
                    ) : (
                      <Button variant="outline" onClick={() => setChangeFilter("ALL")}>
                        {t("compare.allScenarios")}
                      </Button>
                    )
                  }
                />
              }
            />
          </Card>

          <DiffDetailDialog
            item={selected}
            baselineTitle={runTitle(comparison.baseline)}
            candidateTitle={runTitle(comparison.candidate)}
            close={() => setSelected(null)}
          />
        </>
      )}
    </div>
  );
}
