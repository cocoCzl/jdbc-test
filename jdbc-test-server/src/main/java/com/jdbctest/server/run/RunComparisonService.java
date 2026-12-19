package com.jdbctest.server.run;

import com.jdbctest.server.security.JdbcUrlSanitizer;
import com.jdbctest.server.web.Transactions;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

@Service
final class RunComparisonService {

    private final TestRunService runs;
    private final TestCaseResultRepository results;
    private final TransactionTemplate readOnlyTransactions;

    RunComparisonService(TestRunService runs, TestCaseResultRepository results,
        TransactionTemplate transactions) {
        this.runs = runs;
        this.results = results;
        this.readOnlyTransactions = Transactions.readOnly(transactions);
    }

    RunComparisonResponse compare(UUID baselineId, UUID candidateId) {
        if (baselineId == null || candidateId == null) {
            throw new RunException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR",
                "Both baselineId and candidateId are required");
        }
        if (baselineId.equals(candidateId)) {
            throw new RunException(HttpStatus.BAD_REQUEST, "RUN_COMPARE_SAME_RUN",
                "Select two different runs to compare");
        }
        return readOnlyTransactions.execute(tx -> {
            TestRunEntity baselineEntity = runs.requiredRun(baselineId);
            TestRunEntity candidateEntity = runs.requiredRun(candidateId);
            if (!TestRunStateTransitions.terminal(baselineEntity.getStatus())
                || !TestRunStateTransitions.terminal(candidateEntity.getStatus())) {
                throw new RunException(HttpStatus.CONFLICT, "RUN_NOT_FINISHED",
                    "Both runs must finish before comparing");
            }
            TestRunResponse baseline = runs.response(baselineEntity);
            TestRunResponse candidate = runs.response(candidateEntity);
            Map<String, TestCaseResultEntity> baseResults = indexByScenario(
                results.findByRun_Id(baselineId));
            Map<String, TestCaseResultEntity> candResults = indexByScenario(
                results.findByRun_Id(candidateId));
            Set<String> allScenarioIds = new TreeSet<>(baseResults.keySet());
            allScenarioIds.addAll(candResults.keySet());

            List<RunComparisonResponse.CaseDiff> items = new ArrayList<>(allScenarioIds.size());
            int newFailures = 0;
            int fixed = 0;
            int stillFailing = 0;
            int changed = 0;
            int added = 0;
            int removed = 0;
            int unchanged = 0;
            for (String scenarioId : allScenarioIds) {
                TestCaseResultEntity base = baseResults.get(scenarioId);
                TestCaseResultEntity cand = candResults.get(scenarioId);
                RunComparisonResponse.ChangeType changeType = classify(base, cand);
                switch (changeType) {
                    case NEW_FAILURE -> newFailures++;
                    case FIXED -> fixed++;
                    case STILL_FAILING -> stillFailing++;
                    case CHANGED -> changed++;
                    case ADDED -> added++;
                    case REMOVED -> removed++;
                    case UNCHANGED -> unchanged++;
                }
                TestCaseResultEntity primary = cand != null ? cand : base;
                items.add(new RunComparisonResponse.CaseDiff(
                    scenarioId,
                    primary.getModuleId(),
                    primary.getDisplayName(),
                    changeType,
                    base == null ? null : base.getStatus(),
                    cand == null ? null : cand.getStatus(),
                    base == null ? null : base.getContractConclusion(),
                    cand == null ? null : cand.getContractConclusion(),
                    base == null ? null : base.getDurationMs(),
                    cand == null ? null : cand.getDurationMs(),
                    base == null ? null : JdbcUrlSanitizer.sanitize(base.getMessage()),
                    cand == null ? null : JdbcUrlSanitizer.sanitize(cand.getMessage())));
            }
            items.sort(Comparator.comparingInt(
                    (RunComparisonResponse.CaseDiff diff) -> diff.changeType().ordinal())
                .thenComparing(RunComparisonResponse.CaseDiff::scenarioId));

            RunComparisonResponse.EnvironmentComparison environment =
                new RunComparisonResponse.EnvironmentComparison(
                    Objects.equals(baseline.connection().name(), candidate.connection().name())
                        && Objects.equals(baseline.connection().jdbcUrl(),
                        candidate.connection().jdbcUrl()),
                    Objects.equals(baseline.connection().adapterId(),
                        candidate.connection().adapterId()),
                    Objects.equals(baseline.sqlDialect(), candidate.sqlDialect()),
                    Objects.equals(baseline.driver().id(), candidate.driver().id()),
                    Objects.equals(baseline.driver().vendor(), candidate.driver().vendor())
                        && Objects.equals(baseline.driver().version(), candidate.driver().version())
                        && Objects.equals(baseline.driver().packageFingerprint(),
                        candidate.driver().packageFingerprint()),
                    Objects.equals(baseline.profile(), candidate.profile()),
                    added == 0 && removed == 0 && baseline.totalCases() == candidate.totalCases());

            Long durationDelta = baseline.durationMs() != null && candidate.durationMs() != null
                ? candidate.durationMs() - baseline.durationMs() : null;
            RunComparisonResponse.Summary summary = new RunComparisonResponse.Summary(
                allScenarioIds.size(),
                newFailures,
                fixed,
                stillFailing,
                changed,
                added,
                removed,
                unchanged,
                baseline.passed(),
                candidate.passed(),
                candidate.passed() - baseline.passed(),
                baseline.durationMs(),
                candidate.durationMs(),
                durationDelta);

            return new RunComparisonResponse(baseline, candidate, environment, summary,
                List.copyOf(items));
        });
    }

    private static Map<String, TestCaseResultEntity> indexByScenario(
        List<TestCaseResultEntity> rows) {
        Map<String, TestCaseResultEntity> indexed = HashMap.newHashMap(rows.size());
        for (TestCaseResultEntity row : rows) {
            indexed.put(row.getScenarioId(), row);
        }
        return indexed;
    }

    private static RunComparisonResponse.ChangeType classify(TestCaseResultEntity base,
        TestCaseResultEntity cand) {
        if (base == null) {
            return RunComparisonResponse.ChangeType.ADDED;
        }
        if (cand == null) {
            return RunComparisonResponse.ChangeType.REMOVED;
        }
        boolean baseFailed = isUnsuccessful(base);
        boolean candFailed = isUnsuccessful(cand);
        if (!baseFailed && candFailed) {
            return RunComparisonResponse.ChangeType.NEW_FAILURE;
        }
        if (baseFailed && candFailed) {
            return RunComparisonResponse.ChangeType.STILL_FAILING;
        }
        if (baseFailed && isSuccessful(cand)) {
            return RunComparisonResponse.ChangeType.FIXED;
        }
        if (base.getStatus() == cand.getStatus()
            && Objects.equals(base.getContractConclusion(), cand.getContractConclusion())) {
            return RunComparisonResponse.ChangeType.UNCHANGED;
        }
        return RunComparisonResponse.ChangeType.CHANGED;
    }

    private static boolean isUnsuccessful(TestCaseResultEntity row) {
        return (row.getStatus() == TestCaseResultStatus.FAILED
            || row.getStatus() == TestCaseResultStatus.ABORTED)
            && !"UNSUPPORTED_ALLOWED".equals(row.getContractConclusion());
    }

    private static boolean isSuccessful(TestCaseResultEntity row) {
        return row.getStatus() == TestCaseResultStatus.PASSED
            || "UNSUPPORTED_ALLOWED".equals(row.getContractConclusion());
    }
}
