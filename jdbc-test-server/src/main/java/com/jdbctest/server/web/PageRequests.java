package com.jdbctest.server.web;

import java.util.Set;
import java.util.function.Function;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

/**
 * Shared validation and parsing for bounded paginated list queries.
 */
public final class PageRequests {

    private static final int MAX_PAGE_SIZE = 100;

    private PageRequests() {
    }

    public static <E extends RuntimeException> PageRequest parse(int page, int size, String sort,
        Set<String> allowedFields, String defaultSort, Function<String, E> invalid) {
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw invalid.apply("Invalid pagination parameters");
        }
        String[] parts = (sort == null ? defaultSort : sort).split(",", -1);
        if (parts.length != 2 || !allowedFields.contains(parts[0])) {
            throw invalid.apply("Unsupported sort field");
        }
        Sort.Direction direction;
        try {
            direction = Sort.Direction.fromString(parts[1]);
        } catch (IllegalArgumentException exception) {
            throw invalid.apply("Invalid sort direction");
        }
        return PageRequest.of(page, size, Sort.by(direction, parts[0]));
    }
}
