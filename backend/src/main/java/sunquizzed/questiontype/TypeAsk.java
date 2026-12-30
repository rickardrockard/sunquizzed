package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.math.BigDecimal;
import java.util.HashSet;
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
 * Typing in a field. What is right depends on the field: {@code texts} for a plain one, where the
 * host rules on others, a {@code value} for a number, {@code items} of a list.
 */
@Component
class TypeAsk implements AskKind {

	static final int MAX_RIGHT = 20;
	static final double MAX_NUMBER = 1e12;
	static final int MAX_DECIMALS = 6;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final Outlines outlines;

	TypeAsk(Outlines outlines) {
		this.outlines = outlines;
	}

	@Override
	public String name() {
		return "type";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks", "right");
	}

	private static JsonNode field(JsonNode ask, Map<String, JsonNode> blocks) {
		return blocks.get(ask.path("blocks").path(0).asString(""));
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type,
			List<FieldError> errors) {
		int before = errors.size();
		Json.oneBlock(array(ask.get("blocks")), pointer + "/blocks", "field", blocks, errors);
		if (type) {
			if (ask.hasNonNull("right")) {
				errors.add(FieldError.invalid(pointer + "/right"));
			}
			return;
		}
		ObjectNode right = object(ask.get("right"));
		if (right == null) {
			errors.add(FieldError.required(pointer + "/right"));
			return;
		}
		// What is right depends on the field, so without one it cannot be told.
		if (errors.size() > before) {
			return;
		}
		JsonNode field = field(ask, blocks);
		JsonNode list = field.get("list");
		String at = pointer + "/right";
		if (field.path("number").isBoolean() && field.path("number").asBoolean()) {
			refuseOthers(right, Set.of("value", "full", "none"), at, errors);
			checkNumber(right.get("value"), at + "/value", -MAX_NUMBER, errors);
			Double full = checkNumber(right.get("full"), at + "/full", 0, errors);
			checkNumber(right.get("none"), at + "/none", full == null ? 0 : full, errors);
		}
		else if (list != null && !list.isNull()) {
			refuseOthers(right, Set.of("items"), at, errors);
			checkRight(array(right.get("items")), at + "/items", errors, (item, pointerToItem) -> {
				if (!inList(list, item)) {
					errors.add(FieldError.unknown(pointerToItem));
				}
			});
		}
		else {
			refuseOthers(right, Set.of("texts"), at, errors);
			checkRight(array(right.get("texts")), at + "/texts", errors,
					(text, pointerToText) -> TypedText.check(TypedText.normalize(text), pointerToText, errors));
		}
	}

	private interface Each {

		void check(String text, String pointer);
	}

	private static void checkRight(ArrayNode list, String pointer, List<FieldError> errors, Each each) {
		if (list == null) {
			errors.add(FieldError.required(pointer));
		}
		else if (list.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 1));
		}
		else if (list.size() > MAX_RIGHT) {
			errors.add(FieldError.tooMany(pointer, MAX_RIGHT));
		}
		else {
			var seen = new HashSet<String>();
			for (int i = 0; i < list.size(); i++) {
				String text = string(list.get(i));
				if (TextChecks.isBlank(text)) {
					errors.add(FieldError.required(pointer + "/" + i));
				}
				else if (!seen.add(text)) {
					errors.add(FieldError.duplicate(pointer + "/" + i));
				}
				else {
					each.check(text, pointer + "/" + i);
				}
			}
		}
	}

	/** Whether the text is one of an own list, or an id in a list of the map. */
	private boolean inList(JsonNode list, String item) {
		if (list.isArray()) {
			return list.valueStream().anyMatch(each -> each.asString("").equals(item));
		}
		String name = list.asString("");
		if (name.equals("places")) {
			return outlines.hasPlace(item);
		}
		if (name.equals("countries")) {
			return item.indexOf('-') < 0 && outlines.has(item);
		}
		// A list of another name has its own fault.
		return !name.startsWith("regions/")
				|| item.startsWith(name.substring("regions/".length()) + "-") && outlines.has(item);
	}

	/** A number from {@code min} to the most there is, or null with a fault. */
	private static Double checkNumber(JsonNode value, String pointer, double min, List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (!value.isNumber()) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		// Never throws, however large: it then is infinite.
		double number = value.numberValue().doubleValue();
		if (!(number >= min && number <= MAX_NUMBER)) {
			errors.add(FieldError.outOfRange(pointer, (long) min, (long) MAX_NUMBER));
			return null;
		}
		if (BigDecimal.valueOf(number).stripTrailingZeros().scale() > MAX_DECIMALS) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		return number;
	}

	@Override
	public JsonNode checkAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode value, String pointer,
			List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		JsonNode field = field(ask, blocks);
		int before = errors.size();
		if (field.path("number").asBoolean(false)) {
			Double number = checkNumber(value, pointer, -MAX_NUMBER, errors);
			// Read as the same number is read back, so that equal answers are equal.
			return number == null ? null
					: JSON.readTree(BigDecimal.valueOf(number).stripTrailingZeros().toPlainString());
		}
		String text = string(value);
		JsonNode list = field.get("list");
		if (list != null && !list.isNull()) {
			if (!inList(list, text)) {
				errors.add(FieldError.unknown(pointer));
			}
		}
		else {
			text = TypedText.normalize(text);
			TypedText.check(text, pointer, errors);
		}
		return errors.size() > before ? null : JSON.getNodeFactory().stringNode(text);
	}

	@Override
	public List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling) {
		if (answer == null || answer.isMissingNode()) {
			return List.of(Part.MISSED);
		}
		JsonNode right = ask.path("right");
		if (right.has("value")) {
			// In decimals, so that 0.3 is 0.1 from 0.2.
			double off = BigDecimal.valueOf(answer.asDouble())
					.subtract(BigDecimal.valueOf(right.path("value").asDouble()))
					.abs()
					.doubleValue();
			return List.of(Part.of(
					Falloff.share(off, right.path("full").asDouble(), right.path("none").asDouble())));
		}
		if (right.has("items")) {
			boolean listed = right.path("items").valueStream().anyMatch(each -> each.asString().equals(answer.asString()));
			return List.of(Part.of(listed ? 1 : 0));
		}
		if (ruling != null) {
			return List.of(Part.of(ruling ? 1 : 0));
		}
		String key = TypedText.key(answer.asString());
		boolean listed = right.path("texts")
				.valueStream()
				.anyMatch(each -> TypedText.key(TypedText.normalize(each.asString())).equals(key));
		return List.of(listed ? Part.of(1) : new Part(true, null));
	}

	@Override
	public boolean ruledByHost(JsonNode ask, Map<String, JsonNode> blocks) {
		JsonNode field = field(ask, blocks);
		return !field.path("number").asBoolean(false) && !field.hasNonNull("list");
	}

	@Override
	public JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks) {
		return ask.path("right").deepCopy();
	}

	/** As a pin does: the layer that names the country, region or place that is typed. */
	@Override
	public Set<String> telling(JsonNode ask, Map<String, JsonNode> blocks) {
		String list = field(ask, blocks).path("list").asString("");
		if (list.equals("countries")) {
			return Set.of("names");
		}
		if (list.equals("places")) {
			return Set.of("townNames");
		}
		return list.startsWith("regions/") ? Set.of("regionNames") : Set.of();
	}
}
