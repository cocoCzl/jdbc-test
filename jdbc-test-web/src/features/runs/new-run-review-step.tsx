import { useTranslation } from "react-i18next";
import { ShieldAlert } from "lucide-react";
import type {
  Adapter,
  CatalogScenario,
  Connection,
  Driver,
  DriverSummary,
} from "@/types/api";
import type { RunPasswordMode } from "./run-password";
import { missingPrerequisites } from "./test-selection-state";
import { JdbcUrl } from "@/components/jdbc-url";
import { Field } from "@/components/common";
import { profileName } from "@/lib/presentation";
import { plural, shortId } from "@/lib/format";

export function NewRunReviewStep({
  runName,
  nameValid,
  onNameChange,
  chosen,
  chosenAdapter,
  chosenDriver,
  driverDetail,
  passwordMode,
  passwordReady,
  profile,
  selectionCount,
  excludedCount,
  totalCatalogScenarios,
  unmet,
  consent,
  onConsentChange,
}: {
  runName: string;
  nameValid: boolean;
  onNameChange: (value: string) => void;
  chosen: Connection | null;
  chosenAdapter: Adapter | undefined;
  chosenDriver: DriverSummary | null;
  driverDetail: Driver | undefined;
  passwordMode: RunPasswordMode;
  passwordReady: boolean;
  profile: "FULL" | "CUSTOM";
  selectionCount: number;
  excludedCount: number;
  totalCatalogScenarios: number;
  unmet: CatalogScenario[];
  consent: boolean;
  onConsentChange: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <h2 className="mb-3 text-lg font-semibold">{t("ui.reviewBeforeYouRun")}</h2>
      <div className="mb-5 max-w-2xl">
        <Field
          id="run-name"
          label={t("record.taskName")}
          required
          maxLength={200}
          value={runName}
          onChange={(event) => onNameChange(event.target.value)}
          error={!nameValid ? t("record.nameRequired") : undefined}
        />
      </div>
      <div className="grid min-w-0 gap-5 md:grid-cols-3 [&>div]:min-w-0">
        <div>
          <p className="eyebrow">{t("ui.targetConnection")}</p>
          <p className="mt-3 break-words font-semibold">{chosen?.name}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("ui.databaseLabel")}
            {chosen?.databaseType} {t("ui.adapterInline")} {chosen?.adapterId}
          </p>
          {chosen ? (
            <div className="mt-2">
              <JdbcUrl value={chosen.jdbcUrl} />
            </div>
          ) : null}
          <p className="mt-2 text-sm">
            {t("ui.authorizedTestScope")} {chosen?.executionDatabase || "—"} /{" "}
            {chosen?.executionSchema || "—"}
          </p>
          <p className="mt-2 text-sm">
            {t("ui.passwordForThisRun")}: {t(`runPassword.${passwordMode}`)}
          </p>
          <p className="mt-2 text-sm">
            {t("connection.sqlDialect")}:{" "}
            {chosen?.sqlDialect ?? chosenAdapter?.dialect ?? "—"}
          </p>
        </div>
        <div>
          <p className="eyebrow">{t("ui.driverPackage")}</p>
          <p className="mt-3 break-words font-semibold">{chosenDriver?.name}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {chosenDriver?.vendor} · {chosenDriver?.version}
          </p>
          <p className="mt-2 font-mono text-xs">
            {t("ui.fingerprint")}{" "}
            {shortId(driverDetail?.packageFingerprint ?? null)}
          </p>
        </div>
        <div>
          <p className="eyebrow">{t("ui.selection")}</p>
          <p className="mt-3 break-words font-semibold">
            {profileName(profile)} · {plural(selectionCount, "scenario")}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("selection.review", {
              selected: selectionCount,
              excluded: excludedCount,
              total: totalCatalogScenarios,
            })}
          </p>
        </div>
      </div>
      <div className="my-4 text-sm" role="status">
        <p>{t("selection.conditions", { count: unmet.length })}</p>
        {unmet.length ? (
          <details className="mt-2">
            <summary>{t("selection.showConditions")}</summary>
            <ul className="mt-2 max-h-48 overflow-auto">
              {unmet.map((item) => (
                <li key={item.id} className="break-words font-mono text-xs">
                  {item.id}:{" "}
                  {missingPrerequisites(item, driverDetail?.dataSources).join(", ")}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      <div className="mt-4 rounded-xl border border-warning/30 bg-warning/5 p-4">
        <h3 className="flex items-center gap-2 font-semibold text-warning">
          <ShieldAlert className="size-5" />
          {t("ui.destructiveTestWarning")}
        </h3>
        <p className="mt-3 text-sm leading-relaxed">
          {t("ui.useADedicatedTestDatabaseOrNamespace")}
        </p>
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-primary"
            checked={consent}
            onChange={(event) => onConsentChange(event.target.checked)}
          />
          {t("ui.iUnderstandThatTheseJDBCTestsMay")}
        </label>
      </div>
      {!passwordReady ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {t("ui.reEnterTheTemporaryPasswordInThe")}
        </p>
      ) : null}
    </>
  );
}
