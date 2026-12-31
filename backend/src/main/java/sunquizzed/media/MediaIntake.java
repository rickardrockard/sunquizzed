package sunquizzed.media;

import java.io.IOException;
import java.io.InputStream;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import sunquizzed.media.MediaLibrary.MediaFile;

/** The module's public service: files that the server fetches itself, checked as uploads are. */
@Service
public class MediaIntake {

	private final MediaService media;
	private final MediaRepository repository;
	private final MediaSettings settings;

	MediaIntake(MediaService media, MediaRepository repository, MediaSettings settings) {
		this.media = media;
		this.repository = repository;
		this.settings = settings;
	}

	/** The largest sound that is taken, in bytes. */
	public long soundLimit() {
		return settings.sound;
	}

	/** The largest video that is taken, in bytes. */
	public long videoLimit() {
		return settings.video;
	}

	/**
	 * Stores a file among the account's own, with the checks and limits of an upload.
	 *
	 * @param declared the length of the body, or -1
	 * @param recorded is told the file's name in the transaction that first stores it, and may throw
	 * to leave the file out
	 * @return the file's name
	 * @throws sunquizzed.error.ApiException as for an upload
	 */
	public String store(UUID owner, InputStream body, long declared, String label, Consumer<String> recorded)
			throws IOException {
		return media.upload(owner, body, declared, label, recorded).file();
	}

	/** The account's files as its list of them has them, by name. */
	public Map<String, MediaFile> files(UUID owner) {
		return media.library(owner).files().stream().collect(Collectors.toMap(MediaFile::file, Function.identity()));
	}

	/** Whether a file of this name has been stored whole, and is there. */
	public boolean has(String name) {
		return repository.isReady(name);
	}
}
