import { Eye, Trash2 } from "lucide-react";
import { ResourceAction } from "@/components/resource-action";
import { t } from "i18next";
import type { ColumnDef } from "@tanstack/react-table";
import type { Run } from "@/types/api";
import { formatDateTime, formatDuration, formatNumber } from "@/lib/format";
import { isTerminal } from "@/lib/status";
import { runTitle } from "@/lib/presentation";
import { RunIdentityCell, RunStatusCell, RunResultSummary } from "./run-cells";
import "./run-table.scss";

const identity: ColumnDef<Run> = {
  id: "record.taskName",
  header: () => t("record.taskName"),
  cell: ({ row }) => <RunIdentityCell run={row.original} />,
};
const status: ColumnDef<Run> = {
  id: "ui.status",
  header: () => t("ui.status"),
  cell: ({ row }) => <RunStatusCell run={row.original} />,
};
const connection: ColumnDef<Run> = {
  id: "ui.connection",
  header: () => t("ui.connection"),
  cell: ({ row }) => <div className="run-cell-stack">
    <span className="run-cell-primary">{row.original.connection.name}</span>
    <span className="run-cell-secondary">{row.original.connection.databaseType}</span>
  </div>,
};
const driver: ColumnDef<Run> = {
  id: "ui.driver",
  header: () => t("ui.driver"),
  cell: ({ row }) => <div className="run-cell-stack">
    <span className="run-cell-primary">{row.original.driver.name}</span>
    <span className="run-cell-secondary">{row.original.driver.version}</span>
  </div>,
};
const progress: ColumnDef<Run> = {
  id: "ui.progress",
  header: () => t("ui.progress"),
  cell: ({ row }) => <span className="run-cell-number">
    {formatNumber(row.original.completedCases)} / {formatNumber(row.original.totalCases)}
  </span>,
};
const results: ColumnDef<Run> = {
  id: "ui.results",
  header: () => t("ui.results"),
  cell: ({ row }) => <RunResultSummary run={row.original} />,
};
const duration: ColumnDef<Run> = {
  id: "ui.duration",
  header: () => t("ui.duration"),
  cell: ({ row }) => <span className="run-cell-number">{formatDuration(row.original.durationMs)}</span>,
};
const started: ColumnDef<Run> = {
  id: "ui.started",
  header: () => t("ui.started"),
  cell: ({ row }) => <div className="run-cell-stack">
    <span className="run-cell-secondary run-cell-date">{formatDateTime(row.original.startedAt ?? row.original.createdAt)}</span>
    {!row.original.startedAt ? <span className="run-cell-secondary">{t("ui.created")}</span> : null}
  </div>,
};

const details: ColumnDef<Run> = {
  id: "details",
  header: () => t("ui.actions"),
  cell: ({ row }) => <ResourceAction label={t("record.viewDetails")} icon={Eye} href={`/runs/${row.original.id}`} />,
};

const compactRunColumns: ColumnDef<Run>[] = [
  identity,
  status,
  connection,
  progress,
  results,
];

const historyRunColumns: ColumnDef<Run>[] = [
  identity,
  status,
  connection,
  driver,
  progress,
  results,
  duration,
  started,
  details,
];

export function getRunColumns({
  compact = false,
  onDelete,
  deletingId,
}: {
  compact?: boolean;
  onDelete?: (run: Run) => void;
  deletingId?: string | null;
} = {}): ColumnDef<Run>[] {
  if (compact) return compactRunColumns;
  if (!onDelete) return historyRunColumns;
  const actions: ColumnDef<Run> = {
    id: "details",
    header: () => t("ui.actions"),
    cell: ({ row }) => {
      const run = row.original;
      const terminal = isTerminal(run.status);
      const pending = deletingId === run.id;
      return (
        <div className="run-row-actions">
          <ResourceAction label={t("record.viewDetails")} icon={Eye} href={`/runs/${run.id}`} />
          <ResourceAction
            icon={Trash2}
            danger
            label={t("common.deleteName", { name: runTitle(run) })}
            pending={pending}
            disabled={!terminal || Boolean(deletingId)}
            reason={terminal ? t("ui.pleaseWait") : t("run.activeCannotDelete")}
            onClick={() => onDelete(run)}
          />
        </div>
      );
    },
  };
  return [...historyRunColumns.slice(0, -1), actions];
}
