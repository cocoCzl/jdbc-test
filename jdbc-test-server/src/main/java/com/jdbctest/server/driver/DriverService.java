package com.jdbctest.server.driver;

import com.jdbctest.server.connection.DatabaseConnectionProfileRepository;
import com.jdbctest.server.run.TestRunRepository;
import com.jdbctest.server.web.PageRequests;
import com.jdbctest.server.web.SearchQueries;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

@Service
final class DriverService {

    private static final Logger LOG = LoggerFactory.getLogger(DriverService.class);
    private static final Set<String> SORT_FIELDS = Set.of("name", "vendor", "version", "status",
        "createdAt");
    private final JdbcDriverPackageRepository packages;
    private final JdbcDriverArtifactRepository artifacts;
    private final DatabaseConnectionProfileRepository connections;
    private final TestRunRepository runs;
    private final DriverStorage storage;
    private final DriverValidationProcess validationProcess;
    private final TransactionTemplate transactions;

    DriverService(JdbcDriverPackageRepository packages, JdbcDriverArtifactRepository artifacts,
        DatabaseConnectionProfileRepository connections, TestRunRepository runs,
        DriverStorage storage,
        DriverValidationProcess validationProcess, TransactionTemplate transactions) {
        this.packages = packages;
        this.artifacts = artifacts;
        this.connections = connections;
        this.runs = runs;
        this.storage = storage;
        this.validationProcess = validationProcess;
        this.transactions = transactions;
    }

    DriverResponse create(CreateDriverRequest request, List<MultipartFile> files) {
        DriverStorage.StagedDriverPackage staged;
        try {
            staged = storage.stage(files);
        } catch (IOException exception) {
            throw new DriverException(HttpStatus.INTERNAL_SERVER_ERROR, "DRIVER_STORAGE_ERROR",
                "Unable to store driver artifacts");
        }
        try {
            Set<String> detected = DriverPackageInspector.detectDriverClasses(staged);
            String driverClass = selectDriverClass(optional(request.driverClass()), detected);
            requireActive(driverClass, request.urlPrefix(), request.defaultSqlDialect());
            String fingerprint = DriverPackageInspector.fingerprint(staged.artifacts());
            packages.findByPackageFingerprint(fingerprint).ifPresent(existing -> {
                throw duplicate(existing.getId());
            });
            JdbcDriverPackageEntity entity = new JdbcDriverPackageEntity(required(request.name()),
                required(request.vendor()), required(request.version()), driverClass,
                DriverSourceType.UPLOAD);
            entity.setUrlPrefix(optional(request.urlPrefix()));
            entity.setDataSources(request.dataSources());
            entity.setDefaultSqlDialect(defaultDialect(request.defaultSqlDialect()));
            entity.setPackageFingerprint(fingerprint);
            List<DriverStorage.StoredArtifact> stored = storage.moveToDriver(staged,
                entity.getId());
            try {
                return transactions.execute(status -> {
                    packages.saveAndFlush(entity);
                    List<JdbcDriverArtifactEntity> records = stored.stream().map(
                        item -> new JdbcDriverArtifactEntity(item.id(), entity, item.fileName(),
                            item.storageKey(), item.size(), item.sha256())).toList();
                    artifacts.saveAll(records);
                    return response(entity, records);
                });
            } catch (DataIntegrityViolationException exception) {
                cleanupStoredDriver(entity.getId());
                JdbcDriverPackageEntity existing = packages.findByPackageFingerprint(fingerprint)
                    .orElse(null);
                throw duplicate(existing == null ? null : existing.getId());
            } catch (RuntimeException | Error failure) {
                cleanupStoredDriver(entity.getId());
                throw failure;
            }
        } catch (IOException exception) {
            throw new DriverException(HttpStatus.INTERNAL_SERVER_ERROR, "DRIVER_STORAGE_ERROR",
                "Unable to finalize driver artifacts");
        } finally {
            storage.deleteStaging(staged);
        }
    }

    DriverResponse get(UUID id) {
        return response(requirePackage(id), artifacts.findByDriver_Id(id));
    }

    DriverPageResponse list(int page, int size, String sort) {
        return list(page, size, sort, null);
    }

