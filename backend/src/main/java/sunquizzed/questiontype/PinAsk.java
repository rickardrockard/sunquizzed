package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * A pin on a map, right in an area ({@code {"area":"BF"}}) or near a place
 * ({@code {"lat","lon","full","none"}}, in km). Not yet an {@link AskKind}, and so not known to
 * {@link Asks}: what a design with it holds waits for the contract.
 */
class PinAsk {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final Outlines outlines;

	PinAsk(Outlines outlines) {
		this.outlines = outlines;
	}

	/** As {@link AskKind#checkAnswer}: the answer is {@code {"lat":42.1,"lon":23.9}}. */
	JsonNode checkAnswer(JsonNode value, String pointer, List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (!(value instanceof ObjectNode pin)) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		int faults = errors.size();
		pin.propertyNames()
				.stream()
				.filter(name -> !Set.of("lat", "lon").contains(name))
				.findFirst()
				.ifPresent(name -> errors.add(
						FieldError.unknown(pointer + "/" + name.replace("~", "~0").replace("/", "~1"))));
		double lat = degrees(pin.get("lat"), pointer + "/lat", 90, errors);
		double lon = degrees(pin.get("lon"), pointer + "/lon", 180, errors);
		return errors.size() > faults ? null
				: JSON.createObjectNode().put("lat", fourDecimals(lat)).put("lon", fourDecimals(lon));
	}

	/** About 10 m, far finer than a finger or an outline. */
	private static double fourDecimals(double degrees) {
		return Math.round(degrees * 1e4) / 1e4;
	}

	private static double degrees(JsonNode value, String pointer, int max, List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
		}
		else if (!value.isNumber()) {
			errors.add(FieldError.invalid(pointer));
		}
		else if (!(Math.abs(value.asDouble()) <= max)) {
			errors.add(FieldError.outOfRange(pointer, -max, max));
		}
		else {
			return value.asDouble();
		}
		return 0;
	}

	/**
	 * As {@link AskKind#share}.
	 *
	 * @param right of the ask
	 * @param answer from {@link #checkAnswer}
	 */
	double share(JsonNode right, JsonNode answer) {
		double lat = answer.path("lat").asDouble();
		double lon = answer.path("lon").asDouble();
		if (right.has("area")) {
			return outlines.area(right.path("area").asString()).holds(lat, lon) ? 1 : 0;
		}
		double off = Outlines.km(lat, lon, right.path("lat").asDouble(), right.path("lon").asDouble());
		return Falloff.share(off, right.path("full").asDouble(), right.path("none").asDouble());
	}
}
