package sunquizzed.map;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;

import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

/**
 * The files of the studio's map, in {@code resources/map}, made by {@code scripts/map/build.sh}: see
 * its README.md.
 */
@Component
public class MapFiles {

	/** By their path below {@code map/}. */
	private final Map<String, byte[]> files = load();
	private final String version = version(files);

	/** Changes with the content of any file, so that what a browser has kept is never out of date. */
	public String version() {
		return version;
	}

	/** The file, or null. */
	byte[] file(String path) {
		return files.get(path);
	}

	private static Map<String, byte[]> load() {
		var resolver = new PathMatchingResourcePatternResolver(MapFiles.class.getClassLoader());
		var files = new TreeMap<String, byte[]>();
		try {
			for (String folder : new String[] { "", "regions/" }) {
				for (Resource resource : resolver.getResources("classpath:map/" + folder + "*.json")) {
					files.put(folder + resource.getFilename(), resource.getContentAsByteArray());
				}
			}
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
		return files;
	}

	static String version(Map<String, byte[]> files) {
		try {
			var digest = MessageDigest.getInstance("SHA-256");
			new TreeMap<>(files).forEach((path, content) -> {
				// The name and length keep the files apart.
				digest.update((path + " " + content.length + " ").getBytes(java.nio.charset.StandardCharsets.UTF_8));
				digest.update(content);
			});
			return HexFormat.of().formatHex(digest.digest(), 0, 8);
		}
		catch (NoSuchAlgorithmException e) {
			throw new IllegalStateException(e);
		}
	}
}
