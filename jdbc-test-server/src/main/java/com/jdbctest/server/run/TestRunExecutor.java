package com.jdbctest.server.run;

import com.jdbctest.server.driver.DriverStorage;
import com.jdbctest.server.driver.DriverStorageProperties;
import com.jdbctest.server.driver.DriverWorkerProperties;
import com.jdbctest.server.driver.JdbcDriverArtifactRepository;
import com.jdbctest.server.security.CredentialEncryptionService;
import com.jdbctest.server.security.JdbcUrlSanitizer;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Owns one long lived Worker process and consumes its NDJSON incrementally.
 */
@Component
final class TestRunExecutor {

    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(
        TestRunExecutor.class);
    private static final long MAX_REPORT_BYTES = 32L * 1024 * 1024;
    private static final int MAX_DISPLAY_NAME_LENGTH = 500;
    private static final int MAX_MESSAGE_LENGTH = 4000;
    private static final int MAX_STACK_TRACE_LENGTH = 12000;
    private final TestRunRepository runs;
    private final TestRunSelectedScenarioRepository selected;
    private final TestRunCredentialRepository credentials;
    private final TestCaseResultRepository results;
    private final JdbcDriverArtifactRepository artifacts;
    private final DriverStorage storage;
    private final CredentialEncryptionService encryption;
    private final DriverStorageProperties storageProperties;
    private final DriverWorkerProperties workerProperties;
    private final ExecutionProperties execution;
    private final ObjectMapper mapper;
    private final com.jdbctest.server.driver.WorkerProcessRunner shortWorkers;
    private final TransactionTemplate transactions;
    private final RunEventPublisher events;
    private final java.util.Set<UUID> protocolStarted = ConcurrentHashMap.newKeySet();
    private final Map<UUID, Process> active = new ConcurrentHashMap<>();
    private volatile CachedFingerprint cachedFingerprint;

    TestRunExecutor(TestRunRepository runs, TestRunSelectedScenarioRepository selected,
        TestRunCredentialRepository credentials, TestCaseResultRepository results,
        JdbcDriverArtifactRepository artifacts, DriverStorage storage,
        CredentialEncryptionService encryption, DriverStorageProperties storageProperties,
        DriverWorkerProperties workerProperties, ExecutionProperties execution, ObjectMapper mapper,
        TransactionTemplate transactions, RunEventPublisher events,
        com.jdbctest.server.driver.WorkerProcessRunner shortWorkers) {
        this.runs = runs;
        this.selected = selected;
        this.credentials = credentials;
        this.results = results;
        this.artifacts = artifacts;
        this.storage = storage;
        this.encryption = encryption;
        this.storageProperties = storageProperties;
        this.workerProperties = workerProperties;
        this.execution = execution;
        this.mapper = mapper;
        this.transactions = transactions;
        this.events = events;
        this.shortWorkers = shortWorkers;
    }

