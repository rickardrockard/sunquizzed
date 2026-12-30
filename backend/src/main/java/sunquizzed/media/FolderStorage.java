package sunquizzed.media;

import java.io.IOException;
import java.nio.file.FileStore;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * A plain folder, from which nginx serves the files. It may be a folder that the user also has
 * other things in.
 */
@Component
class FolderStorage implements MediaStorage {

	private static final Logger log = LoggerFactory.getLogger(FolderStorage.class);
	private static final Pattern WORK = Pattern.compile("upload-[0-9]+\\.tmp(\\.sound)?");

	private final Path folder;

	FolderStorage(@Value("${sunquizzed.media.folder}") Path folder) {
		this.folder = folder;
		try {
			Files.createDirectories(folder);
		}
		catch (IOException failure) {
			log.warn("The media folder cannot be made: {}", failure.toString());
		}
		// The application runs without it, but nothing can be uploaded.
		if (!Files.isWritable(folder)) {
			log.warn("Uploads will fail: {} cannot be written to by this application's user. See \"Media files\" "
					+ "in README.md.", folder);
		}
	}

	@Override
	public Path newWorkFile() throws IOException {
		return Files.createTempFile(folder, "upload-", ".tmp");
	}

	@Override
	public void store(Path workFile, String name, Instant now) throws IOException {
		// Readable by nginx, which is another user.
		Files.setPosixFilePermissions(workFile, PosixFilePermissions.fromString("rw-r--r--"));
		Files.setLastModifiedTime(workFile, FileTime.from(now));
		Files.move(workFile, folder.resolve(name), StandardCopyOption.ATOMIC_MOVE);
	}

	@Override
	public void delete(String name) throws IOException {
		Files.deleteIfExists(folder.resolve(name));
	}

	@Override
	public long freeSpace() throws IOException {
		FileStore store = Files.getFileStore(folder);
		return store.getUsableSpace();
	}

	@Override
	public List<WorkFile> workFiles() throws IOException {
		var found = new ArrayList<WorkFile>();
		if (!Files.isDirectory(folder)) {
			return found;
		}
		try (var files = Files.newDirectoryStream(folder, "upload-*")) {
			for (Path file : files) {
				String name = file.getFileName().toString();
				if (!WORK.matcher(name).matches()) {
					continue;
				}
				try {
					var attributes = Files.readAttributes(file, BasicFileAttributes.class);
					found.add(new WorkFile(name, attributes.lastModifiedTime().toInstant()));
				}
				catch (NoSuchFileException gone) {
					// Stored or removed while the folder was read.
				}
			}
		}
		return found;
	}
}
