package sunquizzed.account;

import java.io.IOException;
import java.util.List;
import java.util.TreeSet;

import org.apache.tomcat.util.http.InvalidParameterException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.core.Authentication;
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
 * The only gate: a request passes if a rule lets it. It refuses what no rule names, so that a new
 * path is closed until someone decides who may call it.
 */
class AccessRulesFilter extends OncePerRequestFilter {

	private record Rule(HttpMethod method, PathPatternRequestMatcher path, AccessRule.Access access) {

		boolean covers(String requested) {
			// HEAD is GET without the body.
			return method == null || method.name().equals(requested.equals("HEAD") ? "GET" : requested);
		}
	}

	private final List<Rule> rules;
	private final HandlerExceptionResolver errors;

	AccessRulesFilter(List<AccessRule> rules, HandlerExceptionResolver errors) {
		this.rules = rules.stream()
				.map(rule -> new Rule(rule.method(),
						PathPatternRequestMatcher.withDefaults().matcher(rule.path()), rule.access()))
				.toList();
		this.errors = errors;
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		List<Rule> forPath = rules.stream().filter(rule -> rule.path().matches(request)).toList();
		if (forPath.isEmpty()) {
			refuse(request, response, ErrorCode.NOT_FOUND);
			return;
		}
		Rule rule = forPath.stream().filter(each -> each.covers(request.getMethod())).findFirst().orElse(null);
		if (rule == null) {
			var allowed = new TreeSet<String>();
			forPath.forEach(each -> allowed.add(each.method().name()));
			response.setHeader(HttpHeaders.ALLOW, String.join(",", allowed));
			refuse(request, response, ErrorCode.METHOD_NOT_ALLOWED);
		}
		else if (rule.access() == AccessRule.Access.LOGIN && !loggedIn()) {
			refuse(request, response, ErrorCode.LOGIN_REQUIRED);
		}
		else if (rule.access() == AccessRule.Access.ADMIN && !Administrator.loggedIn()) {
			refuse(request, response, ErrorCode.ADMIN_LOGIN_REQUIRED);
		}
		else if ((request.getMethod().equals("GET") || request.getMethod().equals("HEAD"))
				&& !decodable(request, response)) {
			return;
		}
		else {
			chain.doFilter(request, response);
		}
	}

	/** The filters of login would answer a query that cannot be decoded with a server error. */
	private boolean decodable(HttpServletRequest request, HttpServletResponse response) {
		try {
			request.getParameterMap();
			return true;
		}
		catch (InvalidParameterException undecodable) {
			errors.resolveException(request, response, null, undecodable);
			return false;
		}
	}

	static boolean loggedIn() {
		Authentication login = SecurityContextHolder.getContext().getAuthentication();
		return login != null && login.getPrincipal() instanceof AccountUser;
	}

	private void refuse(HttpServletRequest request, HttpServletResponse response, ErrorCode code) {
		errors.resolveException(request, response, null, new ApiException(code));
	}
}
