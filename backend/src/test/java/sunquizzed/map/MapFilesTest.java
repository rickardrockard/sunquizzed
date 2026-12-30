package sunquizzed.map;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.zip.GZIPOutputStream;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The files that {@code scripts/map/build.sh} made hold each other. */
class MapFilesTest {

	private final MapFiles files = new MapFiles();

	private JsonNode read(String path) {
		return JsonMapper.builder().build().readTree(files.file(path));
	}

	private List<String> areaIds(String path) {
		return read(path).at("/objects/areas/geometries").valueStream().map(area -> area.path("id").asString())
				.toList();
	}

	@Test
	void everyPlaceIsInACountryOnTheMap() {
		List<String> countries = areaIds("countries.json");

		assertThat(countries).doesNotHaveDuplicates().contains("BF", "LU", "VA", "XK");
		assertThat(read("places.json").valueStream().map(place -> place.get(2).asString()).toList())
				.hasSizeGreaterThan(7000).allMatch(countries::contains);
	}

	@Test
	void groupsOfTinyIslandsAreLinesWithTheIslandsBeside() {
		var lines = read("countries.json").at("/objects/areas/geometries").valueStream()
				.filter(area -> area.at("/properties/group").asBoolean(false))
				.map(area -> area.path("id").asString()).toList();

		assertThat(lines).containsExactly("AS", "CK", "FM", "IO", "KI", "MH", "MP", "MV", "PW", "SC", "TO", "TV");
		assertThat(read("countries.json").at("/objects/islets/geometries").valueStream()
				.map(area -> area.path("id").asString()).toList()).containsExactlyElementsOf(lines);
	}

	@Test
	void theRegionFilesHoldTheRegionsOfTheList() {
		var listed = read("regions.json").valueStream().map(region -> region.get(0).asString()).toList();
		var inFiles = areaIds("countries.json").stream().filter(country -> files.file(file(country)) != null)
				.flatMap(country -> {
					List<String> regions = areaIds(file(country));
					assertThat(regions).hasSizeGreaterThan(1)
							.allMatch(id -> id.substring(0, id.indexOf('-')).equals(country));
					return regions.stream();
				}).toList();

		assertThat(listed).doesNotHaveDuplicates().contains("SE-M").containsExactlyInAnyOrderElementsOf(inFiles);
	}

	/** So that an id tells what it is: a region's holds its country's before the dash. */
	@Test
	void onlyARegionsIdHasADashAndJustOne() {
		assertThat(areaIds("countries.json")).noneMatch(id -> id.contains("-"));
		assertThat(read("regions.json").valueStream().map(region -> region.get(0).asString()).toList())
				.isNotEmpty().allMatch(id -> id.matches("[^-]+-[^-]+"));
	}

	/** As nginx compresses them for the map (gzip_comp_level 6, which is also Java's). */
	@Test
	void theFilesAreSmallEnoughForAPhone() throws IOException {
		assertThat(compressed("countries.json")).isLessThan(250_000);
		for (String country : areaIds("countries.json")) {
			if (files.file(file(country)) != null) {
				assertThat(compressed(file(country))).as(country).isLessThan(60_000);
			}
		}
	}

	@Test
	void theVersionChangesWithTheContent() {
		var one = Map.of("a.json", new byte[] { 1 }, "b.json", new byte[] { 2 });

		assertThat(MapFiles.version(one)).matches("[0-9a-f]{16}")
				.isEqualTo(MapFiles.version(Map.of("b.json", new byte[] { 2 }, "a.json", new byte[] { 1 })))
				.isNotEqualTo(MapFiles.version(Map.of("a.json", new byte[] { 1 }, "b.json", new byte[] { 3 })))
				.isNotEqualTo(MapFiles.version(Map.of("a.json", new byte[] { 1 }, "c.json", new byte[] { 2 })));
	}

	private static String file(String country) {
		return "regions/" + country + ".json";
	}

	private int compressed(String path) throws IOException {
		var out = new ByteArrayOutputStream();
		try (var gzip = new GZIPOutputStream(out)) {
			gzip.write(files.file(path));
		}
		return out.size();
	}
}
