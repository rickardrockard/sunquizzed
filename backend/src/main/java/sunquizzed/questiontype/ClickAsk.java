package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.string;

import java.util.Collection;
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

/** Picking among blocks: any one of the right ones, or exactly all of them. */
@Component
class ClickAsk implements AskKind {

	static final int MIN_BLOCKS = 2;
	static final int MAX_BLOCKS = 12;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	public String name() {
		return "click";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks", "pick", "right");
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type, List<FieldError> errors) {
		Set<String> asked = ids(array(ask.get("blocks")), pointer + "/blocks", MIN_BLOCKS, blocks.keySet(), errors);
		if (asked != null && asked.stream().anyMatch(id -> blocks.containsKey(id)
				&& Set.of("field", "scale").contains(blocks.get(id).path("block").asString("")))) {
			errors.add(FieldError.invalid(pointer + "/blocks"));
		}
		String pick = string(ask.get("pick"));
		if (TextChecks.isBlank(pick)) {
			errors.add(FieldError.required(pointer + "/pick"));
		}
		else if (!pick.equals("one") && !pick.equals("many")) {
			errors.add(FieldError.unknown(pointer + "/pick"));
		}
		if (!type) {
			ids(array(ask.get("right")), pointer + "/right", 1, asked, errors);
		}
		else if (ask.hasNonNull("right")) {
			errors.add(FieldError.invalid(pointer + "/right"));
		}
	}

	/**
	 * A list of ids among {@code known}, each once; {@code known} is null if that cannot be told.
	 * Returns those that are, or null if the list as a whole is refused.
	 */
	private static Set<String> ids(ArrayNode list, String pointer, int min, Set<String> known,
			List<FieldError> errors) {
		var found = new HashSet<String>();
		if (list == null) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		else if (list.size() < min) {
			errors.add(FieldError.tooFew(pointer, min));
			return null;
		}
		else if (list.size() > MAX_BLOCKS) {
			errors.add(FieldError.tooMany(pointer, MAX_BLOCKS));
			return null;
		}
		else {
			for (int i = 0; i < list.size(); i++) {
				String id = string(list.get(i));
				if (TextChecks.isBlank(id)) {
					errors.add(FieldError.required(pointer + "/" + i));
				}
				else if (known != null && !known.contains(id)) {
					errors.add(FieldError.unknown(pointer + "/" + i));
				}
				else if (!found.add(id)) {
					errors.add(FieldError.duplicate(pointer + "/" + i));
				}
			}
		}
		return found;
	}

	@Override
	public void layout(JsonNode ask, ObjectNode layout) {
		layout.put("pick", ask.path("pick").asString());
	}

	@Override
	public JsonNode checkAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode value, String pointer,
			List<FieldError> errors) {
		ArrayNode sent = array(value);
		int max = ask.path("pick").asString().equals("one") ? 1 : ask.path("blocks").size();
		if (sent == null) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (sent.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 1));
			return null;
		}
		if (sent.size() > max) {
			errors.add(FieldError.tooMany(pointer, max));
			return null;
		}
		int faults = errors.size();
		Set<String> picked = ids(sent, pointer, 1, strings(ask.path("blocks")), errors);
		return errors.size() > faults ? null : inOrder(picked, blocks.keySet());
	}

	/** One part, all or nothing. */
	@Override
	public List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling) {
		if (answer == null || answer.isMissingNode()) {
			return List.of(Part.MISSED);
		}
		Set<String> right = strings(ask.path("right"));
		Set<String> picked = strings(answer);
		boolean correct = ask.path("pick").asString().equals("one") ? !picked.isEmpty() && right.containsAll(picked)
				: right.equals(picked);
		return List.of(Part.of(correct ? 1 : 0));
	}

	@Override
	public JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks) {
		return inOrder(strings(ask.path("right")), blocks.keySet());
	}

	@Override
	public Map<String, Integer> counts(JsonNode ask, Map<String, JsonNode> blocks, List<JsonNode> answers) {
		var counts = new LinkedHashMap<String, Integer>();
		Set<String> asked = strings(ask.path("blocks"));
		blocks.keySet().stream().filter(asked::contains).forEach(id -> counts.put(id, 0));
		answers.forEach(answer -> answer.forEach(id -> counts.computeIfPresent(id.asString(), (key, n) -> n + 1)));
		return counts;
	}

	private static Set<String> strings(JsonNode list) {
		return list.valueStream().map(JsonNode::asString).collect(Collectors.toSet());
	}

	private static ArrayNode inOrder(Set<String> ids, Collection<String> order) {
		ArrayNode list = JSON.createArrayNode();
		order.stream().filter(ids::contains).forEach(list::add);
		return list;
	}
}
