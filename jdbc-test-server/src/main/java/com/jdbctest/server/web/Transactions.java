package com.jdbctest.server.web;

import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Derives read-only transaction templates to skip dirty-checking on query paths.
 */
public final class Transactions {

    private Transactions() {
    }

    public static TransactionTemplate readOnly(TransactionTemplate base) {
        if (base == null) {
            return null;
        }
        PlatformTransactionManager manager = base.getTransactionManager();
        if (manager == null) {
            return base;
        }
        TransactionTemplate readOnly = new TransactionTemplate(manager, base);
        readOnly.setReadOnly(true);
        return readOnly;
    }
}
