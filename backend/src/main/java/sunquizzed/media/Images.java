package sunquizzed.media;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.color.ColorSpace;
import java.awt.image.BufferedImage;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.locks.ReentrantLock;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;

/**
 * Turns a JPEG or PNG into a new JPEG that holds the picture and nothing else. Only what a decoder
 * needs of the file is given to it: every other segment or chunk is left out before decoding, so
 * that none can unpack to more than memory holds, and nothing that describes the picture survives.
 *
 * <p>One picture is decoded at a time: a decoded one takes up to 8 bytes a pixel, and the process
 * holds every live game.
 */
final class Images {

	static final long MAX_PIXELS = 12_000_000;
	static final int MAX_SIDE = 1600;
	/** "300 kB". */
	static final int MAX_BYTES = 300_000;
	/**
	 * Each scan is a pass over the whole picture. libjpeg writes 10 of a progressive colour JPEG, and
	 * at most 18, for CMYK (ADR 0020).
	 */
	static final int MAX_SCANS = 20;
	private static final byte[] PNG = { (byte) 0x89, 'P', 'N', 'G', '\r', '\n', 0x1A, '\n' };

	/** A picture as it is stored. */
	record Picture(byte[] jpeg, int width, int height) {
	}

	/** What is left of a file for the decoder, and how the picture is to be turned (EXIF, 1-8). */
	private record Stripped(byte[] bytes, int orientation) {
	}

	private static final ReentrantLock DECODING = new ReentrantLock(true);

	private Images() {
	}

	/** Reads the file only once it is this picture's turn, so that those that wait take no memory. */
	static Picture rewrite(Source source) throws IOException {
		DECODING.lock();
		try {
			byte[] file = source.read();
			boolean png = file.length > PNG.length && Arrays.equals(file, 0, PNG.length, PNG, 0, PNG.length);
			Stripped stripped = png ? png(file) : jpeg(file);
			BufferedImage decoded = decode(stripped.bytes(), png ? "png" : "jpeg");
			return encode(turn(shrink(decoded, MAX_SIDE), stripped.orientation()));
		}
		finally {
			DECODING.unlock();
		}
	}

	interface Source {
		byte[] read() throws IOException;
	}

	/** The segments of a JPEG up to its end, without those that only describe it. */
	private static Stripped jpeg(byte[] file) {
		var out = new ByteArrayOutputStream(file.length);
		if (file.length < 4 || u8(file, 0) != 0xFF || u8(file, 1) != 0xD8) {
			throw new UnsupportedFileException();
		}
		out.write(file, 0, 2);
		int at = 2;
		int orientation = 1;
		int scans = 0;
		boolean frame = false;
		while (true) {
			if (at + 2 > file.length || u8(file, at) != 0xFF) {
				throw new UnsupportedFileException();
			}
			int marker = u8(file, at + 1);
			if (marker == 0xFF) {
				at++;
				continue;
			}
			if (marker == 0xD9) {
				// What follows the end, such as the video of a "motion photo", is left out.
				if (!frame || scans == 0) {
					throw new UnsupportedFileException();
				}
				out.write(file, at, 2);
				return new Stripped(out.toByteArray(), orientation);
			}
			if (marker == 0x01 || marker >= 0xD0 && marker <= 0xD8 || at + 4 > file.length) {
				throw new UnsupportedFileException();
			}
			int length = u16(file, at + 2);
			int end = at + 2 + length;
			if (length < 2 || end > file.length) {
				throw new UnsupportedFileException();
			}
			if (marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC) {
				if (frame || length < 8) {
					throw new UnsupportedFileException();
				}
				frame = true;
				checkSize(u16(file, at + 7), u16(file, at + 5));
			}
			if (marker == 0xE1) {
				orientation = orientation(file, at + 4, end);
			}
			// APP0 (JFIF) and APP14 (Adobe) say how the colours are coded; the rest is left out.
			boolean describes = marker >= 0xE1 && marker <= 0xED || marker == 0xEF || marker == 0xFE;
			if (!describes) {
				out.write(file, at, end - at);
			}
			at = end;
			if (marker == 0xDA) {
				if (++scans > MAX_SCANS) {
					throw new UnsupportedFileException();
				}
				// The coded picture follows, up to the next marker.
				while (at + 1 < file.length && !(u8(file, at) == 0xFF && u8(file, at + 1) != 0x00
						&& (u8(file, at + 1) < 0xD0 || u8(file, at + 1) > 0xD7))) {
					at++;
				}
				out.write(file, end, at - end);
			}
		}
	}

