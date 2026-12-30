package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** Dragging things to others: to blocks, which take one each, or to areas, which take any number. */
@Component
class DragAsk implements AskKind {

	static final int MIN = 2;
	static final int MAX_BLOCKS = 12;
	static final int MAX_AREAS = 8;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	public String name() {
		return "drag";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks", "to", "right");
	}

	@Override
	public boolean hidesOrder() {
		return true;
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type,
			List<FieldError> errors) {
		PlaceAsk.checkThings(array(ask.get("blocks")), pointer + "/blocks", MIN, MAX_BLOCKS, blocks, errors);
	}

	@Override
	public void checkTargets(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, Set<String> areas,
			Set<String> asked, boolean type, List<FieldError> errors) {
		int before = errors.size();
		ArrayNode to = array(ask.get("to"));
		var targets = new HashSet<String>();
		boolean pairs = true;
		if (to == null) {
			errors.add(FieldError.required(pointer + "/to"));
		}
		else if (to.size() < MIN) {
			errors.add(FieldError.tooFew(pointer + "/to", MIN));
		}
		else {
			pairs = !areas.contains(to.get(0).asString(""));
			int max = pairs ? MAX_BLOCKS : MAX_AREAS;
			if (to.size() > max) {
				errors.add(FieldError.tooMany(pointer + "/to", max));
			}
			else {
				for (int i = 0; i < to.size(); i++) {
					String at = pointer + "/to/" + i;
					String id = string(to.get(i));
					if (TextChecks.isBlank(id)) {
						errors.add(FieldError.required(at));
					}
					else if (!areas.contains(id) && !blocks.containsKey(id)) {
						errors.add(FieldError.unknown(at));
					}
					// All blocks or all areas, and none that is itself dragged or asked about.
					else if (pairs ? areas.contains(id) || !PlaceAsk.isThing(blocks.get(id)) || asked.contains(id)
							: !areas.contains(id)) {
						errors.add(FieldError.invalid(at));
					}
					else if (!targets.add(id)) {
						errors.add(FieldError.duplicate(at));
					}
				}
			}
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
		Set<String> things = ask.path("blocks").valueStream().map(thing -> thing.asString(""))
				.collect(Collectors.toSet());
		refuseOthers(right, things, pointer + "/right", errors);
		var taken = new HashSet<String>();
		for (JsonNode thing : ask.path("blocks")) {
			String at = pointer + "/right/" + thing.asString("");
			String target = string(right.get(thing.asString("")));
			if (TextChecks.isBlank(target)) {
				errors.add(FieldError.required(at));
			}
			else if (!targets.contains(target)) {
				errors.add(FieldError.unknown(at));
			}
			else if (pairs && !taken.add(target)) {
				errors.add(FieldError.duplicate(at));
			}
		}
	}

	@Override
	public void rename(JsonNode ask, ObjectNode layout, Map<String, String> renamed) {
		ArrayNode to = layout.putArray("to");
		ask.path("to").valueStream().map(id -> renamed.get(id.asString())).filter(id -> id != null).forEach(to::add);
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
		Set<String> targets = ask.path("to").valueStream().map(JsonNode::asString).collect(Collectors.toSet());
		// A target that is a block takes one thing.
		boolean pairs = blocks.containsKey(ask.path("to").path(0).asString());
		var things = new HashSet<String>();
		var taken = new HashSet<String>();
		int before = errors.size();
		ObjectNode kept = JSON.createObjectNode();
		// By id, as for `place`: the order of the ask may tell what is right.
		for (String id : ask.path("blocks").valueStream().map(JsonNode::asString).sorted().toList()) {
			things.add(id);
			String target = string(sent.get(id));
			if (target == null) {
				continue;
			}
			if (!targets.contains(target)) {
				errors.add(FieldError.unknown(pointer + "/" + id));
			}
			else if (pairs && !taken.add(target)) {
				errors.add(FieldError.duplicate(pointer + "/" + id));
			}
			else {
				kept.put(id, target);
			}
		}
		refuseOthers(sent, things, pointer, errors);
		return errors.size() > before || kept.isEmpty() ? null : kept;
	}

	@Override
	public List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling) {
		return ask.path("blocks").valueStream().map(thing -> {
			String id = thing.asString();
			if (answer == null || !answer.has(id)) {
				return Part.MISSED;
			}
			return Part.of(answer.path(id).equals(ask.path("right").path(id)) ? 1 : 0);
		}).toList();
	}

	@Override
	public JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks) {
		ObjectNode solution = JSON.createObjectNode();
		ask.path("blocks").forEach(thing -> solution.set(thing.asString(), ask.path("right").get(thing.asString())));
		return solution;
	}

	/** How many put each thing right. */
	@Override
	public Map<String, Integer> counts(JsonNode ask, Map<String, JsonNode> blocks, List<JsonNode> answers) {
		var counts = new LinkedHashMap<String, Integer>();
		ask.path("blocks").forEach(thing -> {
			String id = thing.asString();
			JsonNode right = ask.path("right").path(id);
			counts.put(id, (int) answers.stream().filter(answer -> right.equals(answer.path(id))).count());
		});
		return counts;
	}
}
