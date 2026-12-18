import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { runsKeys } from "@/api/runs";
import { isTerminal, runPresentation } from "@/lib/status";
import type { Run, RunStatus } from "@/types/api";
const eventNames = [
  "run.snapshot",
  "run.status",
  "module.started",
  "case.started",
  "case.finished",
  "run.progress",
  "run.issue",
  "run.cleanup",
  "run.finished",
  "run.failed",
  "run.cancelled",
];
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function status(value: unknown): value is RunStatus {
  return typeof value === "string" && Object.hasOwn(runPresentation, value);
}
export type RunEventsState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "disconnected"
  | "closed";

const RESULTS_THROTTLE_MS = 1500;

export function useRunEvents(id: string, run: Run | undefined): RunEventsState {
  const client = useQueryClient();
  const enabled = !!run && !isTerminal(run.status);
  const [state, setState] = useState<{
    id: string;
    connection: Exclude<RunEventsState, "closed">;
  }>({ id, connection: "connecting" });
  useEffect(() => {
    if (!enabled) return;
    const source = new EventSource(
      `${import.meta.env.VITE_API_BASE_URL ?? "/api"}/runs/${id}/events`,
    );
    const closedReadyState =
      typeof EventSource !== "undefined" && typeof EventSource.CLOSED === "number"
        ? EventSource.CLOSED
        : 2;
    source.onopen = () => setState({ id, connection: "live" });
    source.onerror = () =>
      setState({
        id,
        connection:
          source.readyState === closedReadyState ? "disconnected" : "reconnecting",
      });
    let lastSequence = -1;
    let lastResultsInvalidatedAt = 0;
    let resultsTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleResultsInvalidation = () => {
      const now = Date.now();
      const elapsed = now - lastResultsInvalidatedAt;
      if (elapsed >= RESULTS_THROTTLE_MS) {
        if (resultsTimer !== null) {
          clearTimeout(resultsTimer);
          resultsTimer = null;
        }
        lastResultsInvalidatedAt = now;
        void client.invalidateQueries({ queryKey: runsKeys.results(id) });
        return;
      }
      if (resultsTimer === null) {
        resultsTimer = setTimeout(() => {
          resultsTimer = null;
          lastResultsInvalidatedAt = Date.now();
          void client.invalidateQueries({ queryKey: runsKeys.results(id) });
        }, RESULTS_THROTTLE_MS - elapsed);
      }
    };
    const receive = (event: MessageEvent<string>) => {
      let data: unknown;
      try {
        data = JSON.parse(event.data);
      } catch {
        void client.invalidateQueries({ queryKey: runsKeys.detail(id) });
        return;
      }
      if (
        !record(data) ||
        (data.runId !== undefined && data.runId !== id) ||
        (data.id !== undefined && data.id !== id)
      )
        return;
      const body = data;
      if (typeof body.eventSequence === "number") {
        const latestSequence = Math.max(lastSequence,
          client.getQueryData<Run>(runsKeys.detail(id))?.eventSequence ?? -1);
        if (body.eventSequence < latestSequence || (body.eventSequence === latestSequence && event.type !== "run.snapshot")) return;
        lastSequence = body.eventSequence;
      }
      const runStatus = event.type === "run.status" && status(body.status)
        ? body.status : undefined;
      const terminalStatus =
        event.type === "run.finished"
          ? "SUCCEEDED"
          : event.type === "run.failed"
            ? "FAILED"
            : event.type === "run.cancelled"
              ? "CANCELLED"
              : undefined;
      client.setQueryData<Run>(runsKeys.detail(id), (previous) => {
        if (!previous || isTerminal(previous.status)) return previous;
        if (event.type === "run.snapshot") {
          if (body.id !== id || !status(body.status)) return previous;
          return {
            ...previous,
            ...Object.fromEntries(
              [...Object.keys(previous), "eventSequence", "accounting", "executionScope", "executionIssues", "cleanupEvidence", "workerTerminationReason", "workerReportValidated", "sqlDialect", "name", "executionOutcome", "historicalOutcome", "workerArtifactSha256", "workerExitCode", "workerFinalEvent"]
                .filter((key) => key in body)
                .map((key) => [key, body[key]]),
            ),
          } as Run;
        }
        const next = { ...previous };
        if (typeof body.eventSequence === "number") next.eventSequence = body.eventSequence;
        if (body.accounting && typeof body.accounting === "object")
          next.accounting = body.accounting as Run["accounting"];
        if (event.type === "run.cleanup" && record(body.cleanupEvidence))
          next.cleanupEvidence = body.cleanupEvidence as unknown as Run["cleanupEvidence"];
        if (event.type === "run.issue") next.executionIssues = [...(previous.executionIssues ?? []), body];
        if (runStatus) next.status = runStatus;
        if (terminalStatus) next.status = terminalStatus;
        for (const key of [
          "completedCases",
          "totalCases",
          "passed",
          "failed",
          "skipped",
        ] as const)
          if (typeof body[key] === "number" && Number.isFinite(body[key]))
            next[key] = body[key];
        if (
          event.type === "module.started" &&
          typeof body.moduleId === "string"
        )
          next.currentModule = body.moduleId;
        if (
          event.type === "case.started" &&
          typeof body.scenarioId === "string"
        )
          next.currentTestCase = body.scenarioId;
        if (typeof body.reason === "string") next.failureReason = body.reason;
        if (isTerminal(next.status)) {
          next.currentModule = null;
          next.currentTestCase = null;
        }
        return next;
      });
      if (event.type === "case.finished")
        scheduleResultsInvalidation();
      if (terminalStatus || (runStatus && isTerminal(runStatus)) ||
        (event.type === "run.snapshot" && status(body.status) && isTerminal(body.status))) {
        if (resultsTimer !== null) {
          clearTimeout(resultsTimer);
          resultsTimer = null;
        }
        source.close();
        void client.invalidateQueries({ queryKey: runsKeys.all });
      }
    };
    for (const name of eventNames)
      source.addEventListener(name, receive as EventListener);
    return () => {
      if (resultsTimer !== null) clearTimeout(resultsTimer);
      for (const name of eventNames)
        source.removeEventListener(name, receive as EventListener);
      source.close();
    };
  }, [client, enabled, id]);
  if (!enabled) return "closed";
  return state.id === id ? state.connection : "connecting";
}
