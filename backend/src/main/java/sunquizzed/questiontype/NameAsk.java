package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.refuseOthers;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Naming each mark on a map: the marks are what is right, so it has no {@code right}. Each mark is a
 * part, known by its area or its place (see {@link MapBlock#markId}). The answer is
 * {@code {"<mark id>":"<the id chosen>"}}.
 */
@Component
class NameAsk implements AskKind {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final MapBlock map;
	private final Outlines outlines;
	private final Atlas atlas;

	NameAsk(MapBlock map, Outlines outlines, Atlas atlas) {
		this.map = map;
		this.outlines = outlines;
		this.atlas = atlas;
	}

	@Override
	public String name() {
		return "name";
	}

	@Override
	public Set<String> fields() {
		return Set.of("blocks");
	}

	@Override
	public void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type,
			List<FieldError> errors) {
		int faults = errors.size();
		Json.oneBlock(array(ask.get("blocks")), pointer + "/blocks", "map", blocks, errors);
		// The marks are looked at only where the map itself has no faults.
		if (type || errors.size() > faults || !errors.isEmpty()) {
			return;
		}
		var ids = new HashSet<String>();
		List<String> marks = marks(ask, blocks).stream().map(MapBlock::markId).toList();
		// Each mark is answered by its id: a place needs one, and no two may share it.
		if (marks.isEmpty() || !marks.stream().allMatch(id -> !id.isEmpty() && ids.add(id))) {
			errors.add(FieldError.invalid(pointer + "/blocks/0"));
		}
	}

	/** Those of the map, also before a game has expanded its set. */
	private List<JsonNode> marks(JsonNode ask, Map<String, JsonNode> blocks) {
		var block = (ObjectNode) blocks.get(ask.path("blocks").path(0).asString());
		return map.expanded(block).path("marks").valueStream().toList();
	}

	@Override
	public List<String> partIds(JsonNode ask, Map<String, JsonNode> blocks) {
		return marks(ask, blocks).stream().map(MapBlock::markId).toList();
	}

	@Override
	public int partCount(JsonNode ask, Map<String, JsonNode> blocks) {
		return marks(ask, blocks).size();
	}

	@Override
	public JsonNode checkAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode value, String pointer,
			List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (!(value instanceof ObjectNode sent)) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		List<JsonNode> marks = marks(ask, blocks);
		// By id, as for `place`.
		var ids = new TreeSet<String>();
		marks.forEach(mark -> ids.add(MapBlock.markId(mark)));
		int faults = errors.size();
		// A mark that is a place is also answered by the name that it has while the question is open.
		Map<String, String> hidden = hiddenIds(marks);
		var allowed = new TreeSet<>(ids);
		allowed.addAll(hidden.values());
		refuseOthers(sent, allowed, pointer, errors);
		Set<String> choices = choices(marks);
		boolean places = choices.remove("places");
		ObjectNode kept = JSON.createObjectNode();
		for (String id : ids) {
			JsonNode chosen = sent.get(id);
			String other = hidden.get(id);
			// What it was called by whoever sent it, which is all that a refusal may name.
			String called = id;
			if (other != null && sent.hasNonNull(other)) {
				if (chosen != null && !chosen.isNull()) {
					errors.add(FieldError.duplicate(pointer + "/" + other));
				}
				chosen = sent.get(other);
				called = other;
			}
			if (chosen == null || chosen.isNull()) {
				continue;
			}
			// Ids of places begin with "p", those of countries and regions do not.
			if (!chosen.isString() || !(choices.contains(chosen.asString())
					|| places && outlines.hasPlace(chosen.asString()))) {
				errors.add(FieldError.unknown(pointer + "/" + called));
			}
			else {
				kept.put(id, chosen.asString());
			}
		}
		return errors.size() > faults || kept.isEmpty() ? null : kept;
	}

	/** By the id of each mark that is a place: what it is called while the question is open. */
	private static Map<String, String> hiddenIds(List<JsonNode> marks) {
		var hidden = new HashMap<String, String>();
		for (int i = 0; i < marks.size(); i++) {
			if (marks.get(i).has("place")) {
				hidden.put(MapBlock.markId(marks.get(i)), MapBlock.hiddenId(i));
			}
		}
		return hidden;
	}

	@Override
	public JsonNode shownAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer) {
		Map<String, String> hidden = hiddenIds(marks(ask, blocks));
		ObjectNode shown = JSON.createObjectNode();
		answer.properties()
				.forEach(chosen -> shown.set(hidden.getOrDefault(chosen.getKey(), chosen.getKey()), chosen.getValue()));
		return shown;
	}

	/**
	 * What may be chosen: all countries if a country is marked, all regions of the countries that
	 * marked regions are in, and, as {@code "places"}, all places if a place is marked.
	 */
	private Set<String> choices(List<JsonNode> marks) {
		var choices = new HashSet<String>();
		var countries = new HashSet<String>();
		for (JsonNode mark : marks) {
			String area = mark.path("area").asString("");
			int dash = area.indexOf('-');
			if (area.isEmpty()) {
				choices.add("places");
			}
			else if (dash < 0) {
				choices.addAll(outlines.countryIds());
			}
			else if (countries.add(area.substring(0, dash))) {
				choices.addAll(atlas.regions(area.substring(0, dash)));
			}
		}
		return choices;
	}

	@Override
	public List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling) {
		return marks(ask, blocks).stream().map(MapBlock::markId).map(id -> {
			JsonNode chosen = answer == null ? null : answer.get(id);
			return chosen == null ? Part.MISSED : Part.of(chosen.asString().equals(id) ? 1 : 0);
		}).toList();
	}

	@Override
	public JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks) {
		ArrayNode solution = JSON.createArrayNode();
		marks(ask, blocks).forEach(mark -> solution.add(MapBlock.markId(mark)));
		return solution;
	}

	/** How many named each mark right. */
	@Override
	public Map<String, Integer> counts(JsonNode ask, Map<String, JsonNode> blocks, List<JsonNode> answers) {
		var counts = new LinkedHashMap<String, Integer>();
		marks(ask, blocks).forEach(mark -> counts.put(MapBlock.markId(mark), 0));
		answers.forEach(answer -> answer.properties().forEach(chosen -> {
			if (chosen.getKey().equals(chosen.getValue().asString())) {
				counts.computeIfPresent(chosen.getKey(), (id, n) -> n + 1);
			}
		}));
		return counts;
	}

	/** The layers that write the names of what is marked. */
	@Override
	public Set<String> telling(JsonNode ask, Map<String, JsonNode> blocks) {
		var telling = new LinkedHashSet<String>();
		for (JsonNode mark : marks(ask, blocks)) {
			String area = mark.path("area").asString("");
			telling.add(area.isEmpty() ? "townNames" : area.indexOf('-') < 0 ? "names" : "regionNames");
		}
		return telling;
	}
}
