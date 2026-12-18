package com.jdbctest.server.run;

import java.util.List;

public record RunComparisonResponse(
    TestRunResponse baseline,
    TestRunResponse candidate,
    EnvironmentComparison environment,
    Summary summary,
    List<CaseDiff> items) {

    public record EnvironmentComparison(
        boolean sameConnection,
        boolean sameAdapter,
        boolean sameDialect,
        boolean sameDriver,
        boolean sameDriverVersion,
        boolean sameProfile,
        boolean sameSelection) {

    }

    public record Summary(
        int totalScenarios,
        int newFailures,
        int fixed,
        int stillFailing,
        int changed,
        int added,
        int removed,
        int unchanged,
        int baselinePassed,
        int candidatePassed,
        int passedDelta,
        Long baselineDurationMs,
        Long candidateDurationMs,
        Long durationDeltaMs) {

    }

    public record CaseDiff(
        String scenarioId,
        String moduleId,
        String displayName,
        ChangeType changeType,
        TestCaseResultStatus baselineStatus,
        TestCaseResultStatus candidateStatus,
        String baselineConclusion,
        String candidateConclusion,
        Long baselineDurationMs,
        Long candidateDurationMs,
        String baselineMessage,
        String candidateMessage) {

    }

    public enum ChangeType {
        NEW_FAILURE,
        STILL_FAILING,
        FIXED,
        CHANGED,
        ADDED,
        REMOVED,
        UNCHANGED
    }
}
