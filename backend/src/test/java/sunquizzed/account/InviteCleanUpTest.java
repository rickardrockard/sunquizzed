package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;

import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestPropertySource;

/** Invites that have run out are deleted by themselves. */
@TestPropertySource(properties = "sunquizzed.invite-cleanup=100ms")
// Closed afterwards: each context that is kept holds connections to the one database.
@DirtiesContext
class InviteCleanUpTest extends InviteTestBase {

	@Test
	void whatHasRunOutIsDeleted() throws Exception {
		make(administrator(), "anna@example.com");
		insertRequests(1);

		pass(Duration.ofDays(14));

		long until = System.nanoTime() + Duration.ofSeconds(5).toNanos();
		while (rows() > 1) {
			assertThat(System.nanoTime()).isLessThan(until);
			Thread.sleep(20);
		}
		// A request waits as long as it takes.
		assertThat(rows()).isOne();
	}
}
