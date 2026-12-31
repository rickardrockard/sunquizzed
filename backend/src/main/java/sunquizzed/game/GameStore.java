package sunquizzed.game;

import java.util.Collection;
import java.util.Optional;

/** Where the running games are played (ADR 0003). */
interface GameStore {

	/** Adds the game and its host's token. False, and nothing added, if an open game has the PIN. */
	boolean add(Game game);

	/** Makes the participant findable by token. The caller holds the game's lock. */
	void addToken(Participant participant);

	/** Forgets the participant's tokens. The caller holds the game's lock. */
	void removeTokens(Participant participant);

	Optional<Game> findByPin(String pin);

	Optional<Participant> findByToken(String token);

	/** Forgets the game and all of its tokens. The caller holds the game's lock. */
	void remove(Game game);

	Collection<Game> all();
}
