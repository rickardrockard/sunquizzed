package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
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

	/** Adds a fault if {@code value} has a field that is not {@code known}. */
	static void refuseOthers(ObjectNode value, Set<String> known, String pointer, List<FieldError> errors) {
		// Only the first: a large request is not to give a far larger answer.
		value.propertyNames()
				.stream()
				.filter(name -> !known.contains(name))
				.findFirst()
				.ifPresent(name -> errors.add(
						FieldError.unknown(pointer + "/" + name.replace("~", "~0").replace("/", "~1"))));
	}

	private static boolean missing(JsonNode value) {
		return value == null || value.isNull();
	}
}
