package sunquizzed.link;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;

/** A link to a video on YouTube, of which only the video's id is used (ADR 0032). */
final class YoutubeLink {

	private static final Set<String> HOSTS = Set.of("youtube.com", "www.youtube.com", "m.youtube.com",
			"music.youtube.com");
	private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{11}");
	private static final Pattern IN_PATH = Pattern.compile("/(?:shorts|live|embed)/([^/]+)/?");

	private YoutubeLink() {
	}

	/** The video's id, if it is such a link. */
	static Optional<String> video(String text) {
		URI uri;
		try {
			uri = new URI(text.strip());
		}
		catch (URISyntaxException notOne) {
			return Optional.empty();
		}
		String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
		if (!scheme.equals("http") && !scheme.equals("https") || uri.getHost() == null || uri.getRawUserInfo() != null
				|| uri.getPort() != -1) {
			return Optional.empty();
		}
		String host = uri.getHost().toLowerCase(Locale.ROOT);
		String path = uri.getRawPath();
		String id = null;
		if (host.equals("youtu.be") && path.length() > 1) {
			id = path.substring(1);
		}
		else if (HOSTS.contains(host) && path.equals("/watch") && uri.getRawQuery() != null) {
			id = Arrays.stream(uri.getRawQuery().split("&"))
					.filter(each -> each.startsWith("v="))
					.map(each -> each.substring(2))
					.findFirst()
					.orElse(null);
		}
		else if (HOSTS.contains(host)) {
			var matcher = IN_PATH.matcher(path);
			id = matcher.matches() ? matcher.group(1) : null;
		}
		return id != null && ID.matcher(id).matches() ? Optional.of(id) : Optional.empty();
	}

	/** The address that MeTube is given, written here and never what was sent. */
	static String address(String video) {
		return "https://www.youtube.com/watch?v=" + video;
	}
}
