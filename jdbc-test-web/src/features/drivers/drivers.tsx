import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { t } from "i18next";
import { useTranslation } from "react-i18next";
import { useMemo, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { driversApi, driversKeys } from "@/api/drivers";
import { errorMessage } from "@/api/client";
import type { Driver } from "@/types/api";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { ResourceAction } from "@/components/resource-action";
import { DataTable, Pagination } from "@/components/data-table";
import { SearchInput } from "@/components/search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  EmptyState,
  ErrorState,
  Loading,
  StatusBadge,
} from "@/components/common";
import { driverPresentation } from "@/lib/status";
import { formatDateTime, plural } from "@/lib/format";
import "@/features/connections/resource-table.scss";
export default function Drivers() {
  useTranslation();
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState("createdAt,desc");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim());
  const [deleting, setDeleting] = useState<Driver | null>(null);
  const client = useQueryClient();
  const params = { page, size: 20, sort, q: debouncedSearch || undefined };
  const query = useQuery({
    queryKey: driversKeys.list(params),
    queryFn: ({ signal }) => driversApi.list(params, signal),
  });
  const validate = useMutation({
    mutationFn: driversApi.validate,
    onSuccess: () => {
      toast.success(t("ui.driverValidated"));
    },
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => void client.invalidateQueries({ queryKey: driversKeys.all }),
  });
  const remove = useMutation({
    mutationFn: () => driversApi.delete(deleting!.id),
    onSuccess: () => {
      setDeleting(null);
      toast.success(t("ui.driverDeleted"));
      void client.invalidateQueries({ queryKey: driversKeys.all });
    },
    onError: (error) => {
      setDeleting(null);
      toast.error(errorMessage(error));
    },
  });
  const { isPending: validating, variables: validatingId, mutate: validateDriver } = validate;
  const columns = useMemo<ColumnDef<Driver>[]>(() => [
    {
      header: () => t("ui.driverPackage"),
      accessorKey: "name",
      cell: ({ row }) => (
          <Link to={`/drivers/${row.original.id}`} className="resource-primary-link rounded-sm">
            {row.original.name}
          </Link>
      ),
    },
    {
      id: "ui.vendorVersion",
      header: () => t("ui.vendorVersion"),
      cell: ({ row }) => (
        <div className="run-cell-stack">
          <span className="resource-cell-text">{row.original.vendor}</span>
          <span className="run-cell-secondary">
            {row.original.version}
          </span>
        </div>
      ),
    },
    {
      header: () => t("ui.driverClass"),
      accessorKey: "driverClass",
      cell: ({ getValue }) => (
        <span className="resource-code font-mono">{getValue<string>()}</span>
      ),
    },
    {
      id: "ui.status",
      header: () => t("ui.status"),
      cell: ({ row }) => (
        <StatusBadge {...driverPresentation[row.original.status]} />
      ),
    },
    {
      id: "ui.artifacts",
      header: () => t("ui.artifacts"),
      cell: ({ row }) =>
        <span className="run-cell-number">{plural(row.original.artifacts.length, "JAR")}</span>,
    },
    {
      id: "ui.created",
      header: () => t("ui.created"),
      cell: ({ row }) => (
        <span className="run-cell-secondary run-cell-date">
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: "ui.actions",
      header: () => t("ui.actions"),
      cell: ({ row }) => (
        <div className="resource-actions">
          <ResourceAction
            label={t("resource.checkDriver", { name: row.original.name })} icon={ShieldCheck}
            pending={validating && validatingId === row.original.id}
            disabled={validating}
            reason={t("ui.validating")}
            onClick={() => { if (!validating) validateDriver(row.original.id); }} />
          <ResourceAction icon={Trash2} danger
            label={t("common.deleteName", {name: row.original.name})}
            disabled={remove.isPending || (validating && validatingId === row.original.id)}
            reason={t(remove.isPending ? "ui.pleaseWait" : "ui.validating")}
            onClick={() => setDeleting(row.original)}
          />
        </div>
      ),
    },
  ], [remove.isPending, validating, validateDriver, validatingId]);
  return (
    <>
      <Card as="section" className="panel overflow-hidden p-0" aria-busy={query.isFetching}>
        <div className="run-history-panel-header">
          <div>
            <h1 className="page-title">{t("ui.driverPackages")}</h1>
            <p>{t("ui.bringYourOwnJDBCDriverEachPackage")}{query.data ? ` · ${plural(query.data.totalElements, "record")}` : ""}</p>
          </div>
          <Button asChild><Link to="/drivers/new"><Plus />{t("ui.addDriver")}</Link></Button>
        </div>
        <div className="run-history-toolbar">
          <SearchInput
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(0);
            }}
            placeholder={t("search.driversPlaceholder")}
            label={t("search.driversPlaceholder")}
          />
          <label>
          {t("ui.sortBy")}<Select
            aria-label={t("ui.sortDrivers")}
            value={sort}
            onValueChange={(value) => {
              setSort(value);
              setPage(0);
            }}
          >
            <option value="createdAt,desc">{t("ui.newestFirst")}</option>
            <option value="name,asc">{t("ui.nameAZ")}</option>
            <option value="vendor,asc">{t("ui.vendorAZ")}</option>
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
          <>
          <DataTable
            rows={query.data.items}
            columns={columns}
            className="run-table resource-table resource-table--drivers"
            empty={
              <EmptyState
                title={debouncedSearch ? t("search.noMatchingDrivers") : t("ui.noJDBCDriversYet")}
                description={debouncedSearch ? t("search.noMatchingDriversHint") : t("ui.uploadADriverPackageToGetStarted")}
                action={
                  debouncedSearch ? (
                    <Button variant="outline" onClick={() => { setSearch(""); setPage(0); }}>
                      {t("search.clear")}
                    </Button>
                  ) : (
                    <Button asChild variant="outline">
                      <Link to="/drivers/new">{t("ui.uploadYourFirstDriver")}</Link>
                    </Button>
                  )
                }
              />
            }
          />
          <Pagination {...query.data} onPage={setPage} />
          </>
        )}
      </Card>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("ui.deleteDriverPackageQuestion")}
        description={t("drivers.deleteDescription", {name: deleting?.name ?? t("ui.thisDriver")})}
        label={t("ui.deleteDriver")}
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
