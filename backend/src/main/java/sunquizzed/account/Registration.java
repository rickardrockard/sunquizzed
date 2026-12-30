package sunquizzed.account;

import java.util.Locale;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/**
 * The module's public service: who may register (ADR 0025), and the address of the app online. What the administrator chooses is kept
 * apart for {@code PUBLIC_URL} on https and not, so that a choice at home never opens the app
 * online.
 */
@Service
public class Registration {

	public enum Mode {
		/** Anyone, and the first login creates the account. */
		OPEN,
		/** Those with an invite, which anyone may ask for. */
		APPROVAL,
		/** Those with an invite. */
		CLOSED;

		public String code() {
			return name().toLowerCase(Locale.ROOT);
		}

		/** Null if there is no such mode. */
		static Mode of(String code) {
			for (Mode mode : values()) {
				if (mode.code().equals(code)) {
					return mode;
				}
			}
			return null;
		}
	}

	private final JdbcClient jdbc;
	private final boolean online;
	private final String publicUrl;

	Registration(JdbcClient jdbc, @Value("${sunquizzed.public-url}") String publicUrl) {
		this.jdbc = jdbc;
		String url = publicUrl.strip();
		this.online = url.toLowerCase(Locale.ROOT).startsWith("https:");
		this.publicUrl = url.isEmpty() ? null : url.replaceAll("/+$", "");
	}

	/** Whether {@code PUBLIC_URL} is on https. */
	public boolean online() {
		return online;
	}

	/** {@code PUBLIC_URL} without a slash at the end, or null if it is not set. */
	public String publicUrl() {
		return publicUrl;
	}

	public Mode mode() {
		return jdbc.sql("SELECT mode FROM registration WHERE https = ?")
				.param(online)
				.query(String.class)
				.optional()
				.map(Mode::of)
				.orElse(online ? Mode.CLOSED : Mode.OPEN);
	}

	void choose(Mode mode) {
		jdbc.sql("""
				INSERT INTO registration (https, mode) VALUES (?, ?)
				ON CONFLICT (https) DO UPDATE SET mode = excluded.mode""")
				.params(online, mode.code())
				.update();
	}
}
