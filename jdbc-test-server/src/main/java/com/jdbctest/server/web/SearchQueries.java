package com.jdbctest.server.web;

import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import java.util.Locale;

/**
 * Shared normalization and LIKE-escaping for case-insensitive keyword search.
 */
public final class SearchQueries {

    public static final int MAX_LENGTH = 200;
    private static final char ESCAPE_CHAR = '\\';

    private SearchQueries() {
    }

    public static String normalize(String query) {
        if (query == null) {
            return null;
        }
        String trimmed = query.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() > MAX_LENGTH ? trimmed.substring(0, MAX_LENGTH) : trimmed;
    }

    public static String likePattern(String normalized) {
        String lower = normalized.toLowerCase(Locale.ROOT);
        StringBuilder escaped = new StringBuilder(lower.length() + 4);
        escaped.append('%');
        for (int index = 0; index < lower.length(); index++) {
            char character = lower.charAt(index);
            if (character == ESCAPE_CHAR || character == '%' || character == '_') {
                escaped.append(ESCAPE_CHAR);
            }
            escaped.append(character);
        }
        escaped.append('%');
        return escaped.toString();
    }

    public static Predicate containsIgnoreCase(CriteriaBuilder builder, Expression<String> field,
        String pattern) {
        return builder.like(builder.lower(builder.coalesce(field, "")), pattern, ESCAPE_CHAR);
    }
}
