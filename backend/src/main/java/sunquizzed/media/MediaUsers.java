package sunquizzed.media;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** Says where files are used. The module that has the questions implements it. */
public interface MediaUsers {

	record Quiz(UUID id, String title) {
	}

	/** The quiz of each of these questions. */
	Map<UUID, Quiz> quizzesOf(Collection<UUID> questionIds);
}
