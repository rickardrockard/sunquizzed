package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.string;

import java.util.List;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** The checks of what points at a spot on a map in a design: an area, or a place. */
final class Spots {

	static final int MAX_LAT = 85;
	static final int MAX_LON = 180;
	static final int MAX_NAME = 100;

	private Spots() {
	}

	/** {@code area}: the id of a country or region. */
	static void area(ObjectNode spot, String pointer, Outlines outlines, List<FieldError> errors) {
		String id = string(spot.get("area"));
		if (TextChecks.isBlank(id)) {
			errors.add(FieldError.required(pointer + "/area"));
		}
		else if (!outlines.has(id)) {
			errors.add(FieldError.unknown(pointer + "/area"));
		}
	}

	/** {@code lat}, {@code lon} and {@code name}. */
	static void place(ObjectNode spot, String pointer, List<FieldError> errors) {
		number(spot, "lat", pointer, -MAX_LAT, MAX_LAT, errors);
		number(spot, "lon", pointer, -MAX_LON, MAX_LON, errors);
		TextChecks.check(string(spot.get("name")), pointer + "/name", MAX_NAME, errors);
	}

	/** The number in a field, or null with a fault if it is missing or not from {@code min} to {@code max}. */
	static Double number(ObjectNode value, String field, String pointer, int min, int max,
			List<FieldError> errors) {
		JsonNode number = value.get(field);
		if (number == null || number.isNull()) {
			errors.add(FieldError.required(pointer + "/" + field));
			return null;
		}
		if (!number.isNumber()) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		// Never throws, however large: it then is infinite.
		double read = number.numberValue().doubleValue();
		if (!(read >= min && read <= max)) {
			errors.add(FieldError.outOfRange(pointer + "/" + field, min, max));
			return null;
		}
		return read;
	}
}
