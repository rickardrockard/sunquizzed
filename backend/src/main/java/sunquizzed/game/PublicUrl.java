package sunquizzed.game;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

/**
 * The setting {@code PUBLIC_URL}: the address that players use, if configured. Pages from it may
 * connect, and the host is told it.
 */
@Component
class PublicUrl {

	/** The host's state with the address added. */
	record HostState(@JsonUnwrapped GameState state, String publicUrl) {
	}

	private final String origin;

	PublicUrl(@Value("${sunquizzed.public-url}") String configured) {
		this.origin = configured.isBlank() ? null : originOf(configured.strip());
	}

	/** As a browser writes it in the {@code Origin} header, or null if not configured. */
	String origin() {
		return origin;
	}

	/** What to send to this participant. */
	Object addTo(Participant participant, GameState state) {
		// Nobody else can join a trial.
		return origin == null || participant instanceof Player || state.trial() != null ? state : new HostState(state, origin);
	}

	private static String originOf(String url) {
		try {
			var uri = new URI(url);
			String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
			boolean web = scheme.equals("http") || scheme.equals("https");
			// The app is served from the root, so a path would lead nowhere.
			boolean bare = uri.getRawUserInfo() == null && uri.getRawQuery() == null && uri.getRawFragment() == null
					&& (uri.getRawPath().isEmpty() || uri.getRawPath().equals("/"));
			if (web && uri.getHost() != null && bare) {
				int port = uri.getPort() == (scheme.equals("https") ? 443 : 80) ? -1 : uri.getPort();
				return scheme + "://" + uri.getHost().toLowerCase(Locale.ROOT) + (port == -1 ? "" : ":" + port);
			}
		}
		catch (URISyntaxException invalid) {
			// Reported below.
		}
		throw new IllegalArgumentException("PUBLIC_URL is '" + url
				+ "'. It must be http:// or https://, a host and optionally a port, such as https://quiz.example.com.");
	}
}
