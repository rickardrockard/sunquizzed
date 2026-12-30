package sunquizzed.game;

import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/** Games are played in this instance. {@link GameSaver} keeps a copy of them in the database. */
@Component
class InMemoryGameStore implements GameStore {

	private final Map<String, Game> games = new ConcurrentHashMap<>();
	private final Map<String, Participant> tokens = new ConcurrentHashMap<>();

	@Override
	public boolean add(Game game) {
		if (games.putIfAbsent(game.pin, game) != null) {
			return false;
		}
		addToken(game.host);
		return true;
	}

	@Override
	public void addToken(Participant participant) {
		participant.tokens.forEach(hash -> tokens.put(hash, participant));
	}

	@Override
	public void removeTokens(Participant participant) {
		participant.tokens.forEach(tokens::remove);
	}

	@Override
	public Optional<Game> findByPin(String pin) {
		return Optional.ofNullable(games.get(pin));
	}

	@Override
	public Optional<Participant> findByToken(String token) {
		return Optional.ofNullable(tokens.get(SavedGame.hash(token)));
	}

	@Override
	public void remove(Game game) {
		game.participants().forEach(participant -> participant.tokens.forEach(tokens::remove));
		games.remove(game.pin, game);
	}

	@Override
	public Collection<Game> all() {
		return List.copyOf(games.values());
	}
}
