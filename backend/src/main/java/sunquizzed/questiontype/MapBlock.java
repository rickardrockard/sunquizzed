package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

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

	private static final List<String> LAYERS = List.of("borders", "names", "capitals", "towns", "townNames",
			"water");
	/** Those that only a map of a country has. */
	private static final List<String> COUNTRY_LAYERS = List.of("regions", "regionNames", "around");
	private static final List<String> SIDES = List.of("west", "south", "east", "north");

	private final Outlines outlines;

	MapBlock(Outlines outlines) {
		this.outlines = outlines;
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
		return Set.of("view", "country", "layers", "marks", "layerSteps");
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
		ArrayNode marks = array(block.get("marks"));
		if (marks != null) {
			if (type) {
				errors.add(FieldError.invalid(pointer + "/marks"));
			}
			else {
				checkMarks(marks, pointer + "/marks", errors);
			}
		}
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
				refuseOthers(mark, Set.of("lat", "lon", "name"), at, errors);
				Spots.place(mark, at, errors);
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
		block.path("marks").forEach(mark -> ((ObjectNode) mark).remove("name"));
	}
}
