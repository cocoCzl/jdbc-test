import "./run-detail.scss";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { moduleName } from "@/lib/presentation";
import { t } from "i18next";
import { useTranslation } from "react-i18next";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { runsApi, runsKeys } from "@/api/runs";
import type { CaseResult, ResultStatus } from "@/types/api";
import { resultPresentation } from "@/lib/status";
import { formatDuration } from "@/lib/format";
import { DataTable, Pagination } from "@/components/data-table";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  CopyButton,
  EmptyState,
  ErrorState,
  Loading,
  StatusBadge,
} from "@/components/common";
export function FailureDetail({
  result,
  close,
}: {
  result: CaseResult | null;
  close: () => void;
}) {
  useTranslation();
  const executionEvidence = result?.executionEvidence;
  const rawEvidenceJson = useMemo(
    () => executionEvidence ? JSON.stringify(executionEvidence, null, 2) : "",
    [executionEvidence],
  );
  return (
    <Dialog
      open={!!result}
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={result?.displayName ?? t("ui.caseDetail")}
      description={`${result?.scenarioId ?? ""} · ${result?.moduleId ?? ""}`}
    >
      <div className="space-y-4">
        {result ? (
          <>
            <div className="flex items-center gap-4">
              <StatusBadge {...resultPresentation[result.status]} />
              <span className="text-sm">
                {formatDuration(result.durationMs)}
              </span>
            </div>
            <section className="space-y-2 text-sm">
              <h3 className="font-semibold">{t("record.caseConclusion")}</h3>
              <p>{result.executionEvidence?.conclusion === "UNSUPPORTED_ALLOWED" ? t("selection.unsupportedNote") : t(`record.case.${result.status}`)}</p>
              {result.executionEvidence?.conclusion ? <p>{t(`selection.${result.executionEvidence.conclusion}`, { defaultValue: result.executionEvidence.conclusion })}</p> : null}
              {result.executionEvidence?.requirementScope === "SUITE" ? <p>{t("selection.suiteRequirementNote")}</p> : null}
              {result.status === "SKIPPED" ? <p className="text-muted-foreground">{t("skip.note")}</p> : null}
              {result.message ? <p className="whitespace-pre-wrap break-words">{result.message}</p> : null}
            </section>
            {result.executionEvidence?.testDomain === "SQL_FEATURE" ? <section className="space-y-3 text-sm"><h3 className="font-semibold">{t("sql.stepEvidence")}</h3>
              {result.executionEvidence.steps?.map((step, index) => <details key={index} className="rounded-lg border p-3"><summary className="cursor-pointer">{step.id} · {step.phase} · {step.status}</summary>
                {step.sql ? <pre className="run-evidence mt-2">{step.sql}</pre> : null}
                {step.expected !== undefined ? <><p>{t("sql.expected")}</p><pre className="run-evidence">{JSON.stringify(step.expected, null, 2)}</pre></> : null}
                {step.actual !== undefined || step.failure !== undefined ? <><p>{t("sql.actual")}</p><pre className="run-evidence">{JSON.stringify(step.actual !== undefined ? step.actual : step.failure, null, 2)}</pre></> : null}
              </details>)}</section> : null}
            {result.stackTrace ? <details><summary className="cursor-pointer text-sm font-medium">{t("ui.stackTrace")}</summary><div className="mt-2 flex justify-end"><CopyButton value={result.stackTrace} label={t("ui.stackTrace")} /></div><pre className="run-evidence mt-1">{result.stackTrace}</pre></details> : null}
            {rawEvidenceJson ? <details><summary className="cursor-pointer text-sm font-medium">{t("record.rawEvidence")}</summary><div className="mt-2 flex justify-end"><CopyButton value={rawEvidenceJson} label={t("record.rawEvidence")} /></div><pre className="run-evidence mt-1">{rawEvidenceJson}</pre></details> : null}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
export type ResultsFilterState = {
  page: number;
  status: ResultStatus | "";
  moduleId: string;
  sort: string;
  q?: string;
};

export default function Results({
  id,
  modules,
  initialStatus = "",
  state,
  onStateChange,
}: {
  id: string;
  modules: string[];
  initialStatus?: ResultStatus | "";
  state?: ResultsFilterState;
  onStateChange?: (next: ResultsFilterState) => void;
}) {
  useTranslation();
  const [localState, setLocalState] = useState<ResultsFilterState>({
    page: 0,
    status: initialStatus,
    moduleId: "",
    sort: "scenarioId,asc",
    q: "",
  });
  const current = state ?? localState;
  const updateState = onStateChange ?? setLocalState;
  const { page, status, moduleId, sort } = current;
  const search = current.q ?? "";
  const debouncedSearch = useDebouncedValue(search.trim());
  const setPage = (nextPage: number) => updateState({ ...current, page: nextPage });
  const setStatus = (nextStatus: ResultStatus | "") =>
    updateState({ ...current, status: nextStatus, page: 0 });
  const setModule = (nextModule: string) =>
    updateState({ ...current, moduleId: nextModule, page: 0 });
  const setSort = (nextSort: string) =>
    updateState({ ...current, sort: nextSort, page: 0 });
  const setSearch = (nextSearch: string) =>
    updateState({ ...current, q: nextSearch, page: 0 });
  const [selected, setSelected] = useState<CaseResult | null>(null);
  const hasFilters = Boolean(status || moduleId || debouncedSearch);
  const params = {
    page,
    size: 20,
    sort,
    status: status || undefined,
    moduleId: moduleId || undefined,
    q: debouncedSearch || undefined,
  };
  const query = useQuery({
    queryKey: [...runsKeys.results(id), params],
    queryFn: ({ signal }) => runsApi.results(id, params, signal),
  });
  const columns = useMemo<ColumnDef<CaseResult>[]>(() => [
    {
      id: "ui.status",
      header: () => t("ui.status"),
      cell: ({ row }) => (
        <StatusBadge {...resultPresentation[row.original.status]} />
      ),
    },
    {
      id: "ui.module", header: () => t("ui.module"), cell: ({ row }) => moduleName(row.original.moduleId) },
    {
      id: "ui.scenario",
      header: () => t("ui.scenario"),
      cell: ({ row }) => (
        <code className="text-xs">{row.original.scenarioId}</code>
      ),
    },
    { header: () => t("ui.displayName"), accessorKey: "displayName" },
    {
      id: "ui.duration",
      header: () => t("ui.duration"),
      cell: ({ row }) => formatDuration(row.original.durationMs),
    },
    {
      id: "ui.detail",
      header: () => t("ui.detail"),
      cell: ({ row }) => <Button variant="ghost" size="sm" className="text-primary" onClick={() => setSelected(row.original)}>{t("record.viewDetails")}</Button>,
    },
  ], []);
  return (
    <>
      <div className="run-result-toolbar">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder={t("search.resultsPlaceholder")}
          label={t("search.resultsPlaceholder")}
        />
        <label className="text-xs text-muted-foreground">
          {t("ui.status")}<Select
            aria-label={t("ui.filterResultStatus")}

            value={status}
            onValueChange={(value) => setStatus(value as ResultStatus | "")}
          >
            <option value="">{t("ui.allResults")}</option>
            {Object.entries(resultPresentation).map(([value, item]) => (
              <option value={value} key={value}>
                {item.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-muted-foreground">
          {t("ui.module")}<Select
            aria-label={t("ui.filterResultModule")}

            value={moduleId}
            onValueChange={setModule}
          >
            <option value="">{t("ui.allModules")}</option>
            {modules.map((module) => (
              <option key={module} value={module}>{moduleName(module)}</option>
            ))}
          </Select>
        </label>
        <label className="text-xs text-muted-foreground">
          {t("ui.sort")}<Select
            aria-label={t("ui.sortResults")}

            value={sort}
            onValueChange={setSort}
          >
            <option value="scenarioId,asc">{t("ui.scenarioAZ")}</option>
            <option value="durationMs,desc">{t("ui.longestFirst")}</option>
            <option value="status,asc">{t("ui.status")}</option>
          </Select>
        </label>
      </div>
      {query.isError && query.data ? <ErrorState error={query.error} retry={() => void query.refetch()} /> : null}
      {query.isPending ? (
        <Loading />
      ) : !query.data ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <Card className="panel overflow-hidden p-0" aria-busy={query.isFetching}>
          <DataTable
            rows={query.data.items}
            columns={columns}
            className="run-case-table"
            empty={
              <EmptyState
                title={hasFilters ? t("results.noMatchingCases") : t("ui.noCaseResultsYet")}
                description={
                  hasFilters
                    ? t("results.noMatchingCasesHint")
                    : t("ui.casesAppearAsTheWorkerCompletesThem")
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      onClick={() => updateState({ ...current, status: "", moduleId: "", q: "", page: 0 })}
                    >
                      {t("results.clearFilters")}
                    </Button>
                  ) : undefined
                }
              />
            }
          />
          {query.data.totalElements > 0 ? <Pagination {...query.data} onPage={setPage} /> : null}
        </Card>
      )}
      <FailureDetail result={selected} close={() => setSelected(null)} />
    </>
  );
}
