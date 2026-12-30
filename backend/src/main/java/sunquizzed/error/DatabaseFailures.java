package sunquizzed.error;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;
import java.util.Set;

import org.springframework.transaction.TransactionSystemException;

/** Tells an unavailable database apart from a request that the database refused. */
final class DatabaseFailures {

	// PostgreSQL error codes: too many connections; shutting down, crashed or still starting.
	private static final Set<String> UNAVAILABLE_STATES = Set.of("53300", "57P01", "57P02", "57P03");

	private DatabaseFailures() {
	}

	/**
	 * Looks at the database driver's exception rather than Spring's, because Spring reports the same
	 * outage differently depending on whether it struck when a transaction began, ran or ended.
	 */
	static boolean unavailable(Throwable failure) {
		for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
			if (cause instanceof TransactionSystemException transaction && causedByOutage(transaction)) {
				return true;
			}
			// The pool had no connection to give in time.
			if (cause instanceof SQLTransientConnectionException) {
				return true;
			}
			if (cause instanceof SQLException sql && unavailable(sql.getSQLState())) {
				return true;
			}
		}
		return false;
	}

	/**
	 * A transaction that could not be committed or rolled back. The pool closes a connection that
	 * breaks, and also one on which a statement was not supported ({@code 0A000}), so the failure
	 * to end the transaction says only that the connection is closed, with no error code.
	 *
	 * <p>After a failed rollback, Spring still has the exception that led to it, which is judged
	 * instead. After a failed commit it has nothing, and a missing code is taken as a lost
	 * connection. That is wrong if the pool closed the connection for an unsupported statement
	 * whose exception the application caught, or for one that only failed at commit.
	 */
	private static boolean causedByOutage(TransactionSystemException failure) {
		if (failure.getApplicationException() != null) {
			return unavailable(failure.getApplicationException());
		}
		return failure.getCause() instanceof SQLException sql && sql.getSQLState() == null;
	}

	private static boolean unavailable(String state) {
		if (state == null) {
			return false;
		}
		// Class 08 is "connection exception", but 08P01, a protocol violation, is a bug on our side.
		return state.startsWith("08") && !state.equals("08P01") || UNAVAILABLE_STATES.contains(state);
	}
}
