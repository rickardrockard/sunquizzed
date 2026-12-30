package sunquizzed;

import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.PropertySource;

/**
 * Settings that are secrets, taken as they are written. Spring's own ways of reading a setting
 * expand a {@code ${...}} in it, and fail with the whole value in the log if they cannot.
 */
public final class Secrets {

	private Secrets() {
	}

	/** The value of the first source that has one, or else empty. */
	public static String read(ConfigurableEnvironment environment, String name) {
		for (PropertySource<?> source : environment.getPropertySources()) {
			Object value = source.getProperty(name);
			if (value != null) {
				return value.toString();
			}
		}
		return "";
	}
}
