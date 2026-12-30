package sunquizzed.account;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

import org.junit.jupiter.api.Test;

class RealmNameTest {

	@Test
	void withoutASettingTheRealmIsAsBefore() {
		assertThat(Keycloak.realmName("")).isEqualTo("sunquizzed");
	}

	@Test
	void aPlainNameIsTaken() {
		assertThat(Keycloak.realmName("sunquizzed-test")).isEqualTo("sunquizzed-test");
		assertThat(Keycloak.realmName("Quiz_2")).isEqualTo("Quiz_2");
	}

	@Test
	void whatWouldChangeAnAddressOrIsKeycloaksOwnStopsTheStart() {
		for (String wrong : new String[] { "master", " ", "a b", "a/../master", "a?b", "a%2f", "${x}", "-a",
				"a".repeat(64) }) {
			assertThatIllegalStateException().isThrownBy(() -> Keycloak.realmName(wrong))
					.withMessageContaining("KEYCLOAK_REALM");
		}
	}
}
