package sunquizzed.link;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.media.MediaIntake;

/**
 * Takes each fetch one step further at a time. A step looks at the row and at MeTube's history, and
 * takes nothing from memory, so that a restart of either loses nothing.
 */
@Component
class FetchWorker {

	private static final Logger log = LoggerFactory.getLogger(FetchWorker.class);

	static final String UNAVAILABLE = "metube_unavailable";
	static final int MAX_IN_METUBE = 2;
	static final int MAX_SECONDS = 15 * 60;
	static final Duration TIMEOUT = Duration.ofMinutes(10);
	static final Duration SILENCE = Duration.ofMinutes(1);
	static final Duration RETRY = Duration.ofSeconds(10);
	private static final int SOUND_KBITS = 135;
	/** The qualities of a video and what each takes, the best first. */
	private static final Map<String, Integer> VIDEO_KBITS = new java.util.LinkedHashMap<>();
	static {
		VIDEO_KBITS.put("720", 2500);
		VIDEO_KBITS.put("480", 1200);
		VIDEO_KBITS.put("360", 800);
	}

	private final FetchRepository repository;
	private final Metube metube;
	private final MediaIntake media;
	private final Clock clock;
	private final boolean enabled;
	/** Fetches with a step under way, which can take long. */
	private final Set<UUID> busy = ConcurrentHashMap.newKeySet();
	private final ExecutorService steps = Executors.newVirtualThreadPerTaskExecutor();
	private final ScheduledExecutorService ticker = Executors
			.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("link-fetch").daemon().factory());
	/** Since when MeTube has not answered, or null. */
	private Instant silentSince;

	/** @param enabled always, except in tests, which tick themselves */
	FetchWorker(FetchRepository repository, Metube metube, MediaIntake media, Clock clock,
			@Value("${sunquizzed.metube.worker:true}") boolean enabled) {
		this.repository = repository;
		this.metube = metube;
		this.media = media;
		this.clock = clock;
		this.enabled = enabled;
	}

	@EventListener(ApplicationReadyEvent.class)
	void start() {
		if (enabled && metube.configured()) {
			ticker.scheduleWithFixedDelay(() -> {
				try {
					tick();
				}
				catch (RuntimeException failure) {
					// Caught, or the executor would not run it again.
					log.warn("Could not go on with the fetches: {}", failure.toString());
				}
			}, 1, 1, TimeUnit.SECONDS);
		}
	}

	@PreDestroy
	void stop() {
		ticker.shutdownNow();
		steps.shutdownNow();
	}

	/** Starts the next step of each fetch that has none under way. The future ends with them. */
	synchronized CompletableFuture<Void> tick() {
		var started = new ArrayList<CompletableFuture<Void>>();
		Instant now = now();
		repository.forget(now.minus(FetchService.LISTED));
		// Before the history is read: a step that ends meanwhile has changed what the history says.
		var skipped = new HashSet<>(busy);
		if (repository.open().isEmpty()) {
			silentSince = null;
			return CompletableFuture.completedFuture(null);
		}
		if (!repository.enabled()) {
			repository.open().forEach(fetch -> end(fetch, UNAVAILABLE, null, null));
		}
		List<Metube.Entry> history;
		try {
			history = metube.history();
			silentSince = null;
		}
		catch (IOException failure) {
			silentSince = silentSince == null ? now : silentSince;
			if (!now.isBefore(silentSince.plus(SILENCE))) {
				repository.open().forEach(fetch -> end(fetch, UNAVAILABLE, null, failure.getMessage()));
			}
			return CompletableFuture.completedFuture(null);
		}
		var entries = new HashMap<String, Metube.Entry>();
		history.forEach(entry -> entries.put(entry.prefix(), entry));
		List<Fetch> open = repository.open();
		var inMetube = new HashSet<String>();
		int held = 0;
		for (Fetch fetch : open) {
			if (fetch.inMetube()) {
				inMetube.add(fetch.video());
				held++;
			}
		}
		for (Fetch fetch : open) {
			if (fetch.account() == null && !fetch.ended()) {
				end(fetch, UNAVAILABLE, null, "the account is deleted");
				continue;
			}
			if (skipped.contains(fetch.id())) {
				continue;
			}
			if (!fetch.inMetube()) {
				if (timedOut(fetch, now)) {
					end(fetch, "link_timeout", null, null);
					continue;
				}
				// Oldest first, and one at a time of the same video, which MeTube would not take twice.
				if (held >= MAX_IN_METUBE || inMetube.contains(fetch.video())
						|| fetch.retryAt() != null && now.isBefore(fetch.retryAt())) {
					continue;
				}
				held++;
				inMetube.add(fetch.video());
				repository.adding(fetch.id(), now);
				started.add(run(fetch.id(), () -> add(fetch)));
			}
			else {
				Metube.Entry entry = entries.get(fetch.prefix());
				started.add(run(fetch.id(), () -> step(fetch.id(), entry)));
			}
		}
		return CompletableFuture.allOf(started.toArray(CompletableFuture[]::new));
	}

	private interface Step {

		void take() throws IOException;
	}

	private CompletableFuture<Void> run(UUID id, Step step) {
		busy.add(id);
		return CompletableFuture.runAsync(() -> {
			try {
				step.take();
			}
			catch (IOException failure) {
				// Tried again at a later tick, until it takes too long.
				log.debug("Fetch {} waits for MeTube: {}", id, failure.toString());
			}
			catch (RuntimeException failure) {
				log.warn("Could not go on with fetch {}: {}", id, failure.toString());
			}
			finally {
				busy.remove(id);
			}
		}, steps);
	}

	private void add(Fetch fetch) throws IOException {
		var download = new HashMap<String, Object>();
		download.put("url", YoutubeLink.address(fetch.video()));
		download.put("auto_start", false);
		download.put("custom_name_prefix", fetch.prefix());
		if (fetch.sound()) {
			download.putAll(Map.of("download_type", "audio", "format", "m4a", "quality", "best", "audio_tags", "none"));
		}
		else {
			download.putAll(Map.of("download_type", "video", "format", "mp4", "codec", "h264", "quality",
					fetch.quality()));
		}
		if (fetch.from() != null) {
			download.put("clip_start", fetch.from());
			download.put("clip_end", fetch.to());
		}
		String refused;
		try {
			refused = metube.add(download);
		}
		catch (Metube.NotReached failure) {
			repository.out(fetch.id(), null);
			throw failure;
		}
		if (refused != null) {
			// Its entry is removed at a later tick.
			end(fetch, "link_unavailable", null, refused);
		}
		else if (metube.history().stream().noneMatch(entry -> entry.prefix().equals(fetch.prefix()))) {
			// Someone else has the video in MeTube's queue.
			repository.out(fetch.id(), now().plus(RETRY));
		}
	}

	private void step(UUID id, Metube.Entry entry) throws IOException {
		Fetch fetch = repository.find(id).orElse(null);
		if (fetch == null) {
			return;
		}
		if (fetch.ended()) {
			cleanUp(fetch, entry);
		}
		// Stored before a restart, and not yet said so.
		else if (fetch.file() != null && media.has(fetch.file())) {
			done(fetch);
		}
		else if (timedOut(fetch, now())) {
			end(fetch, "link_timeout", null, null);
		}
		else if (entry == null) {
			if (fetch.readded()) {
				end(fetch, UNAVAILABLE, null, "MeTube has lost it twice");
				repository.out(id, null);
			}
			else {
				repository.readded(id);
				add(fetch);
			}
		}
		else {
			switch (entry.status()) {
				case "error" -> end(fetch, "link_unavailable", null, entry.message());
				case "pending" -> begin(fetch, entry);
				case "finished" -> save(fetch, entry);
				default -> repository.progress(id, "fetching",
						entry.percent() == null ? null : Math.clamp(entry.percent(), 0, 100));
			}
		}
	}

	/** Decides by its length whether it fits, and at what quality, before anything is downloaded. */
	private void begin(Fetch fetch, Metube.Entry entry) throws IOException {
		if (entry.liveStatus().equals("is_live") || entry.liveStatus().equals("is_upcoming")
				|| entry.duration() == null) {
			end(fetch, "link_unavailable", null, "it is live, or has no length");
			return;
		}
		double seconds = entry.duration();
		describe(fetch, entry);
		String quality = fetch.sound() ? "best" : null;
		int max = fetch.sound() ? fitting(media.soundLimit(), SOUND_KBITS) : 0;
		if (!fetch.sound()) {
			for (var each : VIDEO_KBITS.entrySet()) {
				max = fitting(media.videoLimit(), each.getValue());
				if (seconds <= max) {
					quality = each.getKey();
					break;
				}
			}
		}
		if (seconds > max) {
			end(fetch, "link_too_long", max, null);
		}
		else if (!fetch.sound() && !quality.equals(entry.quality())) {
			metube.delete(entry.url(), "queue");
			repository.quality(fetch.id(), quality);
			repository.out(fetch.id(), null);
		}
		else {
			metube.start(entry.url());
			repository.progress(fetch.id(), "fetching", null);
		}
	}

	private static int fitting(long bytes, int kbits) {
		return (int) Math.min(MAX_SECONDS, bytes * 8 / (kbits * 1000L));
	}

	private void save(Fetch fetch, Metube.Entry entry) throws IOException {
		repository.progress(fetch.id(), "saving", null);
		describe(fetch, entry);
		if (!Metube.fileName(entry.filename())) {
			end(fetch, UNAVAILABLE, null, "it named a file that is not asked for");
			return;
		}
		try {
			var download = metube.download(fetch.sound(), entry.filename());
			try (var body = download.body()) {
				String title = repository.find(fetch.id()).orElseThrow().title();
				media.store(fetch.account(), body, download.length(), title, name -> {
					if (!repository.file(fetch.id(), name)) {
						throw new Ended();
					}
				});
			}
			done(fetch);
		}
		catch (Ended stopped) {
			log.debug("Fetch {} was stopped while it was saved", fetch.id());
		}
		catch (ApiException refused) {
			switch (refused.code()) {
				case FILE_TOO_LARGE, UNSUPPORTED_FILE, OWN_STORAGE_FULL, STORAGE_FULL ->
					end(fetch, refused.code().code(), null, null);
				// Too many uploads at once, or an account that is being deleted: later.
				default -> log.debug("Fetch {} waits to be saved: {}", fetch.id(), refused.code());
			}
		}
	}

	private static class Ended extends RuntimeException {
	}

	private void describe(Fetch fetch, Metube.Entry entry) {
		String title = entry.title().startsWith(fetch.prefix()) ? entry.title().substring(fetch.prefix().length())
				: entry.title();
		title = title.codePoints()
				.filter(point -> !Character.isISOControl(point))
				.limit(100)
				.collect(StringBuilder::new, StringBuilder::appendCodePoint, StringBuilder::append)
				.toString()
				.strip();
		repository.describe(fetch.id(), title.isEmpty() ? fetch.title() : title,
				entry.duration() == null ? fetch.seconds() : Integer.valueOf((int) Math.round(entry.duration())));
	}

	/** MeTube's copy goes, whatever came of the fetch. */
	private void cleanUp(Fetch fetch, Metube.Entry entry) throws IOException {
		if (entry != null) {
			boolean done = entry.list().equals("done");
			metube.delete(entry.url(), done ? "done" : "queue");
			if (done && entry.status().equals("finished") && Metube.fileName(entry.filename())) {
				boolean kept = metube.stillHas(fetch.sound(), entry.filename());
				if (kept) {
					log.warn("MeTube kept a file that was to be deleted: set DELETE_FILE_ON_TRASHCAN=ask there");
				}
				repository.keepsFiles(kept);
			}
		}
		repository.out(fetch.id(), null);
	}

	private static boolean timedOut(Fetch fetch, Instant now) {
		return fetch.addedAt() != null && now.isAfter(fetch.addedAt().plus(TIMEOUT));
	}

	private void done(Fetch fetch) {
		if (repository.done(fetch.id(), now())) {
			Fetch saved = repository.find(fetch.id()).orElseThrow();
			log.info("Fetch {} of account {}: video {} as {}, {} s, stored", saved.id(), saved.account(),
					saved.video(), saved.sound() ? "sound" : "video", saved.seconds());
		}
	}

	/** @param message MeTube's, which is logged cut and on one line */
	private void end(Fetch fetch, String code, Integer max, String message) {
		if (repository.fail(fetch.id(), code, max, now())) {
			String said = message == null ? ""
					: message.substring(0, Math.min(message.length(), 300)).replaceAll("\\p{Cntrl}|\\R", " ");
			log.info("Fetch {} of account {}: video {} as {} ended with {} {}", fetch.id(), fetch.account(),
					fetch.video(), fetch.sound() ? "sound" : "video", code, said);
		}
	}

	private Instant now() {
		return clock.instant().truncatedTo(ChronoUnit.MILLIS);
	}
}