	/** The orientation in an EXIF segment, or 1. */
	private static int orientation(byte[] file, int start, int end) {
		if (end - start < 14 || !new String(file, start, 6, StandardCharsets.ISO_8859_1).equals("Exif\0\0")) {
			return 1;
		}
		int tiff = start + 6;
		boolean little = file[tiff] == 'I';
		long directory = tiff + number(file, tiff + 4, 4, little);
		if (directory < tiff || directory + 2 > end) {
			return 1;
		}
		int entries = (int) number(file, (int) directory, 2, little);
		for (int i = 0; i < entries; i++) {
			long entry = directory + 2 + i * 12L;
			if (entry + 12 > end) {
				break;
			}
			if (number(file, (int) entry, 2, little) == 0x0112) {
				int value = (int) number(file, (int) entry + 8, 2, little);
				return value >= 1 && value <= 8 ? value : 1;
			}
		}
		return 1;
	}

	/** The chunks of a PNG that make up the picture. */
	private static Stripped png(byte[] file) {
		var out = new ByteArrayOutputStream(file.length);
		out.write(file, 0, PNG.length);
		int at = PNG.length;
		boolean header = false;
		boolean data = false;
		while (true) {
			if (at + 12 > file.length) {
				throw new UnsupportedFileException();
			}
			long length = number(file, at, 4, false);
			if (length > file.length - at - 12) {
				throw new UnsupportedFileException();
			}
			String type = new String(file, at + 4, 4, StandardCharsets.ISO_8859_1);
			if (!header) {
				if (!type.equals("IHDR") || length != 13) {
					throw new UnsupportedFileException();
				}
				checkSize(number(file, at + 8, 4, false), number(file, at + 12, 4, false));
				header = true;
			}
			else if (type.equals("IHDR") || type.equals("PLTE") && length > 768
					|| type.equals("tRNS") && length > 256) {
				throw new UnsupportedFileException();
			}
			int whole = (int) length + 12;
			if (Arrays.asList("IHDR", "PLTE", "tRNS", "IDAT", "IEND").contains(type)) {
				out.write(file, at, whole);
			}
			data |= type.equals("IDAT");
			if (type.equals("IEND")) {
				if (!data) {
					throw new UnsupportedFileException();
				}
				return new Stripped(out.toByteArray(), 1);
			}
			at += whole;
		}
	}

	private static void checkSize(long width, long height) {
		if (width < 1 || height < 1 || width > MAX_PIXELS || height > MAX_PIXELS || width * height > MAX_PIXELS) {
			throw new UnsupportedFileException();
		}
	}

	private static BufferedImage decode(byte[] bytes, String format) {
		ImageReader reader = ImageIO.getImageReadersByFormatName(format).next();
		try (var in = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
			reader.setInput(in, true, true);
			checkSize(reader.getWidth(0), reader.getHeight(0));
			return reader.read(0);
		}
		catch (IOException | RuntimeException broken) {
			// All in memory: what cannot be read is the file's fault.
			throw new UnsupportedFileException();
		}
		finally {
			reader.dispose();
		}
	}

	/** An RGB picture on white, no side longer than {@code side}. */
	private static BufferedImage shrink(BufferedImage picture, int side) {
		if (picture.getColorModel().getColorSpace().getType() == ColorSpace.TYPE_GRAY) {
			picture = fromGray(picture);
		}
		double scale = Math.min(1, (double) side / Math.max(picture.getWidth(), picture.getHeight()));
		int width = Math.max(1, (int) Math.round(picture.getWidth() * scale));
		int height = Math.max(1, (int) Math.round(picture.getHeight() * scale));
		// In halves first: one large step would skip pixels and leave jagged edges.
		while (picture.getWidth() >= width * 2 && picture.getHeight() >= height * 2) {
			picture = draw(picture, picture.getWidth() / 2, picture.getHeight() / 2);
		}
		return draw(picture, width, height);
	}

