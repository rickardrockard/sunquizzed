package sunquizzed.game;

import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * The host or a player of one game, who proves to be that one with the token. The host is a
 * {@code Participant} that is not a {@link Player}. Fields that change are guarded by the game's
 * lock.
 */
class Participant {

	final Game game;
	/** Secret: never log it, or send it to anyone else. Null after a restart, until one is asked for. */
	String token;
	/** The hashes of every token that proves to be this one. */
	final Set<String> tokens = new HashSet<>();
	/** The name of the STOMP user. The client sees it, so it is neither the token nor another id. */
	final String key = UUID.randomUUID().toString();
	/** The open connections: a participant can have several, such as two tabs. */
	final Set<String> sessions = new HashSet<>();
	/** The account that this one is, or null for a guest. */
	UUID accountId;
	/** Set once there has been a connection, which shows that the token arrived. */
	boolean hasConnected;
	/** When the participant joined or last lost a connection. */
	Instant lastSeen;

	Participant(Game game, String token, Instant now) {
		this.game = game;
		this.token = token;
		if (token != null) {
			tokens.add(SavedGame.hash(token));
		}
		this.lastSeen = now;
	}
}
