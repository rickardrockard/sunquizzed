package sunquizzed.account;

import org.springframework.web.context.request.ServletRequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.PATCH;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static sunquizzed.account.AccessRule.admin;
import static sunquizzed.account.AccessRule.login;
import static sunquizzed.account.AccessRule.open;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.HashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.converter.FormHttpMessageConverter;
import org.springframework.security.config.ObjectPostProcessor;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.OAuth2AuthorizedClient;
import org.springframework.security.oauth2.client.endpoint.OAuth2AccessTokenResponseClient;
import org.springframework.security.oauth2.client.endpoint.OAuth2AuthorizationCodeGrantRequest;
import org.springframework.security.oauth2.client.endpoint.RestClientAuthorizationCodeTokenResponseClient;
import org.springframework.security.oauth2.client.http.OAuth2ErrorResponseErrorHandler;
import org.springframework.security.oauth2.client.oidc.authentication.OidcIdTokenDecoderFactory;
import org.springframework.security.oauth2.client.oidc.authentication.OidcIdTokenValidator;
import org.springframework.security.oauth2.client.oidc.userinfo.OidcUserRequest;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.registration.InMemoryClientRegistrationRepository;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizedClientRepository;
import org.springframework.security.oauth2.client.web.OAuth2LoginAuthenticationFilter;
import org.springframework.security.oauth2.core.AuthorizationGrantType;
import org.springframework.security.oauth2.core.ClientAuthenticationMethod;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2AuthenticationException;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.converter.ClaimTypeConverter;
import org.springframework.security.oauth2.core.endpoint.OAuth2AccessTokenResponse;
import org.springframework.security.oauth2.core.endpoint.OAuth2ParameterNames;
import org.springframework.security.oauth2.core.http.converter.OAuth2AccessTokenResponseHttpMessageConverter;
import org.springframework.security.oauth2.core.oidc.IdTokenClaimNames;
import org.springframework.security.oauth2.core.oidc.user.OidcUser;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtDecoderFactory;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.session.CompositeSessionAuthenticationStrategy;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.NullSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfAuthenticationStrategy;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.servlet.HandlerExceptionResolver;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * Login through Keycloak, and who may call what (ADR 0009 and 0011). The backend is the OpenID
 * Connect client; the browser holds only cookies.
 */
@Configuration(proxyBeanMethods = false)
class SecurityConfiguration {

	private static final Logger log = LoggerFactory.getLogger(SecurityConfiguration.class);

	private static final String REGISTRATION = "keycloak";
	private static final String CALLBACK = "/api/logged-in";
	private static final String FAILED = "/?login=failed";
	private static final String UNINVITED = "/?login=uninvited";
	private static final String UNINVITED_ERROR = "no_invite";
	private static final String RELINK = "/?login=relink";
	private static final String RELINK_ERROR = "google_unlinked";
	/** Where the token response carries what {@link ResetUsers#seen} said. */
	private static final String SEEN = "sunquizzed-seen";
	private static final Set<String> LINKING = Set.of("success", "cancelled", "error");
	private static final String GAME_TOKEN_HEADER = "Game-Token";
	private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");

