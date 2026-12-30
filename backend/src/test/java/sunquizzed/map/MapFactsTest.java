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

	/** A wrong name in the source would make a right answer wrong. */
	@Test
	void noOtherPlaceOfACountryHasItsCapitalsName() {
		var places = read("places.json").valueStream().toList();
		for (var capital : places.stream().filter(place -> place.get(6).asInt() == 1).toList()) {
			var names = java.util.List.of(capital.get(0).asString(), capital.get(1).asString());

			assertThat(places.stream()
					.filter(place -> place != capital && place.get(2).equals(capital.get(2)))
					.filter(place -> names.contains(place.get(0).asString()) || names.contains(place.get(1).asString()))
					.toList()).isEmpty();
		}
	}

	@Test
	void namesAreRightAndOtherSpellingsAreListed() {
		var names = read("places.json").valueStream()
				.collect(java.util.stream.Collectors.toMap(place -> place.get(7).asString(),
						place -> place.get(0).asString() + "/" + place.get(1).asString()));

		assertThat(names).containsEntry("p1159139161", "Pyongsan/Pyongsan")
				.containsEntry("p1159149391", "Maradi/Maradi")
				.containsEntry("p1159151609", "Tokyo/Tokyo");
		var facts = read("facts.json");
		assertThat(facts.at("/LC/also").toString()).contains("\"St Lucia\"", "\"S:t Lucia\"");
		assertThat(facts.at("/UA/capitalAlso").toString()).contains("\"Kyjiv\"");
	}
}
