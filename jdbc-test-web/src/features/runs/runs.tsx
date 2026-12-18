import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { t } from "i18next";
import { useTranslation } from "react-i18next";
import { GitCompareArrows, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { runsApi, runsKeys } from "@/api/runs";
import { errorMessage } from "@/api/client";
import type { Run, RunStatusGroup } from "@/types/api";
import { isTerminal, runStatusGroupOrder, runStatusGroups } from "@/lib/status";
import { plural } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { DataTable, Pagination } from "@/components/data-table";
import { SearchInput } from "@/components/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  EmptyState,
  ErrorState,
  Loading,
} from "@/components/common";
import { getRunColumns } from "./run-columns";
export default function Runs() {
  useTranslation();
  const [page, setPage] = useState(0);
  const [statusGroup, setStatusGroup] = useState<RunStatusGroup | "">("");
  const [sort, setSort] = useState("createdAt,desc");
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState<Run | null>(null);
  const client = useQueryClient();
  const debouncedSearch = useDebouncedValue(search.trim());
  const params = {
    page,
    size: 20,
    sort,
    statusGroup: statusGroup || undefined,
    q: debouncedSearch || undefined,
  };
  const hasFilters = Boolean(statusGroup || debouncedSearch);
  const query = useQuery({
    queryKey: runsKeys.list(params),
    queryFn: ({ signal }) => runsApi.list(params, signal),
    refetchInterval: (current) =>
      current.state.data?.items.some((item) => !isTerminal(item.status))
        ? 10_000
        : false,
  });
  const remove = useMutation({
    mutationFn: (id: string) => runsApi.delete(id),
    onSuccess: () => {
      setDeleting(null);
      toast.success(t("run.runDeleted"));
      void client.invalidateQueries({ queryKey: runsKeys.all });
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });
  const deletingId = remove.isPending ? remove.variables ?? null : null;
  const columns = useMemo(
    () => getRunColumns({ onDelete: setDeleting, deletingId }),
    [deletingId],
  );
  return (
    <Card as="section" className="panel run-history-panel overflow-hidden p-0" aria-busy={query.isFetching}>
      <div className="run-history-panel-header">
        <div>
          <h1 className="page-title">{t("ui.runHistory")}</h1>
          <p>{t("ui.openARunToViewItsTest")}{query.data ? ` · ${plural(query.data.totalElements, "record")}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/runs/compare">
              <GitCompareArrows aria-hidden="true" />
              {t("compare.action")}
            </Link>
          </Button>
          <Button asChild><Link to="/runs/new"><Plus aria-hidden="true" />{t("ui.newRun")}</Link></Button>
        </div>
      </div>
      <div className="run-history-toolbar">
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(0);
          }}
          placeholder={t("search.runsPlaceholder")}
          label={t("search.runsPlaceholder")}
        />
        <label>
          {t("ui.status")}<Select
            aria-label={t("ui.filterRunStatus")}
            value={statusGroup}
            onValueChange={(value) => {
              setStatusGroup(value as RunStatusGroup | "");
              setPage(0);
            }}
          >
            <option value="">{t("ui.allStatuses")}</option>
            {runStatusGroupOrder.map((value) => (
              <option key={value} value={value}>
                {runStatusGroups[value].label}
              </option>
            ))}
          </Select>
        </label>
        <label>
          {t("ui.sort")}<Select
            aria-label={t("ui.sortRuns")}
            value={sort}
            onValueChange={(value) => {
              setSort(value);
              setPage(0);
            }}
          >
            <option value="createdAt,desc">{t("ui.newestFirst")}</option>
            <option value="startedAt,desc">{t("ui.startedRecently")}</option>
            <option value="finishedAt,desc">{t("ui.finishedRecently")}</option>
          </Select>
        </label>
      </div>
      {query.isError && query.data ? <ErrorState error={query.error} retry={() => void query.refetch()} /> : null}
      {query.isPending ? (
        <Loading />
      ) : !query.data ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <DataTable
            rows={query.data.items}
            columns={columns}
            className="run-table run-table--history"
            empty={
              <EmptyState
                title={hasFilters ? t("run.noMatchingRuns") : t("ui.noTestRunsYet")}
                description={
                  statusGroup && !debouncedSearch
                    ? t("ui.noRunsMatchThisStatus")
                    : hasFilters
                      ? t("search.noMatchingRunsHint")
                      : t("ui.startYourFirstCompatibilityRunAndBuild")
                }
                action={
                  hasFilters ? <Button variant="outline" onClick={() => {
                    setStatusGroup("");
                    setSearch("");
                    setPage(0);
                  }}>{statusGroup && !debouncedSearch ? t("run.clearFilter") : t("results.clearFilters")}</Button> : <Button asChild variant="outline">
                    <Link to="/runs/new">{t("ui.createATestRun")}</Link>
                  </Button>
                }
              />
            }
          />
          {query.data.totalElements > 0 ? <Pagination {...query.data} onPage={setPage} /> : null}
        </>
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("run.deleteRunQuestion")}
        description={t("run.deleteRunDescription")}
        label={t("run.deleteRun")}
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
        }}
      />
    </Card>
  );
}
