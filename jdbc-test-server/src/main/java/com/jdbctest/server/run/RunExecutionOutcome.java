package com.jdbctest.server.run;

import tools.jackson.databind.ObjectMapper;

/**
 * Read-only interpretation; original status and report evidence are never rewritten.
 */
final class RunExecutionOutcome {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private RunExecutionOutcome() {
    }

    static boolean historicalCaseFailure(TestRunView run, ExecutionAccounting accounting) {
        return run.getStatus() == TestRunStatus.FAILED
            && run.isWorkerReportValidated()
            && "TEST_FAILURE".equals(run.getWorkerTerminationReason())
            && ("TEST_FAILURE".equals(run.getFailureReason())
            || "WORKER_EXECUTION_FAILED".equals(run.getFailureReason()))
            && Integer.valueOf(2).equals(run.getEvidenceVersion())
            && (run.getWorkerExitCode() == null || run.getWorkerExitCode() == 4)
            // Protocol 2 TEST_FAILURE alone did not prove cleanup succeeded. Check persisted evidence flags.
            && run.isCleanupSucceeded()
            && run.isExecutionIssuesEmpty()
            && accounting != null
            && accounting.selected() > 0
            && accounting.started() > 0
            && accounting.selected() == run.getTotalCases()
            && accounting.completed() == accounting.selected()
            && accounting.notRun() == 0
            && accounting.incomplete() == 0
            && run.getFailed() + accounting.aborted() > 0;
    }

    static tools.jackson.databind.JsonNode evidence(String value) {
        try {
            return value == null ? MAPPER.nullNode() : MAPPER.readTree(value);
        } catch (tools.jackson.core.JacksonException exception) {
            return MAPPER.nullNode();
        }
    }

    static String of(TestRunView run, ExecutionAccounting accounting) {
        return of(run.getStatus(), historicalCaseFailure(run, accounting));
    }

    static String of(TestRunStatus status, boolean historicalCaseFailure) {
        if (status == TestRunStatus.SUCCEEDED || historicalCaseFailure) {
            return "COMPLETED";
        }
        return switch (status) {
            case QUEUED -> "WAITING";
            case PREPARING, PROBING, RUNNING, GENERATING_REPORT -> "IN_PROGRESS";
            case CANCELLED -> "CANCELLED";
            default -> "ABNORMAL";
        };
    }
}
