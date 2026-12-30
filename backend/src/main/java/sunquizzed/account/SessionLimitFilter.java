package sunquizzed.account;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/**
 * Ends a session a fixed time after its latest login, however active it is (ADR 0011), and at its
 * next request when its account has been deleted or its user's password reset.
 */
class SessionLimitFilter extends OncePerRequestFilter {

	private final Clock clock;
	private final Duration limit;

	private final DeletedAccounts deleted;

	private final ResetUsers resets;

	SessionLimitFilter(Clock clock, Duration limit, DeletedAccounts deleted, ResetUsers resets) {
		this.resets = resets;
		this.clock = clock;
		this.limit = limit;
		this.deleted = deleted;
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		Authentication login = login();
		if (login != null && login.getPrincipal() instanceof AccountUser user && isOver(user)) {
			Sessions.end(request);
			SecurityContextHolder.clearContext();
		}
		chain.doFilter(request, response);
	}

	boolean isOver(AccountUser user) {
		return !clock.instant().isBefore(user.loggedInAt().plus(limit)) || deleted.hasAccount(user.accountId())
				|| resets.isOver(user.getName(), user.seen());
	}

	/**
	 * Who the session says is logged in, or null. The context is read from the session here, for the
	 * first time. Another request may end the session between Spring finding it and reading it, which
	 * Tomcat refuses: this request then has no login, like one that comes after.
	 */
	private static Authentication login() {
		try {
			return SecurityContextHolder.getContext().getAuthentication();
		}
		catch (IllegalStateException ended) {
			SecurityContextHolder.clearContext();
			return null;
		}
	}
}
