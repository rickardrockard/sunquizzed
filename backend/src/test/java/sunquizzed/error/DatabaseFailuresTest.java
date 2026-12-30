package sunquizzed.error;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.SQLException;
import java.sql.SQLTransientConnectionException;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.transaction.TransactionSystemException;

class DatabaseFailuresTest {

	@ParameterizedTest
	@ValueSource(strings = { "08001", "08003", "08006", "53300", "57P01", "57P02", "57P03" })
	void connectionStatesMeanUnavailable(String state) {
		assertThat(DatabaseFailures.unavailable(failureWith(state))).isTrue();
	}

	@ParameterizedTest
	@ValueSource(strings = { "08P01", "22021", "23505", "23503", "40001", "40P01", "42601", "57014" })
	void refusedStatementsDoNot(String state) {
		assertThat(DatabaseFailures.unavailable(failureWith(state))).isFalse();
	}

	@Test
	void noConnectionFromThePoolMeansUnavailable() {
		var exhausted = new CannotCreateTransactionException("no connection",
				new SQLTransientConnectionException("timeout"));

		assertThat(DatabaseFailures.unavailable(exhausted)).isTrue();
	}

	/** What is left when the connection breaks during a commit. */
	@Test
	void aTransactionThatCannotEndOnAClosedConnectionMeansUnavailable() {
		var rollback = new TransactionSystemException("JDBC rollback failed",
				new SQLException("Connection is closed"));

		assertThat(DatabaseFailures.unavailable(rollback)).isTrue();
	}

	@Test
	void aTransactionThatTheDatabaseRefusedToEndDoesNot() {
		var commit = new TransactionSystemException("JDBC commit failed", new SQLException("refused", "23505"));

		assertThat(DatabaseFailures.unavailable(commit)).isFalse();
	}

	@Test
	void aFailedRollbackIsJudgedByTheExceptionThatLedToIt() {
		assertThat(DatabaseFailures.unavailable(failedRollbackAfter("08006"))).isTrue();
		assertThat(DatabaseFailures.unavailable(failedRollbackAfter("0A000"))).isFalse();
	}

	private static Exception failedRollbackAfter(String state) {
		var rollback = new TransactionSystemException("JDBC rollback failed",
				new SQLException("Connection is closed"));
		rollback.initApplicationException(failureWith(state));
		return rollback;
	}

	@Test
	void failuresWithoutADriverExceptionAreNotOutages() {
		assertThat(DatabaseFailures.unavailable(new EmptyResultDataAccessException(1))).isFalse();
		assertThat(DatabaseFailures.unavailable(new IllegalStateException())).isFalse();
		assertThat(DatabaseFailures.unavailable(new SQLException("no state"))).isFalse();
	}

	private static Exception failureWith(String state) {
		return new DataIntegrityViolationException("failed", new SQLException("failed", state));
	}
}
