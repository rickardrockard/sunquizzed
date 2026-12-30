package sunquizzed.media;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/**
 * Checks an MP4, M4A or MOV file and cleans it in place. Only the boxes that playing needs are
 * kept; every other one, known or not, becomes an empty {@code free} box of the same size, so that
 * nothing moves. That removes places, titles, cameras and covers. Times of recording are zeroed.
 * The video and sound data themselves are not looked at.
 *
 * <p>Fragmented files are refused. No size that the file states is used to set memory aside.
 */
final class Mp4 {

	private static final int MAX_BOXES = 10_000;
	private static final Set<String> TABLES = Set.of("stts", "ctts", "cslg", "stsc", "stsz", "stz2", "stco", "co64",
			"stss", "stsh", "sdtp", "sbgp", "sgpd", "padb", "stps", "subs");
	private static final Set<String> VIDEO_EXTRAS = Set.of("avcC", "colr", "pasp", "btrt", "clap", "fiel", "gama",
			"chrm", "mdcv", "clli");

	private record Box(long at, long header, long size, String type) {

		long body() {
			return at + header;
		}

		long end() {
			return at + size;
		}
	}

	private interface Visitor {
		void visit(Box box) throws IOException;
	}

	private final RandomAccessFile file;
	private int boxes;
	private boolean video;
	private boolean sound;

	private Mp4(RandomAccessFile file) {
		this.file = file;
	}

	/** True if the file has video, false if it has only sound. */
	static boolean clean(RandomAccessFile file) throws IOException {
		var mp4 = new Mp4(file);
		mp4.top();
		return mp4.video;
	}

	private void top() throws IOException {
		long length = file.length();
		boolean movie = false;
		boolean data = false;
		long at = 0;
		while (at < length) {
			Box box = box(at, length);
			if (box == null) {
				// Something appended to a file that is whole is cut off; else the file is cut off.
				if (movie && data) {
					file.setLength(at);
					break;
				}
				throw new UnsupportedFileException();
			}
			if (at == 0 && !box.type().equals("ftyp")) {
				throw new UnsupportedFileException();
			}
			switch (box.type()) {
				case "ftyp" -> {
					if (at != 0) {
						blank(box);
					}
				}
				case "mdat" -> data = true;
				case "moov" -> {
					if (movie) {
						throw new UnsupportedFileException();
					}
					movie = true;
					movie(box);
				}
				case "moof", "styp" -> throw new UnsupportedFileException();
				default -> blank(box);
			}
			at = box.end();
		}
		if (!movie || !data || !video && !sound) {
			throw new UnsupportedFileException();
		}
	}

	private void movie(Box moov) throws IOException {
		children(moov.body(), moov.end(), box -> {
			switch (box.type()) {
				case "mvhd" -> zeroTimes(box);
				case "trak" -> track(box);
				// Fragments, and a compressed movie box, which hide what this class checks.
				case "mvex", "cmov" -> throw new UnsupportedFileException();
				default -> blank(box);
			}
		});
	}

	private void track(Box trak) throws IOException {
		String handler = handler(trak);
		if (!handler.equals("vide") && !handler.equals("soun")) {
			// Such as the positions of an action camera, or the titles of chapters.
			blank(trak);
			return;
		}
		boolean picture = handler.equals("vide");
		video |= picture;
		sound |= !picture;
		var described = new boolean[1];
		children(trak.body(), trak.end(), box -> {
			switch (box.type()) {
				case "tkhd" -> zeroTimes(box);
				case "edts" -> keep(box, Set.of("elst"));
				case "mdia" -> children(box.body(), box.end(), media -> {
					switch (media.type()) {
						case "mdhd" -> zeroTimes(media);
						case "hdlr" -> zero(media.body() + 24, media.end());
						case "elng" -> {
						}
						case "minf" -> described[0] |= information(media, picture);
						default -> blank(media);
					}
				});
				default -> blank(box);
			}
		});
		if (!described[0]) {
			throw new UnsupportedFileException();
		}
	}

	/** The kind of a track, or "" if it does not say. */
	private String handler(Box trak) throws IOException {
		var found = new String[] { "" };
		children(trak.body(), trak.end(), box -> {
			if (box.type().equals("mdia")) {
				children(box.body(), box.end(), media -> {
					if (media.type().equals("hdlr") && media.size() - media.header() >= 12) {
						file.seek(media.body() + 8);
						found[0] = type();
					}
				});
			}
		});
		return found[0];
	}

	/** Whether it describes the coding of the track. */
	private boolean information(Box minf, boolean picture) throws IOException {
		var described = new boolean[1];
		children(minf.body(), minf.end(), box -> {
			switch (box.type()) {
				case "vmhd", "smhd" -> {
				}
				case "hdlr" -> zero(box.body() + 24, box.end());
				case "dinf" -> children(box.body(), box.end(), inner -> {
					if (inner.type().equals("dref")) {
						references(inner);
					}
					else {
						blank(inner);
					}
				});
				case "stbl" -> children(box.body(), box.end(), table -> {
					if (table.type().equals("stsd")) {
						descriptions(table, picture);
						described[0] = true;
					}
					else if (!TABLES.contains(table.type())) {
						blank(table);
					}
				});
				default -> blank(box);
			}
		});
		return described[0];
	}