	/** Every path of the application. One that is not here is not found. */
	@Bean
	List<AccessRule> accessRules(Google google) {
		var rules = new ArrayList<>(List.of(
				open(GET, "/actuator/health/**"),
				open(GET, "/actuator/prometheus"),
				open(GET, "/api/info"),
				open(GET, "/api/registration"),
				open(GET, "/api/map/{version}/{name}"),
				open(GET, "/api/map/{version}/regions/{country}"),
				open(POST, "/api/invite"),
				open(POST, "/api/invite-requests"),
				login(GET, "/api/invites"),
				login(POST, "/api/invites"),
				login(DELETE, "/api/invites/{id}"),
				open(GET, "/api/openapi"),
				open(GET, "/api/account"),
				open(GET, "/api/login/" + REGISTRATION),
				open(GET, CALLBACK),
				open(POST, "/api/logout"),
				login(DELETE, "/api/account"),
				open(GET, "/api/live"),
				// The token of a game is the only proof in it (ADR 0010).
				open(POST, "/api/games/{pin}/players"),
				open(POST, "/api/games/{pin}/answers"),
				open(PUT, "/api/games/{pin}/draft"),
				open(PUT, "/api/games/{pin}/lock"),
				open(POST, "/api/games/{pin}/advance"),
				open(POST, "/api/games/{pin}/rulings"),
				open(POST, "/api/games/{pin}/finish"),
				open(DELETE, "/api/games/{pin}/players/{playerId}"),
				login(POST, "/api/games"),
				login(GET, "/api/games"),
				login(GET, "/api/media"),
				login(POST, "/api/media"),
				// Not "links": without MeTube that path is not there.
				login(DELETE, "/api/media/{file:(?!links$).+}"),
				login(GET, "/api/question-types"),
				login(POST, "/api/question-types"),
				login(PATCH, "/api/question-types/{id}"),
				login(DELETE, "/api/question-types/{id}"),
				login(GET, "/api/results/played"),
				login(GET, "/api/results/played/{gameId}"),
				login(GET, "/api/results/hosted"),
				login(GET, "/api/results/hosted/{gameId}"),
				login(GET, "/api/flags"),
				login(GET, "/api/ready-quizzes"),
				login(GET, "/api/ready-quizzes/{id}"),
				login(GET, "/api/practice"),
				login(GET, "/api/practice/question"),
				login(POST, "/api/practice/check"),
				login(POST, "/api/practice/results"),
				login(GET, "/api/practice/best"),
				login(POST, "/api/shares"),
				login(GET, "/api/shares"),
				login(PATCH, "/api/shares/{id}"),
				login(DELETE, "/api/shares/{id}"),
				login(DELETE, "/api/shares/{id}/runs/{number}"),
				// Anyone with the link; a run's token is the proof of being its player.
				open(GET, "/api/shares/{id}/board"),
				open(POST, "/api/shares/{id}/runs"),
				open(GET, "/api/shares/{id}/run"),
				open(PUT, "/api/shares/{id}/run/draft"),
				open(POST, "/api/shares/{id}/run/answers"),
				open(POST, "/api/shares/{id}/run/advance"),
				// Any method: the controller decides which exist.
				login(null, "/api/quizzes/**")));
		if (google.on()) {
			rules.add(login(GET, "/api/account/google"));
		}
		return rules;
	}

	/**
	 * Every path of the administrator, who is logged in by a session of its own (ADR 0024). Not a
	 * bean: these rules are for the administrator's chain only.
	 */
	private static List<AccessRule> adminRules(boolean metube) {
		var rules = new ArrayList<>(List.of(
				open(POST, "/api/admin/login"),
				open(POST, "/api/admin/logout"),
				admin(GET, "/api/admin/overview"),
				admin(PUT, "/api/admin/registration"),
				admin(GET, "/api/admin/invites"),
				admin(POST, "/api/admin/invites"),
				admin(POST, "/api/admin/invites/{id}/link"),
				admin(POST, "/api/admin/invites/remove"),
				admin(GET, "/api/admin/users"),
				admin(GET, "/api/admin/users/{id}"),
				admin(DELETE, "/api/admin/users/{id}"),
				admin(POST, "/api/admin/users/{id}/password"),
				admin(POST, "/api/admin/users/{id}/unlock"),
				admin(PUT, "/api/admin/users/{id}/invites"),
				admin(PUT, "/api/admin/users/{id}/administrator"),
				admin(GET, "/api/admin/quizzes/{id}"),
				admin(DELETE, "/api/admin/quizzes/{id}"),
				admin(DELETE, "/api/admin/media/{file}"),
				admin(GET, "/api/admin/question-types"),
				admin(PATCH, "/api/admin/question-types/{id}"),
				admin(DELETE, "/api/admin/question-types/{id}")));
		if (metube) {
			rules.add(admin(GET, "/api/admin/metube"));
			rules.add(admin(PUT, "/api/admin/metube"));
		}
		return rules;
	}

