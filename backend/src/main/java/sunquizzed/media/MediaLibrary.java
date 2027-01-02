package sunquizzed.media;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.flag.Flags;

/** The module's public service: the files that questions use. */
@Service
public class MediaLibrary {

	/** The names that this module gives files. */
	private static final Pattern NAME = Pattern
			.compile("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(jpg|mp3|m4a|mp4)");

	private final MediaRepository repository;
	private final List<MediaHolders> holders;
	private final Flags flags;
	/**
	 * Read while something takes hold of files, and written while files are removed, so that none is
	 * removed between being read and being held.
	 */
	private final ReentrantReadWriteLock removal = new ReentrantReadWriteLock(true);

	MediaLibrary(MediaRepository repository, List<MediaHolders> holders, Flags flags) {
		this.flags = flags;
		this.repository = repository;
		this.holders = holders;
	}

	/**
	 * Runs what reads the files of a quiz and makes a {@link MediaHolders} hold them. No file is
	 * removed meanwhile.
	 */
	public <T> T holding(Supplier<T> action) {
		removal.readLock().lock();
		try {
			return action.get();
		}
		finally {
			removal.readLock().unlock();
		}
	}

	/** Runs what removes files, while nothing is taking hold of any. */
	<T> T removing(Supplier<T> action) {
		removal.writeLock().lock();
		try {
			return action.get();
		}
		finally {
			removal.writeLock().unlock();
		}
	}

	/** The files that are held now. */
	Set<String> held() {
		return holders.stream().flatMap(holder -> holder.heldFiles().stream()).collect(Collectors.toSet());
	}

	static boolean isName(String text) {
		return NAME.matcher(text).matches();
	}

	/** A file as its owner and the administrator see it. */
	@JsonInclude(JsonInclude.Include.NON_NULL)
	public record MediaFile(String file, String name, long bytes, Integer width, Integer height, boolean inUse,
			List<MediaUsers.Quiz> quizzes) {
	}

	/** @param width of an image, else null, and so for {@code height} */
	public record Size(Integer width, Integer height) {
	}

	/**
	 * Takes the locks for all of a question's files at once. Call it before {@link #find}, so that
	 * the order in which a question names its files does not matter.
	 *
	 * @param names as a client sent them
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public void lock(Collection<String> names, UUID owner) {
		if (owner != null) {
			repository.lockAll(names.stream().filter(MediaLibrary::isName).toList(), owner);
		}
	}

	/**
	 * The file of this name, if it is the owner's, or a flag's, which is anyone's to use and never
	 * deleted. An owner's file cannot be deleted before the transaction ends.
	 *
	 * @param owner the account that asks, or null for a guest, who has no files
	 * @param name as a client sent it
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public Optional<Size> find(String name, UUID owner) {
		Flags.Flag flag = flags.of(name);
		if (flag != null) {
			return Optional.of(new Size(flag.width(), flag.height()));
		}
		return owner == null || !isName(name) ? Optional.empty() : repository.lockForUse(name, owner);
	}

	/**
	 * Records that a question uses these files and no others. A flag is nobody's file, so its use is
	 * not recorded.
	 *
	 * @param names of files that {@link #find} has found in this transaction
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public void setUses(UUID questionId, Collection<String> names) {
		repository.setUses(questionId, names.stream().filter(name -> flags.of(name) == null).toList());
	}

	/**
	 * Call before questions are deleted, alone or with their quiz. A file that only they use goes
	 * with them, once no running game holds it.
	 */
	@Transactional(propagation = Propagation.MANDATORY)
	public void release(Collection<UUID> questionIds) {
		repository.release(questionIds);
	}
}
