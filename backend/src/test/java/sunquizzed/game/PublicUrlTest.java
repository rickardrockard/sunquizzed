package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class PublicUrlTest {

	@ParameterizedTest
	@CsvSource({ "https://quiz.example.com, https://quiz.example.com",
			"HTTPS://Quiz.Example.com:443/, https://quiz.example.com", "http://192.168.1.20:80, http://192.168.1.20",
			"http://192.168.1.20:8090, http://192.168.1.20:8090", "https://[2001:db8::1]:8443, https://[2001:db8::1]:8443" })
	void isWrittenAsABrowserWritesAnOrigin(String configured, String origin) {
		assertThat(new PublicUrl(configured).origin()).isEqualTo(origin);
	}

	@Test
	void isEmptyByDefault() {
		assertThat(new PublicUrl("").origin()).isNull();
	}

	@ParameterizedTest
	@ValueSource(strings = { "quiz.example.com", "ftp://quiz.example.com", "https://quiz.example.com/quiz",
			"https://user@quiz.example.com", "https://quiz.example.com?a=b", "https://", "*", "https://a b" })
	void refusesWhatIsNotAnAddressOfTheApp(String configured) {
		assertThatThrownBy(() -> new PublicUrl(configured)).hasMessageContaining("PUBLIC_URL");
	}
}
