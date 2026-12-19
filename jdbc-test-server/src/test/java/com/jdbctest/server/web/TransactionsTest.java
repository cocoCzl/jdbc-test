package com.jdbctest.server.web;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

import org.junit.jupiter.api.Test;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

class TransactionsTest {

    @Test
    void readOnlyCopiesTransactionSettingsAndEnablesReadOnly() {
        PlatformTransactionManager manager = mock(PlatformTransactionManager.class);
        TransactionTemplate base = new TransactionTemplate(manager);
        base.setTimeout(30);
        base.setPropagationBehavior(TransactionTemplate.PROPAGATION_REQUIRES_NEW);

        TransactionTemplate readOnly = Transactions.readOnly(base);

        assertTrue(readOnly.isReadOnly());
        assertFalse(base.isReadOnly());
        assertSame(manager, readOnly.getTransactionManager());
        assertTrue(readOnly.getTimeout() == 30);
        assertTrue(
            readOnly.getPropagationBehavior() == TransactionTemplate.PROPAGATION_REQUIRES_NEW);
    }

    @Test
    void readOnlyFallsBackToBaseWhenTransactionManagerIsNull() {
        TransactionTemplate base = new TransactionTemplate();

        TransactionTemplate readOnly = Transactions.readOnly(base);

        assertSame(base, readOnly);
    }
}
