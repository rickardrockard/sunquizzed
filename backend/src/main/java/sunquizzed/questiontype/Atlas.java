package sunquizzed.questiontype;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * What the app's map files say about countries, places and regions, see {@code scripts/map/README.md}.
 * Read once, and never changed after.
 */
@Component
class Atlas {

	static final String WORLD = "world";
	static final Set<String> CONTINENTS = Set.of("africa", "asia", "europe", "north-america", "south-america",
			"oceania");

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final JsonNode facts = read("facts.json");
	/** By id, and the capital of each state by its country. */
	private final Map<String, JsonNode> places = new HashMap<>();
	private final Map<String, String> capitals = new HashMap<>();
	private final List<String> regions = new ArrayList<>();

	Atlas() {
		for (JsonNode place : read("places.json")) {
			places.put(place.get(7).asString(), place);
			if (place.get(6).asInt() == 1) {
				capitals.put(place.get(2).asString(), place.get(7).asString());
			}
		}
		read("regions.json").forEach(region -> regions.add(region.get(0).asString()));
	}

	boolean hasPlace(String id) {
		return places.containsKey(id);
	}

	boolean hasCountry(String id) {
		return facts.has(id);
	}

	/** The regions of a country, by id; none for a country without. */
	List<String> regions(String country) {
		return regions.stream().filter(id -> id.substring(0, id.indexOf('-')).equals(country)).toList();
	}

	/**
	 * The marks that a set of a checked design stands for, in the order of the ids of its areas.
	 *
	 * @param set {@code what}, {@code of}, {@code islands} and {@code except}
	 */
	List<ObjectNode> members(JsonNode set) {
		String what = set.path("what").asString();
		String of = set.path("of").asString();
		var except = set.path("except").valueStream().map(JsonNode::asString).toList();
		if (what.equals("regions")) {
			return regions(of).stream().filter(id -> !except.contains(id)).map(Atlas::area).toList();
		}
		boolean islands = set.path("islands").asBoolean(false);
		return facts.propertyNames()
				.stream()
				.filter(id -> isMember(facts.path(id), of, islands) && !except.contains(id))
				.sorted()
				.map(id -> what.equals("countries") ? area(id) : capital(id))
				.toList();
	}

	private static boolean isMember(JsonNode country, String of, boolean islands) {
		return country.path("state").asBoolean(false) && (islands || !country.path("island").asBoolean(false))
				&& (of.equals(WORLD)
						|| country.path("continents").valueStream().anyMatch(each -> each.asString().equals(of)));
	}

	private static ObjectNode area(String id) {
		return JSON.createObjectNode().put("area", id);
	}

	/** Named in English, as a game has no language: clients look the name up by the place's id. */
	private ObjectNode capital(String country) {
		String id = capitals.get(country);
		JsonNode place = places.get(id);
		return JSON.createObjectNode()
				.put("lat", place.get(4).asDouble())
				.put("lon", place.get(3).asDouble())
				.put("name", place.get(1).asString())
				.put("place", id);
	}

	private static JsonNode read(String file) {
		try (InputStream in = new ClassPathResource("map/" + file).getInputStream()) {
			return JSON.readTree(in);
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}
}
