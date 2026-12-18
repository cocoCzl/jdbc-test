package com.jdbctest.server.security;

import com.jdbctest.security.CredentialRedactor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

public final class JdbcUrlSanitizer {

    private static final String MASK = "[REDACTED]";
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private JdbcUrlSanitizer() {
    }

    public static String sanitize(String value) {
        return CredentialRedactor.sanitize(value);
    }

    public static boolean containsCredentials(String value) {
        return CredentialRedactor.containsCredentials(value);
    }

    public static String sanitizeJson(String source) {
        return MAPPER.writeValueAsString(sanitizeNode(MAPPER.readTree(source)));
    }

    public static JsonNode sanitizeTree(String source) {
        return sanitizeNode(MAPPER.readTree(source));
    }

    public static String sanitizeToJson(Object value) {
        return MAPPER.writeValueAsString(sanitizeNode(MAPPER.valueToTree(value)));
    }

    public static JsonNode sanitizeNode(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return node;
        }
        if (node.isString()) {
            return MAPPER.getNodeFactory().stringNode(CredentialRedactor.sanitize(node.asString()));
        }
        if (node.isArray()) {
            ArrayNode safe = MAPPER.createArrayNode();
            for (JsonNode item : node) {
                safe.add(sanitizeNode(item));
            }
            return safe;
        }
        if (node.isObject()) {
            ObjectNode safe = MAPPER.createObjectNode();
            node.properties().forEach(entry -> {
                String key = entry.getKey();
                JsonNode item = entry.getValue();
                if (CredentialRedactor.sensitiveKey(key) && item != null && !item.isNull()) {
                    safe.put(key, MASK);
                } else {
                    safe.set(key, sanitizeNode(item));
                }
            });
            return safe;
        }
        return node;
    }
}
