package sunquizzed.keycloak;

import org.keycloak.Config;
import org.keycloak.locale.LocaleSelectorProvider;
import org.keycloak.locale.LocaleSelectorProviderFactory;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;

/** Replaces Keycloak's own, which has the order 0. */
public class AppLanguageFirstFactory implements LocaleSelectorProviderFactory {

	@Override
	public LocaleSelectorProvider create(KeycloakSession session) {
		return new AppLanguageFirst(session);
	}

	@Override
	public String getId() {
		return "app-language-first";
	}

	@Override
	public int order() {
		return 1;
	}

	@Override
	public void init(Config.Scope config) {
	}

	@Override
	public void postInit(KeycloakSessionFactory factory) {
	}

	@Override
	public void close() {
	}
}
