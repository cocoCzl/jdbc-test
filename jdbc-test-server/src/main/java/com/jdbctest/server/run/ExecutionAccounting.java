package com.jdbctest.server.run;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

public record ExecutionAccounting(int selected, int started, int completed, int passed, int failed,
    int skipped, int aborted, int pending, int running, int notRun,
    int incomplete,
    List<Scenario> scenarios) {

    public record Scenario(String scenarioId, String moduleId, String state, Instant startedAt,
        Instant finishedAt, String notExecutedReason) {

    }

    static ExecutionAccounting of(TestRunView run,
        List<TestRunSelectedScenarioEntity> selection) {
        if (!Integer.valueOf(2).equals(run.getEvidenceVersion())) {
            return null;
        }
        boolean terminal = TestRunStateTransitions.terminal(run.getStatus());
        String notExecutedReason = terminal
            ? (run.getFailureReason() == null ? "CONTAINER_OR_EXECUTION_FAILURE"
            : run.getFailureReason())
            : null;
        List<Scenario> rows = new ArrayList<>(selection.size());
        int started = 0;
        int pending = 0;
        int running = 0;
        int notRun = 0;
        int incomplete = 0;
        for (TestRunSelectedScenarioEntity item : selection) {
            Instant startedAt = item.getExecutionStartedAt();
            if (startedAt != null) {
                started++;
            }
            String resultStatus = item.getResultStatus();
            String state;
            if (resultStatus != null) {
                state = resultStatus;
            } else if (startedAt != null) {
                if (terminal) {
                    state = "INCOMPLETE";
                    incomplete++;
                } else {
                    state = "RUNNING";
                    running++;
                }
            } else {
                if (terminal) {
                    state = "NOT_RUN";
                    notRun++;
                } else {
                    state = "PENDING";
                    pending++;
                }
            }
            rows.add(new Scenario(item.getScenarioId(), item.getModuleId(), state, startedAt,
                item.getExecutionFinishedAt(), resultStatus == null ? notExecutedReason : null));
        }
        return new ExecutionAccounting(rows.size(), started, run.getCompletedCases(),
            run.getPassed(), run.getFailed(), run.getSkipped(),
            run.getCompletedCases() - run.getPassed() - run.getFailed() - run.getSkipped(),
            pending, running, notRun, incomplete, List.copyOf(rows));
    }

    static ExecutionAccounting summary(TestRunView run,
        List<TestRunSelectedScenarioRepository.SelectionCounts> rows) {
        if (!Integer.valueOf(2).equals(run.getEvidenceVersion())) {
            return null;
        }
        long total = 0;
        long started = 0;
        long pending = 0;
        long running = 0;
        for (TestRunSelectedScenarioRepository.SelectionCounts row : rows) {
            total += row.getTotal();
            started += row.getStarted();
            pending += row.getPending();
            running += row.getRunning();
        }
        boolean terminal = TestRunStateTransitions.terminal(run.getStatus());
        return new ExecutionAccounting((int) total, (int) started, run.getCompletedCases(),
            run.getPassed(), run.getFailed(), run.getSkipped(),
            run.getCompletedCases() - run.getPassed() - run.getFailed() - run.getSkipped(),
            terminal ? 0 : (int) pending, terminal ? 0 : (int) running,
            terminal ? (int) pending : 0, terminal ? (int) running : 0, List.of());
    }
}
