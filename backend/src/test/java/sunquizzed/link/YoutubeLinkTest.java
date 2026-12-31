package sunquizzed.link;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class YoutubeLinkTest {

	@ParameterizedTest
	@ValueSource(strings = { "https://youtu.be/dQw4w9WgXcQ", "http://youtu.be/dQw4w9WgXcQ?si=abc&t=43",
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/watch?list=PL1&v=dQw4w9WgXcQ&start=3",
			"https://M.YouTube.com/watch?v=dQw4w9WgXcQ", "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
			"https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/live/dQw4w9WgXcQ?feature=x",
			"https://www.youtube.com/embed/dQw4w9WgXcQ/", " https://youtu.be/dQw4w9WgXcQ " })
	void theIdOfAnAllowedLink(String link) {
		assertThat(YoutubeLink.video(link)).hasValue("dQw4w9WgXcQ");
	}

	@ParameterizedTest
	@ValueSource(strings = { "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
			"https://evil.example/watch?v=dQw4w9WgXcQ", "https://evilyoutube.com/watch?v=dQw4w9WgXcQ",
			"http://127.0.0.1/watch?v=dQw4w9WgXcQ", "http://192.168.1.10:8081/add", "http://[::1]/watch?v=dQw4w9WgXcQ",
			"https://user@youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ",
			"https://youtube.com:8443/watch?v=dQw4w9WgXcQ", "ftp://youtube.com/watch?v=dQw4w9WgXcQ",
			"file:///etc/passwd", "youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/playlist?list=PL1234567890",
			"https://www.youtube.com/watch?list=PL1", "https://www.youtube.com/watch?v=short",
			"https://www.youtube.com/watch?v=dQw4w9WgXcQx", "https://www.youtube.com/watch?v=dQw4w9WgX%51",
			"https://youtu.be/", "https://youtu.be/dQw4w9WgXcQ/more", "https://www.youtube.com/@name",
			"https://youtu.be/dQw4w9 gXcQ", "not a link" })
	void anyOtherIsRefused(String link) {
		assertThat(YoutubeLink.video(link)).isEmpty();
	}

	@Test
	void aFileNameThatLeadsElsewhereIsNotAskedFor() {
		var metube = new Metube("127.0.0.1:1");
		for (String name : new String[] { "../x", "a/../../x", "/etc/passwd", "a\nb", "" }) {
			assertThatThrownBy(() -> metube.download(true, name)).isInstanceOf(java.io.IOException.class)
					.hasMessage("MeTube named a file that is not asked for");
		}
		metube.stop();
	}

	@Test
	void theAddressOfMetubeIsAHostOrAnHttpAddress() {
		assertThat(Metube.address(" 192.168.1.10:8081 ")).hasToString("http://192.168.1.10:8081/");
		assertThat(Metube.address("https://metube.example.com/path")).hasToString("https://metube.example.com/path/");
		assertThat(Metube.address("")).isNull();
		for (String wrong : new String[] { "http://me:secret@metube", "metube?x=1", "metube#a", "ftp://metube",
				"http://", "a b" }) {
			assertThatThrownBy(() -> Metube.address(wrong)).isInstanceOf(IllegalStateException.class)
					.hasMessageNotContaining("secret");
		}
	}
}
