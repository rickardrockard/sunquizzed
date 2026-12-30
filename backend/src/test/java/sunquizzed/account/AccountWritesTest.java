package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Writes of one account that happen at the same instant. */
class AccountWritesTest extends AccountTest {

	@Autowired
	Accounts accounts;

	@Autowired
	PlatformTransactionManager transactions;

	/**
	 * A write holds the account with a row lock that it does not wait for. A lock mode that two
	 * writers cannot share, as {@code FOR UPDATE} or {@code FOR NO KEY UPDATE}, would refuse one of
	 * them.
	 */
	@Test
	void simultaneousWritesOfOneAccountNeverRefuseEachOther() throws Exception {
		browser().logIn("many-devices");
		UUID id = jdbc.sql("SELECT id FROM account").query(UUID.class).single();

		var transaction = new TransactionTemplate(transactions);
		// Both at once for certain: the second holds and writes while the first still holds.
		try (var other = Executors.newSingleThreadExecutor()) {
			transaction.executeWithoutResult(status -> {
				accounts.hold(id);
				try {
					other.submit(() -> transaction.executeWithoutResult(too -> accounts.hold(id)))
							.get(5, TimeUnit.SECONDS);
				}
				catch (Exception refused) {
					throw new AssertionError(refused);
				}
			});
		}

		var failures = new ArrayList<Throwable>();
		try (var threads = Executors.newFixedThreadPool(8)) {
			var writes = IntStream.range(0, 800)
					.<Callable<Void>>mapToObj(i -> () -> {
						accounts.rememberNickname(id, "n" + i);
						return null;
					})
					.toList();
			for (Future<Void> write : threads.invokeAll(writes)) {
				try {
					write.get();
				}
				catch (Exception failure) {
					failures.add(failure.getCause());
				}
			}
		}

		assertThat(failures).isEmpty();
		assertThat(jdbc.sql("SELECT nickname FROM account").query(String.class).single()).startsWith("n");
	}
}
