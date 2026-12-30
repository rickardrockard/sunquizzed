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
 * administrator's session logs the request in; and the log names each change and quiz read.
 */
class AdminFilter extends OncePerRequestFilter {

	private static final Logger log = LoggerFactory.getLogger(AdminFilter.class);

	private final Administrator administrator;
	private final HandlerExceptionResolver errors;
	private final PathPatternRequestMatcher quiz = PathPatternRequestMatcher.withDefaults()
			.matcher("/api/admin/quizzes/{id}");

	AdminFilter(Administrator administrator, HandlerExceptionResolver errors) {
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
		if (administrator.use(Cookies.get(request, AdminController.COOKIE))) {
			SecurityContext context = SecurityContextHolder.createEmptyContext();
			context.setAuthentication(Administrator.login());
			SecurityContextHolder.setContext(context);
		}
		boolean change = !request.getMethod().equals("GET") && !request.getMethod().equals("HEAD");
		boolean logged = Administrator.loggedIn() && (change || quiz.matches(request));
		chain.doFilter(request, response);
		if (logged) {
			log.info("The administrator: {} {} gave {}", request.getMethod(),
					SecurityConfiguration.forLog(request.getRequestURI()), response.getStatus());
		}
	}
}