	/**
	 * Everything under {@code /api/admin}. It only reads the session of a user, for one with the
	 * administrator's mark (ADR 0031), and the other chains never read the administrator's.
	 */
	@Bean
	@Order(1)
	SecurityFilterChain adminChain(HttpSecurity http, Administrator administrator, AccountRepository accounts,
			DeletedAccounts deleted, ResetUsers resets, Clock clock,
			@Value("${sunquizzed.session-limit}") Duration sessionLimit,
			@Value("${sunquizzed.metube.address:}") String metube,
			@Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors) throws Exception {
		var csrfTokens = csrfTokens();
		return http.securityMatcher("/api/admin/**")
				.securityContext(context -> context.securityContextRepository(new NullSecurityContextRepository()))
				// None, also not the stateless kind: it takes each request of an administrator for a new
				// login, and gives the user's session a new id and the browser a new CSRF token.
				.sessionManagement(sessions -> sessions.disable())
				// Without an administrator nothing is here, whatever the request brings.
				.addFilterBefore(new AdminFilter(administrator,
						new SessionLimitFilter(clock, sessionLimit, deleted, resets), accounts, errors), CsrfFilter.class)
				// After the token: every answer then brings the cookie that the next change needs.
				.addFilterAfter(new AccessRulesFilter(adminRules(!metube.isBlank()), errors), CsrfFilter.class)
				.csrf(csrf -> csrf.csrfTokenRepository(csrfTokens)
						.csrfTokenRequestHandler(new HeaderOnly())
						.requireCsrfProtectionMatcher(request -> !SAFE_METHODS.contains(request.getMethod())))
				.exceptionHandling(failures -> failures
						.accessDeniedHandler((request, response, denied) -> errors.resolveException(request, response,
								null, new ApiException(ErrorCode.CSRF_FAILED))))
				.headers(headers -> headers.httpStrictTransportSecurity(hsts -> hsts.disable()))
				.requestCache(cache -> cache.requestCache(new NullRequestCache()))
				.anonymous(anonymous -> anonymous.disable())
				.logout(logout -> logout.disable())
				.build();
	}

	private static CookieCsrfTokenRepository csrfTokens() {
		var tokens = CookieCsrfTokenRepository.withHttpOnlyFalse();
		tokens.setCookiePath("/");
		tokens.setCookieCustomizer(cookie -> cookie.sameSite("Lax"));
		return tokens;
	}

