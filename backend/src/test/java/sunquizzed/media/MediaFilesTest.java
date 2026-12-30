package sunquizzed.media;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;
import static sunquizzed.media.Samples.ascii;
import static sunquizzed.media.Samples.box;
import static sunquizzed.media.Samples.chunk;
import static sunquizzed.media.Samples.frames;
import static sunquizzed.media.Samples.int32;
import static sunquizzed.media.Samples.join;
import static sunquizzed.media.Samples.resource;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import javax.imageio.ImageWriteParam;
import javax.imageio.IIOImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.Random;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** What a file is judged to be, and what is left of it. */
class MediaFilesTest {

	@TempDir
	Path folder;

	private record Result(MediaFiles.Checked checked, byte[] bytes) {
	}

	private Result check(byte[] sent) throws IOException {
		Path file = Samples.file(folder, sent);
		var checked = MediaFiles.check(file);
		return new Result(checked, Files.readAllBytes(file));
	}

	private void assertRefused(byte[] sent) {
		assertThatThrownBy(() -> check(sent)).isInstanceOfSatisfying(ApiException.class,
				refusal -> assertThat(refusal.code()).isEqualTo(ErrorCode.UNSUPPORTED_FILE));
	}

	private static void assertNoSecrets(byte[] bytes) {
		assertThat(new String(bytes, StandardCharsets.ISO_8859_1)).doesNotContain(Samples.SECRETS)
				.doesNotContain("SECRET");
	}

	@ParameterizedTest
	@ValueSource(strings = { "video.mp4:MP4", "video.mov:MP4", "silent.mp4:MP4", "sound.m4a:M4A", "sound.mp3:MP3",
			"vbr.mp3:MP3" })
	void acceptedFilesLoseTheirTitlesAndPlaces(String sample) throws Exception {
		String[] parts = sample.split(":");
		byte[] sent = resource(parts[0]);

		var result = check(sent);

		assertThat(result.checked().kind()).isEqualTo(MediaKind.valueOf(parts[1]));
		assertNoSecrets(result.bytes());
		if (result.checked().kind() != MediaKind.MP3) {
			// Cleaned where it is, so nothing moves.
			assertThat(result.bytes()).hasSameSizeAs(sent);
		}
		// Cleaning what is clean changes nothing.
		assertThat(check(result.bytes()).bytes()).isEqualTo(result.bytes());
	}

	@ParameterizedTest
	@ValueSource(strings = { "hevc.mp4", "fragmented.mp4", "alac.m4a" })
	void otherCodingsAreRefused(String sample) {
		assertRefused(resource(sample));
	}

	@Test
	void svgHtmlAndDisguisedFilesAreRefused() {
		assertRefused(ascii("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>"));
		assertRefused(ascii("<!DOCTYPE html><script>alert(1)</script>"));
		assertRefused(join(ascii("GIF89a"), new byte[100]));
		assertRefused(new byte[0]);
		assertRefused(ascii("short"));
		// The first bytes of each accepted format, and then something else.
		byte[] page = ascii("<html><script>alert(1)</script></html>".repeat(200));
		assertRefused(join(new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0 }, page));
		assertRefused(join(new byte[] { (byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10 }, page));
		assertRefused(join(ascii("ID3"), new byte[] { 3, 0, 0, 0, 0, 0, 0 }, page));
		assertRefused(join(new byte[] { (byte) 0xFF, (byte) 0xFB, (byte) 0x90, 0 }, page));
		assertRefused(join(box("ftyp", ascii("isom")), page));
		// A HEIC picture is an ftyp file without a movie.
		assertRefused(join(box("ftyp", ascii("heic")), box("meta", new byte[40]), box("mdat", new byte[40])));
	}

	@ParameterizedTest
	@ValueSource(strings = { "video.mp4", "video.mov", "sound.m4a", "sound.mp3" })
	void cutOffFilesAreRefused(String sample) {
		byte[] whole = resource(sample);
		for (int length : new int[] { 40, whole.length / 3, whole.length / 2, whole.length - 200 }) {
			assertRefused(Arrays.copyOf(whole, length));
		}
	}

