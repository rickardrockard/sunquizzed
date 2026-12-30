package sunquizzed.game;

import java.util.ArrayList;
import java.util.List;

import sunquizzed.error.ErrorCode;

/** A publisher that keeps what would be sent. */
class Recorder implements GamePublisher {

	record Sent(Participant to, String sessionId, GameState state) {
	}

	final List<Sent> states = new ArrayList<>();
	final List<String> refusals = new ArrayList<>();

	@Override
	public synchronized void publish(Participant participant, GameState state) {
		states.add(new Sent(participant, null, state));
	}

	@Override
	public synchronized void publish(Participant participant, String sessionId, GameState state) {
		states.add(new Sent(participant, sessionId, state));
	}

	@Override
	public synchronized void refuse(String sessionId, ErrorCode code) {
		refusals.add(sessionId + " " + code.code());
	}

	synchronized GameState last() {
		return states.getLast().state();
	}

	/** What the participant was sent, oldest first. */
	synchronized List<GameState> to(Participant participant) {
		return states.stream().filter(sent -> sent.to() == participant).map(Sent::state).toList();
	}
}
