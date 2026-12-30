package sunquizzed.result;

import java.util.UUID;

/** The module's public service for games that are over. */
public interface GameResults {

	/**
	 * Takes a game to be saved. It returns at once and does not fail: the saving happens on another
	 * thread, and is retried until it succeeds or the application stops. Saving a game with an id
	 * that is saved already has no effect.
	 */
	void save(FinishedGame game);

	/** Whether the game still waits to be saved. */
	default boolean isPending(UUID gameId) {
		return false;
	}
}
