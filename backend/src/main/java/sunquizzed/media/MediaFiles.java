package sunquizzed.media;

import java.io.BufferedOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;

/** Judges a file by its bytes and makes it harmless to serve (ADR 0016). */
final class MediaFiles {

	/** As much of a file as is needed to guess what it claims to be. */
	static final int HEAD = 12;

	/** What a file begins as. An {@code ftyp} file may be sound or video. */
	enum Claim {
		IMAGE, MP3, MP4
	}

	/** A file that is ready to be stored, in the place of the one that was given. */
	record Checked(MediaKind kind, Integer width, Integer height) {
	}

	private MediaFiles() {
	}

	/** Null if the first bytes are of no accepted format. */
	static Claim claim(byte[] head, int length) {
		if (length < HEAD) {
			return null;
		}
		boolean jpeg = (head[0] & 0xFF) == 0xFF && (head[1] & 0xFF) == 0xD8 && (head[2] & 0xFF) == 0xFF;
		boolean png = (head[0] & 0xFF) == 0x89 && head[1] == 'P' && head[2] == 'N' && head[3] == 'G';
		if (jpeg || png) {
			return Claim.IMAGE;
		}
		if (new String(head, 4, 4, StandardCharsets.ISO_8859_1).equals("ftyp")) {
			return Claim.MP4;
		}
		boolean id3 = head[0] == 'I' && head[1] == 'D' && head[2] == '3';
		boolean frame = (head[0] & 0xFF) == 0xFF && (head[1] & 0xE6) == 0xE2;
		return id3 || frame ? Claim.MP3 : null;
	}

	/**
	 * Cleans the file where it is.
	 *
	 * @throws sunquizzed.error.ApiException {@code unsupported_file}
	 */
	static Checked check(Path file) throws IOException {
		byte[] head = new byte[HEAD];
		int length;
		try (var in = Files.newInputStream(file)) {
			length = in.readNBytes(head, 0, HEAD);
		}
		Claim claim = claim(Arrays.copyOf(head, HEAD), length);
		if (claim == null) {
			throw new UnsupportedFileException();
		}
		try {
			return switch (claim) {
				case IMAGE -> {
					Images.Picture picture = Images.rewrite(() -> Files.readAllBytes(file));
					Files.write(file, picture.jpeg());
					yield new Checked(MediaKind.JPG, picture.width(), picture.height());
				}
				case MP3 -> {
					Path sound = file.resolveSibling(file.getFileName() + ".sound");
					try {
						try (var from = new RandomAccessFile(file.toFile(), "r");
								var to = new BufferedOutputStream(Files.newOutputStream(sound))) {
							Mp3.copySound(from, to);
						}
						Files.move(sound, file, StandardCopyOption.REPLACE_EXISTING);
					}
					finally {
						Files.deleteIfExists(sound);
					}
					yield new Checked(MediaKind.MP3, null, null);
				}
				case MP4 -> {
					try (var cleaned = new RandomAccessFile(file.toFile(), "rw")) {
						yield new Checked(Mp4.clean(cleaned) ? MediaKind.MP4 : MediaKind.M4A, null, null);
					}
				}
			};
		}
		catch (EOFException cutOff) {
			throw new UnsupportedFileException();
		}
	}
}