	private static BufferedImage draw(BufferedImage picture, int width, int height) {
		var out = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
		var graphics = out.createGraphics();
		graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
		graphics.drawImage(picture, 0, 0, width, height, Color.WHITE, null);
		graphics.dispose();
		return out;
	}

	/** Java takes gray values as linear, and would draw them far too light. */
	private static BufferedImage fromGray(BufferedImage picture) {
		Raster gray = picture.getRaster();
		Raster alpha = picture.getAlphaRaster();
		var out = new BufferedImage(picture.getWidth(), picture.getHeight(), BufferedImage.TYPE_INT_RGB);
		int max = (1 << picture.getColorModel().getComponentSize(0)) - 1;
		for (int y = 0; y < picture.getHeight(); y++) {
			for (int x = 0; x < picture.getWidth(); x++) {
				double value = gray.getSample(x, y, 0) * 255.0 / max;
				if (alpha != null) {
					double covered = (double) alpha.getSample(x, y, 0) / max;
					value = value * covered + 255 * (1 - covered);
				}
				int level = (int) Math.round(value);
				out.setRGB(x, y, level << 16 | level << 8 | level);
			}
		}
		return out;
	}

	/** As the EXIF orientation says that the picture is to be shown. */
	private static BufferedImage turn(BufferedImage picture, int orientation) {
		if (orientation == 1) {
			return picture;
		}
		int width = picture.getWidth();
		int height = picture.getHeight();
		boolean sideways = orientation >= 5;
		var out = new BufferedImage(sideways ? height : width, sideways ? width : height, BufferedImage.TYPE_INT_RGB);
		for (int y = 0; y < height; y++) {
			for (int x = 0; x < width; x++) {
				int rgb = picture.getRGB(x, y);
				switch (orientation) {
					case 2 -> out.setRGB(width - 1 - x, y, rgb);
					case 3 -> out.setRGB(width - 1 - x, height - 1 - y, rgb);
					case 4 -> out.setRGB(x, height - 1 - y, rgb);
					case 5 -> out.setRGB(y, x, rgb);
					case 6 -> out.setRGB(height - 1 - y, x, rgb);
					case 7 -> out.setRGB(height - 1 - y, width - 1 - x, rgb);
					default -> out.setRGB(y, width - 1 - x, rgb);
				}
			}
		}
		return out;
	}

	/** Lowers the quality, and then the size, until it fits. */
	private static Picture encode(BufferedImage picture) throws IOException {
		var writer = ImageIO.getImageWritersByFormatName("jpeg").next();
		try {
			var settings = writer.getDefaultWriteParam();
			settings.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
			while (true) {
				for (float quality : new float[] { 0.85f, 0.75f, 0.65f, 0.5f, 0.35f }) {
					settings.setCompressionQuality(quality);
					var bytes = new ByteArrayOutputStream();
					try (var out = new MemoryCacheImageOutputStream(bytes)) {
						writer.setOutput(out);
						writer.write(null, new IIOImage(picture, null, null), settings);
					}
					if (bytes.size() <= MAX_BYTES) {
						return new Picture(bytes.toByteArray(), picture.getWidth(), picture.getHeight());
					}
				}
				picture = shrink(picture, Math.max(picture.getWidth(), picture.getHeight()) * 4 / 5);
			}
		}
		finally {
			writer.dispose();
		}
	}

	private static int u8(byte[] file, int at) {
		return file[at] & 0xFF;
	}

	private static int u16(byte[] file, int at) {
		return u8(file, at) << 8 | u8(file, at + 1);
	}

	private static long number(byte[] file, int at, int length, boolean little) {
		long value = 0;
		for (int i = 0; i < length; i++) {
			value = value << 8 | u8(file, little ? at + length - 1 - i : at + i);
		}
		return value;
	}
}
