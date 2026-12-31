package sunquizzed.media;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Semaphore;
import java.util.function.Consumer;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.media.MediaLibrary.MediaFile;

/**
 * Uploading and listing files. Bytes are written before the row that says that they exist, so that
 * a crash leaves a file without a row, which {@link #removeLeftovers} removes, and never a row
 * without a file.
 */
@Service
class MediaService {

	private static final Logger log = LoggerFactory.getLogger(MediaService.class);

	static final int MAX_LABEL = 100;
	/** Uploads that the backend takes at once (ADR 0020). */
	static final int MAX_UPLOADS = 10;
	/** A file without a row that is younger than this is left: its row may be on its way. */
	static final Duration LEFTOVER_AGE = Duration.ofHours(1);

	record Limits(long image, long sound, long video) {
	}

	record Library(List<MediaFile> files, long used, long max, long ownUsed, long ownMax, Limits limits,
			@JsonInclude(JsonInclude.Include.NON_NULL) Boolean links) {
	}

	private final ObjectProvider<MediaLinks> links;
	private final MediaRepository repository;
	private final MediaLibrary media;
	private final MediaStorage storage;
	private final MediaSettings settings;
	private final MediaUsers users;
	private final Accounts accounts;
	private final Clock clock;
	private final TransactionTemplate transaction;
	/** Each upload holds a thread, also while it waits for its turn to be decoded. */
	private final Semaphore places = new Semaphore(MAX_UPLOADS);
	/** The bytes that uploads under way may still take; guarded by {@code this}. */
	long reserved;
	/** The part of {@link #reserved} that each account has; guarded by {@code this}. */
	private final Map<UUID, Long> reservedBy = new HashMap<>();
	/** The work files and names of the uploads under way. */
	private final Set<String> underWay = ConcurrentHashMap.newKeySet();

	MediaService(MediaRepository repository, MediaLibrary media, MediaStorage storage, MediaSettings settings, MediaUsers users,
			Accounts accounts, Clock clock, TransactionTemplate transaction, ObjectProvider<MediaLinks> links) {
		this.links = links;
		this.repository = repository;
		this.media = media;
		this.storage = storage;
		this.settings = settings;
		this.users = users;
		this.accounts = accounts;
		this.clock = clock;
		this.transaction = transaction;
	}

	Library library(UUID owner) {
		List<MediaRepository.Row> rows = repository.list(owner);
		Map<String, List<UUID>> uses = repository.usesOf(owner);
		Map<UUID, MediaUsers.Quiz> quizzes = users
				.quizzesOf(uses.values().stream().flatMap(List::stream).collect(Collectors.toSet()));
		Set<String> held = media.held();
		var files = rows.stream()
				.map(row -> file(row, uses.containsKey(row.name()) || held.contains(row.name()),
						uses.getOrDefault(row.name(), List.of())
						.stream()
						.map(quizzes::get)
						.filter(Objects::nonNull)
						.distinct()
						.sorted(Comparator.comparing(MediaUsers.Quiz::title).thenComparing(MediaUsers.Quiz::id))
						.toList()))
				.toList();
		return new Library(files, repository.totalBytes(), settings.total, repository.bytesOf(owner), settings.perUser,
				new Limits(settings.image, settings.sound, settings.video),
				links.stream().anyMatch(MediaLinks::offered) ? true : null);
	}

	private static MediaFile file(MediaRepository.Row row, boolean inUse, List<MediaUsers.Quiz> quizzes) {
		return new MediaFile(row.name(), row.label(), row.bytes(), row.width(), row.height(), inUse, quizzes);
	}

	/**
	 * Deletes the owner's file. Nothing happens if the owner has none of this name.
	 *
	 * @throws ApiException {@code media_in_use} while a question or a running game uses it
	 */
	void delete(UUID owner, String name) {
		if (!MediaLibrary.isName(name)) {
			return;
		}
		media.removing(() -> transaction.execute(status -> {
			accounts.hold(owner);
			removeUnused(owner, name);
			return null;
		}));
	}

