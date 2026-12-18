package com.jdbctest.server.run;

import com.jdbctest.server.security.JdbcUrlSanitizer;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Verifies that a Worker's persisted report.json agrees with the database execution ledger.
 */
@Component
final class WorkerReportVerifier {

    private static final long MAX_REPORT_BYTES = 32L * 1024 * 1024;
    private static final int MAX_MESSAGE_LENGTH = 4000;
    private final TestRunRepository runs;
    private final TestRunSelectedScenarioRepository selected;
    private final TestCaseResultRepository results;
    private final ObjectMapper mapper;
    private final TransactionTemplate transactions;

    WorkerReportVerifier(TestRunRepository runs, TestRunSelectedScenarioRepository selected,
        TestCaseResultRepository results, ObjectMapper mapper, TransactionTemplate transactions) {
        this.runs = runs;
        this.selected = selected;
        this.results = results;
        this.mapper = mapper;
        this.transactions = transactions;
    }

    boolean verify(UUID runId, JsonNode finish, Path artifact) throws IOException {
        if (!Files.isRegularFile(artifact) || Files.size(artifact) > MAX_REPORT_BYTES) {
            return false;
        }
        JsonNode report;
        try {
            report = JdbcUrlSanitizer.sanitizeTree(Files.readString(artifact));
            Files.writeString(artifact, mapper.writeValueAsString(report));
        } catch (JacksonException exception) {
            return false;
        }
        if (report == null || !runId.toString().equals(text(report, "runId"))) {
            return false;
        }
        return Boolean.TRUE.equals(transactions.execute(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
            List<TestCaseResultEntity> cases = results.findByRun_Id(runId);
            JsonNode summary = report.path("summary");
            JsonNode reportCases = report.path("scenario_results");
            boolean failed = cases.stream().anyMatch(
                item -> item.getStatus() == TestCaseResultStatus.FAILED
                    || item.getStatus() == TestCaseResultStatus.ABORTED
                    && (item.getExecutionEvidence() == null || !"UNSUPPORTED_ALLOWED".equals(
                    mapper.readTree(item.getExecutionEvidence()).path("conclusion").asString())));
            var selection = selected.findByRun_IdOrderByScenarioId(runId);
            Set<String> chosen = selection.stream()
                .map(TestRunSelectedScenarioEntity::getScenarioId)
                .collect(Collectors.toSet());
            Set<String> started = selection.stream()
                .filter(item -> item.getExecutionStartedAt() != null)
                .map(TestRunSelectedScenarioEntity::getScenarioId)
                .collect(Collectors.toSet());
            Set<String> completed = cases.stream()
                .map(TestCaseResultEntity::getScenarioId)
                .collect(Collectors.toSet());
            Set<String> notRun = new HashSet<>(chosen);
            notRun.removeAll(started);
            notRun.removeAll(completed);
            Set<String> incomplete = new HashSet<>(started);
            incomplete.removeAll(completed);
            String reason = text(finish, "terminationReason");
            boolean complete = notRun.isEmpty() && incomplete.isEmpty();
            JsonNode recordedIssues = run.getExecutionIssues() == null ? mapper.createArrayNode()
                : mapper.readTree(run.getExecutionIssues());
            boolean hasIssues = recordedIssues.size() > 0;
            JsonNode recordedCleanup = run.getCleanupEvidence() == null ? null
                : mapper.readTree(run.getCleanupEvidence());
            boolean cleanupSuccess = recordedCleanup != null
                && "SUCCESS".equals(text(recordedCleanup, "status"));
            boolean expectedFailure = failed || hasIssues || !complete || started.isEmpty()
                || !cleanupSuccess;
            boolean preflightFailure = hasIssues && recordedIssues
                .valueStream().anyMatch(issue -> "PREFLIGHT".equals(text(issue, "phase")));
            String expectedReason =
                hasIssues ? preflightFailure ? "PREFLIGHT_FAILURE" : "CONTAINER_FAILURE"
                    : !complete ? "INCOMPLETE_EXECUTION"
                        : started.isEmpty() ? "NO_TESTS_EXECUTED" : failed ? "TEST_FAILURE"
                            : !cleanupSuccess ? "CLEANUP_FAILURE" : "COMPLETED";
            boolean reasonValid = expectedReason.equals(reason) && (complete || hasIssues);
            JsonNode frozen = mapper.readTree(run.getExecutionInput());
            var issuePayloads = mapper.createArrayNode();
            Set<String> affected = new HashSet<>();
            for (JsonNode issue : recordedIssues) {
                var payload = issue.deepCopy();
                if (payload instanceof ObjectNode object) {
                    object.remove("type");
                    object.remove("runId");
                    object.remove("timestamp");
                }
                if (!payload.path("affectedScenarios").isArray()) {
                    return false;
                }
                for (JsonNode scenario : payload.path("affectedScenarios")) {
                    if (!scenario.isString() || !chosen.contains(scenario.asString())) {
                        return false;
                    }
                    affected.add(scenario.asString());
                }
                issuePayloads.add(payload);
            }
            boolean valid = "2.0.0".equals(text(report, "report_schema_version")) && reasonValid
                && affected.containsAll(notRun) && affected.containsAll(incomplete)
                && Objects.equals(reason, text(report, "terminationReason"))
                && finish.path("scenarioCount").asInt(-1) == run.getTotalCases()
                && (expectedFailure ? "FAILED" : "PASSED").equals(text(finish, "status"))
                && exactIds(report.path("selected"), chosen)
                && exactIds(report.path("started"), started)
                && exactIds(report.path("notRun"), notRun)
                && exactIds(report.path("incomplete"), incomplete)
                && report.path("issues").equals(issuePayloads)
                && (recordedCleanup == null ? report.path("cleanupEvidence").isMissingNode()
                : report.path("cleanupEvidence").equals(recordedCleanup))
                && report.path("scope").equals(frozen.path("scope"))
                && report.path("objectPrefix").equals(frozen.path("objectPrefix"))
                && report.path("capabilities").equals(frozen.path("capabilities"))
                && (!frozen.has("adapterSnapshot")
                || report.path("adapterSnapshot").equals(frozen.path("adapterSnapshot")))
                && (!frozen.has("adapterExecution")
                || report.path("adapterExecution").equals(frozen.path("adapterExecution")))
                && (run.getMetadataEvidence() == null || report.path("metadataEvidence")
                .equals(mapper.readTree(run.getMetadataEvidence())))
                && (!frozen.has("dataSources")
                || report.path("dataSources").equals(frozen.path("dataSources")))
                && summary.path("total").asInt(-1) == run.getTotalCases()
                && summary.path("completed").asInt(-1) == cases.size()
                && summary.path("started").asInt(-1) == started.size()
                && summary.path("passed").asInt(-1) == run.getPassed()
                && summary.path("failed").asInt(-1) == run.getFailed()
                && summary.path("skipped").asInt(-1) == run.getSkipped()
                && summary.path("aborted").asInt(-1)
                == run.getCompletedCases() - run.getPassed() - run.getFailed() - run.getSkipped()
                && reportCases.isObject() && reportCases.size() == cases.size()
                && cases.stream()
                .allMatch(item -> sameResult(item, reportCases.path(item.getScenarioId())));
            if (valid) {
                run.setWorkerTerminationReason(reason);
                run.markWorkerReportValidated();
                runs.save(run);
            }
            return valid;
        }));
    }

    private boolean sameResult(TestCaseResultEntity value, JsonNode row) {
        if (!value.getStatus().name().equals(text(row, "status"))
            || !value.getScenarioId().equals(text(row, "scenarioId"))
            || !value.getModuleId().equals(text(row, "moduleId"))
            || row.path("durationMs").asLong(-1) != value.getDurationMs()
            || !Objects.equals(value.getMessage(),
            truncate(text(row, "message"), MAX_MESSAGE_LENGTH))) {
            return false;
        }
        var stored = (ObjectNode) mapper.readTree(value.getExecutionEvidence());
        stored.remove("type");
        stored.remove("runId");
        stored.remove("timestamp");
        return stored.equals(row);
    }

    private static boolean exactIds(JsonNode value, Set<String> expected) {
        if (!value.isArray() || value.size() != expected.size()) {
            return false;
        }
        Set<String> actual = new HashSet<>();
        for (JsonNode item : value) {
            if (!item.isString() || !actual.add(item.asString())) {
                return false;
            }
        }
        return actual.equals(expected);
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).isMissingNode() ? null : node.path(field).asString(null);
    }

    private static String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }
}
