package com.jdbctest.worker;

import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class CredentialSanitizer {

    private static final String MASK = "[REDACTED]";
    private static final String QUOTED_MASK = Pattern.quote(MASK);
    private static final String MASK_REPLACEMENT = Matcher.quoteReplacement(MASK);
    private static final Set<String> SANITIZED_FIELDS = Set.of("message", "stackTrace",
        "sql", "template", "value", "manifest",
        "databaseProductName", "databaseProductVersion", "driverName", "driverVersion");
    private static volatile Pattern knownPasswordPattern;

    private CredentialSanitizer() {
    }

    static void password(String value) {
        if (value == null || value.isEmpty()) {
            knownPasswordPattern = null;
        } else {
            // Match the complete raw secret first, but do not replace substrings of an existing mask.
            knownPasswordPattern = Pattern.compile(Pattern.quote(value) + "|" + QUOTED_MASK);
        }
    }

    static String sanitize(String value) {
        String raw = value == null ? "" : value;
        Pattern pattern = knownPasswordPattern;
        if (pattern != null) {
            raw = pattern.matcher(raw).replaceAll(MASK_REPLACEMENT);
        }
        return com.jdbctest.security.CredentialRedactor.sanitize(raw);
    }

    static Object project(Object value) {
        if (value instanceof java.util.Map<?, ?> fields) {
            var result = new java.util.LinkedHashMap<String, Object>();
            fields.forEach((key, item) -> {
                String name = String.valueOf(key);
                result.put(name,
                    com.jdbctest.security.CredentialRedactor.sensitiveKey(name) && item != null
                        ? MASK
                        : "rows".equals(name) ? sqlValues(item)
                            : item instanceof String text && SANITIZED_FIELDS.contains(name)
                                ? sanitize(text) : project(item));
            });
            return result;
        }
        if (value instanceof java.util.List<?> values) {
            return values.stream().map(CredentialSanitizer::project).toList();
        }
        return com.jdbctest.security.CredentialRedactor.sanitizeValue(value);
    }

    private static Object sqlValues(Object value) {
        if (value instanceof String text) {
            return sanitize(text);
        }
        if (value instanceof java.util.List<?> rows) {
            return rows.stream().map(CredentialSanitizer::sqlValues).toList();
        }
        return project(value);
    }
}
