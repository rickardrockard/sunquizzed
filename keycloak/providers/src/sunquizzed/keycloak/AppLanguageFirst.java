package sunquizzed.keycloak;

import java.util.Locale;

import org.keycloak.locale.DefaultLocaleSelectorProvider;
import org.keycloak.locale.LocaleSelectorProvider;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;
import org.keycloak.sessions.AuthenticationSessionModel;

/**
 * Keycloak's choice of language, but with the language of the app ({@code ui_locales}) before the one
 * that the user registered in. Keycloak has no setting for this order. A choice made on its own page
 * still comes first, and without a language from the app nothing changes.
 */
public class AppLanguageFirst extends DefaultLocaleSelectorProvider {

	private final KeycloakSession session;

	AppLanguageFirst(KeycloakSession session) {
		super(session);
		this.session = session;
	}

	@Override
	public Locale resolveLocale(RealmModel realm, UserModel user, boolean ignoreAcceptLanguageHeader) {
		AuthenticationSessionModel login = session.getContext().getAuthenticationSession();
		boolean fromTheApp = login != null && login.getClientNote(LocaleSelectorProvider.CLIENT_REQUEST_LOCALE) != null;
		// Without the user, their stored language is not asked.
		return super.resolveLocale(realm, fromTheApp ? null : user, ignoreAcceptLanguageHeader);
	}
}