	@Test
	void cutOffPicturesAreRefused() {
		for (byte[] whole : new byte[][] { Samples.photo(),
				Samples.image("png", 40, 30, BufferedImage.TYPE_INT_RGB) }) {
			assertRefused(Arrays.copyOf(whole, whole.length / 2));
			assertRefused(Arrays.copyOf(whole, whole.length - 1));
		}
	}

	@Test
	void aLargeImageBecomesASmallJpeg() throws Exception {
		var result = check(Samples.image("png", 3000, 2000, BufferedImage.TYPE_INT_RGB));

		assertThat(result.checked()).isEqualTo(new MediaFiles.Checked(MediaKind.JPG, result.checked().width(),
				result.checked().height()));
		assertThat(result.bytes().length).isLessThanOrEqualTo(300_000);
		var shown = ImageIO.read(new ByteArrayInputStream(result.bytes()));
		assertThat(shown.getWidth()).isEqualTo(result.checked().width()).isBetween(500, 1600);
		assertThat(shown.getHeight()).isEqualTo(result.checked().height()).isLessThan(shown.getWidth());
	}

	@Test
	void grayStaysAsDarkAsItWasAndTransparencyBecomesWhite() throws Exception {
		var gray = new BufferedImage(10, 10, BufferedImage.TYPE_BYTE_GRAY);
		for (int x = 0; x < 10; x++) {
			for (int y = 0; y < 10; y++) {
				gray.getRaster().setSample(x, y, 0, 64);
			}
		}
		for (String format : new String[] { "png", "jpg" }) {
			var shown = ImageIO.read(new ByteArrayInputStream(check(Samples.write(format, gray)).bytes()));
			assertThat(new Color(shown.getRGB(5, 5)).getGreen()).as(format).isBetween(62, 66);
		}
		var clear = new BufferedImage(10, 10, BufferedImage.TYPE_INT_ARGB);
		var shown = ImageIO.read(new ByteArrayInputStream(check(Samples.write("png", clear)).bytes()));
		assertThat(new Color(shown.getRGB(5, 5))).isEqualTo(Color.WHITE);
	}

	@Test
	void aPhotoIsTurnedAsItsCameraSaysAndLosesWhatDescribesIt() throws Exception {
		var picture = new BufferedImage(60, 40, BufferedImage.TYPE_INT_RGB);
		var graphics = picture.createGraphics();
		graphics.setColor(Color.RED);
		graphics.fillRect(0, 0, 20, 40);
		graphics.dispose();
		byte[] plain = Samples.write("jpg", picture);
		// EXIF, little endian, one entry: orientation 6, "turn a quarter clockwise to show".
		byte[] exif = join(ascii("Exif\0\0II*\0"), new byte[] { 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0,
				0, 0, 0, 0, 0 }, ascii("SECRETTITLE"));
		byte[] comment = ascii("SECRETARTIST");
		byte[] sent = join(Arrays.copyOf(plain, 2), segment(0xE1, exif), segment(0xFE, comment),
				Arrays.copyOfRange(plain, 2, plain.length), ascii("SECRET video of a motion photo"));

		var result = check(sent);

		assertNoSecrets(result.bytes());
		assertThat(result.checked().width()).isEqualTo(40);
		assertThat(result.checked().height()).isEqualTo(60);
		var shown = ImageIO.read(new ByteArrayInputStream(result.bytes()));
		assertThat(new Color(shown.getRGB(20, 5)).getRed()).isGreaterThan(200);
		assertThat(new Color(shown.getRGB(20, 50)).getRed()).isLessThan(50);
	}

	private static byte[] segment(int marker, byte[] data) {
		int length = data.length + 2;
		return join(new byte[] { (byte) 0xFF, (byte) marker, (byte) (length >> 8), (byte) length }, data);
	}

