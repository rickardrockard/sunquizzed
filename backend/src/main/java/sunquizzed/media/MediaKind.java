package sunquizzed.media;

/** What a stored file is, which its extension tells. */
enum MediaKind {
	JPG, MP3, M4A, MP4;

	String extension() {
		return name().toLowerCase(java.util.Locale.ROOT);
	}
}
