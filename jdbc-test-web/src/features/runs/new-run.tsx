import { RunPassword, type RunPasswordMode } from "./run-password";
import { TestSelection } from "./test-selection";
import {
  useTestSelection,
  missingPrerequisites,
  type InitialSelectionPreset,
} from "./test-selection-state";
import { NewRunConnectionStep } from "./new-run-connection-step";
import { NewRunReviewStep } from "./new-run-review-step";
import { Card } from "@/components/ui/card";
import { adaptersApi, adapterKeys } from "@/api/adapters";
import { runSelectionName, runTitle } from "@/lib/presentation";
import { t } from "i18next";
import { useTranslation } from "react-i18next";
import { useMemo, useRef, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Check, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { connectionsApi, connectionsKeys } from "@/api/connections";
import { driversApi, driversKeys } from "@/api/drivers";
import { catalogApi, catalogKeys } from "@/api/catalog";
import { runsApi, runsKeys } from "@/api/runs";
import type { Connection, DriverSummary } from "@/types/api";
import { DriverSelect } from "@/features/drivers/driver-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ErrorState,
  FormError,
  Loading,
  PageHeader,
  PendingPage,
} from "@/components/common";
import { formatDateTime, plural } from "@/lib/format";
import { cn } from "@/lib/utils";
export default function NewRun() {
  useTranslation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [search] = useSearchParams();
  const presetId = search.get("connectionId");
  const fromRunId = search.get("fromRun");
  const onlyFailed = search.get("onlyFailed") === "true";
  const [step, setStep] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [nameTime] = useState(() => new Date().toISOString());
  const [page, setPage] = useState(0);
  const [adapterFilter, setAdapterFilter] = useState("");
  const [connection, setConnection] = useState<Connection | null>(null);
  const [driver, setDriver] = useState<DriverSummary | null>(null);
  const [budgetOverride, setBudgetOverride] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [credentials, setCredentials] = useState<{
    connectionId: string; mode: RunPasswordMode; password: string;
  } | null>(null);
  const [error, setError] = useState<string | Error | null>(null);
  const submitting = useRef(false);
  const params = { page, size: 12, sort: "name,asc", adapterId: adapterFilter || undefined };
  const sourceRun = useQuery({
    queryKey: runsKeys.detail(fromRunId ?? ""),
    queryFn: ({ signal }) => runsApi.get(fromRunId!, signal),
    enabled: !!fromRunId,
    retry: false,
  });
  const sourceReport = useQuery({
    queryKey: runsKeys.report(fromRunId ?? ""),
    queryFn: ({ signal }) => runsApi.report(fromRunId!, signal),
    enabled: !!fromRunId && onlyFailed,
    retry: false,
  });
  const adapters = useQuery({
    queryKey: adapterKeys.all,
    queryFn: ({ signal }) => adaptersApi.list(signal),
    staleTime: 300_000,
  });
  const connections = useQuery({
    queryKey: connectionsKeys.list(params),
    queryFn: ({ signal }) => connectionsApi.list(params, signal),
  });
  const effectiveConnectionId = presetId ?? sourceRun.data?.connection.id ?? null;
  const preset = useQuery({
    queryKey: connectionsKeys.detail(effectiveConnectionId ?? ""),
    queryFn: ({ signal }) => connectionsApi.get(effectiveConnectionId!, signal),
    enabled: !!effectiveConnectionId,
    retry: false,
  });
  const sourceDriverId = fromRunId ? sourceRun.data?.driver.id ?? null : null;
  const presetDriver = useQuery({
    queryKey: driversKeys.detail(sourceDriverId ?? ""),
    queryFn: ({ signal }) => driversApi.get(sourceDriverId!, signal),
    enabled: !!sourceDriverId,
    retry: false,
  });
  const chosen = connection ?? preset.data ?? null;
  const useSourceDriver = !connection && !!presetDriver.data;
  const chosenDriver = driver ?? (useSourceDriver ? presetDriver.data : null) ?? chosen?.defaultDriver ?? null;
  const catalog = useQuery({
    queryKey: catalogKeys.target(chosen?.id ?? "", chosen?.adapterId ?? "", chosenDriver?.id ?? ""),
    queryFn: ({ signal }) => catalogApi.get(signal, chosen?.adapterId),
    enabled: !!chosen && !!chosenDriver,
    staleTime: 300_000,
  });
  const sourceRunData = sourceRun.data;
  const reportFailures = sourceReport.data?.failures;
  const failedScenarioIds = useMemo(() => {
    if (!onlyFailed || !reportFailures?.length) return [];
    const actionable = reportFailures
      .filter((item) => item.executionEvidence?.conclusion !== "UNSUPPORTED_ALLOWED")
      .map((item) => item.scenarioId);
    const ids = actionable.length ? actionable : reportFailures.map((item) => item.scenarioId);
    return [...new Set(ids)];
  }, [onlyFailed, reportFailures]);
  const initialSelection = useMemo<InitialSelectionPreset | undefined>(() => {
    if (!fromRunId || !sourceRunData) return undefined;
    if (onlyFailed) {
      return {
        key: `${sourceRunData.id}:failed:${chosen?.adapterId ?? ""}`,
        scenarios: failedScenarioIds.length ? failedScenarioIds : undefined,
      };
    }
    const accountingScenarios = sourceRunData.accounting?.scenarios?.map((item) => item.scenarioId);
    const included = accountingScenarios?.length
      ? accountingScenarios
      : sourceRunData.selectionSnapshot?.includeScenarios;
    const excluded = sourceRunData.selectionSnapshot?.userExcluded;
    return {
      key: `${sourceRunData.id}:${chosen?.adapterId ?? ""}`,
      scenarios: included?.length ? included : undefined,
      excluded: !included?.length && excluded?.length ? excluded : undefined,
    };
  }, [fromRunId, sourceRunData, onlyFailed, failedScenarioIds, chosen?.adapterId]);
  const selection = useTestSelection(catalog.data, initialSelection);
  const selectedIds = useMemo(() => [...selection.selected], [selection.selected]);
  const selectionCount = selectedIds.length;
  const excludedIds = useMemo(
    () =>
      catalog.data?.scenarios
        .filter((item) => !selection.selected.has(item.id))
        .map((item) => item.id) ?? [],
    [catalog.data, selection.selected],
  );
  const profile = excludedIds.length ? "CUSTOM" : "FULL";
  const runName = name ?? `${chosen?.name ?? ""} · ${runSelectionName({profile, selectedModules: []})} · ${formatDateTime(nameTime)}`;
  const nameValid = runName.trim().length > 0 && runName.trim().length <= 200;
  const sourceBudgetMs = sourceRunData?.selectionSnapshot?.budgetMs;
  const defaultBudget = sourceBudgetMs && sourceBudgetMs >= 60_000 && sourceBudgetMs <= 7_200_000
    ? String(Math.round(sourceBudgetMs / 1000))
    : "1800";
  const budgetDraft = budgetOverride ?? defaultBudget;
  const trimmedBudget = budgetDraft.trim();
  const budgetSeconds = /^\d+$/.test(trimmedBudget) ? Number(trimmedBudget) : Number.NaN;
  const budgetValid = Number.isInteger(budgetSeconds) && budgetSeconds >= 60 && budgetSeconds <= 7200;
  const outsideFilter = !!chosen && !!adapterFilter && chosen.adapterId !== adapterFilter;
  const chosenAdapter = adapters.data?.find((item) => item.id === chosen?.adapterId);
  const driverDetail = useQuery({
    queryKey: driversKeys.detail(chosenDriver?.id ?? ""),
    queryFn: ({ signal }) => driversApi.get(chosenDriver!.id, signal),
    enabled: !!chosenDriver,
  });
  // Scope transient credentials to their connection, including asynchronously loaded presets.
  const currentCredentials = credentials?.connectionId === chosen?.id ? credentials : null;
  const requestedPasswordMode = currentCredentials?.mode;
  const passwordMode = requestedPasswordMode === "saved" && !chosen?.hasSavedPassword
    ? "other" : requestedPasswordMode ?? (chosen?.hasSavedPassword ? "saved" : "other");
  const password = currentCredentials?.password ?? "";
  const passwordReady = passwordMode === "saved" ? !!chosen?.hasSavedPassword
    : passwordMode === "empty" || password.length > 0;
  const create = useMutation({
    mutationFn: () =>
      runsApi.create({
        name: runName.trim(),
        connectionId: chosen!.id,
        driverId: chosenDriver!.id,
        profile,
        modules: [],
        includeScenarios: selectedIds,
        excludeScenarios: excludedIds,
        catalogVersion: catalog.data?.catalogVersion,
        expectedAdapterFingerprint: chosenAdapter?.fingerprint ?? undefined,
        budgetSeconds,
        destructiveConsent: consent,
        ...(passwordMode === "empty" ? { password: "" } : passwordMode === "other" ? { password } : {}),
      }),
    onSuccess: (run) => {
      toast.success(t("ui.runQueued"));
      void client.invalidateQueries({ queryKey: runsKeys.all });
      client.setQueryData(runsKeys.detail(run.id), run);
      navigate(`/runs/${run.id}`);
    },
    onError: (failure) => {
      submitting.current = false;
      setError(failure instanceof Error ? failure : new Error());
    },
    onSettled: () => { setCredentials(previous => previous ? { ...previous, password: "" } : null); },
  });
  const unmet = useMemo(
    () =>
      step === 3 && catalog.data
        ? catalog.data.scenarios.filter(
            (item) =>
              selection.selected.has(item.id) &&
              missingPrerequisites(item, driverDetail.data?.dataSources).length > 0,
          )
        : [],
    [step, catalog.data, selection.selected, driverDetail.data?.dataSources],
  );
  if (
    connections.isPending ||
    (presetId && preset.isPending) ||
    (fromRunId && sourceRun.isPending) ||
    (fromRunId && onlyFailed && sourceReport.isPending) ||
    (fromRunId && effectiveConnectionId && preset.isPending)
  )
    return <PendingPage title={t("ui.newTestRun")} />;
  if (
    !connections.data ||
    (presetId && preset.isError && !preset.data) ||
    (fromRunId && sourceRun.isError && !sourceRun.data) ||
    (fromRunId && onlyFailed && sourceReport.isError && !sourceReport.data)
  )
    return (
      <PendingPage title={t("ui.newTestRun")}
        error={connections.error ?? preset.error ?? sourceRun.error ?? sourceReport.error}
        retry={() => {
          void catalog.refetch();
          void connections.refetch();
          if (effectiveConnectionId) void preset.refetch();
          if (fromRunId) void sourceRun.refetch();
          if (fromRunId && onlyFailed) void sourceReport.refetch();
        }}
      />
    );
  const continueAllowed =
    step === 0
      ? !!chosen && !!chosenAdapter && !outsideFilter
      : step === 1
        ? chosenDriver?.status === "VALIDATED" && passwordReady
        : step === 2
          ? !!catalog.data && selectionCount > 0 && budgetValid
          : false;
  return (
    <div className="workspace-page">
      {connections.isError && connections.data ? <ErrorState error={connections.error} retry={() => void connections.refetch()} /> : null}
      {catalog.isError && catalog.data ? <ErrorState error={catalog.error} retry={() => void catalog.refetch()} /> : null}
      <PageHeader
        title={t("ui.newTestRun")}
        description={t("ui.chooseAConnectionAndDriverSelectTests")}
      />
      {fromRunId && sourceRunData ? (
        <div role="status" className="mb-4 rounded-xl border border-primary/25 bg-accent/50 px-4 py-3 text-sm">
          <p>
            {onlyFailed
              ? failedScenarioIds.length > 0
                ? t("run.rerunFailedBanner", {
                    count: failedScenarioIds.length,
                    name: runTitle(sourceRunData),
                  })
                : t("run.rerunFailedNone", { name: runTitle(sourceRunData) })
              : t("run.rerunBanner", { name: runTitle(sourceRunData) })}
          </p>
          {!presetId && effectiveConnectionId && preset.isError && !connection ? (
            <p className="mt-1 text-xs text-warning">{t("run.rerunMissingConnection")}</p>
          ) : null}
          {sourceDriverId && presetDriver.isError && !driver ? (
            <p className="mt-1 text-xs text-warning">{t("run.rerunMissingDriver")}</p>
          ) : null}
        </div>
      ) : null}
      <div className="wizard-steps" role="group" aria-label={t("wizard.steps")}>
        {[t("ui.connection"), t("ui.driver"), t("ui.testSelection"), t("ui.reviewConfirm")].map(
          (label, index) => (
            <button
              key={index}
              disabled={index > step}
              aria-current={index === step ? "step" : undefined}
              onClick={() => setStep(index)}
              className={cn(
                "wizard-step",
                index === step
                  ? "wizard-step-current"
                  : "border-border bg-card text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                  index === step ? "bg-primary text-primary-foreground" : "bg-secondary",
                )}
              >
                {index < step ? <Check className="size-4" /> : index + 1}
              </span>
              {label}
            </button>
          ),
        )}
      </div>
      <Card as="section" className="wizard-panel">
        <p className="eyebrow mb-2">{t("wizard.step", {step: step + 1})}</p>
        {step === 0 ? (
          <NewRunConnectionStep
            connections={connections.data}
            adapters={adapters.data}
            adaptersError={adapters.isError ? adapters.error : null}
            onRetryAdapters={() => void adapters.refetch()}
            adapterFilter={adapterFilter}
            onAdapterFilterChange={(value) => { setAdapterFilter(value); setPage(0); }}
            onPageChange={setPage}
            chosen={chosen}
            chosenAdapter={chosenAdapter}
            outsideFilter={outsideFilter}
            onSelect={item => { setConnection(item); setDriver(null); setCredentials(null); }}
          />
        ) : null}
        {step === 1 ? (
          <div className="wizard-driver-step">
            <h2 className="text-lg font-semibold">{t("ui.chooseAValidatedDriver")}</h2>
            <DriverSelect
              presentation="cards"
              value={chosenDriver?.id ?? ""}
              selected={chosenDriver}
              onChange={setDriver}
            />
            <p className="text-xs text-muted-foreground">{t("adapter.driverValidationBoundary")}</p>
            <RunPassword hasSavedPassword={!!chosen?.hasSavedPassword} mode={passwordMode} password={password}
              onModeChange={mode => setCredentials({ connectionId: chosen!.id, mode, password: "" })}
              onPasswordChange={value => setCredentials({ connectionId: chosen!.id, mode: "other", password: value })} />
          </div>
        ) : null}
        {step === 2 && !catalog.data ? (catalog.isError ? <ErrorState error={catalog.error} retry={() => void catalog.refetch()} /> : <Loading />) : null}
        {step === 2 && catalog.data ? (
          <>
            <h2 className="mb-3 text-lg font-semibold">
              {t("ui.defineYourTestSelection")}</h2>
            <TestSelection catalog={catalog.data} selected={selection.selected} onChange={selection.setSelected} />
            {selection.removed ? <p role="status" className="mt-3 text-sm">{t("selection.removed", { count: selection.removed })}</p> : null}
            <label className="mt-5 flex flex-wrap items-center gap-3 text-sm">{t("selection.budget")}
              <Input type="number" min={60} max={7200} step={1} value={budgetDraft}
                aria-invalid={!budgetValid}
                className="w-28"
                onChange={event => setBudgetOverride(event.target.value)} />
            </label>
            {!budgetValid ? <p role="alert" className="mt-2 text-xs text-destructive">{t("selection.budgetInvalid")}</p> : null}
            <p className="mt-2 text-xs text-muted-foreground">{t("selection.budgetHint")}</p>
            <p className="mt-5 text-sm font-semibold" aria-live="polite">
              {t("wizard.selectedCount", {countText: plural(selectionCount, "scenario")})}</p>
          </>
        ) : null}
        {step === 3 ? (
          <NewRunReviewStep
            runName={runName}
            nameValid={nameValid}
            onNameChange={setName}
            chosen={chosen}
            chosenAdapter={chosenAdapter}
            chosenDriver={chosenDriver}
            driverDetail={driverDetail.data}
            passwordMode={passwordMode}
            passwordReady={passwordReady}
            profile={profile}
            selectionCount={selectionCount}
            excludedCount={excludedIds.length}
            totalCatalogScenarios={catalog.data?.scenarios.length ?? 0}
            unmet={unmet}
            consent={consent}
            onConsentChange={setConsent}
          />
        ) : null}
      </Card>
      {error ? <div className="mt-3"><FormError message={error} /></div> : null}
      <div className="wizard-actions">
        <div className="wizard-back-selection flex min-w-0 flex-1 items-center gap-3">
        <Button
          variant="outline"
          disabled={step === 0 || create.isPending}
          onClick={() => setStep((previous) => previous - 1)}
        >
          {t("ui.back")}</Button>
        {step === 0 ? <p className="wizard-current-connection min-w-0 text-sm" aria-live="polite">
          <span className="text-muted-foreground">{t("ui.selectedConnection")} </span>
          <strong className="break-words">{chosen?.name ?? t("wizard.noConnectionSelected")}</strong>
        </p> : null}
        </div>
        {step < 3 ? (
          <div className="flex flex-wrap items-center justify-end gap-3">
          {!continueAllowed && !(step === 0 && outsideFilter) ? <p id="continue-reason" className="text-sm text-muted-foreground">
            {step === 0 ? t("ui.selectAConnectionToContinue") : step === 1 ? chosenDriver?.status !== "VALIDATED" ? t("ui.selectAValidatedDriverToContinue") : t("ui.enterThePasswordForThisRunTo") : !budgetValid ? t("selection.budgetInvalid") : t("ui.selectAtLeastOneModuleToContinue")}
          </p> : null}
          <Button aria-describedby={!continueAllowed ? step === 0 && outsideFilter ? "selected-outside-filter" : "continue-reason" : undefined}
            disabled={!continueAllowed}
            onClick={() => setStep((previous) => previous + 1)}
          >
            {step === 0 ? t("ui.nextChooseDriver") : step === 1 ? t("ui.nextSelectTests") : t("ui.nextReviewRun")}
            <ChevronRight />
          </Button>
          </div>
        ) : (
          <Button
            disabled={
              create.isPending ||
              !chosenAdapter ||
              !consent ||
              selectionCount === 0 ||
              !catalog.data ||
              !budgetValid ||
              !nameValid ||
              chosenDriver?.status !== "VALIDATED" ||
              (!passwordReady)
            }
            onClick={() => {
              if (submitting.current) return;
              // Mutation state updates after this event; guard a second click immediately.
              submitting.current = true;
              setError(null);
              create.mutate();
            }}
          >
            {create.isPending ? t("ui.creatingRun") : t("ui.startTestRun")}
          </Button>
        )}
      </div>
    </div>
  );
}
