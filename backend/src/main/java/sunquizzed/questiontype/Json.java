package sunquizzed.questiontype;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Reads a JSON value that is looked at field by field: null if it is missing or null, and
 * {@code malformed_request} if it is of another type.
 */
final class Json {

	private Json() {
	}

	static ObjectNode object(JsonNode value) {
		if (missing(value)) {
			return null;
		}
		if (value instanceof ObjectNode object) {
			return object;
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	static ArrayNode array(JsonNode value) {
		if (missing(value)) {
			return null;
		}
		if (value instanceof ArrayNode array) {
			return array;
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	static String string(JsonNode value) {
		if (missing(value)) {
			return null;
		}
		if (value.isString()) {
			return value.asString();
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	private static boolean missing(JsonNode value) {
		return value == null || value.isNull();
	}
}