	/**
	 * As {@link #delete}, whoever has it: for the administrator. Nothing happens if there is no file
	 * of this name, or its owner is deleted, which removes it.
	 */
	void deleteAnyones(String name) {
		if (!MediaLibrary.isName(name)) {
			return;
		}
		media.removing(() -> transaction.execute(status -> {
			UUID owner = repository.ownerOf(name).orElse(null);
			if (owner != null && accounts.holdIfPresent(owner)) {
				removeUnused(owner, name);
			}
			return null;
		}));
	}

	private void removeUnused(UUID owner, String name) {
		if (repository.lockForDeletion(name, owner)) {
			if (repository.used(name) || media.held().contains(name)) {
				throw new ApiException(ErrorCode.MEDIA_IN_USE);
			}
			remove(name);
		}
	}

	/** Removes what goes with deleted questions, quizzes and accounts, once no running game holds it. */
	void removeDoomed() {
		media.removing(() -> transaction.execute(status -> {
			var names = new ArrayList<>(repository.lockDoomed());
			names.removeAll(media.held());
			names.forEach(this::remove);
			return null;
		}));
	}

	/** The bytes first: if they stay, so does the row, and it is tried again. */
	private void remove(String name) {
		try {
			storage.delete(name);
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
		repository.delete(name);
	}

	/**
	 * Stores a file that is being sent.
	 *
	 * @param declared the length that the request states, or -1
	 * @param sentName the file's name on the sender's device, or null
	 * @throws ApiException {@code too_many_uploads} at once, rather than waiting for a place
	 */
	MediaFile upload(UUID owner, InputStream body, long declared, String sentName) throws IOException {
		return upload(owner, body, declared, sentName, name -> {
		});
	}

	/** As above; {@code recorded} is told the name in the transaction that first stores the file. */
	MediaFile upload(UUID owner, InputStream body, long declared, String sentName, Consumer<String> recorded)
			throws IOException {
		if (!places.tryAcquire()) {
			throw new ApiException(ErrorCode.TOO_MANY_UPLOADS);
		}
		try {
			return receive(owner, body, declared, sentName, recorded);
		}
		finally {
			places.release();
		}
	}

	private MediaFile receive(UUID owner, InputStream body, long declared, String sentName,
			Consumer<String> recorded) throws IOException {
		if (declared > settings.largest()) {
			throw new ApiException(ErrorCode.FILE_TOO_LARGE);
		}
		byte[] head = new byte[MediaFiles.HEAD];
		int length = body.readNBytes(head, 0, head.length);
		MediaFiles.Claim claim = MediaFiles.claim(head, length);
		if (claim == null) {
			throw new ApiException(ErrorCode.UNSUPPORTED_FILE);
		}
		long limit = switch (claim) {
			case IMAGE -> settings.image;
			case MP3 -> settings.sound;
			case MP4 -> Math.max(settings.sound, settings.video);
		};
		if (declared > limit) {
			throw new ApiException(ErrorCode.FILE_TOO_LARGE);
		}
		long room = declared < 0 ? limit : declared;
		// An image is written again, and may then be larger than it was.
		if (claim == MediaFiles.Claim.IMAGE) {
			room = Math.max(room, Images.MAX_BYTES);
		}
		reserve(owner, room);
		Path work = null;
		try {
			work = storage.newWorkFile();
			underWay.add(work.getFileName().toString());
			long received;
			try (OutputStream out = Files.newOutputStream(work)) {
				out.write(head, 0, length);
				received = length + copy(body, out, limit - length);
			}
			MediaFiles.Checked checked = MediaFiles.check(work);
			if (checked.kind() == MediaKind.M4A && received > settings.sound
					|| checked.kind() == MediaKind.MP4 && received > settings.video) {
				throw new ApiException(ErrorCode.FILE_TOO_LARGE);
			}
			return store(owner, work, checked, label(sentName), recorded);
		}
		finally {
			release(owner, room);
			if (work != null) {
				discard(work.getFileName().toString());
				underWay.remove(work.getFileName().toString());
			}
		}
	}

	private static long copy(InputStream from, OutputStream to, long limit) throws IOException {
		var buffer = new byte[64 * 1024];
		long total = 0;
		for (int read; (read = from.read(buffer)) >= 0;) {
			total += read;
			if (total > limit) {
				throw new ApiException(ErrorCode.FILE_TOO_LARGE);
			}
			to.write(buffer, 0, read);
		}
		return total;
	}

	private MediaFile store(UUID owner, Path work, MediaFiles.Checked checked, String label,
			Consumer<String> recorded) throws IOException {
		// 122 random bits: who knows the name may read the file (ADR 0017).
		String name = UUID.randomUUID() + "." + checked.kind().extension();
		Instant now = clock.instant().truncatedTo(ChronoUnit.MILLIS);
		var row = new MediaRepository.Row(name, label == null ? name : label, Files.size(work), checked.width(),
				checked.height());
		underWay.add(name);
		boolean stored = false;
		try {
			// The row first: nothing is ever in the folder that the database does not name.
			transaction.executeWithoutResult(status -> {
				accounts.hold(owner);
				repository.insert(row, owner, now);
				recorded.accept(name);
			});
			storage.store(work, name, now);
			repository.ready(name);
			stored = true;
		}
		finally {
			if (!stored) {
				abandon(name);
			}
			underWay.remove(name);
		}
		return file(row, false, List.of());
	}

	/** After a failed upload. What cannot be removed now, removeLeftovers removes later. */
	private void abandon(String name) {
		try {
			remove(name);
		}
		catch (RuntimeException failure) {
			log.warn("Could not remove a file that was not stored: {}", failure.toString());
		}
	}

	/**
	 * Sets room aside for an upload, so that many at once cannot pass the limits together.
	 *
	 * @throws ApiException {@code own_storage_full} or {@code storage_full}
	 */
	private synchronized void reserve(UUID owner, long bytes) throws IOException {
		long own = reservedBy.getOrDefault(owner, 0L);
		if (repository.bytesOf(owner) + own + bytes > settings.perUser) {
			throw new ApiException(ErrorCode.OWN_STORAGE_FULL);
		}
		if (repository.totalBytes() + reserved + bytes > settings.total
				|| storage.freeSpace() - reserved - bytes < settings.minFree) {
			throw new ApiException(ErrorCode.STORAGE_FULL);
		}
		reserved += bytes;
		reservedBy.put(owner, own + bytes);
	}

	private synchronized void release(UUID owner, long bytes) {
		reserved -= bytes;
		reservedBy.computeIfPresent(owner, (account, own) -> own > bytes ? own - bytes : null);
	}

	private void discard(String name) {
		try {
			storage.delete(name);
		}
		catch (IOException failure) {
			log.warn("Could not remove a file: {}", failure.toString());
		}
	}

	/**
	 * Removes what a crash leaves behind: work files, and files that never became ready. Only what
	 * this application surely made: a folder may be shared, or older than its database.
	 */
	void removeLeftovers() {
		Instant limit = clock.instant().minus(LEFTOVER_AGE);
		repository.unfinished(limit).stream().filter(name -> !underWay.contains(name)).forEach(this::remove);
		try {
			for (var file : storage.workFiles()) {
				if (file.modified().isBefore(limit) && !underWay.contains(file.name())) {
					discard(file.name());
				}
			}
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	/**
	 * The sender's name of a file, fit to be shown, or null if nothing is left of it. It is only
	 * ever shown to the owner, so it is cleaned rather than refused.
	 */
	static String label(String sent) {
		if (sent == null) {
			return null;
		}
		var text = new StringBuilder();
		Normalizer.normalize(sent, Normalizer.Form.NFC).codePoints().forEach(point -> {
			switch (Character.getType(point)) {
				case Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.PRIVATE_USE,
						Character.UNASSIGNED, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR -> {
				}
				default -> text.appendCodePoint(Character.isSpaceChar(point) ? ' ' : point);
			}
		});
		String stripped = text.toString().strip();
		if (stripped.codePointCount(0, stripped.length()) > MAX_LABEL) {
			stripped = stripped.substring(0, stripped.offsetByCodePoints(0, MAX_LABEL)).strip();
		}
		return stripped.isEmpty() ? null : stripped;
	}
}
