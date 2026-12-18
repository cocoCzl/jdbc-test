package com.jdbctest.server.connection;

import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

public interface DatabaseConnectionProfileRepository extends
    JpaRepository<DatabaseConnectionProfileEntity, UUID>,
    JpaSpecificationExecutor<DatabaseConnectionProfileEntity> {

    long countByDefaultDriver_Id(UUID driverId);

    @Override
    @EntityGraph(attributePaths = "defaultDriver")
    Page<DatabaseConnectionProfileEntity> findAll(Pageable pageable);

    @Override
    @EntityGraph(attributePaths = "defaultDriver")
    Page<DatabaseConnectionProfileEntity> findAll(
        Specification<DatabaseConnectionProfileEntity> spec, Pageable pageable);

    @EntityGraph(attributePaths = "defaultDriver")
    Page<DatabaseConnectionProfileEntity> findByAdapterId(String adapterId, Pageable pageable);
}
