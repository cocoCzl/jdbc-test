package com.jdbctest.server.run;

import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.FutureTask;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Local FIFO dispatcher. Database status remains authoritative when a queued task begins.
 */
@Component
final class TestRunScheduler {

    private static final Logger LOG = LoggerFactory.getLogger(TestRunScheduler.class);
    private final ThreadPoolExecutor queue;
    private final TestRunExecutor executor;
    private final TestRunRepository runs;
    private final TestRunCredentialRepository credentials;
    private final TransactionTemplate transactions;
    private final RunEventPublisher events;
    private final TestRunSelectedScenarioRepository selected;
    private final ReentrantLock lifecycleLock = new ReentrantLock();
    private volatile boolean accepting = true;

    TestRunScheduler(ExecutionProperties properties, TestRunExecutor executor,
        TestRunRepository runs,
        TestRunCredentialRepository credentials, TransactionTemplate transactions,
        RunEventPublisher events, TestRunSelectedScenarioRepository selected) {
        if (properties.getMaxConcurrentRuns() < 1) {
            throw new IllegalArgumentException("maxConcurrentRuns must be positive");
        }
        if (properties.getQueueCapacity() < 1) {
            throw new IllegalArgumentException("queueCapacity must be positive");
        }
        this.queue = new ThreadPoolExecutor(properties.getMaxConcurrentRuns(),
            properties.getMaxConcurrentRuns(), 0L, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(properties.getQueueCapacity()),
            Thread.ofVirtual().name("jdbc-test-run-", 0).factory(),
            new ThreadPoolExecutor.AbortPolicy());
        this.executor = executor;
        this.runs = runs;
        this.credentials = credentials;
        this.transactions = transactions;
        this.events = events;
        this.selected = selected;
    }

    void enqueue(UUID runId) {
        lifecycleLock.lock();
        try {
            if (!accepting) {
                rejectQueuedRun(runId, "SERVER_SHUTTING_DOWN");
                throw new RunException(HttpStatus.SERVICE_UNAVAILABLE, "SERVER_SHUTTING_DOWN",
                    "Server is shutting down");
            }
            try {
                queue.execute(new QueuedRun(runId));
            } catch (RejectedExecutionException exception) {
                rejectQueuedRun(runId, "RUN_QUEUE_FULL");
                throw new RunException(HttpStatus.SERVICE_UNAVAILABLE, "RUN_QUEUE_FULL",
                    "Run queue is full; the unstarted run was interrupted. Retry later");
            }
        } finally {
            lifecycleLock.unlock();
        }
    }

    // Creation commits before enqueue. Rejection must not strand that row or its credentials.
    private void rejectQueuedRun(UUID runId, String reason) {
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElseThrow();
            if (run.getStatus() != TestRunStatus.QUEUED) {
                return;
            }
            run.setStatus(TestRunStatus.INTERRUPTED);
            run.markFinished();
            run.setFailureReason(reason);
            credentials.deleteById(runId);
            events.publish(run, "run.status", terminalPayload(run));
            events.complete(runId);
        });
    }

    private final class QueuedRun extends FutureTask<Void> {

        private final UUID runId;

        private QueuedRun(UUID runId) {
            super(() -> executor.execute(runId), null);
            this.runId = runId;
        }
    }

    void cancel(UUID runId) {
        transactions.executeWithoutResult(tx -> {
            TestRunEntity run = runs.findForUpdate(runId).orElseThrow(
                () -> new RunException(HttpStatus.NOT_FOUND, "RUN_NOT_FOUND",
                    "Test run was not found"));
            if (TestRunStateTransitions.terminal(run.getStatus())) {
                throw new RunException(HttpStatus.CONFLICT, "RUN_ALREADY_FINISHED",
                    "Run has already finished");
            }
            run.setStatus(TestRunStatus.CANCELLED);
            run.markFinished();
            runs.save(run);
            credentials.deleteById(runId);
            events.publish(run, "run.cancelled", terminalPayload(run));
            events.complete(runId);
        });
        queue.getQueue().removeIf(task -> task instanceof QueuedRun queued
            && queued.runId.equals(runId));
        executor.cancel(runId);
    }

    private Map<String, Object> terminalPayload(TestRunEntity run) {
        var payload = new java.util.LinkedHashMap<String, Object>();
        payload.put("runId", run.getId());
        payload.put("status", run.getStatus().name());
        if (run.getFailureReason() != null) {
            payload.put("reason", run.getFailureReason());
        }
        var accounting = ExecutionAccounting.of(run,
            selected.findByRun_IdOrderByScenarioId(run.getId()));
        if (accounting != null) {
            payload.put("accounting", accounting);
        }
        return payload;
    }

    @EventListener(ContextClosedEvent.class)
    void shutdown() {
        lifecycleLock.lock();
        try {
            if (!accepting) {
                return;
            }
            accepting = false;
            try {
                transactions.executeWithoutResult(
                    tx -> runs.findIdsByStatusIn(List.of(TestRunStatus.QUEUED,
                            TestRunStatus.PREPARING, TestRunStatus.PROBING, TestRunStatus.RUNNING,
                            TestRunStatus.GENERATING_REPORT))
                        .forEach(id -> {
                            TestRunEntity run = runs.findForUpdate(id).orElseThrow();
                            if (TestRunStateTransitions.terminal(run.getStatus())) {
                                return;
                            }
                            run.setStatus(TestRunStatus.INTERRUPTED);
                            run.markFinished();
                            run.setFailureReason("SERVER_SHUTDOWN");
                            credentials.deleteById(run.getId());
                            events.publish(run, "run.status", terminalPayload(run));
                            events.complete(id);
                        }));
            } finally {
                executor.interruptAll();
                queue.shutdownNow();
                try {
                    if (!queue.awaitTermination(30, TimeUnit.SECONDS)) {
                        LOG.warn("Run dispatcher did not stop within shutdown grace period");
                    }
                } catch (InterruptedException exception) {
                    Thread.currentThread().interrupt();
                }
            }
        } finally {
            lifecycleLock.unlock();
        }
    }
}
