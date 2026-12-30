package sunquizzed.media;

import org.springframework.boot.test.context.TestComponent;

/** What a test does to the media module that no client can. */
@TestComponent
public class MediaControl {

	private final MediaService media;
	private final MediaSettings settings;

	MediaControl(MediaService media, MediaSettings settings) {
		this.media = media;
		this.settings = settings;
	}

	public void tidy() {
		media.removeDoomed();
		media.removeLeftovers();
	}

	public long total() {
		return settings.total;
	}

	public void total(long bytes) {
		settings.total = bytes;
	}

	public long perUser() {
		return settings.perUser;
	}

	public void perUser(long bytes) {
		settings.perUser = bytes;
	}

	/** The bytes set aside for the uploads under way. */
	public long reserved() {
		synchronized (media) {
			return media.reserved;
		}
	}
}