	/**
	 * The WebSocket knows nothing of sessions: its token is the only proof. Were it opened as the
	 * logged-in user, the server would close it when the login ends, in the middle of a game.
	 */
	@Bean
	@Order(1)
	SecurityFilterChain liveChain(HttpSecurity http) throws Exception {
		return http.securityMatcher("/api/live")
				.securityContext(context -> context.securityContextRepository(new NullSecurityContextRepository()))
				.sessionManagement(sessions -> sessions.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
				.requestCache(cache -> cache.requestCache(new NullRequestCache()))
				.csrf(csrf -> csrf.disable())
				.logout(logout -> logout.disable())
				.headers(headers -> headers.httpStrictTransportSecurity(hsts -> hsts.disable()))
				.build();
	}

	@Bean
	@Order(2)
	SecurityFilterChain appChain(HttpSecurity http, List<List<AccessRule>> rules, Keycloak keycloak,
			AccountService accounts, DeletedAccounts deleted, ResetUsers resets, Clock clock, Google google, GoogleAfterReset afterReset,
			@Value("${sunquizzed.session-limit}") Duration sessionLimit,
			@Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors) throws Exception {
		var registrations = registrations(keycloak);
		var requests = new LoginRequests(clock);
		var csrfTokens = csrfTokens();
		return http
				.addFilterAfter(new SessionLimitFilter(clock, sessionLimit, deleted, resets), SecurityContextHolderFilter.class)
				.addFilterBefore(new AccessRulesFilter(rules.stream().flatMap(List::stream).toList(), errors), CsrfFilter.class)
				.csrf(csrf -> csrf.csrfTokenRepository(csrfTokens)
						.csrfTokenRequestHandler(new HeaderOnly())
						.requireCsrfProtectionMatcher(SecurityConfiguration::needsCsrfProof))
				.exceptionHandling(failures -> failures
						.accessDeniedHandler((request, response, denied) -> errors.resolveException(request, response,
								null, new ApiException(ErrorCode.CSRF_FAILED))))
				// Plain HTTP on a local network is how the app is used.
				.headers(headers -> headers.httpStrictTransportSecurity(hsts -> hsts.disable()))
				.requestCache(cache -> cache.requestCache(new NullRequestCache()))
				.anonymous(anonymous -> anonymous.disable())
				.logout(logout -> logout.disable())
				.oauth2Login(login -> login
						.withObjectPostProcessor(atLogin(csrfTokens))
						.clientRegistrationRepository(registrations)
						// The app has no use for Keycloak's tokens, so none are kept.
						.authorizedClientRepository(new NoTokens())
						.authorizationEndpoint(endpoint -> endpoint
								.authorizationRequestRepository(requests)
								.authorizationRequestResolver(new LoginResolver(registrations, keycloak.path(), google.on())))
						.redirectionEndpoint(endpoint -> endpoint.baseUri(CALLBACK))
						.tokenEndpoint(endpoint -> endpoint.accessTokenResponseClient(notingResets(tokenClient(), resets)))
						.userInfoEndpoint(endpoint -> endpoint.oidcUserService(userService(accounts, afterReset, clock)))
						.successHandler((request, response, authentication) -> {
							loggedIn(request, response, authentication);
							// Sent before another tab that waits for this login is answered.
							response.flushBuffer();
							requests.succeeded(request, ((AccountUser) authentication.getPrincipal()).keycloakSession());
						})
						.failureHandler((request, response, failure) -> {
							if (isUninvited(failure)) {
								log.info("A login was refused: no account and no invite");
							}
							else if (is(failure, RELINK_ERROR)) {
								log.info("A login was refused, and its link to Google removed, after a new password");
							}
							else {
								log.warn("A login failed: {}", forLog(failure.getMessage()));
							}
							// Before anything is waited for: others may be waiting for this one.
							requests.failed(request);
							loginFailed(request, response, failure, requests, clock);
						}))
				.build();
	}

	/**
	 * What a login does to the session and the token. Given to the login filter itself: a strategy
	 * set through {@code sessionManagement} adds a filter that saves the login of a request into a
	 * new session when its own has ended meanwhile, so a request that was under way at a logout
	 * would log the browser in again.
	 */
	private static ObjectPostProcessor<OAuth2LoginAuthenticationFilter> atLogin(CsrfTokenRepository csrfTokens) {
		var newToken = new CsrfAuthenticationStrategy(csrfTokens);
		newToken.setRequestHandler(new HeaderOnly());
		var strategy = new CompositeSessionAuthenticationStrategy(
				List.of(newToken, SecurityConfiguration::newIdForAnotherUser));
		return new ObjectPostProcessor<OAuth2LoginAuthenticationFilter>() {

			@Override
			public <O extends OAuth2LoginAuthenticationFilter> O postProcess(O filter) {
				filter.setSessionAuthenticationStrategy(strategy);
				return filter;
			}
		};
	}

	/**
	 * A new session id at login, so that one planted in the browser is never logged in. Not when the
	 * session already is this user's, as when a second tab logs in: the two answers would race, and
	 * the browser might keep the id that the other one replaced.
	 */
	private static void newIdForAnotherUser(Authentication login, HttpServletRequest request,
			HttpServletResponse response) {
		Authentication before = SecurityContextHolder.getContext().getAuthentication();
		boolean sameUser = before != null && before.getPrincipal() instanceof AccountUser user
				&& user.getName().equals(login.getName());
		if (request.getSession(false) != null && !sameUser) {
			request.changeSessionId();
		}
	}

	/** Addresses only, with nothing fetched at start-up: the app starts without Keycloak. */
	private static ClientRegistrationRepository registrations(Keycloak keycloak) {
		return new InMemoryClientRegistrationRepository(ClientRegistration.withRegistrationId(REGISTRATION)
				.clientId(Keycloak.CLIENT_ID)
				.clientSecret(keycloak.clientSecret())
				.clientAuthenticationMethod(ClientAuthenticationMethod.CLIENT_SECRET_POST)
				.authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
				.redirectUri("{baseUrl}" + CALLBACK)
				.scope("openid")
				.authorizationUri(keycloak.endpoint("auth"))
				.tokenUri(keycloak.endpoint("token"))
				.jwkSetUri(keycloak.endpoint("certs"))
				.userNameAttributeName(IdTokenClaimNames.SUB)
				// PKCE, also though the client has a secret.
				.clientSettings(ClientRegistration.ClientSettings.builder().requireProofKey(true).build())
				.build());
	}

	/** Notes, before the tokens are asked for, which resets of a user this login comes after. */
	private static OAuth2AccessTokenResponseClient<OAuth2AuthorizationCodeGrantRequest> notingResets(
			OAuth2AccessTokenResponseClient<OAuth2AuthorizationCodeGrantRequest> client, ResetUsers resets) {
		return grant -> {
			long seen = resets.seen();
			var response = client.getTokenResponse(grant);
			var parameters = new HashMap<String, Object>(response.getAdditionalParameters());
			parameters.put(SEEN, seen);
			return OAuth2AccessTokenResponse.withResponse(response).additionalParameters(parameters).build();
		};
	}

	private static RestClientAuthorizationCodeTokenResponseClient tokenClient() {
		var client = new RestClientAuthorizationCodeTokenResponseClient();
		client.setRestClient(RestClient.builder()
				.requestFactory(Keycloak.requestFactory())
				.configureMessageConverters(converters -> converters
						.addCustomConverter(new FormHttpMessageConverter())
						.addCustomConverter(new OAuth2AccessTokenResponseHttpMessageConverter()))
				.defaultStatusHandler(new OAuth2ErrorResponseErrorHandler())
				.build());
		return client;
	}

	/**
	 * Checks an ID token: signed by the realm, for this client, and valid now. Not its issuer, which
	 * is whatever address the browser used (ADR 0009).
	 */
	@Bean
	JwtDecoderFactory<ClientRegistration> idTokenDecoders(Clock clock) {
		var decoders = new java.util.concurrent.ConcurrentHashMap<String, JwtDecoder>();
		return registration -> decoders.computeIfAbsent(registration.getRegistrationId(), id -> {
			var decoder = NimbusJwtDecoder.withJwkSetUri(registration.getProviderDetails().getJwkSetUri())
					.restOperations(new RestTemplate(Keycloak.requestFactory()))
					.build();
			var times = new JwtTimestampValidator();
			times.setClock(clock);
			var claims = new OidcIdTokenValidator(registration);
			claims.setClock(clock);
			decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(times, claims));
			decoder.setClaimSetConverter(
					new ClaimTypeConverter(OidcIdTokenDecoderFactory.createDefaultClaimTypeConverters()));
			return decoder;
		});
	}

