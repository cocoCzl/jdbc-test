import { useMemo } from "react";
import type { CleanupEvidence as Evidence } from "@/types/api";
import { useTranslation } from "react-i18next";
import { formatNumber } from "@/lib/format";

export function CleanupEvidence({ evidence }: { evidence?: Evidence }) {
  const { t } = useTranslation();
  const status = evidence?.status ?? "UNKNOWN";
  const retainedObjects = evidence?.retainedObjects;
  const retainedJson = useMemo(
    () => retainedObjects?.length ? JSON.stringify(retainedObjects, null, 2) : "",
    [retainedObjects],
  );
  const urgent = status === "FAILED" || !!retainedJson;
  return <div role={urgent ? "alert" : undefined} className={`cleanup-evidence my-4 text-sm cleanup-${status}`}>
    <p>{t("cleanup.label")}: {t(`cleanup.${status}`, { defaultValue: status })}</p>
    {evidence?.attempted != null ? <p>{t("cleanup.counts", {
      attempted: formatNumber(evidence.attempted), deleted: formatNumber(evidence.confirmedDeleted ?? 0),
    })}</p> : null}
    {retainedJson ? <details className="w-full min-w-0">
      <summary className="cursor-pointer">{t("cleanup.retained")}</summary>
      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all">{retainedJson}</pre>
    </details> : null}
  </div>;
}
