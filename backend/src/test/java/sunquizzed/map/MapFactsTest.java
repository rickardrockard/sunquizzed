package sunquizzed.map;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.stream.Collectors;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** What {@code scripts/map/build.sh} says about countries and places. */
class MapFactsTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();
	private static final MapFiles FILES = new MapFiles();

	private static JsonNode read(String path) {
		return JSON.readTree(FILES.file(path));
	}

	private static List<String> states() {
		JsonNode facts = read("facts.json");
		return facts.propertyNames().stream().filter(id -> facts.path(id).path("state").asBoolean()).toList();
	}

	/** Written by hand. Russia and Turkey are counted to Europe and to Asia. */
	@ParameterizedTest
	@CsvSource({ "africa, 54, 49", "asia, 49, 46", "europe, 47, 46", "north-america, 23, 15", "south-america, 12, 12",
			"oceania, 14, 6" })
	void theStatesOfAContinent(String continent, int all, int withoutSmallIslands) {
		JsonNode facts = read("facts.json");
		var found = states().stream()
				.filter(id -> facts.path(id).path("continents").valueStream()
						.anyMatch(each -> each.asString().equals(continent)))
				.toList();

		assertThat(found).hasSize(all);
		assertThat(found).filteredOn(id -> !facts.path(id).path("island").asBoolean()).hasSize(withoutSmallIslands);
	}

	@Test
	void eachStateHasOneCapital() {
		var capitals = read("places.json").valueStream()
				.filter(place -> place.get(6).asInt() == 1)
				.map(place -> place.get(2).asString())
				.collect(Collectors.groupingBy(country -> country, Collectors.counting()));

		assertThat(states()).hasSize(197).allSatisfy(state -> assertThat(capitals.get(state)).as(state).isEqualTo(1));
	}

	@Test
	void everyPlaceHasAnIdOfItsOwn() {
		assertThat(read("places.json").valueStream().map(place -> place.get(7).asString()).toList())
				.doesNotHaveDuplicates()
				.allMatch(id -> id.startsWith("p"));
	}

	@Test
	void everyFactIsOfACountryOnTheMap() {
		var countries = read("countries.json").at("/objects/areas/geometries")
				.valueStream()
				.map(area -> area.path("id").asString())
				.toList();

		assertThat(read("facts.json").propertyNames()).containsExactlyInAnyOrderElementsOf(countries);
	}
}