	/** Writes the account, so that a login without one does not count as a login at all. */
	private static OAuth2UserService<OidcUserRequest, OidcUser> userService(AccountService accounts,
			GoogleAfterReset afterReset, Clock clock) {
		return request -> {
			var token = request.getIdToken();
			if (token.getPreferredUsername() == null) {
				throw new OAuth2AuthenticationException(new OAuth2Error("no_user_name"));
			}
			var browser = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
			boolean refused;
			try {
				refused = afterReset.refuses(token.getSubject(), (LoginRequests.Linking) browser.getAttribute(LoginRequests.LINKING));
			}
			catch (RuntimeException failure) {
				// No login without knowing.
				throw new OAuth2AuthenticationException(new OAuth2Error("link_not_checked"), failure);
			}
			if (refused) {
				throw new OAuth2AuthenticationException(new OAuth2Error(RELINK_ERROR));
			}
			try {
				return new AccountUser(token, accounts.logIn(token.getSubject(), InviteCookie.current()), clock.instant(),
						(long) request.getAdditionalParameters().get(SEEN));
			}
			catch (AccountService.Uninvited uninvited) {
				throw new OAuth2AuthenticationException(new OAuth2Error(UNINVITED_ERROR));
			}
			catch (RuntimeException failure) {
				log.error("Could not write the account of a login", failure);
				throw new OAuth2AuthenticationException(new OAuth2Error("account_not_written"), failure);
			}
		};
	}

