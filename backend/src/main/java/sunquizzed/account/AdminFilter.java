package sunquizzed.account;

import java.io.IOException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * The first filter under {@code /api/admin}: nothing is there without an administrator; the
 * administrator's session, or the session of a user with the mark, logs the request in; and the log
 * names who made each change and quiz read.
 */
class AdminFilter extends OncePerRequestFilter {

	private static final Logger log = LoggerFactory.getLogger(AdminFilter.class);

	private final Administrator administrator;
	private final HandlerExceptionResolver errors;
	private final PathPatternRequestMatcher quiz = PathPatternRequestMatcher.withDefaults()
			.matcher("/api/admin/quizzes/{id}");

	private final SessionLimitFilter sessions;
	private final AccountRepository accounts;

	AdminFilter(Administrator administrator, SessionLimitFilter sessions, AccountRepository accounts,
			HandlerExceptionResolver errors) {
		this.sessions = sessions;
		this.accounts = accounts;
		this.administrator = administrator;
		this.errors = errors;
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		if (!administrator.isSetUp()) {
			errors.resolveException(request, response, null, new ApiException(ErrorCode.NOT_FOUND));
			return;
		}
		boolean first = administrator.use(Cookies.get(request, AdminController.COOKIE));
		AccountUser user = first ? null : markedUser(request);
		if (first || user != null) {
			SecurityContext context = SecurityContextHolder.createEmptyContext();
			context.setAuthentication(Administrator.login(user != null));
			SecurityContextHolder.setContext(context);
		}
		boolean change = !request.getMethod().equals("GET") && !request.getMethod().equals("HEAD");
		boolean logged = Administrator.loggedIn() && (change || quiz.matches(request));
		chain.doFilter(request, response);
		if (logged) {
			String who = user == null ? "The administrator"
					: "Administrator " + SecurityConfiguration.forLog(user.username()) + " (" + user.getName() + ")";
			log.info("{}: {} {} gave {}", who, request.getMethod(),
					SecurityConfiguration.forLog(request.getRequestURI()), response.getStatus());
		}
	}

	/**
	 * The user of the request's session, if the account has the mark now: it is read at each request,
	 * so that it stops at once when it is taken away. Or null. The session is only read here.
	 */
	private AccountUser markedUser(HttpServletRequest request) {
		AccountUser user = SecurityConfiguration.loggedInUser(request);
		return user != null && !sessions.isOver(user) && accounts.isAdministrator(user.accountId()) ? user : null;
	}
}