    DriverPageResponse list(int page, int size, String sort, String queryText) {
        var pageable = PageRequests.parse(page, size, sort, SORT_FIELDS, "createdAt,desc",
            message -> new DriverException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", message));
        String normalizedQuery = SearchQueries.normalize(queryText);
        org.springframework.data.domain.Page<JdbcDriverPackageEntity> result;
        if (normalizedQuery != null) {
            String pattern = SearchQueries.likePattern(normalizedQuery);
            org.springframework.data.jpa.domain.Specification<JdbcDriverPackageEntity> spec =
                (root, query, builder) -> builder.or(
                    SearchQueries.containsIgnoreCase(builder, root.get("name"), pattern),
                    SearchQueries.containsIgnoreCase(builder, root.get("vendor"), pattern),
                    SearchQueries.containsIgnoreCase(builder, root.get("version"), pattern),
                    SearchQueries.containsIgnoreCase(builder, root.get("driverClass"), pattern));
            result = packages.findAll(spec, pageable);
        } else {
            result = packages.findAll(pageable);
        }
        if (result.isEmpty()) {
            return new DriverPageResponse(List.of(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages());
        }
        var byDriver = artifacts.findByDriver_IdIn(result.getContent().stream()
                .map(JdbcDriverPackageEntity::getId).toList()).stream()
            .collect(java.util.stream.Collectors.groupingBy(item -> item.getDriver().getId()));
        List<DriverResponse> items = result.getContent().stream()
            .map(entity -> response(entity, byDriver.getOrDefault(entity.getId(), List.of())))
            .toList();
        return new DriverPageResponse(items, result.getNumber(), result.getSize(),
            result.getTotalElements(), result.getTotalPages());
    }

    DriverResponse update(UUID id, UpdateDriverRequest request) {
        return transactions.execute(status -> {
            JdbcDriverPackageEntity entity = packages.findForUpdate(id).orElseThrow(
                () -> new DriverException(HttpStatus.NOT_FOUND, "DRIVER_NOT_FOUND",
                    "Driver was not found"));
            requireActive(request.driverClass(), request.urlPrefix(), request.defaultSqlDialect());
            entity.updateMetadata(required(request.name()), required(request.vendor()),
                required(request.version()), optional(request.urlPrefix()),
                required(request.driverClass()));
            if (request.dataSources() != null) {
                entity.setDataSources(request.dataSources());
            }
            if (request.defaultSqlDialect() != null) {
                entity.setDefaultSqlDialect(defaultDialect(request.defaultSqlDialect()));
            }
            packages.save(entity);
            return response(entity, artifacts.findByDriver_Id(id));
        });
    }

    void delete(UUID id) {
        JdbcDriverPackageEntity entity = requirePackage(id);
        if (connections.countByDefaultDriver_Id(id) > 0 || runs.countByDriver_Id(id) > 0) {
            throw new DriverException(HttpStatus.CONFLICT, "DRIVER_IN_USE",
                "Driver is referenced by a connection or test run");
        }
        try {
            transactions.executeWithoutResult(status -> {
                artifacts.deleteByDriver_Id(id);
                packages.delete(entity);
            });
        } catch (DataIntegrityViolationException exception) {
            throw new DriverException(HttpStatus.CONFLICT, "DRIVER_IN_USE",
                "Driver is referenced by another resource");
        }
        try {
            storage.deleteDriver(id);
        } catch (IOException exception) {
            LOG.warn("Driver storage cleanup failed for {}", id);
        }
    }

    DriverValidationResponse validate(UUID id) {
        // Serialize only snapshot acquisition; no transaction or row lock spans Worker execution.
        ValidationInput input = transactions.execute(tx -> {
            var entity = packages.findForUpdate(id).orElseThrow(
                () -> new DriverException(HttpStatus.NOT_FOUND, "DRIVER_NOT_FOUND",
                    "Driver was not found"));
            requireActive(entity.getDriverClass(), entity.getUrlPrefix(),
                entity.getDefaultSqlDialect());
            long revision = entity.beginValidation();
            packages.saveAndFlush(entity);
            return new ValidationInput(revision, entity.getDriverClass(),
                artifacts.findByDriver_Id(id).stream()
                    .map(item -> storage.resolve(item.getStorageKey())).toList());
        });
        try {
            DriverValidationResponse result = validationProcess.validate(input.driverClass(),
                input.files());
            applyValidation(id, input.revision(), DriverPackageStatus.VALIDATED);
            return result;
        } catch (DriverException exception) {
            if (!Set.of("WORKER_UNAVAILABLE", "WORKER_BUSY", "DRIVER_VALIDATION_STALE")
                .contains(exception.code())) {
                applyValidation(id, input.revision(), DriverPackageStatus.INVALID);
            }
            throw exception;
        }
    }

    private void applyValidation(UUID id, long revision, DriverPackageStatus status) {
        Integer applied = transactions.execute(
            tx -> packages.applyValidation(id, revision, status, java.time.Instant.now()));
        if (!Integer.valueOf(1).equals(applied)) {
            throw new DriverException(HttpStatus.CONFLICT, "DRIVER_VALIDATION_STALE",
                "Driver configuration changed, another validation started, or the driver was deleted; retry");
        }
    }

    private record ValidationInput(long revision, String driverClass,
        List<java.nio.file.Path> files) {

    }

    private static void requireActive(String... values) {
        try {
            com.jdbctest.catalog.ExecutionSupport.requireActive(values);
        } catch (IllegalArgumentException exception) {
            throw new DriverException(HttpStatus.UNPROCESSABLE_CONTENT, "DATABASE_SUPPORT_RETIRED",
                "SQL Server execution is no longer supported");
        }
    }

    private static String defaultDialect(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        if (com.jdbctest.catalog.AdapterRegistry.bundled().list().stream()
            .noneMatch(adapter -> adapter.dialect().code().equals(value))) {
            throw new DriverException(HttpStatus.BAD_REQUEST, "ADAPTER_DIALECT_INVALID",
                "Select a dialect declared by an active adapter");
        }
        return com.jdbctest.catalog.SqlDialect.fromCode(value).code();
    }

    private static String selectDriverClass(String requested, Set<String> detected) {
        if (requested != null) {
            return requested;
        }
        if (detected.size() == 1) {
            return detected.iterator().next();
        }
        if (detected.size() > 1) {
            throw new DriverException(HttpStatus.UNPROCESSABLE_CONTENT, "DRIVER_CLASS_AMBIGUOUS",
                "Multiple JDBC driver classes were detected",
                java.util.Map.of("candidates", List.copyOf(detected)));
        }
        throw new DriverException(HttpStatus.UNPROCESSABLE_CONTENT, "DRIVER_INVALID",
            "driverClass is required when SPI metadata does not identify a driver");
    }

    private JdbcDriverPackageEntity requirePackage(UUID id) {
        return packages.findById(id).orElseThrow(
            () -> new DriverException(HttpStatus.NOT_FOUND, "DRIVER_NOT_FOUND",
                "Driver was not found"));
    }

    private void cleanupStoredDriver(UUID id) {
        try {
            storage.deleteDriver(id);
        } catch (IOException cleanupFailure) {
            LOG.warn("Driver storage rollback failed for {}", id);
        }
    }

    private static DriverException duplicate(UUID id) {
        return new DriverException(HttpStatus.CONFLICT, "DRIVER_PACKAGE_ALREADY_EXISTS",
            "An identical driver package already exists",
            id == null ? java.util.Map.of() : java.util.Map.of("driverId", id));
    }

    private static String required(String value) {
        String normalized = optional(value);
        if (normalized == null) {
            throw new DriverException(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR",
                "Required metadata must not be blank");
        }
        return normalized;
    }

    private static String optional(String value) {
        if (value == null) {
            return null;
        }
        String normalized = value.trim();
        return normalized.isEmpty() ? null : normalized;
    }

    private static DriverResponse response(JdbcDriverPackageEntity entity,
        List<JdbcDriverArtifactEntity> records) {
        return new DriverResponse(entity.getId(), entity.getName(), entity.getVendor(),
            entity.getVersion(), entity.getDriverClass(), entity.getUrlPrefix(),
            entity.getSourceType(),
            entity.getStatus(), entity.getPackageFingerprint(), entity.getCreatedAt().toString(),
            entity.getUpdatedAt().toString(), records.stream().map(
            item -> new DriverArtifactResponse(item.getId(), item.getFileName(), item.getSize(),
                item.getSha256())).toList(), entity.getDataSources(),
            entity.getDefaultSqlDialect());
    }
}