	private static void loggedIn(HttpServletRequest request, HttpServletResponse response, Authentication login) {
		var user = (AccountUser) login.getPrincipal();
		LoginCookie.set(request, response, user.keycloakSession());
		PasswordCookie.remove(request, response);
		InviteCookie.remove(request, response);
		String linking = request.getParameter("kc_action_status");
		// How linking Google went, which "Mitt konto" says. Only these, as anyone can write one.
		redirect(response, linking != null && LINKING.contains(linking)
				? "/account?google=" + linking
				: (String) request.getAttribute(LoginRequests.RETURN_TO));
	}

	/**
	 * A return with a code means that Keycloak has logged someone in, although the app could not.
	 * The next login then asks for a password. The login cookie must name that session, so that "Log
	 * out" ends it, and whoever was logged in to the app before is not any more; but only for a
	 * login that this browser started, as anyone can send a browser here.
	 */
	private static void loginFailed(HttpServletRequest request, HttpServletResponse response,
			AuthenticationException failure, LoginRequests requests, Clock clock) throws IOException {
		if (loggedInByAnotherTab(request, failure, requests, clock)) {
			redirect(response, "/");
			return;
		}
		if (request.getParameter(OAuth2ParameterNames.CODE) != null) {
			// Whoever started it: a forged return costs no more than typing a password.
			PasswordCookie.set(request, response);
			if (LoginRequests.startedHere(request)) {
				LoginCookie.set(request, response, request.getParameter("session_state"));
				Sessions.end(request);
			}
		}
		redirect(response, isUninvited(failure) ? UNINVITED : is(failure, RELINK_ERROR) ? RELINK : FAILED);
	}

	/** Whether this is a login of a user who may not get an account (ADR 0025). */
	private static boolean isUninvited(AuthenticationException failure) {
		return is(failure, UNINVITED_ERROR);
	}

	private static boolean is(AuthenticationException failure, String code) {
		return failure instanceof OAuth2AuthenticationException oauth && oauth.getError().getErrorCode().equals(code);
	}

