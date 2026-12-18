package com.jdbctest.server.run;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TestRunModuleRepository extends JpaRepository<TestRunModuleEntity, UUID> {

    @Modifying
    @Query("delete from TestRunModuleEntity m where m.run.id = :runId")
    void deleteAllByRunId(@Param("runId") UUID runId);
}
