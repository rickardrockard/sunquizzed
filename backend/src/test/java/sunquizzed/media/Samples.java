package sunquizzed.media;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Random;
import java.util.zip.CRC32;
import java.util.zip.DeflaterOutputStream;

import javax.imageio.ImageIO;

/**
 * Files to upload. Those in {@code src/test/resources/media} were made with ffmpeg 8 from test
 * signals, with the title, artist and place that {@link #SECRETS} holds.
 */
public final class Samples {

	public static final String[] SECRETS = { "SECRETTITLE", "SECRETARTIST", "59.3293" };

	private Samples() {
	}

	public static byte[] resource(String name) {
		try (var in = Samples.class.getResourceAsStream("/media/" + name)) {
			return in.readAllBytes();
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	/** An MP3 of silent frames: 128 kbit/s at 44.1 kHz, 417 bytes each. */
	public static byte[] frames(int count) {
		var bytes = new byte[count * 417];
		for (int i = 0; i < count; i++) {
			bytes[i * 417] = (byte) 0xFF;
			bytes[i * 417 + 1] = (byte) 0xFB;
			bytes[i * 417 + 2] = (byte) 0x90;
		}
		return bytes;
	}

	public static byte[] join(byte[]... parts) {
		var out = new ByteArrayOutputStream();
		for (byte[] part : parts) {
			out.writeBytes(part);
		}
		return out.toByteArray();
	}

	public static byte[] ascii(String text) {
		return text.getBytes(StandardCharsets.ISO_8859_1);
	}

	public static byte[] int32(long value) {
		return new byte[] { (byte) (value >> 24), (byte) (value >> 16), (byte) (value >> 8), (byte) value };
	}

	/** An MP4 box. */
	public static byte[] box(String type, byte[] body) {
		return join(int32(body.length + 8), ascii(type), body);
	}

	public static byte[] image(String format, int width, int height, int type) {
		var picture = new BufferedImage(width, height, type);
		var random = new Random(1);
		for (int y = 0; y < height; y++) {
			for (int x = 0; x < width; x++) {
				picture.setRGB(x, y, random.nextInt() | 0xFF000000);
			}
		}
		return write(format, picture);
	}

	public static byte[] write(String format, BufferedImage picture) {
		try {
			var out = new ByteArrayOutputStream();
			ImageIO.write(picture, format, out);
			return out.toByteArray();
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}

	public static byte[] photo() {
		return image("jpg", 40, 30, BufferedImage.TYPE_INT_RGB);
	}

	public static byte[] chunk(String type, byte[] data) {
		var crc = new CRC32();
		crc.update(ascii(type));
		crc.update(data);
		return join(int32(data.length), ascii(type), data, int32(crc.getValue()));
	}

	/** Compressed zeros: a few kilobytes that unpack to {@code length} bytes. */
	public static byte[] zeros(int length) {
		var out = new ByteArrayOutputStream();
		try (var deflate = new DeflaterOutputStream(out)) {
			var block = new byte[65536];
			for (int left = length; left > 0; left -= block.length) {
				deflate.write(block, 0, Math.min(left, block.length));
			}
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
		return out.toByteArray();
	}

	public static Path file(Path folder, byte[] bytes) {
		try {
			Path file = Files.createTempFile(folder, "sample", "");
			Files.write(file, bytes);
			return file;
		}
		catch (IOException failure) {
			throw new UncheckedIOException(failure);
		}
	}
}
