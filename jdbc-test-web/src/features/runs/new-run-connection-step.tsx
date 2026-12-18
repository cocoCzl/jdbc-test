import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { Adapter, Connection, Page } from "@/types/api";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/data-table";
import { EmptyState, ErrorState, Field } from "@/components/common";
import { plural } from "@/lib/format";
import { ConnectionChoiceList } from "./connection-choice-list";

export function NewRunConnectionStep({
  connections,
  adapters,
  adaptersError,
  onRetryAdapters,
  adapterFilter,
  onAdapterFilterChange,
  onPageChange,
  chosen,
  chosenAdapter,
  outsideFilter,
  onSelect,
}: {
  connections: Page<Connection>;
  adapters: Adapter[] | undefined;
  adaptersError: Error | null;
  onRetryAdapters: () => void;
  adapterFilter: string;
  onAdapterFilterChange: (value: string) => void;
  onPageChange: (page: number) => void;
  chosen: Connection | null;
  chosenAdapter: Adapter | undefined;
  outsideFilter: boolean;
  onSelect: (connection: Connection) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="run-connection-toolbar">
        <div className="flex min-w-0 flex-wrap items-baseline gap-2">
          <h2 className="text-lg font-semibold">{t("ui.chooseAConnection")}</h2>
          <span className="text-xs text-muted-foreground">
            {plural(connections.totalElements, "record")}
          </span>
        </div>
        <div className="run-connection-filter">
          <Field id="run-adapter-filter" label={t("adapter.filter")}>
            <Select
              id="run-adapter-filter"
              value={adapterFilter}
              disabled={!adapters}
              onValueChange={onAdapterFilterChange}
            >
              <option value="">{t("adapter.all")}</option>
              {adapters?.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
      {adaptersError ? (
        <ErrorState error={adaptersError} retry={onRetryAdapters} />
      ) : null}
      {outsideFilter && chosen ? (
        <div
          id="selected-outside-filter"
          className="mb-4 rounded-xl border border-warning/30 p-4 text-sm"
          role="status"
        >
          <p>{t("adapter.selectedOutsideFilter", { name: chosen.name })}</p>
          {connections.items.length ? (
            <Button variant="ghost" onClick={() => onAdapterFilterChange("")}>
              {t("adapter.clearFilter")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {connections.items.length ? (
        <ConnectionChoiceList
          items={connections.items}
          selectedId={chosen?.id}
          onSelect={onSelect}
        />
      ) : (
        <EmptyState
          compact
          title={t(
            adapterFilter
              ? "adapter.noMatchingConnections"
              : "ui.noConnectionsYet",
          )}
          description={t(
            adapterFilter
              ? "wizard.noFilterResultsHint"
              : "ui.addATargetDatabaseConnectionFirst",
          )}
          action={
            adapterFilter ? (
              <Button variant="outline" onClick={() => onAdapterFilterChange("")}>
                {t("adapter.clearFilter")}
              </Button>
            ) : (
              <Button asChild>
                <Link to="/connections/new">{t("ui.addConnection")}</Link>
              </Button>
            )
          }
        />
      )}
      {connections.items.length && connections.totalPages > 1 ? (
        <Pagination {...connections} onPage={onPageChange} />
      ) : null}
      {chosen && adapters && !chosenAdapter ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t("adapter.legacyConnection")}
        </p>
      ) : null}
    </>
  );
}
