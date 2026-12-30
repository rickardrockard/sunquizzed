package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.Assertions.within;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * How right a pin is, in the files of the app.
 */
class PinTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** Shared, as the files are large. */
	private static final Outlines OUTLINES = new Outlines();

	private final PinAsk pins = new PinAsk(OUTLINES);

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private double share(String right, double lat, double lon) {
		var errors = new ArrayList<FieldError>();
		JsonNode answer = pins.checkAnswer(null, Map.of(), json("{\"lat\":%s,\"lon\":%s}".formatted(lat, lon)), "/answer/k1", errors);
		assertThat(errors).isEmpty();
		return pins.parts(json("{\"right\":%s}".formatted(right)), Map.of(), answer, null).getFirst().share();
	}

	@ParameterizedTest(name = "{0}: {4}")
	@CsvSource(delimiter = ';', value = {
			"BF;   12.37;   -1.52;   1; Ouagadougou",
			"BF;   12.65;   -8.0;    0; Bamako",
			"LS;  -29.5;    28.2;    1; the middle of Lesotho",
			"ZA;  -29.5;    28.2;    0; Lesotho is not South Africa",
			"ZA;  -29.12;   26.21;   1; Bloemfontein",
			"SE;   55.40;   13.36;   1; just inside the south coast",
			"SE;   55.30;   13.36;   0; in the sea just off it",
			"SE-M; 55.60;   13.0;    1; Malmö",
			"SE-M; 55.30;   13.36;   0; in the sea off Skåne",
			"SE-M; 55.68;   12.57;   0; Copenhagen",
			"LU;   49.61;    6.13;   1; Luxembourg city",
			"LU;   49.40;    6.20;   0; France, a little south of Luxembourg",
			"VA;   41.9022; 12.4534; 1; Saint Peter's",
			"IT;   41.9022; 12.4534; 0; the Vatican is not Italy",
			"VA;   41.8902; 12.4922; 0; the Colosseum",
			"IT;   41.8902; 12.4922; 1; the Colosseum",
			"RU;   67.0;   179.99;   1; just west of the 180th meridian",
			"RU;   67.0;  -179.99;   1; just east of the 180th meridian",
			"RU;   67.0;   180.0;    1; on the 180th meridian" })
	void anAreaIsRightOnlyInsideIt(String area, double lat, double lon, double share, String what) {
		assertThat(share("{\"area\":\"%s\"}".formatted(area), lat, lon)).isEqualTo(share);
	}

	/** Also shows that every file can be read, and that a name is drawn on what it names. */
	/** Open sea inside the line around a group is the country. */
	@Test
	void aPinBetweenTheIslandsOfAGroupIsInTheCountry() {
		assertThat(OUTLINES.area("MV").holds(2.0, 73.2)).isTrue();
		assertThat(OUTLINES.area("TV").holds(-8.0, 178.0)).isTrue();
		assertThat(OUTLINES.area("MH").holds(8.0, 169.5)).isTrue();
		// The Gilbert and the Line Islands, with their own lines and open ocean between.
		assertThat(OUTLINES.area("KI").holds(0.5, 173.5)).isTrue();
		assertThat(OUTLINES.area("KI").holds(3.0, -159.0)).isTrue();
		assertThat(OUTLINES.area("KI").holds(0, -165)).isFalse();
		assertThat(OUTLINES.area("MV").holds(2.0, 75.0)).isFalse();
		// Malta is no scattered group: the sea beside it is not Malta.
		assertThat(OUTLINES.area("MT").holds(36.0, 14.1)).isFalse();
	}

	@Test
	void everyAreaOfEveryFileHoldsTheSpotOfItsName() throws IOException {
		var files = new ArrayList<>(List.of("countries.json"));
		for (Resource regions : new PathMatchingResourcePatternResolver().getResources("classpath:map/regions/*.json")) {
			files.add("regions/" + regions.getFilename());
		}
		var outside = new ArrayList<String>();
		for (String file : files) {
			for (JsonNode area : JSON.readTree(new ClassPathResource("map/" + file).getContentAsByteArray())
					.at("/objects/areas/geometries")) {
				String id = area.path("id").asString();
				JsonNode at = area.at("/properties/at");
				if (!OUTLINES.area(id).holds(at.get(1).asDouble(), at.get(0).asDouble())) {
					outside.add(id);
				}
			}
		}

		assertThat(files).hasSizeGreaterThan(200);
		assertThat(outside).isEmpty();
	}

	@ParameterizedTest
	@CsvSource({
			// Due north of Sofia: by km, the share from all within 50 to none at 1,000.
			"0, 1", "50, 1", "500, 0.5263", "1000, 0" })
	void aPlaceFallsWithTheDistance(double km, double share) {
		String sofia = "{\"lat\":42.7,\"lon\":23.32,\"full\":50,\"none\":1000}";

		assertThat(share(sofia, 42.7 + km / 111.195, 23.32)).isCloseTo(share, within(0.001));
	}

	@Test
	void theDistanceIsAlongTheGlobeAlsoAcrossThe180thMeridian() {
		// 0.2 degrees of longitude at the equator, 22 km.
		assertThat(share("{\"lat\":0,\"lon\":179.9,\"full\":23,\"none\":23}", 0, -179.9)).isEqualTo(1);
		assertThat(share("{\"lat\":0,\"lon\":179.9,\"full\":21,\"none\":21}", 0, -179.9)).isZero();
		// Stockholm to New York.
		assertThat(Outlines.km(59.33, 18.07, 40.71, -74.0)).isCloseTo(6320, within(20.0));
	}

	@ParameterizedTest
	@CsvSource(delimiter = ';', value = {
			"null;/answer/k1;required",
			"5;/answer/k1;invalid",
			"[1,2];/answer/k1;invalid",
			"{\"lon\":1};/answer/k1/lat;required",
			"{\"lat\":1,\"lon\":null};/answer/k1/lon;required",
			"{\"lat\":\"1\",\"lon\":1};/answer/k1/lat;invalid",
			"{\"lat\":1,\"lon\":{}};/answer/k1/lon;invalid",
			"{\"lat\":90.1,\"lon\":1};/answer/k1/lat;out_of_range",
			"{\"lat\":1,\"lon\":-180.1};/answer/k1/lon;out_of_range",
			"{\"lat\":1e999,\"lon\":1};/answer/k1/lat;out_of_range",
			"{\"lat\":1,\"lon\":1,\"z\":1};/answer/k1/z;unknown" })
	void whatIsNoPositionIsAFaultInTheAnswer(String answer, String pointer, String code) {
		var errors = new ArrayList<FieldError>();

		assertThat(pins.checkAnswer(null, Map.of(), json(answer), "/answer/k1", errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	@Test
	void theEdgesOfTheGlobeArePositionsAndFourDecimalsAreKept() {
		var errors = new ArrayList<FieldError>();

		assertThat(pins.checkAnswer(null, Map.of(), json("{\"lat\":-90,\"lon\":180}"), "/a", errors)).isNotNull();
		assertThat(pins.checkAnswer(null, Map.of(), json("{\"lat\":42.123456,\"lon\":23.99996}"), "/a", errors))
				.isEqualTo(json("{\"lat\":42.1235,\"lon\":24.0}"));
		assertThat(errors).isEmpty();
	}

	@Test
	void manyPinsAreJudgedQuicklyAndTheOutlinesAreReadOnce() {
		// A country of 20,000 points, more than any at 1:50m.
		String ring = IntStream.rangeClosed(0, 20_000)
				.mapToObj(i -> "[%s,%s]".formatted(10 * Math.cos(2 * Math.PI * i / 20_000),
						10 * Math.sin(2 * Math.PI * i / 20_000)))
				.collect(Collectors.joining(","));
		byte[] file = """
				{"type":"Topology","arcs":[[%s]],"objects":{"a":{"type":"GeometryCollection",
				 "geometries":[{"type":"Polygon","id":"XL","arcs":[[0]]}]}}}""".formatted(ring)
				.getBytes(StandardCharsets.UTF_8);
		var reads = new AtomicInteger();
		var outlines = new Outlines(name -> {
			reads.incrementAndGet();
			return new ByteArrayInputStream(file);
		});
		// Several ask at once, before the file has been read.
		List<Boolean> first = IntStream.range(0, 8).parallel()
				.mapToObj(i -> outlines.area("XL").holds(50, i))
				.toList();

		// The first calls are slow on a cold machine: this limit is for a fault, not for a slow one.
		for (int i = 0; i < 200; i++) {
			outlines.area("XL").holds(20, i * 0.1);
		}
		long started = System.nanoTime();
		for (int i = 0; i < 200; i++) {
			outlines.area("XL").holds(20, i * 0.1);
		}
		Duration taken = Duration.ofNanos(System.nanoTime() - started);

		assertThat(first).containsOnly(false);
		assertThat(taken).isLessThan(Duration.ofSeconds(1));
		assertThat(reads).hasValue(1);
	}
}
