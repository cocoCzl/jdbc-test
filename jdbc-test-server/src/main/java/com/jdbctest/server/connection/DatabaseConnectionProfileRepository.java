package com.jdbctest.server.connection;

import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DatabaseConnectionProfileRepository extends
    JpaRepository<DatabaseConnectionProfileEntity, UUID> {

    long countByDefaultDriver_Id(UUID driverId);

    @Override
    @EntityGraph(attributePaths = "defaultDriver")
    Page<DatabaseConnectionProfileEntity> findAll(Pageable pageable);

    @EntityGraph(attributePaths = "defaultDriver")
    Page<DatabaseConnectionProfileEntity> findByAdapterId(String adapterId, Pageable pageable);
}
