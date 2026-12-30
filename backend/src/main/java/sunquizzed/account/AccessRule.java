package sunquizzed.account;

import org.springframework.http.HttpMethod;

/**
 * Who may call a path. Every path that the application answers needs one: without, it is not found.
 *
 * @param method null for any method
 * @param path a pattern as in {@code @RequestMapping}; a final {@code /**} also matches without it
 */
public record AccessRule(HttpMethod method, String path, Access access) {

	public enum Access {
		/** Anyone. A game still asks for its token. */
		OPEN,
		/** A logged-in user. */
		LOGIN,
		/** The administrator (ADR 0024). */
		ADMIN
	}

	public static AccessRule open(HttpMethod method, String path) {
		return new AccessRule(method, path, Access.OPEN);
	}

	public static AccessRule login(HttpMethod method, String path) {
		return new AccessRule(method, path, Access.LOGIN);
	}

	static AccessRule admin(HttpMethod method, String path) {
		return new AccessRule(method, path, Access.ADMIN);
	}
}
