package com.jdbctest.server.web;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Sort;

class PageRequestsTest {

    private static final Set<String> ALLOWED = Set.of("createdAt", "name");

    @Test
    void parsesDefaultAndExplicitSort() {
        var defaultPage = PageRequests.parse(0, 20, null, ALLOWED, "createdAt,desc",
            IllegalArgumentException::new);
        assertEquals(0, defaultPage.getPageNumber());
        assertEquals(20, defaultPage.getPageSize());
        assertEquals(Sort.by(Sort.Direction.DESC, "createdAt"), defaultPage.getSort());

        var custom = PageRequests.parse(2, 50, "name,asc", ALLOWED, "createdAt,desc",
            IllegalArgumentException::new);
        assertEquals(2, custom.getPageNumber());
        assertEquals(50, custom.getPageSize());
        assertEquals(Sort.by(Sort.Direction.ASC, "name"), custom.getSort());
    }

    @Test
    void rejectsOutOfBoundsPaginationAndInvalidSort() {
        assertThrows(IllegalArgumentException.class,
            () -> PageRequests.parse(-1, 20, null, ALLOWED, "createdAt,desc",
                IllegalArgumentException::new));
        assertThrows(IllegalArgumentException.class,
            () -> PageRequests.parse(0, 0, null, ALLOWED, "createdAt,desc",
                IllegalArgumentException::new));
        assertThrows(IllegalArgumentException.class,
            () -> PageRequests.parse(0, 101, null, ALLOWED, "createdAt,desc",
                IllegalArgumentException::new));
        assertThrows(IllegalArgumentException.class,
            () -> PageRequests.parse(0, 20, "unknown,asc", ALLOWED, "createdAt,desc",
                IllegalArgumentException::new));
        assertThrows(IllegalArgumentException.class,
            () -> PageRequests.parse(0, 20, "name,sideways", ALLOWED, "createdAt,desc",
                IllegalArgumentException::new));
    }
}
