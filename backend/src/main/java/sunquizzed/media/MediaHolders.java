package sunquizzed.media;

import java.util.Set;

/** Says which files something running holds: they stay, whatever happens to the questions. */
public interface MediaHolders {

	Set<String> heldFiles();
}
