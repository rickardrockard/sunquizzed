package sunquizzed.media;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Service;

/** The module's public service: the files that accounts have, for the administrator. */
@Service
public class OwnedFiles {

	public record Totals(int files, long bytes) {
	}

	private final MediaRepository repository;
	private final MediaService media;
	private final MediaSettings settings;

	OwnedFiles(MediaRepository repository, MediaService media, MediaSettings settings) {
		this.repository = repository;
		this.media = media;
		this.settings = settings;
	}

	/** The bytes of everyone's files. */
	public long used() {
		return repository.totalBytes();
	}

	/** The most that everyone's files may take. */
	public long max() {
		return settings.total;
	}

	/** By account: its files. One without any is not there. */
	public Map<UUID, Totals> totals() {
		return repository.totalsByOwner();
	}

	/** The account's files, as {@code GET /api/media} shows them to it. */
	public List<MediaLibrary.MediaFile> of(UUID account) {
		return account == null ? List.of() : media.library(account).files();
	}
}
