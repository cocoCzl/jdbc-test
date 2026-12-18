import { useTranslation } from "react-i18next";
import type { Connection } from "@/types/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/common";
import { connectionPresentation } from "@/lib/status";
import { formatDateTime } from "@/lib/format";

export function ConnectionSavedSummary({
  connection,
  onDelete,
}: {
  connection: Connection;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Card as="section" className="flex flex-wrap items-center justify-between gap-4">
      <div className="space-y-2 text-sm">
        <h2 className="font-medium">{t("ui.savedConnection")}</h2>
        {connection.lastConnectionTestStatus ? (
          <StatusBadge {...connectionPresentation[connection.lastConnectionTestStatus]} />
        ) : (
          <p className="text-muted-foreground">{t("ui.notTestedYet")}</p>
        )}
        <p className="text-xs text-muted-foreground">
          {t("ui.lastTest")}
          {formatDateTime(connection.lastConnectionTestAt)} {t("ui.updatedInline")}
          {formatDateTime(connection.updatedAt)}
        </p>
      </div>
      <Button type="button" variant="destructive" onClick={onDelete}>
        {t("ui.deleteConnection")}
      </Button>
    </Card>
  );
}
