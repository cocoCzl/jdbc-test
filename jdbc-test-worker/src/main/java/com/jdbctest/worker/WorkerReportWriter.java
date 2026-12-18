package com.jdbctest.worker;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.jdbctest.catalog.AdapterExecutionConfig;
import com.jdbctest.catalog.TestCaseDescriptor;
import com.jdbctest.extension.JdbcContext;
import java.io.IOException;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;

final class WorkerReportWriter {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private WorkerReportWriter() {
    }

    static Path write(Path workspace, WorkerRunRequest request,
        List<TestCaseDescriptor> selected, WorkerExecutionEvidence evidence)
        throws IOException {
        String runId = request.runId();
        List<Map<String, Object>> results = evidence.results();
        Set<String> started = evidence.started();
        Path reportDir = workspace.resolve("report");
        Files.createDirectories(reportDir);
        long passed = 0;
        long failed = 0;
        long skipped = 0;
        long aborted = 0;
        Set<String> completed = HashSet.newHashSet(results.size());
        Map<String, Map<String, Object>> scenarioResults =
            LinkedHashMap.newLinkedHashMap(results.size());
        for (Map<String, Object> row : results) {
            String id = String.valueOf(row.get("scenarioId"));
            completed.add(id);
            scenarioResults.putIfAbsent(id, row);
            Object status = row.get("status");
            if ("PASSED".equals(status)) {
                passed++;
            } else if ("FAILED".equals(status)) {
                failed++;
            } else if ("SKIPPED".equals(status)) {
                skipped++;
            } else if ("ABORTED".equals(status)) {
                aborted++;
            }
        }
        List<String> selectedIds = new ArrayList<>(selected.size());
        List<String> notRun = new ArrayList<>();
        for (TestCaseDescriptor descriptor : selected) {
            String id = descriptor.scenarioId();
            selectedIds.add(id);
            if (!started.contains(id) && !completed.contains(id)) {
                notRun.add(id);
            }
        }
        selectedIds.sort(String::compareTo);
        notRun.sort(String::compareTo);
        List<String> startedIds = new ArrayList<>(started);
        startedIds.sort(String::compareTo);
        List<String> incomplete = new ArrayList<>();
        for (String id : startedIds) {
            if (!completed.contains(id)) {
                incomplete.add(id);
            }
        }
        Map<String, Object> report = new LinkedHashMap<>();
        report.put("report_schema_version", "2.0.0");
        report.put("scope", request.scope());
        report.put("testDomain", "JDBC_CONTRACT");
        report.put("adapterSnapshot", request.adapterSnapshot());
        report.put("adapterExecution", request.adapterExecution() == null
            ? AdapterExecutionConfig.load(request.connection().adapterId())
            : request.adapterExecution());
        report.put("metadataEvidence", JdbcContext.metadataEvidence());
        report.put("capabilities", request.capabilities());
        report.put("dataSources", request.driver().dataSources() == null ? Map.of()
            : request.driver().dataSources().toMap());
        report.put("objectPrefix", request.objectPrefix());
        report.put("selected", selectedIds);
        report.put("started", startedIds);
        report.put("notRun", notRun);
        report.put("incomplete", incomplete);
        report.put("issues", evidence.issues());
        report.put("cleanupEvidence", evidence.cleanupEvidence());
        report.put("terminationReason", evidence.terminationReason());
        Path ledger = workspace.resolve("object-ledger.yaml");
        if (Files.isRegularFile(ledger)) {
            try (Reader reader = Files.newBufferedReader(ledger, StandardCharsets.UTF_8)) {
                report.put("objectLedger", new Yaml(
                    new SafeConstructor(new LoaderOptions())).load(reader));
            }
        }
        report.put("runId", runId);
        report.put("scenario_results", scenarioResults);
        report.put("summary",
            Map.of("total", selected.size(), "completed", results.size(), "started",
                started.size(), "passed", passed, "failed", failed, "skipped", skipped,
                "aborted", aborted));
        Path output = reportDir.resolve("report.json");
        MAPPER.writerWithDefaultPrettyPrinter()
            .writeValue(output.toFile(), CredentialSanitizer.project(report));
        return output;
    }
}
