package sunquizzed.account;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/**
 * Secrets are taken as they are written, also where they look like a placeholder of Spring's. That
 * of Keycloak's client is covered by every login: {@link FakeKeycloak#SECRET} holds such too.
 */
@TestPropertySource(properties = { "ADMIN_USERNAME=" + PlaceholderSecretTest.NAME,
		"ADMIN_PASSWORD=" + PlaceholderSecretTest.PASSWORD })
class PlaceholderSecretTest extends AccountTest {

	static final String NAME = "${HOME}";
	static final String PASSWORD = "a ${x} b ${HOME} and long enough";

	@Test
	void theAdministratorsNameAndPasswordAreNotExpanded() {
		AdminTest.done(AdminTest.tryAdmin(browser(), NAME, PASSWORD));
	}
}
