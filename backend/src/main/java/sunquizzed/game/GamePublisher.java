package sunquizzed.game;

import sunquizzed.error.ErrorCode;

/**
 * Sends to the connected clients (ADR 0003). No method waits for a client, and a client that does
 * not read holds up nobody else: see {@link LiveConfiguration}.
 */
interface GamePublisher {

	/** To every connection of the participant. */
	void publish(Participant participant, GameState state);

	/** To one connection of the participant, which has just subscribed. */
	void publish(Participant participant, String sessionId, GameState state);

	/** Ends a connection with an error. */
	void refuse(String sessionId, ErrorCode code);
}
