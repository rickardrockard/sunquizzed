package sunquizzed.questiontype;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;

import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The borders of countries and regions, from the TopoJSON files that the map is drawn from:
 * {@code countries.json} and {@code regions/<country>.json}. Each is read once, when first needed.
 * Safe to use from several threads.
 */
class Outlines {

	/** The mean radius of the globe, in km. */
	private static final double RADIUS = 6371;
	private static final double KM_PER_DEGREE = RADIUS * Math.PI / 180;

	/* The outlines are some km wrong, and a finger more: near the border counts. The very small get more. */
	private static final double REGION_MARGIN = 5;
	private static final double COUNTRY_MARGIN = 10;
	private static final double SMALL_MARGIN = 50;
	private static final double SMALL_KM2 = 1500;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/**
	 * A country or a region.
	 *
	 * @param rings of all its parts and holes, each {@code lon, lat, lon, lat, ...}
	 * @param margin in km
	 */
	record Area(List<double[]> rings, double margin) {

		/** Whether a pin is inside, or near enough to the edge. */
		boolean holds(double lat, double lon) {
			return inside(lat, lon) || kmToEdge(lat, lon) <= margin;
		}

		/** A hole is a ring too, so a point in one has crossed twice. */
		private boolean inside(double lat, double lon) {
			boolean inside = false;
			for (double[] ring : rings) {
				for (int i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
					if ((ring[i + 1] > lat) != (ring[j + 1] > lat)
							&& lon < (ring[j] - ring[i]) * (lat - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) {
						inside = !inside;
					}
				}
			}
			return inside;
		}

		/** On a plane that fits around the pin, which is close enough within the margins. */
		private double kmToEdge(double lat, double lon) {
			double kx = KM_PER_DEGREE * Math.cos(Math.toRadians(lat));
			double least = Double.MAX_VALUE;
			for (double[] ring : rings) {
				for (int i = 0; i + 3 < ring.length; i += 2) {
					// The short way round, also across the 180th meridian.
					double east = Math.IEEEremainder(ring[i] - lon, 360);
					double ax = east * kx;
					double ay = (ring[i + 1] - lat) * KM_PER_DEGREE;
					double dx = Math.IEEEremainder(ring[i + 2] - ring[i], 360) * kx;
					double dy = (ring[i + 3] - ring[i + 1]) * KM_PER_DEGREE;
					double length = dx * dx + dy * dy;
					double t = length == 0 ? 0 : Math.clamp(-(ax * dx + ay * dy) / length, 0, 1);
					least = Math.min(least, Math.hypot(ax + t * dx, ay + t * dy));
				}
			}
			return least;
		}
	}

	private final Function<String, InputStream> open;
	private final Map<String, Map<String, Area>> files = new ConcurrentHashMap<>();

	/** The files of the app. */
	Outlines() {
		this(file -> {
			try {
				return new ClassPathResource("map/" + file).getInputStream();
			}
			catch (IOException e) {
				throw new UncheckedIOException(e);
			}
		});
	}

	/** @param open a file by its name, such as {@code regions/SE.json} */
	Outlines(Function<String, InputStream> open) {
		this.open = open;
	}

	/** @param id of a country, such as {@code SE}, or of a region, such as {@code SE-M} */
	Area area(String id) {
		int dash = id.indexOf('-');
		String file = dash < 0 ? "countries.json" : "regions/" + id.substring(0, dash) + ".json";
		Area area = files.computeIfAbsent(file, this::read).get(id);
		if (area == null) {
			throw new IllegalStateException("No such area: " + id);
		}
		return area;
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
			topology = JSON.readTree(in);
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
		List<double[]> arcs = arcs(topology);
		var areas = new HashMap<String, Area>();
		for (JsonNode object : topology.path("objects")) {
			for (JsonNode geometry : object.path("geometries")) {
				String id = geometry.path("id").asString(geometry.path("properties").path("id").asString(""));
				areas.put(id, area(geometry, arcs, id.indexOf('-') >= 0));
			}
		}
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

	private static Area area(JsonNode geometry, List<double[]> arcs, boolean region) {
		var rings = new ArrayList<double[]>();
		double largest = 0;
		JsonNode polygons = geometry.path("arcs");
		boolean many = geometry.path("type").asString("").equals("MultiPolygon");
		for (JsonNode polygon : many ? polygons.valueStream().toList() : List.of(polygons)) {
			int outer = rings.size();
			polygon.forEach(ring -> rings.add(ring(ring, arcs)));
			if (rings.size() > outer) {
				largest = Math.max(largest, km2(rings.get(outer)));
			}
		}
		double margin = region ? REGION_MARGIN : largest < SMALL_KM2 ? SMALL_MARGIN : COUNTRY_MARGIN;
		return new Area(rings, margin);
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

	/** The area of a ring on the globe. */
	private static double km2(double[] ring) {
		double sum = 0;
		for (int i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
			sum += Math.toRadians(Math.IEEEremainder(ring[i] - ring[j], 360))
					* (2 + Math.sin(Math.toRadians(ring[j + 1])) + Math.sin(Math.toRadians(ring[i + 1])));
		}
		return Math.abs(sum) / 2 * RADIUS * RADIUS;
	}
}