	/** Where the data is: it must be in the file itself. */
	private void references(Box dref) throws IOException {
		require(dref.size() - dref.header() >= 8);
		children(dref.body() + 8, dref.end(), entry -> {
			require(entry.size() - entry.header() >= 4);
			file.seek(entry.body());
			require((file.readInt() & 1) == 1);
			zero(entry.body() + 4, entry.end());
		});
	}

	private void descriptions(Box stsd, boolean picture) throws IOException {
		require(stsd.size() - stsd.header() >= 8);
		var entries = new int[1];
		children(stsd.body() + 8, stsd.end(), entry -> {
			entries[0]++;
			if (picture) {
				require(Set.of("avc1", "avc3").contains(entry.type()) && entry.size() >= 86);
				// The name of the program that coded it.
				zero(entry.at() + 50, entry.at() + 82);
				children(entry.at() + 86, entry.end(), extra -> {
					if (!VIDEO_EXTRAS.contains(extra.type())) {
						blank(extra);
					}
				});
			}
			else {
				require(entry.type().equals("mp4a") && entry.size() >= 36);
				file.seek(entry.at() + 16);
				int version = file.readUnsignedShort();
				long fixed = version == 0 ? 36 : version == 1 ? 52 : version == 2 ? 72 : -1;
				require(fixed > 0 && entry.size() >= fixed);
				var coded = new boolean[1];
				children(entry.at() + fixed, entry.end(), extra -> {
					switch (extra.type()) {
						case "esds" -> coded[0] = aac(extra);
						case "wave" -> children(extra.body(), extra.end(), inner -> {
							if (inner.type().equals("esds")) {
								coded[0] = aac(inner);
							}
						});
						case "chan", "btrt" -> {
						}
						default -> blank(extra);
					}
				});
				require(coded[0]);
			}
		});
		require(entries[0] > 0);
	}

	/** Whether the elementary stream descriptor says AAC, of MPEG-4 or MPEG-2. */
	private boolean aac(Box esds) throws IOException {
		long at = esds.body() + 4;
		require(at < esds.end());
		file.seek(at);
		require(file.read() == 3);
		descriptorLength();
		file.skipBytes(2);
		int flags = file.read();
		if ((flags & 0x80) != 0) {
			file.skipBytes(2);
		}
		if ((flags & 0x40) != 0) {
			file.skipBytes(Math.max(0, file.read()));
		}
		if ((flags & 0x20) != 0) {
			file.skipBytes(2);
		}
		require(file.read() == 4);
		descriptorLength();
		int object = file.read();
		require(file.getFilePointer() <= esds.end());
		return object == 0x40 || object >= 0x66 && object <= 0x68;
	}

	private void descriptorLength() throws IOException {
		for (int i = 0; i < 4 && (file.read() & 0x80) != 0; i++) {
		}
	}

	/** Keeps the children of these types and blanks the others. */
	private void keep(Box parent, Set<String> types) throws IOException {
		children(parent.body(), parent.end(), box -> {
			if (!types.contains(box.type())) {
				blank(box);
			}
		});
	}

	private void children(long start, long end, Visitor visitor) throws IOException {
		long at = start;
		while (end - at >= 8) {
			Box box = box(at, end);
			require(box != null);
			visitor.visit(box);
			at = box.end();
		}
		// A few bytes that are no box, as QuickTime ends some lists.
		zero(at, end);
	}

	/** The box that starts here and fits before {@code end}, or null. */
	private Box box(long at, long end) throws IOException {
		require(++boxes <= MAX_BOXES);
		if (end - at < 8) {
			return null;
		}
		file.seek(at);
		long size = file.readInt() & 0xFFFFFFFFL;
		String type = type();
		long header = 8;
		if (size == 1) {
			if (end - at < 16) {
				return null;
			}
			size = file.readLong();
			header = 16;
		}
		// A size of 0, "to the end", would let a file that is cut off pass for a whole one.
		return size < header || size > end - at ? null : new Box(at, header, size, type);
	}

	private String type() throws IOException {
		var name = new byte[4];
		file.readFully(name);
		return new String(name, StandardCharsets.ISO_8859_1);
	}

	private void blank(Box box) throws IOException {
		file.seek(box.at() + 4);
		file.write("free".getBytes(StandardCharsets.US_ASCII));
		zero(box.body(), box.end());
	}

	/** The creation and modification times of a header. */
	private void zeroTimes(Box box) throws IOException {
		require(box.size() - box.header() >= 4);
		file.seek(box.body());
		int length = file.read() == 1 ? 16 : 8;
		require(box.body() + 4 + length <= box.end());
		zero(box.body() + 4, box.body() + 4 + length);
	}

	private void zero(long from, long to) throws IOException {
		if (from >= to) {
			return;
		}
		var zeros = new byte[8192];
		file.seek(from);
		for (long left = to - from; left > 0; left -= zeros.length) {
			file.write(zeros, 0, (int) Math.min(left, zeros.length));
		}
	}

	private static void require(boolean condition) {
		if (!condition) {
			throw new UnsupportedFileException();
		}
	}
}