	@Test
	void hostileImagesAreRefusedOrCostNoMemory() throws Exception {
		byte[] signature = { (byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10 };
		// Too many pixels, though the file is tiny.
		for (long[] size : new long[][] { { 100_000, 100_000 }, { 0x7FFFFFFFL, 1 }, { 4000, 3001 }, { 0, 5 } }) {
			assertRefused(join(signature, chunk("IHDR", join(int32(size[0]), int32(size[1]), new byte[] { 8, 2, 0, 0, 0 })),
					chunk("IDAT", Samples.zeros(100)), chunk("IEND", new byte[0])));
		}
		// Texts that unpack to 2 GB in all: they never reach the decoder.
		byte[] plain = Samples.image("png", 20, 20, BufferedImage.TYPE_INT_RGB);
		byte[] text = chunk("zTXt", join(ascii("SECRET\0\0"), Samples.zeros(1 << 20)));
		var parts = new byte[2002][];
		parts[0] = Arrays.copyOf(plain, 33);
		Arrays.fill(parts, 1, 2001, text);
		parts[2001] = Arrays.copyOfRange(plain, 33, plain.length);
		var result = assertTimeoutPreemptively(Duration.ofSeconds(20), () -> check(join(parts)));
		assertThat(result.checked().width()).isEqualTo(20);
		assertNoSecrets(result.bytes());

		// A JPEG that claims 65000 by 65000, and one with thousands of scans.
		byte[] photo = Samples.photo();
		int frame = indexOf(photo, 0xC0);
		byte[] huge = photo.clone();
		Arrays.fill(huge, frame + 5, frame + 9, (byte) 0xFD);
		assertRefused(huge);
		int scan = indexOf(photo, 0xDA);
		var scans = new byte[1000][];
		Arrays.fill(scans, Arrays.copyOfRange(photo, scan, photo.length - 2));
		assertRefused(join(Arrays.copyOf(photo, scan), join(scans), new byte[] { (byte) 0xFF, (byte) 0xD9 }));
	}

	@Test
	void aPictureHasOnlySoManyScans() throws Exception {
		var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
		var settings = writer.getDefaultWriteParam();
		settings.setProgressiveMode(ImageWriteParam.MODE_DEFAULT);
		var bytes = new ByteArrayOutputStream();
		try (var out = new MemoryCacheImageOutputStream(bytes)) {
			writer.setOutput(out);
			writer.write(null, new IIOImage(new BufferedImage(40, 30, BufferedImage.TYPE_INT_RGB), null, null),
					settings);
		}
		writer.dispose();
		byte[] progressive = bytes.toByteArray();
		// As libjpeg writes it: ten scans. The last is then sent again and again.
		int last = progressive.length - 2;
		while (!((progressive[last] & 0xFF) == 0xFF && (progressive[last + 1] & 0xFF) == 0xDA)) {
			last--;
		}
		byte[] start = Arrays.copyOf(progressive, progressive.length - 2);
		byte[] scan = Arrays.copyOfRange(progressive, last, progressive.length - 2);
		byte[] end = { (byte) 0xFF, (byte) 0xD9 };
		var more = new byte[11][];
		Arrays.fill(more, scan);

		assertThat(check(join(start, join(Arrays.copyOf(more, 10)), end)).checked().width()).isEqualTo(40);
		assertRefused(join(start, join(more), end));
	}

	private static int indexOf(byte[] jpeg, int marker) {
		for (int i = 0; i < jpeg.length - 1; i++) {
			if ((jpeg[i] & 0xFF) == 0xFF && (jpeg[i + 1] & 0xFF) == marker) {
				return i;
			}
		}
		throw new AssertionError("No marker " + marker);
	}

	@Test
	void everyKindOfMp3TagIsCutOff() throws Exception {
		byte[] sound = frames(10);
		byte[] id3v2 = join(ascii("ID3"), new byte[] { 3, 0, 0, 0, 0, 0, 20 }, ascii("SECRETTITLE123456789"));
		byte[] id3v1 = join(ascii("TAGSECRETTITLE"), new byte[114]);
		byte[] items = ascii("SECRETARTIST".repeat(1000));
		// APEv2: items, then a footer whose size counts them and itself.
		byte[] ape = join(items, ascii("APETAGEX"), little(2000), little(items.length + 32), little(1), little(0),
				new byte[8]);
		byte[] lyrics = join(ascii("LYRICSBEGINSECRETTITLE"), ascii("000022LYRICS200"));
		for (byte[] sent : new byte[][] { join(id3v2, sound, ape, id3v1), join(id3v2, id3v2, sound, lyrics, id3v1),
				join(new byte[500], sound, ascii("SECRET")), join(frames(5), id3v2, frames(5), ape) }) {
			assertThat(check(join(id3v2, sent)).bytes()).isEqualTo(sound);
		}
	}

	private static byte[] little(int value) {
		return new byte[] { (byte) value, (byte) (value >> 8), (byte) (value >> 16), (byte) (value >> 24) };
	}

	@Test
	void mp3SizesThatLieEndInARefusal() {
		assertTimeoutPreemptively(Duration.ofSeconds(5), () -> {
			// Negative as signed bytes, the size that made the prototype loop for ever.
			assertRefused(join(ascii("ID3"), new byte[] { 3, 0, 0, -1, -1, -1, -10 }, frames(10)));
			assertRefused(join(ascii("ID3"), new byte[] { 3, 0, 0, 127, 127, 127, 127 }, frames(10)));
			assertRefused(join(frames(2), ascii("SECRET")));
			// An APE footer that claims to be nothing, or everything.
			for (int size : new int[] { 0, -1, Integer.MAX_VALUE }) {
				check(join(frames(5), ascii("APETAGEX"), little(2000), little(size), little(0), little(-1),
						new byte[8]));
			}
		});
	}

	@Test
	void whatDescribesAVideoIsBlankedWhateverItsName() throws Exception {
		byte[] video = resource("video.mp4");
		byte[] described = join(video, box("free", ascii("SECRETTITLE")), box("skip", ascii("SECRETARTIST")),
				box("uuid", ascii("SECRET")), box("XyZ!", ascii("SECRET")), box("wide", new byte[0]));

		assertNoSecrets(check(described).bytes());
		// What is appended to a whole file without being a box is cut off.
		assertThat(check(join(video, ascii("SECRET trailer"))).bytes()).hasSameSizeAs(video);
		assertRefused(join(video, box("moov", new byte[0])));
		assertRefused(join(video, box("moof", new byte[16])));
	}

	/** Damaged in every way that chance finds: judged quickly, and never a fault of the server. */
	@ParameterizedTest
	@ValueSource(strings = { "video.mp4", "video.mov", "sound.m4a", "sound.mp3", "png", "jpg" })
	void damagedFilesNeverBreakTheChecks(String sample) throws Exception {
		byte[] whole = switch (sample) {
			case "png" -> Samples.image("png", 30, 20, BufferedImage.TYPE_INT_ARGB);
			case "jpg" -> Samples.photo();
			default -> resource(sample);
		};
		var random = new Random(7);
		Path file = folder.resolve("damaged");
		assertTimeoutPreemptively(Duration.ofSeconds(90), () -> {
			for (int round = 0; round < 1500; round++) {
				byte[] damaged = whole.clone();
				for (int i = random.nextInt(8); i >= 0; i--) {
					int at = random.nextInt(damaged.length - 4);
					// Single bytes, and numbers that are sizes where they land.
					byte[] value = random.nextBoolean() ? new byte[] { (byte) random.nextInt() }
							: int32(new long[] { 0, 1, 7, 8, 0x7FFFFFFFL, 0xFFFFFFFFL, damaged.length,
									random.nextInt(damaged.length) }[random.nextInt(8)]);
					System.arraycopy(value, 0, damaged, at, value.length);
				}
				Files.write(file, damaged);
				try {
					MediaFiles.check(file);
				}
				catch (ApiException refused) {
					assertThat(refused.code()).isEqualTo(ErrorCode.UNSUPPORTED_FILE);
				}
			}
		});
	}

	@Test
	void theSendersNameIsCleanedAndNeverRefused() {
		assertThat(MediaService.label("  beach\u0000\u202E.jpg\n ")).isEqualTo("beach.jpg");
		assertThat(MediaService.label("\uD83D\uDE00".repeat(150))).isEqualTo("\uD83D\uDE00".repeat(100));
		assertThat(MediaService.label("A\u030A")).isEqualTo("\u00C5");
		assertThat(MediaService.label(" \u200B ")).isNull();
		assertThat(MediaService.label(null)).isNull();
	}
}
