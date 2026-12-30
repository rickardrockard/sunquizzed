package sunquizzed.error;

import java.util.UUID;
import java.util.regex.Pattern;

import tools.jackson.databind.JsonNode;

/** Reads ids from clients. Only the 36-character form of a UUID is accepted. */
public final class Ids {

	// UUID.fromString alone also accepts such as "1-1-1-1-1".
	private static final Pattern UUID_FORM = Pattern.compile("\\p{XDigit}{8}(-\\p{XDigit}{4}){3}-\\p{XDigit}{12}");

	private Ids() {
	}

	public static boolean isId(String text) {
		return UUID_FORM.matcher(text).matches();
	}

	/** An id in a request body: null if missing or blank, {@code malformed_request} if not a UUID. */
	public static UUID read(JsonNode value) {
		if (value == null || value.isNull()) {
			return null;
		}
		if (!value.isString()) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		if (TextChecks.isBlank(value.asString())) {
			return null;
		}
		return parse(value.asString());
	}

	/** An id that must be there, such as one in a path: {@code malformed_request} if not a UUID. */
	public static UUID parse(String text) {
		if (!isId(text)) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		return UUID.fromString(text);
	}
}
