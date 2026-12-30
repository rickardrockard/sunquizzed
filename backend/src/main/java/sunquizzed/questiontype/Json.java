package sunquizzed.questiontype;

import java.util.List;
import java.util.Map;
import java.util.Set;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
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

	/** The {@code blocks} of an ask that takes one, of the kind {@code name}. */
	static void oneBlock(ArrayNode asked, String pointer, String name, Map<String, JsonNode> blocks,
			List<FieldError> errors) {
		if (asked == null) {
			errors.add(FieldError.required(pointer));
		}
		else if (asked.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 1));
		}
		else if (asked.size() > 1) {
			errors.add(FieldError.tooMany(pointer, 1));
		}
		else {
			String id = string(asked.get(0));
			if (TextChecks.isBlank(id)) {
				errors.add(FieldError.required(pointer + "/0"));
			}
			else if (!blocks.containsKey(id)) {
				errors.add(FieldError.unknown(pointer + "/0"));
			}
			else if (!blocks.get(id).path("block").asString("").equals(name)) {
				errors.add(FieldError.invalid(pointer + "/0"));
			}
		}
	}

	private static boolean missing(JsonNode value) {
		return value == null || value.isNull();
	}
}