    void execute(UUID runId) {
        RunInput input;
        try {
            input = prepare(runId);
        } catch (IllegalArgumentException exception) {
            fail(runId, "PREPARATION_FAILED");
            cleanup(runId);
            events.complete(runId);
            return;
        }
        if (input == null) {
            cleanup(runId);
            if (TestRunStateTransitions.terminal(status(runId))) {
                events.complete(runId);
            }
            return;
        }
        Process process = null;
        Path workspace = null;
        boolean finishedEvent = false;
        boolean exitRecorded = false;
        try {
            workspace = workspace(runId);
            Files.createDirectories(workspace.resolve("report"));
            Files.createDirectories(workspace.resolve("logs"));
            process = start(input, workspace);
            active.put(runId, process);
            if (!transition(runId, TestRunStatus.RUNNING, null)) {
                terminate(process);
                return;
            }
            Process actual = process;
            Path stderrLog = workspace.resolve("logs/worker.log");
            Thread stderr = Thread.ofVirtual()
                .start(() -> drainStderr(actual, stderrLog));
            AtomicReference<JsonNode> terminalEvent = new AtomicReference<>();
            Thread stdout = Thread.ofVirtual().start(() -> {
                try (BufferedReader reader = actual.inputReader(StandardCharsets.UTF_8)) {
                    String line;
                    while ((line = reader.readLine()) != null) {
                        if (terminalEvent.get() != null) {
                            throw new RunException(
                                org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                                "WORKER_PROTOCOL_ERROR", "Event after RUN_FINISHED");
                        }
                        if (handle(runId, line)) {
                            terminalEvent.set(mapper.readTree(line));
                        }
                    }
                } catch (IOException | RunException |
                         tools.jackson.core.JacksonException exception) {
                    fail(runId, "WORKER_PROTOCOL_ERROR");
                    terminateQuietly(actual);
                } catch (Exception exception) {
                    LOG.error("Unexpected error handling worker event for run {} ({}): {}", runId,
                        exception.getClass().getName(), sanitize(exception.getMessage()));
                    fail(runId, "WORKER_PROTOCOL_ERROR");
                    terminateQuietly(actual);
                }
            });
            boolean exited = process.waitFor(budgetMillis(input) + 5_000L,
                TimeUnit.MILLISECONDS);
            if (!exited) {
                fail(runId, "RUN_TIMEOUT");
                terminate(process);
                stdout.join();
                stderr.join();
                return;
            }
            stdout.join();
            stderr.join();
            int exitCode = process.exitValue();
            transactions.executeWithoutResult(tx -> {
                TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                run.recordWorkerExit(exitCode);
                runs.save(run);
            });
            exitRecorded = true;
            finishedEvent = terminalEvent.get() != null;
            TestRunStatus current = status(runId);
            if (TestRunStateTransitions.terminal(current)) {
                return;
            }
            if (!finishedEvent) {
                fail(runId, "WORKER_EXITED_UNEXPECTEDLY");
                return;
            }
            if (!transition(runId, TestRunStatus.GENERATING_REPORT, null)) {
                return;
            }
            if (!consistent(runId, terminalEvent.get(), workspace.resolve("report/report.json"))) {
                fail(runId, "REPORT_INCONSISTENT");
                return;
            }
            if (process.exitValue() != 0 || "FAILED".equals(text(terminalEvent.get(), "status"))) {
                // Protocol 2 uses exit 4 for ordinary case failures as well as execution failures.
                // The validated report, independent issues, accounting and cleanup must agree.
                boolean caseFailuresOnly = process.exitValue() == 4
                    && Boolean.TRUE.equals(transactions.execute(tx -> {
                        TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                        return "TEST_FAILURE".equals(run.getWorkerTerminationReason())
                            && "SUCCESS".equals(mapper.readTree(run.getCleanupEvidence())
                                .path("status").asString())
                            && (run.getExecutionIssues() == null
                                || mapper.readTree(run.getExecutionIssues()).isEmpty());
                    }));
                if (caseFailuresOnly) {
                    transition(runId, TestRunStatus.SUCCEEDED, null);
                } else {
                    fail(runId, "WORKER_EXECUTION_FAILED");
                }
                return;
            }
            transition(runId, TestRunStatus.SUCCEEDED, null);
        } catch (
            com.jdbctest.server.driver.WorkerProcessRunner.ProtocolMismatchException exception) {
            fail(runId, "WORKER_PROTOCOL_MISMATCH");
        } catch (com.jdbctest.server.driver.DriverException exception) {
            fail(runId, exception.code());
        } catch (IOException exception) {
            fail(runId, "WORKER_UNAVAILABLE");
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            if (process != null) {
                terminateQuietly(process);
            }
            if (status(runId) != TestRunStatus.CANCELLED) {
                fail(runId, "INTERRUPTED");
            }
        } finally {
            try {
                if (process != null && process.isAlive()) {
                    terminateQuietly(process);
                }
            } finally {
                active.remove(runId);
                protocolStarted.remove(runId);
            }
            if (workspace != null) {
                try {
                    Files.deleteIfExists(workspace.resolve("temp/config.json"));
                } catch (IOException exception) {
                    LOG.warn("Unable to remove temporary worker config for run {}", runId);
                }
            }
            if (!exitRecorded && process != null && !process.isAlive()) {
                try {
                    int code = process.exitValue();
                    transactions.executeWithoutResult(tx -> {
                        TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                        run.recordWorkerExit(code);
                        runs.save(run);
                    });
                } catch (Exception exception) {
                    LOG.warn("Unable to record worker exit code for run {} ({})", runId,
                        exception.getClass().getName());
                }
            }
            try {
                cleanup(runId);
            } catch (Exception exception) {
                LOG.warn("Unable to clean run credentials for run {} ({})", runId,
                    exception.getClass().getName());
            }
            boolean completeEvents = true;
            try {
                completeEvents = TestRunStateTransitions.terminal(status(runId));
            } catch (Exception exception) {
                LOG.warn("Unable to verify terminal state for run {} ({})", runId,
                    exception.getClass().getName());
            }
            if (completeEvents) {
                events.complete(runId);
            }
        }
    }

