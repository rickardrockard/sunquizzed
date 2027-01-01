package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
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

/** Placing things on a scale: each near its value, or all in the right order. */
@Component
class PlaceAsk implements AskKind {

	static final int MAX_BLOCKS = 12;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	public String name() {
		return "place";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks", "on", "rule", "right");
	}

	@Override
	public List<String> uses(JsonNode ask) {
		return List.of(ask.path("on").asString(""));
	}

	@Override
	public boolean hidesOrder() {
		return true;
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type,
			List<FieldError> errors) {
		int before = errors.size();
		String rule = string(ask.get("rule"));
		if (TextChecks.isBlank(rule)) {
			errors.add(FieldError.required(pointer + "/rule"));
		}
		else if (!rule.equals("near") && !rule.equals("order")) {
			errors.add(FieldError.unknown(pointer + "/rule"));
		}
		boolean order = "order".equals(rule);
		List<String> things = checkThings(array(ask.get("blocks")), pointer + "/blocks", order ? 2 : 1, MAX_BLOCKS,
				blocks, errors);
		JsonNode scale = null;
		String on = string(ask.get("on"));
		if (TextChecks.isBlank(on)) {
			errors.add(FieldError.required(pointer + "/on"));
		}
		else if (!blocks.containsKey(on)) {
			errors.add(FieldError.unknown(pointer + "/on"));
		}
		else if (!blocks.get(on).path("block").asString("").equals("scale")) {
			errors.add(FieldError.invalid(pointer + "/on"));
		}
		else {
			scale = blocks.get(on);
		}
		if (scale != null && ScaleBlock.words(scale) && "near".equals(rule)) {
			errors.add(FieldError.invalid(pointer + "/rule"));
		}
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
		// What is right depends on the rest, so with faults there it cannot be told.
		if (errors.size() > before) {
			return;
		}
		String at = pointer + "/right";
		refuseOthers(right, order ? Set.of("values") : Set.of("values", "full", "none"), at, errors);
		checkValues(object(right.get("values")), at + "/values", things, scale, errors);
		if (!order) {
			Double full = Numbers.check(right.get("full"), at + "/full", 0, Numbers.MAX, errors);
			Numbers.check(right.get("none"), at + "/none", full == null ? 0 : full, Numbers.MAX, errors);
		}
	}

	/** The things that an ask takes: texts and pictures, each once. */
	static List<String> checkThings(ArrayNode list, String pointer, int min, int max, Map<String, JsonNode> blocks,
			List<FieldError> errors) {
		var things = new ArrayList<String>();
		if (list == null) {
			errors.add(FieldError.required(pointer));
		}
		else if (list.size() < min) {
			errors.add(FieldError.tooFew(pointer, min));
		}
		else if (list.size() > max) {
			errors.add(FieldError.tooMany(pointer, max));
		}
		else {
			var seen = new HashSet<String>();
			for (int i = 0; i < list.size(); i++) {
				String id = string(list.get(i));
				if (TextChecks.isBlank(id)) {
					errors.add(FieldError.required(pointer + "/" + i));
				}
				else if (!blocks.containsKey(id)) {
					errors.add(FieldError.unknown(pointer + "/" + i));
				}
				else if (!isThing(blocks.get(id))) {
					errors.add(FieldError.invalid(pointer + "/" + i));
				}
				else if (!seen.add(id)) {
					errors.add(FieldError.duplicate(pointer + "/" + i));
				}
				else {
					things.add(id);
				}
			}
		}
		return things;
	}

	static boolean isThing(JsonNode block) {
		String kind = block.path("block").asString("");
		return kind.equals("text") || kind.equals("media");
	}

