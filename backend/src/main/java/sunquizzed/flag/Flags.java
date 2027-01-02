package sunquizzed.flag;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/**
 * The flags that come with the app (ADR 0037), as {@code scripts/flags/build.sh} lists them in
 * {@code resources/flags.json}. nginx serves the pictures. A file's name tells nothing of its
 * country, which only the server and hosts are to know before a question is closed.
 */
@Component
public class Flags {

	/** @param file the name of the picture, made once for the country and then kept */
	public record Flag(String country, String file, int width, int height) {
	}

	private final List<Flag> all;
	private final Map<String, Flag> byFile;

	public Flags(JsonMapper json) {
		try (InputStream in = new ClassPathResource("flags.json").getInputStream()) {
			all = List.copyOf(json.readValue(in, new TypeReference<List<Flag>>() {
			}));
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
		byFile = all.stream().collect(Collectors.toUnmodifiableMap(Flag::file, Function.identity()));
	}

	/** By file, as the list is written. */
	public List<Flag> all() {
		return all;
	}

	/** The flag of this file, or null if it is none's. */
	public Flag of(String file) {
		return byFile.get(file);
	}
}
