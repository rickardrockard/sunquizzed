package sunquizzed.media;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;

/**
 * Where the bytes are. A file is first written as a work file, which only the upload knows of, and
 * then stored under its name, which makes it readable by anyone who has the name.
 */
interface MediaStorage {

	/** A new, empty work file. */
	Path newWorkFile() throws IOException;

	/** Makes the work file readable under the name, all at once. */
	void store(Path workFile, String name, Instant now) throws IOException;

	/** Removes a stored or work file, if it is there. */
	void delete(String name) throws IOException;

	/** The bytes that the disk has free. */
	long freeSpace() throws IOException;

	/** The work files that are here. */
	List<WorkFile> workFiles() throws IOException;

	record WorkFile(String name, Instant modified) {
	}
}