	private static void checkValues(ObjectNode values, String pointer, List<String> things, JsonNode scale,
			List<FieldError> errors) {
		if (values == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		boolean words = ScaleBlock.words(scale);
		// A scale with faults of its own has no ends to hold the values to.
		boolean ends = !words && scale.path("min").isNumber() && scale.path("max").isNumber();
		double min = ends ? scale.path("min").numberValue().doubleValue() : -Numbers.MAX;
		double max = ends ? scale.path("max").numberValue().doubleValue() : Numbers.MAX;
		refuseOthers(values, Set.copyOf(things), pointer, errors);
		boolean years = ScaleBlock.years(scale);
		things.forEach(id -> {
			Double value = Numbers.check(values.get(id), pointer + "/" + id, min, max, errors);
			if (years) {
				ScaleBlock.checkWhole(value, pointer + "/" + id, errors);
			}
		});
	}

	@Override
	public void layout(JsonNode ask, ObjectNode layout) {
		layout.put("rule", ask.path("rule").asString());
	}

	@Override
	public void rename(JsonNode ask, ObjectNode layout, Map<String, String> renamed) {
		layout.put("on", renamed.get(ask.path("on").asString()));
	}

	@Override
	public List<String> partIds(JsonNode ask, Map<String, JsonNode> blocks) {
		return ask.path("blocks").valueStream().map(JsonNode::asString).toList();
	}

	@Override
	public int partCount(JsonNode ask, Map<String, JsonNode> blocks) {
		return ask.path("blocks").size();
	}

	@Override
	public JsonNode checkAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode value, String pointer,
			List<FieldError> errors) {
		ObjectNode sent = object(value);
		if (sent == null) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		JsonNode scale = blocks.get(ask.path("on").asString());
		boolean words = ScaleBlock.words(scale);
		double min = words ? 0 : scale.path("min").numberValue().doubleValue();
		double max = words ? 1 : scale.path("max").numberValue().doubleValue();
		int before = errors.size();
		ObjectNode kept = JSON.createObjectNode();
		var things = new HashSet<String>();
		// By id, which is random: the order of the ask may be the right one, and what is kept or
		// refused is told to the player while the question is open.
		for (String id : ask.path("blocks").valueStream().map(JsonNode::asString).sorted().toList()) {
			things.add(id);
			if (sent.hasNonNull(id)) {
				Double number = Numbers.within(sent.get(id), pointer + "/" + id, min, max, errors);
				if (ScaleBlock.years(scale)) {
					ScaleBlock.checkWhole(number, pointer + "/" + id, errors);
				}
				if (number != null) {
					kept.set(id, Numbers.node(number));
				}
			}
		}
		refuseOthers(sent, things, pointer, errors);
		return errors.size() > before || kept.isEmpty() ? null : kept;
	}

	@Override
	public List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling) {
		List<String> things = ask.path("blocks").valueStream().map(JsonNode::asString).toList();
		var parts = new Part[things.size()];
		Arrays.fill(parts, Part.MISSED);
		if (answer != null) {
			JsonNode right = ask.path("right");
			if (ask.path("rule").asString().equals("order")) {
				inOrder(things, right.path("values"), answer, parts);
			}
			else {
				boolean growing = blocks.get(ask.path("on").asString()).path("growing").asBoolean(false);
				for (int i = 0; i < parts.length; i++) {
					String id = things.get(i);
					if (answer.has(id)) {
						double placed = number(answer.path(id));
						double value = number(right.path("values").path(id));
						// With a growing scale, how many percent larger the larger one is.
						double off = growing ? 100 * (Math.max(placed / value, value / placed) - 1)
								: Math.abs(placed - value);
						double full = number(right.path("full"));
						// Binary fractions: 100 to 110 is a little more than 10 percent.
						parts[i] = Part.of(Falloff.share(off <= full + 1e-9 ? full : off, full,
								number(right.path("none"))));
					}
				}
			}
		}
		return List.of(parts);
	}

	private static double number(JsonNode value) {
		return value.numberValue().doubleValue();
	}

	private record Placed(int part, double place, double value) {
	}

	/**
	 * Right are those that need not be moved: the longest run, in the order that they were placed,
	 * whose values never fall. Those placed at one spot may be taken in either order.
	 */
	private static void inOrder(List<String> things, JsonNode values, JsonNode answer, Part[] parts) {
		var placed = new ArrayList<Placed>();
		for (int i = 0; i < things.size(); i++) {
			String id = things.get(i);
			if (answer.has(id)) {
				placed.add(new Placed(i, number(answer.path(id)), number(values.path(id))));
				parts[i] = Part.of(0);
			}
		}
		placed.sort(Comparator.comparingDouble(Placed::place).thenComparingDouble(Placed::value));
		int[] length = new int[placed.size()];
		int[] before = new int[placed.size()];
		int last = -1;
		for (int i = 0; i < placed.size(); i++) {
			length[i] = 1;
			before[i] = -1;
			for (int j = 0; j < i; j++) {
				if (placed.get(j).value() <= placed.get(i).value() && length[j] + 1 > length[i]) {
					length[i] = length[j] + 1;
					before[i] = j;
				}
			}
			if (last < 0 || length[i] > length[last]) {
				last = i;
			}
		}
		for (int i = last; i >= 0; i = before[i]) {
			parts[placed.get(i).part()] = Part.of(1);
		}
	}

	@Override
	public JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks) {
		ObjectNode solution = JSON.createObjectNode();
		ask.path("blocks").forEach(thing -> solution.set(thing.asString(),
				ask.path("right").path("values").get(thing.asString())));
		return solution;
	}
}
