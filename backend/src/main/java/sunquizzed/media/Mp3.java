package sunquizzed.media;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Copies the sound frames of an MP3 and nothing else, so that no tag of any kind (ID3v1 and v2,
 * APE, Lyrics3) comes along. Every step moves forwards or ends, whatever the file says of sizes.
 */
final class Mp3 {

	/** Stray bytes between frames or after the last one, beyond which the file is something else. */
	private static final int MAX_STRAY = 4096;
	private static final int MIN_FRAMES = 3;
	private static final int[] RATES_1 = { 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 };
	private static final int[] RATES_2 = { 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 };
	private static final int[] SAMPLES = { 44100, 48000, 32000 };

	private Mp3() {
	}

	static void copySound(RandomAccessFile file, OutputStream out) throws IOException {
		long end = beforeTags(file, file.length());
		long at = 0;
		int frames = 0;
		var buffer = new byte[2048];
		while (at < end) {
			long tag = id3(file, at, end);
			if (tag > 0) {
				at += tag;
				continue;
			}
			int length = frame(file, at, end);
			if (length > 0) {
				// A frame that the file ends in the middle of.
				if (length > end - at) {
					throw new UnsupportedFileException();
				}
				file.seek(at);
				file.readFully(buffer, 0, length);
				out.write(buffer, 0, length);
				at += length;
				frames++;
				continue;
			}
			long next = resync(file, at, end);
			if (next < 0) {
				break;
			}
			at = next;
		}
		if (frames < MIN_FRAMES || end - at > MAX_STRAY && !startsWith(file, at, "APETAGEX")
				&& !startsWith(file, at, "LYRICSBEGIN")) {
			throw new UnsupportedFileException();
		}
	}

	/** Where the tags at the end of the file begin. */
	private static long beforeTags(RandomAccessFile file, long end) throws IOException {
		while (true) {
			long before = end;
			if (end >= 128 && startsWith(file, end - 128, "TAG")) {
				end -= 128;
				if (end >= 227 && startsWith(file, end - 227, "TAG+")) {
					end -= 227;
				}
			}
			if (end >= 32 && startsWith(file, end - 32, "APETAGEX")) {
				file.seek(end - 20);
				long size = Integer.toUnsignedLong(Integer.reverseBytes(file.readInt()));
				file.seek(end - 12);
				boolean header = (Integer.reverseBytes(file.readInt()) & 0x80000000) != 0;
				long whole = size + (header ? 32 : 0);
				if (size >= 32 && whole <= end) {
					end -= whole;
				}
			}
			if (end >= 15 && startsWith(file, end - 9, "LYRICS200")) {
				var digits = new byte[6];
				file.seek(end - 15);
				file.readFully(digits);
				String size = new String(digits, StandardCharsets.ISO_8859_1);
				if (size.matches("[0-9]{6}") && Integer.parseInt(size) + 15 <= end) {
					end -= Integer.parseInt(size) + 15;
				}
			}
			if (end == before) {
				return end;
			}
		}
	}

	/** The length of an ID3v2 tag at this place, or 0. */
	private static long id3(RandomAccessFile file, long at, long end) throws IOException {
		if (end - at < 10 || !startsWith(file, at, "ID3")) {
			return 0;
		}
		var header = new byte[10];
		file.seek(at);
		file.readFully(header);
		long size = 0;
		for (int i = 6; i < 10; i++) {
			if (header[i] < 0) {
				throw new UnsupportedFileException();
			}
			size = size << 7 | header[i];
		}
		long whole = size + 10 + ((header[5] & 0x10) != 0 ? 10 : 0);
		if (whole > end - at) {
			throw new UnsupportedFileException();
		}
		return whole;
	}

	/** The length of the MPEG layer III frame that starts here, or 0 if none does. */
	private static int frame(RandomAccessFile file, long at, long end) throws IOException {
		if (end - at < 4) {
			return 0;
		}
		file.seek(at);
		int header = file.readInt();
		int version = header >>> 19 & 3;
		int layer = header >>> 17 & 3;
		int rate = header >>> 12 & 15;
		int sample = header >>> 10 & 3;
		if ((header & 0xFFE00000) != 0xFFE00000 || version == 1 || layer != 1 || rate == 0 || rate == 15
				|| sample == 3) {
			return 0;
		}
		boolean first = version == 3;
		int bitsPerSecond = (first ? RATES_1 : RATES_2)[rate - 1] * 1000;
		int samplesPerSecond = SAMPLES[sample] >> (first ? 0 : version == 2 ? 1 : 2);
		return (first ? 144 : 72) * bitsPerSecond / samplesPerSecond + (header >>> 9 & 1);
	}

	/** The next place nearby where two frames follow each other, or one ends the sound; or -1. */
	private static long resync(RandomAccessFile file, long from, long end) throws IOException {
		for (long at = from + 1; at < Math.min(end, from + MAX_STRAY); at++) {
			int length = frame(file, at, end);
			if (length > 0 && (at + length == end || frame(file, at + length, end) > 0)) {
				return at;
			}
		}
		return -1;
	}

	private static boolean startsWith(RandomAccessFile file, long at, String text) throws IOException {
		if (at < 0 || file.length() - at < text.length()) {
			return false;
		}
		var bytes = new byte[text.length()];
		file.seek(at);
		file.readFully(bytes);
		return text.equals(new String(bytes, StandardCharsets.ISO_8859_1));
	}
}