	/**
	 * Whether this failure is only of one of two tabs that logged in at the same moment, and the
	 * browser is logged in by the other (ADR 0013).
	 */
	private static boolean loggedInByAnotherTab(HttpServletRequest request, AuthenticationException failure,
			LoginRequests requests, Clock clock) {
		String session = request.getParameter("session_state");
		// Keycloak sends two tabs that it opened at the same moment back with the same login, and the
		// second finds it used. Or it tells the later one that its page has expired.
		boolean used = isForgotten(failure) && session != null;
		boolean expired = "authentication_expired".equals(request.getParameter("error_description"));
		if (!used && !expired) {
			return false;
		}
		AccountUser user = loggedInUser(request);
		if (user != null) {
			// The browser already had the other tab's answer.
			if (used && session.equals(user.keycloakSession())) {
				return true;
			}
			// Also back, after logging in: Keycloak answers its used page that it has expired. Nobody
			// was to be logged in by it, and the browser still is.
			if (expired && (isForgotten(failure)
					|| clock.instant().isBefore(user.loggedInAt().plus(LoginRequests.REMEMBERED)))) {
				return true;
			}
		}
		// It did not have it yet: this request was sent before.
		return requests.loggedInByAnother(request, used ? session : null);
	}

	/** Whether no login is waiting for this return: it is used, too old, or from before a restart. */
	private static boolean isForgotten(AuthenticationException failure) {
		return failure instanceof OAuth2AuthenticationException oauth
				&& oauth.getError().getErrorCode().equals("authorization_request_not_found");
	}

	/** Who the app's session is a login of, or null. */
	static AccountUser loggedInUser(HttpServletRequest request) {
		HttpSession session = request.getSession(false);
		try {
			return session != null
					&& session.getAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY) instanceof
							SecurityContext context
					&& context.getAuthentication() != null
					&& context.getAuthentication().getPrincipal() instanceof AccountUser user
							? user
							: null;
		}
		catch (IllegalStateException ended) {
			// By another request at the same moment.
			return null;
		}
	}

	/** The message may hold what the request said, which must not look like lines of the log. */
	static String forLog(String text) {
		String line = String.valueOf(text).replaceAll("[\\p{Cc}\\p{Zl}\\p{Zp}]", " ");
		return line.length() > 500 ? line.substring(0, 500) : line;
	}

	/** As it is, so that the browser stays on the address that it is on. */
	private static void redirect(HttpServletResponse response, String path) {
		response.setStatus(HttpServletResponse.SC_FOUND);
		response.setHeader(HttpHeaders.LOCATION, path);
	}

	/**
	 * A browser sends the session cookie by itself, so a change made with it needs proof that a page
	 * of the app made it. A game token is never sent by itself. Logging out always needs proof: it
	 * works without a session.
	 */
	private static boolean needsCsrfProof(HttpServletRequest request) {
		if (SAFE_METHODS.contains(request.getMethod())) {
			return false;
		}
		// By the path as the application reads it, not as it was written.
		return PathPatternRequestMatcher.withDefaults().matcher("/api/logout").matches(request)
				|| AccessRulesFilter.loggedIn() && request.getHeader(GAME_TOKEN_HEADER) == null;
	}

	/**
	 * Takes the CSRF token from the header only. Spring's own also takes it as a parameter, which
	 * a page on another port of the same host could send, having read the cookie.
	 */
	private static class HeaderOnly extends CsrfTokenRequestAttributeHandler {

		@Override
		public void handle(HttpServletRequest request, HttpServletResponse response, Supplier<CsrfToken> token) {
			super.handle(request, response, token);
			// Reading the token writes the cookie, which the page needs before it can change anything.
			token.get().getToken();
		}

		@Override
		public String resolveCsrfTokenValue(HttpServletRequest request, CsrfToken token) {
			return request.getHeader(token.getHeaderName());
		}
	}

	private static class NoTokens implements OAuth2AuthorizedClientRepository {

		@Override
		public <T extends OAuth2AuthorizedClient> T loadAuthorizedClient(String registrationId,
				Authentication principal, HttpServletRequest request) {
			return null;
		}

		@Override
		public void saveAuthorizedClient(OAuth2AuthorizedClient client, Authentication principal,
				HttpServletRequest request, HttpServletResponse response) {
		}

		@Override
		public void removeAuthorizedClient(String registrationId, Authentication principal,
				HttpServletRequest request, HttpServletResponse response) {
		}
	}
}
