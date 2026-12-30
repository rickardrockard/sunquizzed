package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.Assertions.within;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * How right a pin is. The outlines of {@code test-map/} are rough shapes of real places, in the
 * format of the map's files.
 */
class PinTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private final PinAsk pins = new PinAsk(
			new Outlines(file -> PinTest.class.getResourceAsStream("/test-map/" + file)));

	private static JsonNode json(String text) {
		return JSON.readTree(text);
	}

	private double share(String right, double lat, double lon) {
		var errors = new ArrayList<FieldError>();
		JsonNode answer = pins.checkAnswer(json("{\"lat\":%s,\"lon\":%s}".formatted(lat, lon)), "/answer/k1", errors);
		assertThat(errors).isEmpty();
		return pins.share(json(right), answer);
	}

	@ParameterizedTest(name = "{0}: {4}")
	@CsvSource(delimiter = ';', value = {
			"BF;   12.37;  -1.52; 1; Ouagadougou",
			"BF;   12.65;  -8.0;  0; Bamako",
			"LS;  -29.31;  27.48; 1; Maseru",
			"ZA;  -29.31;  28.2;  0; the middle of Lesotho is not South Africa",
			"ZA;  -29.12;  26.21; 1; Bloemfontein",
			"ZA;  -34.25;  21.5;  1; in the sea 6 km off the coast",
			"ZA;  -34.35;  21.5;  0; in the sea 17 km off the coast",
			"LU;   49.61;   6.13; 1; Luxembourg city",
			"LU;   49.40;   6.20; 1; 7 km south of Luxembourg",
			"LU;   49.30;   6.20; 0; 18 km south of Luxembourg",
			"VA;   41.903; 12.453;1; Saint Peter's",
			"VA;   41.73;  12.29; 1; Ostia, 24 km from the Vatican",
			"VA;   41.47;  12.90; 0; Latina, 60 km from the Vatican",
			"FJ;  -17.0;  179.99; 1; just west of the 180th meridian",
			"FJ;  -17.0; -179.99; 1; just east of the 180th meridian",
			"FJ;  -17.0;  180.0;  1; on the 180th meridian",
			"FJ;  -17.0; -179.45; 1; 5 km east of the eastern part",
			"FJ;  -17.0;  177.95; 1; 5 km west of the western part",
			"FJ;  -17.0; -179.0;  0; 53 km east of it",
			"SE-M; 55.61;  13.0;  1; Malmö",
			"SE-M; 55.31;  13.0;  1; 4 km off a region",
			"SE-M; 55.28;  13.0;  0; 8 km off a region" })
	void anAreaIsRightInsideAndNearItsEdge(String area, double lat, double lon, double share, String what) {
		assertThat(share("{\"area\":\"%s\"}".formatted(area), lat, lon)).isEqualTo(share);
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

		assertThat(pins.checkAnswer(json(answer), "/answer/k1", errors)).isNull();

		assertThat(errors).extracting(FieldError::pointer, FieldError::code).containsExactly(tuple(pointer, code));
	}

	@Test
	void theEdgesOfTheGlobeArePositionsAndFourDecimalsAreKept() {
		var errors = new ArrayList<FieldError>();

		assertThat(pins.checkAnswer(json("{\"lat\":-90,\"lon\":180}"), "/a", errors)).isNotNull();
		assertThat(pins.checkAnswer(json("{\"lat\":42.123456,\"lon\":23.99996}"), "/a", errors))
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
		// All outside, so that every edge is measured: the slowest case.
		List<Boolean> first = IntStream.range(0, 8).parallel()
				.mapToObj(i -> outlines.area("XL").holds(50, i))
				.toList();

		long started = System.nanoTime();
		for (int i = 0; i < 200; i++) {
			outlines.area("XL").holds(20, i * 0.1);
		}
		Duration taken = Duration.ofNanos(System.nanoTime() - started);

		assertThat(first).containsOnly(false);
		assertThat(taken).isLessThan(Duration.ofMillis(100));
		assertThat(reads).hasValue(1);
	}
}
