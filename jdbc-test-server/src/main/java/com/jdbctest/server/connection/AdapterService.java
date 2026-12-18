package com.jdbctest.server.connection;

import com.jdbctest.catalog.AdapterDefinition;
import com.jdbctest.catalog.AdapterRegistry;
import com.jdbctest.catalog.ExecutionSupport;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Only source-maintained, bundled adapters can prepare new JDBC runs.
 */
@Service
public class AdapterService {

    private final List<AdapterResponse> responses;
    private final Map<String, AdapterResponse> snapshots;

    public AdapterService() {
        List<AdapterDefinition> bundled = AdapterRegistry.bundled().list();
        Map<String, AdapterResponse> map = LinkedHashMap.newLinkedHashMap(bundled.size());
        for (AdapterDefinition definition : bundled) {
            map.put(definition.id(), AdapterResponse.from(definition));
        }
        this.snapshots = Map.copyOf(map);
        this.responses = List.copyOf(map.values());
    }

    public List<AdapterResponse> list() {
        return responses;
    }

    public AdapterResponse snapshot(String id) {
        AdapterDefinition definition = required(id);
        AdapterResponse cached = snapshots.get(definition.id());
        return cached != null ? cached : AdapterResponse.from(definition);
    }

    public AdapterDefinition required(String id) {
        try {
            ExecutionSupport.requireActive(id);
        } catch (IllegalArgumentException exception) {
            throw new ConnectionException(HttpStatus.UNPROCESSABLE_CONTENT,
                "DATABASE_SUPPORT_RETIRED", "SQL Server execution is no longer supported");
        }
        AdapterRegistry registry = AdapterRegistry.bundled();
        if (id == null || !registry.contains(id)) {
            throw new ConnectionException(HttpStatus.UNPROCESSABLE_CONTENT,
                "BUILTIN_ADAPTER_REQUIRED",
                "Select a supported built-in database type or compatibility dialect; "
                    + "uploaded adapters are retired and cannot prepare new runs");
        }
        return registry.required(id);
    }
}
