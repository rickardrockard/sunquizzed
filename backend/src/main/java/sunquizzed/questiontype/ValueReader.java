package sunquizzed.questiontype;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Turns the JSON of a value into a record. The application's mapper refuses wrong JSON types, such
 * as a number where text is expected, and drops unknown fields.
 */
final class ValueReader {

	private final JsonMapper json;

	ValueReader(JsonMapper json) {
		this.json = json;
	}

	/** Null if there is no value; a value of the wrong type is {@code malformed_request}. */
	<T> T read(JsonNode value, Class<T> type) {
		if (value == null || value.isNull()) {
			return null;
		}
		try {
			return json.treeToValue(value, type);
		}
		catch (JacksonException exception) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
	}

}
