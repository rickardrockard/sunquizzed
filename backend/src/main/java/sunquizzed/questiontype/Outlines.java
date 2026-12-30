package sunquizzed.questiontype;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The borders of countries and regions, from the TopoJSON files that the map is drawn from:
 * {@code countries.json} and {@code regions/<country>.json}. Each is read once, when first needed.
 * Safe to use from several threads.
 */
@Component
class Outlines {

	/** The mean radius of the globe, in km. */
	private static final double RADIUS = 6371;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/**
	 * A country or a region.
	 *
	 * @param rings of all its parts and holes, each {@code lon, lat, lon, lat, ...}
	 */
	record Area(List<double[]> rings) {

		/**
		 * Whether a pin is inside, with no margin: what is drawn is what is judged. A hole is a ring too,
		 * so a point in one has crossed twice.
		 */
		boolean holds(double lat, double lon) {
			// An area that the 180th meridian cuts in two is whole there.
			double x = lon == 180 ? -180 : lon;
			boolean inside = false;
			for (double[] ring : rings) {
				for (int i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
					if ((ring[i + 1] > lat) != (ring[j + 1] > lat)
							&& x < (ring[j] - ring[i]) * (lat - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) {
						inside = !inside;
					}
				}
			}
			return inside;
		}
	}

	private final Function<String, InputStream> open;
	private volatile Set<String> places;
	private final Map<String, Map<String, Area>> files = new ConcurrentHashMap<>();

	/** The files of the app. */
	Outlines() {
		this(file -> {
			try {
				var resource = new ClassPathResource("map/" + file);
				return resource.exists() ? resource.getInputStream() : null;
			}
			catch (IOException e) {
				throw new UncheckedIOException(e);
			}
		});
	}

	/** @param open a file by its name, such as {@code regions/SE.json}, or null if there is none */
	Outlines(Function<String, InputStream> open) {
		this.open = open;
	}

	/** @param id of a country, such as {@code SE}, or of a region, such as {@code SE-M} */
	Area area(String id) {
		Area area = find(id);
		if (area == null) {
			throw new IllegalStateException("No such area: " + id);
		}
		return area;
	}

	/** Whether there is a country or region with this id, whatever the text. */
	boolean has(String id) {
		return find(id) != null;
	}

	Set<String> countryIds() {
		return countries().keySet();
	}

	/** Whether there is a place with this id in {@code places.json}. */
	boolean hasPlace(String id) {
		Set<String> ids = places;
		if (ids == null) {
			// Read more than once if several ask at once, which does no harm.
			places = ids = readPlaces();
		}
		return ids.contains(id);
	}

	/** The id of a place is the last of its values, a text. */
	private Set<String> readPlaces() {
		try (InputStream in = open.apply("places.json")) {
			if (in == null) {
				return Set.of();
			}
			return JSON.readTree(in).valueStream()
					.map(place -> place.path(place.size() - 1))
					.filter(JsonNode::isString)
					.map(JsonNode::asString)
					.collect(Collectors.toUnmodifiableSet());
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}

	/** Whether there is such a country, and it has regions. */
	boolean hasRegions(String country) {
		return !regions(country).isEmpty();
	}

	private Area find(String id) {
		int dash = id.indexOf('-');
		return (dash < 0 ? countries() : regions(id.substring(0, dash))).get(id);
	}

	private Map<String, Area> countries() {
		return files.computeIfAbsent("countries.json", this::read);
	}

	private Map<String, Area> regions(String country) {
		// Only a known country's id is made part of a file's name, and remembered.
		return countries().containsKey(country) ? files.computeIfAbsent("regions/" + country + ".json", this::read)
				: Map.of();
	}

	/** The distance along the globe. */
	static double km(double lat1, double lon1, double lat2, double lon2) {
		double north = Math.sin(Math.toRadians(lat2 - lat1) / 2);
		double east = Math.sin(Math.toRadians(lon2 - lon1) / 2);
		double h = north * north
				+ Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * east * east;
		return 2 * RADIUS * Math.asin(Math.sqrt(Math.min(1, h)));
	}

	private Map<String, Area> read(String file) {
		JsonNode topology;
		try (InputStream in = open.apply(file)) {
			if (in == null) {
				return Map.of();
			}
			topology = JSON.readTree(in);
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
		List<double[]> arcs = arcs(topology);
		var areas = new HashMap<String, Area>();
		topology.path("objects").properties().forEach(object -> {
			// The islands of a group are only drawn: the line around them is what is judged.
			if (!object.getKey().equals("islets")) {
				for (JsonNode geometry : object.getValue().path("geometries")) {
					String id = geometry.path("id").asString(geometry.path("properties").path("id").asString(""));
					areas.put(id, area(geometry, arcs));
				}
			}
		});
		return areas;
	}

	/** The arcs as positions: with a {@code transform} each is stored as steps from the one before. */
	private static List<double[]> arcs(JsonNode topology) {
		JsonNode transform = topology.get("transform");
		var arcs = new ArrayList<double[]>();
		for (JsonNode arc : topology.path("arcs")) {
			double[] points = new double[arc.size() * 2];
			double x = 0;
			double y = 0;
			int i = 0;
			for (JsonNode point : arc) {
				if (transform == null) {
					points[i++] = point.get(0).asDouble();
					points[i++] = point.get(1).asDouble();
				}
				else {
					x += point.get(0).asDouble();
					y += point.get(1).asDouble();
					points[i++] = x * transform.at("/scale/0").asDouble() + transform.at("/translate/0").asDouble();
					points[i++] = y * transform.at("/scale/1").asDouble() + transform.at("/translate/1").asDouble();
				}
			}
			arcs.add(points);
		}
		return arcs;
	}

	private static Area area(JsonNode geometry, List<double[]> arcs) {
		var rings = new ArrayList<double[]>();
		JsonNode polygons = geometry.path("arcs");
		boolean many = geometry.path("type").asString("").equals("MultiPolygon");
		for (JsonNode polygon : many ? polygons.valueStream().toList() : List.of(polygons)) {
			polygon.forEach(ring -> rings.add(ring(ring, arcs)));
		}
		return new Area(rings);
	}

	/** Joins the arcs of a ring; a negative number is an arc backwards, {@code ~index}. */
	private static double[] ring(JsonNode indexes, List<double[]> arcs) {
		var points = new ArrayList<Double>();
		for (JsonNode each : indexes) {
			int index = each.asInt();
			double[] arc = arcs.get(index < 0 ? ~index : index);
			// An arc starts where the one before ended.
			for (int i = points.isEmpty() ? 0 : 2; i < arc.length; i += 2) {
				int from = index < 0 ? arc.length - 2 - i : i;
				points.add(arc[from]);
				points.add(arc[from + 1]);
			}
		}
		return points.stream().mapToDouble(Double::doubleValue).toArray();
	}
}
