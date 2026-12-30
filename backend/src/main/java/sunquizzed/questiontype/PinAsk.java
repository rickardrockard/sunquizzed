package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * A pin on a map, right in an area ({@code {"area":"BF"}}) or near a place
 * ({@code {"lat","lon","name","full","none"}}, in km).
 */
@Component
class PinAsk implements AskKind {

	static final int MIN_FULL_KM = 1;
	static final int MAX_FULL_KM = 5_000;
	static final int MAX_NONE_KM = 20_000;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final Outlines outlines;

	PinAsk(Outlines outlines) {
		this.outlines = outlines;
	}

	@Override
	public String name() {
		return "pin";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks", "right");
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, String> blocks, boolean type,
			List<FieldError> errors) {
		checkMap(array(ask.get("blocks")), pointer + "/blocks", blocks, errors);
		if (type) {
			if (ask.hasNonNull("right")) {
				errors.add(FieldError.invalid(pointer + "/right"));
			}
			return;
		}
		ObjectNode right = object(ask.get("right"));
		if (right == null) {
			errors.add(FieldError.required(pointer + "/right"));
		}
		else if (right.has("area")) {
			refuseOthers(right, Set.of("area"), pointer + "/right", errors);
			Spots.area(right, pointer + "/right", outlines, errors);
		}
		else {
			refuseOthers(right, Set.of("lat", "lon", "name", "full", "none"), pointer + "/right", errors);
			Spots.place(right, pointer + "/right", errors);
			Double full = Spots.number(right, "full", pointer + "/right", MIN_FULL_KM, MAX_FULL_KM, errors);
			Spots.number(right, "none", pointer + "/right", full == null ? MIN_FULL_KM : (int) Math.ceil(full),
					MAX_NONE_KM, errors);
		}
	}

	private static void checkMap(ArrayNode asked, String pointer, Map<String, String> blocks,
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
			else if (!blocks.get(id).equals("map")) {
				errors.add(FieldError.invalid(pointer + "/0"));
			}
		}
	}

	@Override
	public JsonNode solution(JsonNode ask, List<String> order) {
		return ask.path("right").deepCopy();
	}

	@Override
	public Set<String> telling(JsonNode ask) {
		JsonNode right = ask.path("right");
		if (!right.has("area")) {
			return Set.of("townNames");
		}
		return Set.of(right.path("area").asString().indexOf('-') < 0 ? "names" : "regionNames");
	}

	/** The answer is {@code {"lat":42.1,"lon":23.9}}. */
	@Override
	public JsonNode checkAnswer(JsonNode ask, JsonNode value, String pointer, List<String> order,
			List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (!(value instanceof ObjectNode pin)) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		int faults = errors.size();
		refuseOthers(pin, Set.of("lat", "lon"), pointer, errors);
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

	@Override
	public double share(JsonNode ask, JsonNode answer) {
		JsonNode right = ask.path("right");
		double lat = answer.path("lat").asDouble();
		double lon = answer.path("lon").asDouble();
		if (right.has("area")) {
			return outlines.area(right.path("area").asString()).holds(lat, lon) ? 1 : 0;
		}
		double off = Outlines.km(lat, lon, right.path("lat").asDouble(), right.path("lon").asDouble());
		return Falloff.share(off, right.path("full").asDouble(), right.path("none").asDouble());
	}
}
