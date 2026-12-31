package sunquizzed.account;

import java.net.URI;
import java.util.Map;
import java.util.Set;

import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.client.web.DefaultOAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.client.web.OAuth2AuthorizationRequestResolver;
import org.springframework.security.oauth2.core.endpoint.OAuth2AuthorizationRequest;

import jakarta.servlet.http.HttpServletRequest;

/** What the browser is sent to Keycloak with. */
class LoginResolver implements OAuth2AuthorizationRequestResolver {

	/** Those of {@code supportedLocales} in {@code keycloak/realm.json}. */
	private static final Set<String> LANGUAGES = Set.of("en", "sv");

	private final OAuth2AuthorizationRequestResolver standard;

	/** The path of the realm's page where one logs in. */
	private final String page;

	private final boolean google;

	LoginResolver(ClientRegistrationRepository registrations, String realmPath, boolean google) {
		this.google = google;
		this.page = realmPath + "/protocol/openid-connect/auth";
		this.standard = new DefaultOAuth2AuthorizationRequestResolver(registrations, "/api/login");
	}

	@Override
	public OAuth2AuthorizationRequest resolve(HttpServletRequest request) {
		return complete(standard.resolve(request), request);
	}

	@Override
	public OAuth2AuthorizationRequest resolve(HttpServletRequest request, String registration) {
		return complete(standard.resolve(request, registration), request);
	}

	private OAuth2AuthorizationRequest complete(OAuth2AuthorizationRequest login,
			HttpServletRequest request) {
		if (login == null) {
			return null;
		}
		String language = request.getParameter("language");
		AccountUser presser = google && Google.PROVIDER.equals(request.getParameter("connect")) ? ownPress(request) : null;
		boolean connect = presser != null;
		return OAuth2AuthorizationRequest.from(login)
				.attributes(attributes -> {
					if (connect) {
						attributes.put(LoginRequests.CONNECT, presser.getName());
					}
				})
				.additionalParameters(parameters -> {
					// Set.of does not take a question about null.
					if (language != null && LANGUAGES.contains(language)) {
						parameters.put("ui_locales", language);
					}
					if (PasswordCookie.isSet(request)) {
						parameters.put("prompt", "login");
					}
					// The registration form, which also takes over from asking for the password.
					if ("true".equals(request.getParameter("register"))) {
						parameters.put("prompt", "create");
					}
					if (google) {
						google(request, connect, parameters);
					}
				})
				// A path, so that the browser stays on the address that it is on.
				.authorizationRequestUri(uri -> {
					var full = uri.build();
					return URI.create(page + "?" + full.getRawQuery());
				})
				.build();
	}

	/** {@code with=google} goes straight to Google, {@code connect=google} links it (ADR 0035). */
	private static void google(HttpServletRequest request, boolean connect, Map<String, Object> parameters) {
		if (connect) {
			parameters.put("kc_action", "idp_link:" + Google.PROVIDER);
			// The password, also from one whom Keycloak still knows.
			parameters.put("prompt", "login");
		}
		else if (Google.PROVIDER.equals(request.getParameter("with"))) {
			parameters.put("kc_idp_hint", Google.PROVIDER);
		}
	}

	/**
	 * The logged-in user who pressed this on a page of the app, or null. A link from elsewhere, in a mail
	 * or on another site, is an ordinary login: nobody is asked to link anything by it. Browsers say
	 * where a request comes from on https, which Google needs.
	 */
	private static AccountUser ownPress(HttpServletRequest request) {
		String from = request.getHeader("Sec-Fetch-Site");
		return from == null || from.equals("same-origin") ? SecurityConfiguration.loggedInUser(request) : null;
	}
}
