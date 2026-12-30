package sunquizzed.account;

import java.net.URI;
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

	LoginResolver(ClientRegistrationRepository registrations, String realmPath) {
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
		return OAuth2AuthorizationRequest.from(login)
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
				})
				// A path, so that the browser stays on the address that it is on.
				.authorizationRequestUri(uri -> {
					var full = uri.build();
					return URI.create(page + "?" + full.getRawQuery());
				})
				.build();
	}
}