    boolean cancel(UUID runId) {
        Process process = active.get(runId);
        if (process == null) {
            return false;
        }
        terminateQuietly(process);
        return true;
    }

    void interruptAll() {
        active.values().forEach(this::terminateQuietly);
    }

    private RunInput prepare(UUID runId) {
        return transactions.execute(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElse(null);
            if (run == null || run.getStatus() != TestRunStatus.QUEUED) {
                return null;
            }
            transition(run, TestRunStatus.PREPARING, null);
            TestRunCredentialEntity credential = credentials.findById(runId).orElse(null);
            if (credential == null) {
                transition(run, TestRunStatus.FAILED, "CONNECTION_PASSWORD_REQUIRED");
                return null;
            }
            String password = encryption.decrypt(credential.getEncryptedPassword());
            credentials.delete(credential);
            if (run.getExecutionInput() == null) {
                throw new IllegalArgumentException("EXECUTION_SCOPE_REQUIRED");
            }
            JsonNode frozen = mapper.readTree(run.getExecutionInput());
            try {
                com.jdbctest.catalog.ExecutionSupport.requireActive(run.getAdapterIdSnapshot(),
                    run.getDatabaseTypeSnapshot(), run.getDriverClassSnapshot(),
                    frozen.path("jdbcUrl").asString(),
                    frozen.path("adapterExecution").path("id").asString(),
                    frozen.path("adapterExecution").path("assetId").asString(),
                    frozen.path("adapterExecution").path("dialect").asString());
                com.jdbctest.catalog.AdapterRegistry.bundled().required(run.getAdapterIdSnapshot());
            } catch (IllegalArgumentException exception) {
                transition(run, TestRunStatus.FAILED, "DATABASE_SUPPORT_RETIRED");
                return null;
            }
            if (frozen.has("sqlPackage") || frozen.has("adapterPackage")) {
                transition(run, TestRunStatus.FAILED, "RETIRED_PACKAGE_EXECUTION");
                return null;
            }
            if (JdbcUrlSanitizer.containsCredentials(frozen.path("jdbcUrl").asString())) {
                throw new IllegalArgumentException("CONNECTION_URL_CONTAINS_CREDENTIALS");
            }
            List<String> paths = artifacts.findByDriver_Id(run.getDriver().getId()).stream()
                .map(item -> storage.resolve(item.getStorageKey()).toAbsolutePath().toString())
                .toList();
            List<TestRunSelectedScenarioEntity> scenarios = selected.findByRun_IdOrderByScenarioId(
                runId);
            return new RunInput(runId, run.getDriverClassSnapshot(), paths,
                frozen.path("jdbcUrl").asString(), frozen.path("username").asString(),
                run.getAdapterIdSnapshot(), password,
                "FULL",
                scenarios.stream().map(TestRunSelectedScenarioEntity::getModuleId)
                    .collect(java.util.stream.Collectors.toSet()).stream().toList(),
                scenarios.stream().map(TestRunSelectedScenarioEntity::getScenarioId).toList(),
                frozen);
        });
    }

    private long budgetMillis(RunInput input) {
        return input.frozen().path("budgetMs").asLong(execution.getRunTimeout().toMillis());
    }

    private String workerFingerprint(Path executable) throws IOException {
        Path normalized = executable.toAbsolutePath().normalize();
        var attrs = Files.readAttributes(normalized,
            java.nio.file.attribute.BasicFileAttributes.class);
        CachedFingerprint current = cachedFingerprint;
        if (current != null && current.matches(normalized, attrs.size(), attrs.lastModifiedTime(),
            attrs.fileKey())) {
            return current.sha256();
        }
        try {
            var digest = java.security.MessageDigest.getInstance("SHA-256");
            try (var stream = new java.security.DigestInputStream(Files.newInputStream(normalized),
                digest)) {
                stream.transferTo(OutputStream.nullOutputStream());
            }
            String sha256 = java.util.HexFormat.of().formatHex(digest.digest());
            cachedFingerprint = new CachedFingerprint(normalized, attrs.size(),
                attrs.lastModifiedTime(), attrs.fileKey(), sha256);
            return sha256;
        } catch (java.security.NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable", exception);
        }
    }

    private record CachedFingerprint(Path path, long size,
        java.nio.file.attribute.FileTime lastModifiedTime, Object fileKey, String sha256) {

        private boolean matches(Path otherPath, long otherSize,
            java.nio.file.attribute.FileTime otherMtime, Object otherFileKey) {
            return size == otherSize
                && path.equals(otherPath)
                && java.util.Objects.equals(lastModifiedTime, otherMtime)
                && java.util.Objects.equals(fileKey, otherFileKey);
        }
    }

    private Process start(RunInput input, Path workspace) throws IOException, InterruptedException {
        shortWorkers.requireRunProtocol(input.frozen().has("adapterSnapshot"));
        Path executable = workerProperties.getExecutable();
        if (executable == null || !Files.isRegularFile(executable)) {
            throw new IOException("Worker executable unavailable");
        }
        String artifactSha256 = workerFingerprint(executable);
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(input.runId()).orElseThrow();
            run.setWorkerArtifactSha256(artifactSha256);
            runs.save(run);
        });
        String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
        Process process = new ProcessBuilder(java, "-jar",
            executable.toAbsolutePath().toString()).start();
        Map<String, Object> request = new java.util.LinkedHashMap<>(
            Map.of("runId", input.runId().toString(), "driver",
                Map.of("driverClass", input.driverClass(), "artifacts", input.artifacts(),
                    "dataSources", input.frozen().path("dataSources")),
                "connection", Map.of("jdbcUrl", input.jdbcUrl(), "username",
                    input.username() == null ? "" : input.username(), "password", input.password(),
                    "properties", Map.of(), "adapterId", input.adapterId()),
                "selection",
                Map.of("profile", input.profile(), "modules", input.modules(), "includeScenarios",
                    input.scenarios(), "excludeScenarios", List.of()), "workspace",
                workspace.toString(), "timeoutMs", budgetMillis(input)));
        request.put("protocolVersion", 2);
        if (input.frozen().has("selection") && !"legacy".equals(
            input.frozen().path("selection").path("catalogVersion").asString())) {
            request.put("catalogVersion", input.frozen().path("selection").path("catalogVersion"));
            request.put("frozenScenarios", input.frozen().path("selection").path("selectedMetadata"));
        }
        request.put("caseTimeoutMs", input.frozen().path("caseTimeoutMs").asLong(60_000L));
        if (input.frozen().has("adapterExecution")) {
            request.put("adapterExecution", input.frozen().path("adapterExecution"));
        }
        if (input.frozen().has("adapterSnapshot")) {
            request.put("adapterSnapshot", input.frozen().path("adapterSnapshot"));
        }
        request.put("scope", input.frozen().path("scope"));
        request.put("objectPrefix", input.frozen().path("objectPrefix").asString());
        request.put("capabilities", input.frozen().path("capabilities"));
        request.put("destructiveConsent",
            input.frozen().path("destructiveConsent").asBoolean(false));
        try (OutputStream output = process.getOutputStream()) {
            mapper.writeValue(output, request);
        } catch (IOException | tools.jackson.core.JacksonException exception) {
            terminateQuietly(process);
            throw exception;
        }
        return process;
    }

    private boolean handle(UUID runId, String line) {
        JsonNode event = mapper.readTree(line);
        if (event == null || !event.isObject() || !runId.toString().equals(text(event, "runId"))) {
            throw new RunException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                "WORKER_PROTOCOL_ERROR", "Worker runId does not match");
        }
        String type = required(event, "type");
        if ("RUN_STARTED".equals(type)) {
            if (event.path("protocolVersion").asInt(0) != 2 || !protocolStarted.add(runId)) {
                throw protocol("Missing/duplicate protocol v2 start");
            }
            return false;
        }
        if (!protocolStarted.contains(runId)) {
            throw protocol("Event before RUN_STARTED");
        }
        switch (type) {
            case "MODULE_STARTED" ->
                updateCurrent(runId, required(event, "moduleId"), null, "module.started");
            case "CASE_STARTED" -> {
                String moduleId = required(event, "moduleId");
                String scenarioId = required(event, "scenarioId");
                transactions.executeWithoutResult(tx -> {
                    TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                    if (TestRunStateTransitions.terminal(run.getStatus())) {
                        return;
                    }
                    TestRunSelectedScenarioEntity item = selectedScenario(runId, event);
                    if (item.getExecutionStartedAt() != null || item.getResultStatus() != null) {
                        throw protocol("Duplicate or late CASE_STARTED");
                    }
                    item.started();
                    selected.save(item);
                    run.setCurrentModule(moduleId);
                    run.setCurrentTestCase(scenarioId);
                    runs.save(run);
                    events.publish(run, "case.started",
                        Map.of("runId", runId, "moduleId", moduleId, "scenarioId", scenarioId,
                            "accounting",
                            ExecutionAccounting.summary(run, selected.summarize(List.of(runId)))));
                });
            }
            case "EXECUTION_ISSUE" -> transactions.executeWithoutResult(tx -> {
                TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                if (TestRunStateTransitions.terminal(run.getStatus())) {
                    return;
                }
                if (!"CONTAINER".equals(required(event, "level"))) {
                    throw protocol("Unknown execution issue level");
                }
                JsonNode existingIssues = run.getExecutionIssues() == null ? null
                    : mapper.readTree(run.getExecutionIssues());
                var issues = existingIssues != null && existingIssues.isArray()
                    ? (tools.jackson.databind.node.ArrayNode) existingIssues
                    : mapper.createArrayNode();
                JsonNode safeIssue = JdbcUrlSanitizer.sanitizeNode(event);
                issues.add(safeIssue);
                run.setExecutionIssues(mapper.writeValueAsString(issues));
                runs.save(run);
                events.publish(run, "run.issue", mapper.convertValue(safeIssue, Map.class));
            });
            case "METADATA_VALIDATED" -> transactions.executeWithoutResult(tx -> {
                TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                if (TestRunStateTransitions.terminal(run.getStatus())) {
                    return;
                }
                if (!event.path("metadataEvidence").isObject()) {
                    throw protocol("Missing metadata evidence");
                }
                run.setMetadataEvidence(mapper.writeValueAsString(
                    JdbcUrlSanitizer.sanitizeNode(event.path("metadataEvidence"))));
                runs.save(run);
            });
            case "CLEANUP_FINISHED" -> transactions.executeWithoutResult(tx -> {
                TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
                if (TestRunStateTransitions.terminal(run.getStatus())) {
                    return;
                }
                JsonNode cleanup = event.path("cleanupEvidence");
                if (!cleanup.isObject() || !List.of("SUCCESS", "FAILED", "UNKNOWN", "NOT_EXECUTED")
                    .contains(text(cleanup, "status"))) {
                    throw protocol("Invalid cleanup evidence");
                }
                JsonNode safeNode = JdbcUrlSanitizer.sanitizeNode(cleanup);
                String safe = mapper.writeValueAsString(safeNode);
                if (run.getCleanupEvidence() != null && !run.getCleanupEvidence().equals(safe)) {
                    throw protocol("Conflicting cleanup evidence");
                }
                run.setCleanupEvidence(safe);
                runs.save(run);
                events.publish(run, "run.cleanup", Map.of("runId", runId, "cleanupEvidence",
                    mapper.convertValue(safeNode, Map.class)));
            });
            case "CASE_FINISHED" -> persistCase(runId, event);
            case "RUN_FAILED" -> {
                recordFinalEvent(runId, event);
                fail(runId, text(event, "errorType") == null ? "WORKER_EXECUTION_FAILED"
                    : text(event, "errorType"));
            }
            case "RUN_FINISHED" -> {
                if (!List.of("PASSED", "FAILED").contains(required(event, "status")) || !event.path(
                    "scenarioCount").isInt()) {
                    throw new RunException(
                        org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                        "WORKER_PROTOCOL_ERROR", "Invalid finish summary");
                }
                recordFinalEvent(runId, event);
                return true;
            }
            case "MODULE_FINISHED" -> {
            }
            default ->
                throw new RunException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                    "WORKER_PROTOCOL_ERROR", "Unknown worker event");
        }
        return false;
    }

    private void recordFinalEvent(UUID runId, JsonNode event) {
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
            run.recordWorkerFinalEvent(
                mapper.writeValueAsString(JdbcUrlSanitizer.sanitizeNode(event)));
            String reportedReason = text(event, "terminationReason");
            if (reportedReason != null && reportedReason.length() <= 100) {
                // Retain the Worker's declaration even when report validation later fails.
                // It is not a server execution verdict; workerReportValidated remains independent.
                run.setWorkerTerminationReason(truncate(sanitize(reportedReason), 100));
            }
            runs.save(run);
        });
    }

    private void persistCase(UUID runId, JsonNode event) {
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
            if (TestRunStateTransitions.terminal(run.getStatus())) {
                return;
            }
            String scenario = required(event, "scenarioId");
            String module = required(event, "moduleId");
            String status = required(event, "status");
            if (results.existsByRun_IdAndScenarioId(runId, scenario)) {
                throw protocol("Duplicate scenario result");
            }
            TestCaseResultStatus parsed;
            try {
                parsed = TestCaseResultStatus.valueOf(status);
            } catch (IllegalArgumentException exception) {
                throw new RunException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                    "WORKER_PROTOCOL_ERROR", "Unknown result status");
            }
            TestRunSelectedScenarioEntity item = selectedScenario(runId, event);
            if (item.getResultStatus() != null) {
                throw protocol("Duplicate case result");
            }
            if (parsed == TestCaseResultStatus.SKIPPED) {
                if (item.getExecutionStartedAt() != null || text(event, "message") == null || text(
                    event,
                    "message").isBlank() || text(event, "skipSource") == null) {
                    throw protocol("Skip requires explicit pre-execution evidence");
                }
            } else if (item.getExecutionStartedAt() == null) {
                throw protocol("Result without CASE_STARTED");
            }
            item.finished(parsed.name());
            selected.save(item);
            TestCaseResultEntity value = new TestCaseResultEntity(run, scenario, module,
                truncate(text(event, "displayName") == null ? scenario
                    : sanitize(text(event, "displayName")), MAX_DISPLAY_NAME_LENGTH),
                parsed);
            value.setExecutionStartedAt(item.getExecutionStartedAt());
            value.setExecutionEvidence(
                mapper.writeValueAsString(JdbcUrlSanitizer.sanitizeNode(event)));
            value.complete(
                event.path("durationMs").isNumber() ? event.path("durationMs").asLong() : 0L,
                truncate(sanitize(text(event, "message")), MAX_MESSAGE_LENGTH),
                truncate(sanitize(text(event, "stackTrace")), MAX_STACK_TRACE_LENGTH));
            results.save(value);
            run.recordCase(parsed);
            runs.save(run);
            events.publish(run, "case.finished",
                Map.of("runId", runId, "scenarioId", scenario, "moduleId", module, "displayName",
                    value.getDisplayName(), "status", parsed.name(), "durationMs",
                    value.getDurationMs(),
                    "completedCases", run.getCompletedCases(), "totalCases", run.getTotalCases()));
            events.publish(run, "run.progress",
                Map.of("runId", runId, "completedCases", run.getCompletedCases(), "totalCases",
                    run.getTotalCases(), "passed", run.getPassed(), "failed", run.getFailed(),
                    "skipped",
                    run.getSkipped(), "accounting",
                    ExecutionAccounting.summary(run, selected.summarize(List.of(runId)))));
        });
    }

    private void updateCurrent(UUID id, String module, String test, String name) {
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(id).orElseThrow();
            if (!TestRunStateTransitions.terminal(run.getStatus())) {
                run.setCurrentModule(module);
                if (test != null) {
                    run.setCurrentTestCase(test);
                }
                runs.save(run);
                events.publish(run, name, test == null ? Map.of("runId", id, "moduleId", module)
                    : Map.of("runId", id, "moduleId", module, "scenarioId", test, "accounting",
                        ExecutionAccounting.summary(run, selected.summarize(List.of(id)))));
            }
        });
    }

    private boolean transition(UUID id, TestRunStatus next, String reason) {
        return Boolean.TRUE.equals(transactions.execute(tx -> {
            TestRunEntity run = runs.findForUpdate(id).orElse(null);
            return run != null && transition(run, next, reason);
        }));
    }

    private boolean transition(TestRunEntity run, TestRunStatus next, String reason) {
        if (!TestRunStateTransitions.allows(run.getStatus(), next)) {
            return false;
        }
        run.setStatus(next);
        if (next == TestRunStatus.PREPARING) {
            run.markStarted();
        }
        if (TestRunStateTransitions.terminal(next)) {
            run.markFinished();
            run.setFailureReason(truncate(sanitize(reason), MAX_MESSAGE_LENGTH));
        }
        runs.save(run);
        String name = next == TestRunStatus.SUCCEEDED ? "run.finished"
            : next == TestRunStatus.FAILED ? "run.failed" : "run.status";
        var payload = new java.util.LinkedHashMap<String, Object>();
        payload.put("runId", run.getId());
        payload.put("status", next.name());
        if (reason != null) {
            payload.put("reason", sanitize(reason));
        }
        var accounting = ExecutionAccounting.summary(run, selected.summarize(List.of(run.getId())));
        if (accounting != null) {
            payload.put("accounting", accounting);
        }
        events.publish(run, name, payload);
        return true;
    }

    private void fail(UUID id, String reason) {
        transition(id, TestRunStatus.FAILED, reason);
    }

    private boolean consistent(UUID runId, JsonNode finish, Path artifact) throws IOException {
        if (!Files.isRegularFile(artifact) || Files.size(artifact) > MAX_REPORT_BYTES) {
            return false;
        }
        JsonNode report;
        try {
            report = JdbcUrlSanitizer.sanitizeTree(Files.readString(artifact));
            Files.writeString(artifact, mapper.writeValueAsString(report));
        } catch (tools.jackson.core.JacksonException exception) {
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
            java.util.Set<String> chosen = selection.stream()
                .map(TestRunSelectedScenarioEntity::getScenarioId)
                .collect(java.util.stream.Collectors.toSet());
            java.util.Set<String> started = selection.stream()
                .filter(item -> item.getExecutionStartedAt() != null)
                .map(TestRunSelectedScenarioEntity::getScenarioId)
                .collect(java.util.stream.Collectors.toSet());
            java.util.Set<String> completed = cases.stream()
                .map(TestCaseResultEntity::getScenarioId)
                .collect(java.util.stream.Collectors.toSet());
            var notRun = new java.util.HashSet<>(chosen);
            notRun.removeAll(started);
            notRun.removeAll(completed);
            var incomplete = new java.util.HashSet<>(started);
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
            java.util.Set<String> affected = new java.util.HashSet<>();
            for (JsonNode issue : recordedIssues) {
                var payload = issue.deepCopy();
                if (payload instanceof tools.jackson.databind.node.ObjectNode object) {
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
                && java.util.Objects.equals(reason, text(report, "terminationReason"))
                && finish.path("scenarioCount").asInt(-1) == run.getTotalCases()
                && (expectedFailure ? "FAILED" : "PASSED").equals(text(finish, "status"))
                && exactIds(report.path("selected"), chosen) && exactIds(report.path("started"),
                started)
                && exactIds(report.path("notRun"), notRun) && exactIds(report.path("incomplete"),
                incomplete)
                && report.path("issues").equals(issuePayloads)
                && (recordedCleanup == null ? report.path("cleanupEvidence")
                .isMissingNode()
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
        if (!value.getStatus().name().equals(text(row, "status")) || !value.getScenarioId()
            .equals(text(row, "scenarioId")) || !value.getModuleId().equals(text(row, "moduleId"))
            || row.path("durationMs").asLong(-1) != value.getDurationMs()
            || !java.util.Objects.equals(
            value.getMessage(), truncate(text(row, "message"), MAX_MESSAGE_LENGTH))) {
            return false;
        }
        var stored = (tools.jackson.databind.node.ObjectNode) mapper.readTree(
            value.getExecutionEvidence());
        stored.remove("type");
        stored.remove("runId");
        stored.remove("timestamp");
        return stored.equals(row);
    }

    private static boolean exactIds(JsonNode value, java.util.Set<String> expected) {
        if (!value.isArray() || value.size() != expected.size()) {
            return false;
        }
        java.util.Set<String> actual = new java.util.HashSet<>();
        for (JsonNode item : value) {
            if (!item.isString() || !actual.add(item.asString())) {
                return false;
            }
        }
        return actual.equals(expected);
    }

    private TestRunSelectedScenarioEntity selectedScenario(UUID runId, JsonNode event) {
        String scenario = required(event, "scenarioId"), module = required(event, "moduleId");
        return selected.findByRun_IdAndScenarioIdAndModuleId(runId, scenario, module)
            .orElseThrow(() -> protocol("Unselected scenario/module"));
    }

    private static RunException protocol(String message) {
        return new RunException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
            "WORKER_PROTOCOL_ERROR", message);
    }

    private TestRunStatus status(UUID id) {
        return transactions.execute(
            tx -> runs.findById(id).map(TestRunEntity::getStatus).orElse(TestRunStatus.FAILED));
    }

    private void cleanup(UUID id) {
        transactions.executeWithoutResult(tx -> credentials.deleteById(id));
    }

    private Path workspace(UUID id) {
        return storageProperties.getDataDirectory().toAbsolutePath().normalize().resolve("runs")
            .resolve(id.toString());
    }

    private void drainStderr(Process process, Path log) {
        try (var input = process.errorReader(
            StandardCharsets.UTF_8); var output = Files.newBufferedWriter(log)) {
            int total = 0;
            String line;
            while ((line = input.readLine()) != null) {
                String safe = sanitize(line) + System.lineSeparator();
                int allowed = Math.min(safe.length(), 10 * 1024 * 1024 - total);
                if (allowed > 0) {
                    output.write(safe, 0, allowed);
                    total += allowed;
                }
            }
        } catch (IOException exception) {
            org.slf4j.LoggerFactory.getLogger(TestRunExecutor.class)
                .warn("Worker diagnostic stream unavailable");
        }
    }

    private void terminate(Process process) {
        com.jdbctest.server.driver.WorkerProcessRunner.terminateProcess(process,
            execution.getTerminationGracePeriod());
    }

    private void terminateQuietly(Process process) {
        terminate(process);
    }

    private static String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    private static String text(JsonNode node, String field) {
        return node.path(field).isMissingNode() ? null : node.path(field).asString(null);
    }

    private static String required(JsonNode node, String field) {
        String value = text(node, field);
        if (value == null || value.isBlank()) {
            throw new RunException(org.springframework.http.HttpStatus.UNPROCESSABLE_CONTENT,
                "WORKER_PROTOCOL_ERROR", "Worker event is missing " + field);
        }
        return value;
    }

    private static String sanitize(String value) {
        return JdbcUrlSanitizer.sanitize(value == null ? null : value);
    }

    private record RunInput(UUID runId, String driverClass, List<String> artifacts, String jdbcUrl,
        String username, String adapterId, String password, String profile,
        List<String> modules, List<String> scenarios, JsonNode frozen) {

    }
}
