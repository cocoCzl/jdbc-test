package com.jdbctest.server.run;

import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jdbctest.server.connection.DatabaseConnectionProfileEntity;
import com.jdbctest.server.connection.DatabaseConnectionProfileRepository;
import com.jdbctest.server.driver.DriverSourceType;
import com.jdbctest.server.driver.JdbcDriverPackageEntity;
import com.jdbctest.server.driver.JdbcDriverPackageRepository;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:compare-search;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=", "spring.flyway.enabled=false",
    "spring.jpa.hibernate.ddl-auto=create-drop",
    "jdbc-test.security.master-key=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="})
class RunComparisonAndSearchTest {

    @TempDir
    static Path directory;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("jdbc-test.storage.data-directory", () -> directory.toString());
    }

    @Autowired
    WebApplicationContext context;
    @Autowired
    JdbcDriverPackageRepository drivers;
    @Autowired
    DatabaseConnectionProfileRepository connections;
    @Autowired
    TestRunRepository runs;
    @Autowired
    TestRunSelectedScenarioRepository selectedScenarios;
    @Autowired
    TestRunModuleRepository runModules;
    @Autowired
    TestCaseResultRepository results;
    @MockitoBean
    TestRunScheduler scheduler;

    MockMvc mvc;
    TestRunEntity baseline;
    TestRunEntity candidate;
    TestRunEntity running;

    @BeforeEach
    void setup() {
        results.deleteAll();
        runs.deleteAll();
        connections.deleteAll();
        drivers.deleteAll();
        mvc = MockMvcBuilders.webAppContextSetup(context).build();

        JdbcDriverPackageEntity driverOld = drivers.save(
            new JdbcDriverPackageEntity("PG JDBC Old", "PostgreSQL", "42.7.2",
                "org.postgresql.Driver", DriverSourceType.UPLOAD));
        JdbcDriverPackageEntity driverNew = drivers.save(
            new JdbcDriverPackageEntity("PG JDBC New", "PostgreSQL", "42.7.5",
                "org.postgresql.Driver", DriverSourceType.UPLOAD));

        DatabaseConnectionProfileEntity pgConn = new DatabaseConnectionProfileEntity(
            "Primary PG QA", "postgresql", "postgresql", "jdbc:postgresql://db.local:5432/qa",
            "qa_user");
        pgConn.setDescription("Main regression target");
        pgConn.setDefaultDriver(driverOld);
        pgConn = connections.save(pgConn);

        DatabaseConnectionProfileEntity mysqlConn = new DatabaseConnectionProfileEntity(
            "Secondary MySQL", "mysql", "mysql", "jdbc:mysql://db.local:3306/qa", "root");
        mysqlConn.setDefaultDriver(driverNew);
        connections.save(mysqlConn);

        baseline = new TestRunEntity(pgConn, driverOld, "CORE", "Primary PG QA", "postgresql",
            "postgresql", "jdbc:postgresql://db.local:5432/qa", "PG JDBC Old", "PostgreSQL",
            "42.7.2", "org.postgresql.Driver", "fp-old");
        baseline.setName("PG 42.7.2 Baseline");
        baseline.setStatus(TestRunStatus.SUCCEEDED);
        baseline.markStarted();
        baseline.markFinished();
        baseline.setTotalCases(6);
        baseline.recordCase(TestCaseResultStatus.PASSED);
        baseline.recordCase(TestCaseResultStatus.FAILED);
        baseline.recordCase(TestCaseResultStatus.FAILED);
        baseline.recordCase(TestCaseResultStatus.SKIPPED);
        baseline.recordCase(TestCaseResultStatus.PASSED);
        baseline.recordCase(TestCaseResultStatus.PASSED);
        baseline = runs.save(baseline);

        candidate = new TestRunEntity(pgConn, driverNew, "CORE", "Primary PG QA", "postgresql",
            "postgresql", "jdbc:postgresql://db.local:5432/qa", "PG JDBC New", "PostgreSQL",
            "42.7.5", "org.postgresql.Driver", "fp-new");
        candidate.setName("PG 42.7.5 Candidate");
        candidate.setStatus(TestRunStatus.SUCCEEDED);
        candidate.markStarted();
        candidate.markFinished();
        candidate.setTotalCases(6);
        candidate.recordCase(TestCaseResultStatus.FAILED);
        candidate.recordCase(TestCaseResultStatus.PASSED);
        candidate.recordCase(TestCaseResultStatus.FAILED);
        candidate.recordCase(TestCaseResultStatus.PASSED);
        candidate.recordCase(TestCaseResultStatus.PASSED);
        candidate.recordCase(TestCaseResultStatus.PASSED);
        candidate = runs.save(candidate);

        running = new TestRunEntity(pgConn, driverNew, "CORE", "Primary PG QA", "postgresql",
            "postgresql", "jdbc:postgresql://db.local:5432/qa", "PG JDBC New", "PostgreSQL",
            "42.7.5", "org.postgresql.Driver", "fp-new");
        running.setName("Active Run");
        running.setStatus(TestRunStatus.RUNNING);
        running = runs.save(running);

        saveResult(baseline, "statement.regression_case", "statement", "Regression 100% check",
            TestCaseResultStatus.PASSED, 10L, null);
        saveResult(candidate, "statement.regression_case", "statement", "Regression 100% check",
            TestCaseResultStatus.FAILED, 25L,
            "Failed against jdbc:postgresql://db.local:5432/qa?password=secret");

        saveResult(baseline, "connection.fixed_case", "connection", "Fixed timeout behavior",
            TestCaseResultStatus.FAILED, 30L, "Timed out");
        saveResult(candidate, "connection.fixed_case", "connection", "Fixed timeout behavior",
            TestCaseResultStatus.PASSED, 15L, null);

        saveResult(baseline, "statement.still_bad", "statement", "Persistent failure",
            TestCaseResultStatus.FAILED, 20L, "Still broken");
        saveResult(candidate, "statement.still_bad", "statement", "Persistent failure",
            TestCaseResultStatus.FAILED, 22L, "Still broken");

        saveResult(baseline, "statement.skip_to_pass", "statement", "Skipped to passed",
            TestCaseResultStatus.SKIPPED, 0L, null);
        saveResult(candidate, "statement.skip_to_pass", "statement", "Skipped to passed",
            TestCaseResultStatus.PASSED, 8L, null);

        saveResult(baseline, "statement.stable_pass", "statement", "Always passing",
            TestCaseResultStatus.PASSED, 5L, null);
        saveResult(candidate, "statement.stable_pass", "statement", "Always passing",
            TestCaseResultStatus.PASSED, 6L, null);

        saveResult(baseline, "statement.only_in_base", "statement", "Removed scenario",
            TestCaseResultStatus.PASSED, 4L, null);
        saveResult(candidate, "statement.only_in_cand", "statement", "Added scenario",
            TestCaseResultStatus.PASSED, 9L, null);
    }

    private void saveResult(TestRunEntity run, String scenarioId, String moduleId,
        String displayName, TestCaseResultStatus status, long durationMs, String message) {
        TestCaseResultEntity row = new TestCaseResultEntity(run, scenarioId, moduleId, displayName,
            status);
        row.complete(durationMs, message, null);
        results.save(row);
    }

    @Test
    void comparesTwoFinishedRunsClassifiesAllDiffTypesAndSanitizesMessages() throws Exception {
        mvc.perform(get("/api/runs/compare")
                .param("baselineId", baseline.getId().toString())
                .param("candidateId", candidate.getId().toString()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.environment.sameConnection").value(true))
            .andExpect(jsonPath("$.environment.sameDriverVersion").value(false))
            .andExpect(jsonPath("$.environment.sameSelection").value(false))
            .andExpect(jsonPath("$.summary.totalScenarios").value(7))
            .andExpect(jsonPath("$.summary.newFailures").value(1))
            .andExpect(jsonPath("$.summary.fixed").value(1))
            .andExpect(jsonPath("$.summary.stillFailing").value(1))
            .andExpect(jsonPath("$.summary.changed").value(1))
            .andExpect(jsonPath("$.summary.added").value(1))
            .andExpect(jsonPath("$.summary.removed").value(1))
            .andExpect(jsonPath("$.summary.unchanged").value(1))
            .andExpect(jsonPath("$.items[0].scenarioId").value("statement.regression_case"))
            .andExpect(jsonPath("$.items[0].changeType").value("NEW_FAILURE"))
            .andExpect(jsonPath("$.items[0].candidateMessage",
                not(hasItem("secret"))))
            .andExpect(jsonPath("$.items[*].changeType",
                containsInAnyOrder("NEW_FAILURE", "STILL_FAILING", "FIXED", "CHANGED", "ADDED",
                    "REMOVED", "UNCHANGED")));
    }

    @Test
    void rejectsSameRunAndUnfinishedRunInComparison() throws Exception {
        mvc.perform(get("/api/runs/compare")
                .param("baselineId", baseline.getId().toString())
                .param("candidateId", baseline.getId().toString()))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("RUN_COMPARE_SAME_RUN"));

        mvc.perform(get("/api/runs/compare")
                .param("baselineId", baseline.getId().toString())
                .param("candidateId", running.getId().toString()))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("RUN_NOT_FINISHED"));
    }

    @Test
    void searchesResultsRunsConnectionsAndDriversWithLikeEscaping() throws Exception {
        mvc.perform(get("/api/runs/{id}/results", candidate.getId()).param("q", "100%"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].scenarioId").value("statement.regression_case"));

        mvc.perform(get("/api/runs/{id}/results", candidate.getId())
                .param("status", "PASSED")
                .param("q", "FIXED"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].scenarioId").value("connection.fixed_case"));

        mvc.perform(get("/api/runs").param("q", "42.7.5"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(2));

        mvc.perform(get("/api/connections").param("q", "mysql"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].name").value("Secondary MySQL"));

        mvc.perform(get("/api/drivers").param("q", "42.7.5"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].name").value("PG JDBC New"));
    }

    @Test
    void deletesTerminalRunAndDiskDirectoryWhileRejectingActiveRunsAndExposesConnectionId()
        throws Exception {
        selectedScenarios.save(new TestRunSelectedScenarioEntity(baseline, "statement.stable_pass",
            "statement"));
        runModules.save(new TestRunModuleEntity(baseline, "statement", "Statement"));
        Path runDir = directory.resolve("runs").resolve(baseline.getId().toString());
        Files.createDirectories(runDir.resolve("report"));
        Files.writeString(runDir.resolve("report").resolve("report.json"), "{}");

        mvc.perform(get("/api/runs/{id}", baseline.getId()))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.connection.id").isNotEmpty());

        mvc.perform(delete("/api/runs/{id}", running.getId()))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("RUN_STILL_ACTIVE"));

        mvc.perform(delete("/api/runs/{id}", baseline.getId()))
            .andExpect(status().isNoContent());

        assertFalse(Files.exists(runDir));
        assertTrue(results.findByRun_Id(baseline.getId()).isEmpty());
        mvc.perform(get("/api/runs/{id}", baseline.getId()))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("RUN_NOT_FOUND"));
    }
}
