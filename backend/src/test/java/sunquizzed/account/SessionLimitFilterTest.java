package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;

class SessionLimitFilterTest {

	@AfterEach
	void clear() {
		SecurityContextHolder.clearContext();
	}

	/** As Spring's read of the context does, when another request has just ended the session. */
	@Test
	void aSessionThatEndsWhileItIsReadIsNoLogin() throws Exception {
		SecurityContextHolder.setDeferredContext(() -> {
			throw new IllegalStateException("getAttribute: Session already invalidated");
		});
		var seen = new AtomicReference<SecurityContext>();
		var filter = new SessionLimitFilter(Clock.systemUTC(), Duration.ofHours(12), new DeletedAccounts(),
				new ResetUsers());

		filter.doFilter(new MockHttpServletRequest(), new MockHttpServletResponse(),
				(request, response) -> seen.set(SecurityContextHolder.getContext()));

		assertThat(seen.get().getAuthentication()).isNull();
	}
}
