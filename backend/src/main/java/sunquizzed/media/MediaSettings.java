package sunquizzed.media;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** The limits, from the environment: see "Media files" in README.md. A MB is 1024 × 1024 bytes. */
@Component
class MediaSettings {

	private static final long MB = 1024 * 1024;
	/** nginx is given the same: see frontend/nginx/08-media-limit.sh. */
	private static final int MAX_MB = 4096;

	final long image;
	final long sound;
	final long video;
	/** Not final, so that a test can fill the space. */
	long total;
	/** What one account's files may take (ADR 0020). Not final, as {@link #total}. */
	long perUser;
	final long minFree;

	MediaSettings(@Value("${sunquizzed.media.image-mb}") int imageMb,
			@Value("${sunquizzed.media.sound-mb}") int soundMb,
			@Value("${sunquizzed.media.video-mb}") int videoMb, @Value("${sunquizzed.media.total-gb}") int totalGb,
			@Value("${sunquizzed.media.user-gb}") int userGb,
			@Value("${sunquizzed.media.min-free-bytes}") long minFree) {
		// An image is read whole into memory, so it gets a lower ceiling.
		this.image = limit("MEDIA_IMAGE_MB", imageMb, 1, 50) * MB;
		this.sound = limit("MEDIA_SOUND_MB", soundMb, 1, MAX_MB) * MB;
		this.video = limit("MEDIA_VIDEO_MB", videoMb, 1, MAX_MB) * MB;
		this.total = limit("MEDIA_TOTAL_GB", totalGb, 0, 1_000_000) * 1024 * MB;
		this.perUser = limit("MEDIA_USER_GB", userGb, 0, 1_000_000) * 1024 * MB;
		this.minFree = minFree;
	}

	private static long limit(String name, int value, int min, int max) {
		if (value < min || value > max) {
			throw new IllegalStateException(name + " is " + value + ": it must be " + min + " to " + max);
		}
		return value;
	}

	long largest() {
		return Math.max(image, Math.max(sound, video));
	}
}
