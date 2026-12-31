package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** A map, which only designs have: what of the world is shown, and what is drawn on it. */
@Component
class MapBlock implements ContentBlock {

	static final double MIN_SPAN = 0.05;
	static final int MAX_MARKS = 100;
	/** Of a set and marks together. */
	static final int MAX_ALL_MARKS = 250;
	private static final List<String> SETS = List.of("countries", "capitals", "regions");

	private static final List<String> LAYERS = List.of("borders", "names", "capitals", "towns", "townNames",
			"water");
	/** Those that only a map of a country has. */
	private static final List<String> COUNTRY_LAYERS = List.of("regions", "regionNames", "around");
	private static final List<String> SIDES = List.of("west", "south", "east", "north");

	private final Outlines outlines;
	private final Atlas atlas;

	MapBlock(Outlines outlines, Atlas atlas) {
		this.outlines = outlines;
		this.atlas = atlas;
	}

	@Override
	public String name() {
		return "map";
	}

	/** Host types of blocks have only text and files, so no question of them reads a map. */
	@Override
	public BlockValue read(JsonNode value, String pointer, ValueReader reader) {
		throw new IllegalStateException("A map is only in a design");
	}

	@Override
	public Set<String> fields() {
		return Set.of("view", "country", "layers", "marks", "set", "layerSteps");
	}

	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		checkView(object(block.get("view")), pointer + "/view", errors);
		String country = string(block.get("country"));
		if (country != null && !outlines.hasRegions(country)) {
			errors.add(FieldError.unknown(pointer + "/country"));
		}
		checkLayers(array(block.get("layers")), country != null, pointer + "/layers", errors);
		checkLayerSteps(object(block.get("layerSteps")), block.path("layers"), pointer + "/layerSteps", errors);
		int faults = errors.size();
		ArrayNode marks = array(block.get("marks"));
		if (marks != null) {
			if (type) {
				errors.add(FieldError.invalid(pointer + "/marks"));
			}
			else {
				checkMarks(marks, pointer + "/marks", errors);
			}
		}
		ObjectNode set = object(block.get("set"));
		if (set != null) {
			if (type) {
				errors.add(FieldError.invalid(pointer + "/set"));
			}
			else {
				checkSet(set, pointer + "/set", errors);
				if (errors.size() == faults) {
					checkTotal(block, pointer + "/set", errors);
				}
			}
		}
	}

	private void checkSet(ObjectNode set, String pointer, List<FieldError> errors) {
		refuseOthers(set, Set.of("what", "of", "islands", "except"), pointer, errors);
		String what = string(set.get("what"));
		if (TextChecks.isBlank(what)) {
			errors.add(FieldError.required(pointer + "/what"));
		}
		else if (!SETS.contains(what)) {
			errors.add(FieldError.unknown(pointer + "/what"));
			what = null;
		}
		JsonNode islands = set.get("islands");
		if (islands != null && !islands.isNull() && !islands.isBoolean()) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		String of = string(set.get("of"));
		boolean ofRegions = "regions".equals(what);
		if (TextChecks.isBlank(of)) {
			errors.add(FieldError.required(pointer + "/of"));
		}
		else if (what != null && !(ofRegions ? outlines.hasRegions(of)
				: of.equals(Atlas.WORLD) || Atlas.CONTINENTS.contains(of))) {
			errors.add(FieldError.unknown(pointer + "/of"));
		}
		checkExcept(array(set.get("except")), ofRegions ? Set.copyOf(atlas.regions(of == null ? "" : of)) : null,
				pointer + "/except", errors);
	}

	/** @param regions those that may be left out, or null for countries */
	private void checkExcept(ArrayNode except, Set<String> regions, String pointer, List<FieldError> errors) {
		if (except == null) {
			return;
		}
		if (except.size() > MAX_ALL_MARKS) {
			errors.add(FieldError.tooMany(pointer, MAX_ALL_MARKS));
			return;
		}
		var seen = new HashSet<String>();
		for (int i = 0; i < except.size(); i++) {
			String id = string(except.get(i));
			if (TextChecks.isBlank(id)) {
				errors.add(FieldError.required(pointer + "/" + i));
			}
			else if (!(regions == null ? atlas.hasCountry(id) : regions.contains(id))) {
				errors.add(FieldError.unknown(pointer + "/" + i));
			}
			else if (!seen.add(id)) {
				errors.add(FieldError.duplicate(pointer + "/" + i));
			}
		}
	}

	private void checkTotal(ObjectNode block, String pointer, List<FieldError> errors) {
		int total = expanded(block).path("marks").size();
		if (total == 0) {
			errors.add(FieldError.tooFew(pointer, 1));
		}
		else if (total > MAX_ALL_MARKS) {
			errors.add(FieldError.tooMany(pointer, MAX_ALL_MARKS));
		}
	}

	/** A set becomes marks, before those in {@code marks}; one that is in both is there once. */
	@Override
	public JsonNode expanded(ObjectNode block) {
		if (!block.hasNonNull("set")) {
			return block;
		}
		ObjectNode expanded = block.deepCopy();
		var marks = new LinkedHashMap<String, JsonNode>();
		atlas.members(block.path("set")).forEach(mark -> marks.put(markId(mark), mark));
		int number = 0;
		for (JsonNode mark : block.path("marks")) {
			String id = markId(mark);
			// A place that names no id is nobody's double.
			marks.put(id.isEmpty() ? "#" + number++ : id, mark);
		}
		expanded.remove("set");
		marks.values().forEach(expanded.putArray("marks")::add);
		return expanded;
	}

	/** By which a mark is answered: its area, or its place; empty for a place that names neither. */
	static String markId(JsonNode mark) {
		return mark.has("area") ? mark.path("area").asString() : mark.path("place").asString("");
	}

	/**
	 * What a mark that is a place is called while the question is open: its id would tell which
	 * place it is, as the list of places is public. Only its position in the marks.
	 */
	static String hiddenId(int index) {
		return "m" + index;
	}

	private static void checkView(ObjectNode view, String pointer, List<FieldError> errors) {
		if (view == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		refuseOthers(view, Set.copyOf(SIDES), pointer, errors);
		Double west = Spots.number(view, "west", pointer, -Spots.MAX_LON, Spots.MAX_LON, errors);
		Double south = Spots.number(view, "south", pointer, -Spots.MAX_LAT, Spots.MAX_LAT, errors);
		Double east = Spots.number(view, "east", pointer, -Spots.MAX_LON, Spots.MAX_LON, errors);
		Double north = Spots.number(view, "north", pointer, -Spots.MAX_LAT, Spots.MAX_LAT, errors);
		// A little less than the least span is let through, as doubles are not exact.
		if (west != null && east != null && !(east - west >= MIN_SPAN - 1e-9)) {
			errors.add(FieldError.invalid(pointer + "/east"));
		}
		if (south != null && north != null && !(north - south >= MIN_SPAN - 1e-9)) {
			errors.add(FieldError.invalid(pointer + "/north"));
		}
	}

	private static void checkLayers(ArrayNode layers, boolean ofCountry, String pointer, List<FieldError> errors) {
		if (layers == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		if (layers.size() > LAYERS.size() + COUNTRY_LAYERS.size()) {
			errors.add(FieldError.tooMany(pointer, LAYERS.size() + COUNTRY_LAYERS.size()));
			return;
		}
		var seen = new HashSet<String>();
		for (int i = 0; i < layers.size(); i++) {
			String layer = string(layers.get(i));
			if (TextChecks.isBlank(layer)) {
				errors.add(FieldError.required(pointer + "/" + i));
			}
			else if (!LAYERS.contains(layer) && !COUNTRY_LAYERS.contains(layer)) {
				errors.add(FieldError.unknown(pointer + "/" + i));
			}
			else if (!ofCountry && COUNTRY_LAYERS.contains(layer)) {
				errors.add(FieldError.invalid(pointer + "/" + i));
			}
			else if (!seen.add(layer)) {
				errors.add(FieldError.duplicate(pointer + "/" + i));
			}
		}
	}

	/** The layers that come later, and at which step. */
	private static void checkLayerSteps(ObjectNode steps, JsonNode layers, String pointer, List<FieldError> errors) {
		if (steps == null) {
			return;
		}
		Set<String> drawn = layers.valueStream().map(layer -> layer.asString("")).collect(Collectors.toSet());
		for (String layer : steps.propertyNames()) {
			// Only the first: a large request is not to give a far larger answer.
			if (!drawn.contains(layer)) {
				errors.add(FieldError.unknown(pointer));
				return;
			}
		}
		steps.propertyNames().forEach(layer -> Asks.checkStep(steps, layer, pointer + "/" + layer, errors));
	}

	private void checkMarks(ArrayNode marks, String pointer, List<FieldError> errors) {
		if (marks.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 1));
			return;
		}
		if (marks.size() > MAX_MARKS) {
			errors.add(FieldError.tooMany(pointer, MAX_MARKS));
			return;
		}
		for (int i = 0; i < marks.size(); i++) {
			String at = pointer + "/" + i;
			ObjectNode mark = object(marks.get(i));
			if (mark == null) {
				errors.add(FieldError.required(at));
			}
			else if (mark.has("area")) {
				refuseOthers(mark, Set.of("area"), at, errors);
				Spots.area(mark, at, outlines, errors);
			}
			else {
				refuseOthers(mark, Set.of("lat", "lon", "name", "place"), at, errors);
				Spots.place(mark, at, errors);
				String place = string(mark.get("place"));
				if (place != null && !outlines.hasPlace(place)) {
					errors.add(FieldError.unknown(at + "/place"));
				}
			}
		}
	}

	/** The layers in one order, and numbers written one way, so that equal maps are equal. */
	@Override
	public void layout(JsonNode block, ObjectNode layout) {
		ObjectNode view = layout.putObject("view");
		SIDES.forEach(side -> view.put(side, block.path("view").path(side).asDouble()));
		if (block.hasNonNull("country")) {
			layout.put("country", block.path("country").asString());
		}
		ArrayNode layers = layout.putArray("layers");
		Set<String> drawn = new HashSet<>();
		block.path("layers").forEach(layer -> drawn.add(layer.asString()));
		LAYERS.stream().filter(drawn::contains).forEach(layers::add);
		COUNTRY_LAYERS.stream().filter(drawn::contains).forEach(layers::add);
		if (block.path("layerSteps") instanceof ObjectNode steps && !steps.isEmpty()) {
			ObjectNode later = layout.putObject("layerSteps");
			layers.forEach(layer -> {
				if (steps.hasNonNull(layer.asString())) {
					later.put(layer.asString(), steps.path(layer.asString()).asInt());
				}
			});
		}
	}

	@Override
	public void conceal(ObjectNode block, Set<String> telling) {
		if (block.get("layers") instanceof ArrayNode layers) {
			for (int i = layers.size() - 1; i >= 0; i--) {
				if (telling.contains(layers.get(i).asString())) {
					layers.remove(i);
				}
			}
		}
		JsonNode marks = block.path("marks");
		for (int i = 0; i < marks.size(); i++) {
			var mark = (ObjectNode) marks.get(i);
			mark.remove("name");
			if (mark.has("place")) {
				mark.put("place", hiddenId(i));
			}
		}
	}
}
