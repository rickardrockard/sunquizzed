package sunquizzed.link;

import java.time.Instant;
import java.util.UUID;

/**
 * A row of {@code link_fetch}.
 *
 * @param account null once it is deleted
 * @param sound or else a video
 * @param inMetube whether MeTube may hold a copy
 * @param readded whether it was added again after MeTube had lost it
 * @param addedAt when it was first given to MeTube
 */
record Fetch(UUID id, UUID account, String video, boolean sound, Double from, Double to, String state,
		Integer percent, String title, Integer seconds, String file, String code, Integer max, String quality,
		boolean inMetube, boolean readded, Instant addedAt, Instant retryAt, Instant createdAt, Instant endedAt) {

	boolean ended() {
		return endedAt != null;
	}

	boolean done() {
		return state.equals("done");
	}

	/** What marks its entry in MeTube. */
	String prefix() {
		return "sunquizzed-" + id + "-";
	}
}
