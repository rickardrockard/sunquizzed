package sunquizzed.game;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Base64;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaHolders;
import sunquizzed.questiontype.Answer;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Tally;
import sunquizzed.questiontype.Timing;
import sunquizzed.questiontype.Verdict;
import sunquizzed.quiz.QuizCopy;
import sunquizzed.result.FinishedGame;
import sunquizzed.result.GameResults;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * Runs the live games. Each change of a game, and the sending of what it changed, happens while
 * holding the game's lock. Nothing done under the lock waits for the database or for a client.
 *
 * <p>A question is first shown without its options, for its reading time, unless that is zero or the
 * question has no time limit. Only
 * {@link #tick} ends the reading: a request never shows the options, so none can use them early.
 *
 * <p>The lock puts what happens at the same instant in some order. A question is closed by
 * {@link #closeIfDue}, which every operation that could be affected calls, so that it closes once,
 * however many reasons there are, and a late request finds it closed.
 */
@Service
class GameService implements MediaHolders {

	private static final Logger log = LoggerFactory.getLogger(GameService.class);

	static final int MAX_PLAYERS = 200;
	/**
	 * Joins that a game takes in all, those of removed players too, but not of those removed before
	 * they had connected (ADR 0020).
	 */
	static final int MAX_JOINS = 1000;
	/** Unfinished games that one account may host at once (ADR 0020). */
	static final int MAX_GAMES_PER_HOST = 10;
	/** Finished games of one account that are still kept when it opens another (ADR 0020). */
	static final int MAX_FINISHED_GAMES_PER_HOST = 10;
	/** Live connections that one token may have open at once (ADR 0020). */
	static final int MAX_CONNECTIONS_PER_TOKEN = 10;
	/** A player who has not connected by then gives the place back (ADR 0020). */
	static final Duration TIME_TO_CONNECT = Duration.ofSeconds(30);
	static final Duration PLAYER_GRACE = Duration.ofSeconds(10);
	static final Duration HOST_ABSENCE = Duration.ofMinutes(30);
	static final Duration MAX_AGE = Duration.ofHours(24);
	/** Added to the time limit for the delay of the network. */
	static final Duration CLOSING_DELAY = Duration.ofSeconds(1);

	private final GameStore store;
	private final GamePublisher publisher;
	private final PinThrottle throttle;
	private final Clock clock;
	private final QuestionTypes types;
	private final Supplier<String> pins;
	private final GameResults results;
	private final SecureRandom random = new SecureRandom();
	private final JoinThrottle newPlayers;
	private final GameSizes.Bounds bounds;
	/** Who each open connection belongs to. */
	private final Map<String, Participant> connections = new ConcurrentHashMap<>();

	@Autowired
	GameService(GameStore store, GamePublisher publisher, PinThrottle throttle, Clock clock, QuestionTypes types,
			GameResults results, @Value("${sunquizzed.joins-per-address-per-minute}") int joinsPerAddress) {
		this(store, publisher, throttle, clock, types, results, randomPins(), GameSizes.Bounds.DEFAULT,
				joinsPerAddress);
	}

	GameService(GameStore store, GamePublisher publisher, PinThrottle throttle, Clock clock, QuestionTypes types,
			GameResults results) {
		this(store, publisher, throttle, clock, types, results, randomPins());
	}

	GameService(GameStore store, GamePublisher publisher, PinThrottle throttle, Clock clock, QuestionTypes types,
			GameResults results, Supplier<String> pins) {
		this(store, publisher, throttle, clock, types, results, pins, GameSizes.Bounds.DEFAULT);
	}

	GameService(GameStore store, GamePublisher publisher, PinThrottle throttle, Clock clock, QuestionTypes types,
			GameResults results, Supplier<String> pins, GameSizes.Bounds bounds) {
		this(store, publisher, throttle, clock, types, results, pins, bounds, JoinThrottle.LIMIT);
	}

	GameService(GameStore store, GamePublisher publisher, PinThrottle throttle, Clock clock, QuestionTypes types,
			GameResults results, Supplier<String> pins, GameSizes.Bounds bounds, int joinsPerAddress) {
		this.newPlayers = new JoinThrottle(clock, joinsPerAddress);
		this.bounds = bounds;
		this.results = results;
		this.store = store;
		this.publisher = publisher;
		this.throttle = throttle;
		this.clock = clock;
		this.types = types;
		this.pins = pins;
	}

	private static Supplier<String> randomPins() {
		var random = new SecureRandom();
		return () -> String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
	}

	/** Opens a game of a guest host. */
	Game create(QuizCopy quiz) {
		return create(quiz, null);
	}

	/**
	 * Opens a game. The host is the one who holds the returned game's host token.
	 *
	 * @param account of the host, or null for a guest
	 * @throws ApiException {@code too_many_games} if the account hosts as many as it may,
	 * {@code quiz_too_large} or {@code server_full}, see {@link #makeRoom}
	 */
	synchronized Game create(QuizCopy quiz, UUID account) {
		// One at a time, so that many at once cannot pass the limit together.
		if (account != null && unfinishedGamesHostedBy(account) >= MAX_GAMES_PER_HOST) {
			throw new ApiException(ErrorCode.TOO_MANY_GAMES);
		}
		long size = GameSizes.of(quiz, types, MAX_PLAYERS);
		makeRoom(size, account);
		String token = newToken();
		while (true) {
			var game = new Game(pins.get(), quiz, token, clock.instant());
			game.host.accountId = account;
			game.size = size;
			if (store.add(game)) {
				return game;
			}
		}
	}

	/** A trial, and who plays it. */
	record Trial(Game game, Player player) {
	}

	/**
	 * Opens a trial with its one player in it. It ends the account's earlier one.
	 *
	 * @param name of the account, which the player gets as much of as a nickname holds
	 */
	synchronized Trial createTrial(QuizCopy quiz, UUID account, String name) {
		for (Game earlier : store.all()) {
			if (earlier.trial && account.equals(earlier.host.accountId)) {
				earlier.lock.lock();
				try {
					if (!earlier.ended) {
						end(earlier);
					}
				}
				finally {
					earlier.lock.unlock();
				}
			}
		}
		long size = GameSizes.of(quiz, types, 1);
		makeRoom(size, account);
		String token = newToken();
		while (true) {
			var game = new Game(pins.get(), quiz, token, clock.instant());
			game.host.accountId = account;
			game.size = size;
			game.trial = true;
			// Held before anyone can find the game, which is whole when they do.
			game.lock.lock();
			try {
				var player = new Player(game, newToken(), clock.instant(), Nicknames.shortened(name));
				if (!store.add(game)) {
					continue;
				}
				game.everyone.add(player);
				game.players.put(player.id, player);
				store.addToken(player);
				return new Trial(game, player);
			}
			finally {
				game.lock.unlock();
			}
		}
	}

	private long unfinishedGamesHostedBy(UUID account) {
		return store.all().stream().filter(game -> !game.trial && account.equals(game.host.accountId)).filter(game -> {
			game.lock.lock();
			try {
				return !game.ended && game.phase != GameState.Phase.FINISHED;
			}
			finally {
				game.lock.unlock();
			}
		}).count();
	}

	/**
	 * Keeps the games that are held within the bounds: ends the account's oldest finished games, as
	 * if their time was up, for they would otherwise pile up; and then, if all games together need
	 * the room, the oldest finished ones of anyone. One whose results are still on their way to the
	 * history stays.
	 *
	 * @param size of the game that is about to be added
	 * @throws ApiException {@code quiz_too_large} for a game that would not fit on its own,
	 * {@code too_many_games} or {@code server_full} if the account's games, or all, leave no room
	 */
	private void makeRoom(long size, UUID account) {
		if (size > Math.min(bounds.perHost(), bounds.inAll())) {
			throw new ApiException(ErrorCode.QUIZ_TOO_LARGE);
		}
		if (account != null) {
			var finished = finishedGames(game -> !game.trial && account.equals(game.host.accountId));
			int tooMany = finished.size() - MAX_FINISHED_GAMES_PER_HOST;
			for (Game game : finished) {
				if (tooMany-- > 0 || held(account) + size > bounds.perHost()) {
					endFinished(game);
				}
			}
			if (held(account) + size > bounds.perHost()) {
				throw new ApiException(ErrorCode.TOO_MANY_GAMES);
			}
		}
		if (held(null) + size > bounds.inAll()) {
			for (Game game : finishedGames(game -> true)) {
				if (held(null) + size > bounds.inAll()) {
					endFinished(game);
				}
			}
			if (held(null) + size > bounds.inAll()) {
				throw new ApiException(ErrorCode.SERVER_FULL);
			}
		}
	}

	/** The sizes of the account's games, or of all for null. A size never changes. */
	private long held(UUID account) {
		return store.all()
				.stream()
				.filter(game -> account == null || account.equals(game.host.accountId))
				.mapToLong(game -> game.size)
				.sum();
	}

	/** The oldest first. */
	private List<Game> finishedGames(Predicate<Game> among) {
		return store.all().stream().filter(among).filter(game -> {
			game.lock.lock();
			try {
				return !game.ended && game.phase == GameState.Phase.FINISHED;
			}
			finally {
				game.lock.unlock();
			}
			// A finished game's time does not change.
		}).sorted(Comparator.comparing((Game game) -> game.finishedAt)).toList();
	}

	private void endFinished(Game game) {
		game.lock.lock();
		try {
			// The ticker may have ended it meanwhile.
			if (!game.ended && !results.isPending(game.id)) {
				end(game);
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/** Joins as a guest, and returns the token. */
	String join(String pin, UUID joinId, String sentNickname, String address) {
		return join(pin, joinId, sentNickname, address, null).token;
	}

	/**
	 * Returns the new player, or the one that there already is for this join or this account.
	 *
	 * @param address of the client, for counting wrong PINs
	 * @param account to join as, or null to join as a guest
	 */
	Player join(String pin, UUID joinId, String sentNickname, String address, UUID account) {
		// A trial's PIN is as unknown as one that no game has.
		Game game = throttle.lookUp(address, () -> store.findByPin(pin).filter(found -> !found.trial));
		game.lock.lock();
		try {
			requireRunning(game);
			String joinHash = SavedGame.hash(joinId.toString());
			// First, so that a retry after a lost response is not refused for its own nickname.
			Player earlier = game.joins.get(joinHash);
			if (earlier != null && (account == null || account.equals(earlier.accountId))) {
				requireNotRemoved(earlier);
				return withToken(earlier);
			}
			Player own = account == null ? null : game.playerOf(account);
			// A guest's join that is now the account's: a lost response, then a login.
			if (earlier != null && earlier.accountId == null) {
				requireNotRemoved(earlier);
				if (own == null) {
					earlier.accountId = account;
					game.unsaved = true;
					return withToken(earlier);
				}
				game.joins.put(joinHash, own);
				game.unsaved = true;
				// Nobody ever had the guest's token, so that place would only be in the way.
				if (!earlier.hasConnected) {
					remove(game, earlier);
				}
				return withToken(own);
			}
			if (own != null) {
				// Only for a retry, which the account finds its place without. Each new id would
				// otherwise make the saved game larger, without end.
				if (game.joins.size() < MAX_JOINS) {
					game.joins.put(joinHash, own);
					game.unsaved = true;
				}
				return withToken(own);
			}
			String nickname = Nicknames.check(sentNickname);
			if (game.phase == GameState.Phase.FINISHED) {
				throw new ApiException(ErrorCode.GAME_FINISHED);
			}
			// After those who are in already, who come back as before.
			if (game.locked) {
				throw new ApiException(ErrorCode.GAME_LOCKED);
			}
			// Removed players are saved with the game, so joining and being removed must end too.
			if (game.players.size() >= MAX_PLAYERS
					|| game.everyone.stream().filter(p -> !p.removed || p.hasConnected).count() >= MAX_JOINS) {
				throw new ApiException(ErrorCode.GAME_FULL);
			}
			String wanted = TextChecks.caseless(nickname);
			if (game.players.values().stream().anyMatch(p -> TextChecks.caseless(p.nickname).equals(wanted))) {
				throw new ApiException(ErrorCode.NICKNAME_TAKEN);
			}
			newPlayers.count(address);
			var player = new Player(game, newToken(), clock.instant(), nickname);
			player.accountId = account;
			game.joins.put(joinHash, player);
			game.everyone.add(player);
			game.players.put(player.id, player);
			store.addToken(player);
			changed(game);
			return player;
		}
		finally {
			game.lock.unlock();
		}
	}

	/**
	 * A game that an account is in, with what it takes to go on with it.
	 *
	 * @param role {@code host} or {@code player}
	 */
	record RunningGame(String pin, String role, String token, String quizTitle) {
	}

	/** The games that the account hosts or plays in and that are not over, the newest first. */
	List<RunningGame> gamesOf(UUID account) {
		var found = new ArrayList<RunningGame>();
		for (Game game : store.all().stream().sorted(Comparator.comparing((Game game) -> game.createdAt).reversed())
				.toList()) {
			game.lock.lock();
			try {
				if (game.trial || game.ended || game.phase == GameState.Phase.FINISHED) {
					continue;
				}
				if (account.equals(game.host.accountId)) {
					found.add(new RunningGame(game.pin, "host", withToken(game.host).token, game.quiz.title()));
				}
				Player player = game.playerOf(account);
				if (player != null) {
					found.add(new RunningGame(game.pin, "player", withToken(player).token, game.quiz.title()));
				}
			}
			finally {
				game.lock.unlock();
			}
		}
		return found;
	}

	/** The files of the games that are not over: a finished one shows no question. */
	@Override
	public Set<String> heldFiles() {
		var held = new HashSet<String>();
		for (Game game : store.all()) {
			game.lock.lock();
			try {
				if (game.ended || game.phase == GameState.Phase.FINISHED) {
					continue;
				}
				held.addAll(game.quiz.files(types.asks()));
			}
			finally {
				game.lock.unlock();
			}
		}
		return held;
	}

	/** How many games are not over, and how many players are in them. */
	record Running(int games, int players) {
	}

	Running running() {
		int games = 0;
		int players = 0;
		for (Game game : store.all()) {
			game.lock.lock();
			try {
				if (!game.trial && !game.ended && game.phase != GameState.Phase.FINISHED) {
					games++;
					players += game.players.size();
				}
			}
			finally {
				game.lock.unlock();
			}
		}
		return new Running(games, players);
	}

	/** The open WebSocket connections that a host or a player has been accepted on. */
	int liveConnections() {
		return (int) connections.values().stream().filter(participant -> !participant.game.trial).count();
	}

	/** Locks the game against new players, or opens it again. Those in it are not affected. */
	void lock(String pin, String token, boolean locked) {
		Participant caller = identify(pin, token);
		Game game = caller.game;
		game.lock.lock();
		try {
			requireHost(caller);
			if (game.locked != locked) {
				game.locked = locked;
				game.unsaved = true;
				changedForHost(game);
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/** Removes a player for good. Nothing happens if the player is not in the game. */
	void removePlayer(String pin, String token, UUID playerId) {
		Participant caller = identify(pin, token);
		Game game = caller.game;
		game.lock.lock();
		try {
			requireHost(caller);
			Player player = game.players.get(playerId);
			if (player != null) {
				remove(game, player);
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/** The caller holds the lock. */
	private void remove(Game game, Player player) {
		game.players.remove(player.id);
		player.removed = true;
		// Nothing asks for a removed player's answers again, and they are not to pile up.
		player.answers.clear();
		player.results.clear();
		player.result = null;
		player.draft = null;
		disconnect(player, ErrorCode.PLAYER_REMOVED);
		if (!player.hasConnected) {
			forgetOldRemoved(game);
		}
		closeIfDue(game, clock.instant());
		changed(game);
	}

	/**
	 * Of those removed before they had connected, only the latest are remembered, so that they can
	 * be told. The rest are forgotten, as they count towards no limit. The caller holds the lock.
	 */
	private void forgetOldRemoved(Game game) {
		List<Player> never = game.everyone.stream().filter(p -> p.removed && !p.hasConnected).toList();
		never.subList(0, Math.max(0, never.size() - MAX_PLAYERS)).forEach(player -> forget(game, player));
	}

	/** As if the player had never joined. The caller holds the lock. */
	private void forget(Game game, Player player) {
		game.players.remove(player.id);
		game.everyone.remove(player);
		game.joins.values().removeIf(each -> each == player);
		store.removeTokens(player);
		game.unsaved = true;
	}

	/**
	 * Gives back the places of those who have not connected in time: their token and join are then
	 * unknown, and they can join again. The caller holds the lock. Returns whether there were any.
	 */
	private boolean releaseUnconnected(Game game, Instant now) {
		if (game.trial || game.phase == GameState.Phase.FINISHED) {
			return false;
		}
		List<Player> gone = game.players.values()
				.stream()
				.filter(player -> !player.hasConnected && player.answers.isEmpty() && player.draft == null
						&& !now.isBefore(player.lastSeen.plus(TIME_TO_CONNECT)))
				.toList();
		gone.forEach(player -> forget(game, player));
		return !gone.isEmpty();
	}

	/**
	 * Takes the step that follows the named state.
	 *
	 * @throws ApiException {@code game_moved_on} unless the game is in that state, or
	 * {@code no_players} at the start
	 */
	void advance(String pin, String token, GameState.Phase from, int questionNumber) {
		advance(pin, token, from, questionNumber, null);
	}

	/** As {@link #advance(String, String, GameState.Phase, int)}, from a question with clues. */
	void advance(String pin, String token, GameState.Phase from, int questionNumber, Integer step) {
		advance(pin, token, from, questionNumber, step, null);
	}

	/**
	 * As {@link #advance(String, String, GameState.Phase, int)}.
	 *
	 * @param step the one that is shown, which an open question with clues takes, so that a press
	 * that arrives twice moves one step; null if it was left out
	 * @param page likewise the info page that is shown, which leaving a page takes
	 */
	void advance(String pin, String token, GameState.Phase from, int questionNumber, Integer step, Integer page) {
		Participant caller = identify(pin, token);
		Game game = caller.game;
		game.lock.lock();
		try {
			requireHost(caller);
			Instant now = clock.instant();
			if (closeIfDue(game, now)) {
				changed(game);
			}
			if (game.phase != from || game.questionNumber != questionNumber) {
				throw new ApiException(ErrorCode.GAME_MOVED_ON);
			}
			if (game.phase == GameState.Phase.QUESTION_OPEN) {
				if (step == null && game.question().steps(types) > 1) {
					throw new ValidationFailedException(List.of(FieldError.required("/step")));
				}
				if (step != null && step != game.step) {
					throw new ApiException(ErrorCode.GAME_MOVED_ON);
				}
			}
			if (game.phase == GameState.Phase.PAGE) {
				if (page == null) {
					throw new ValidationFailedException(List.of(FieldError.required("/page")));
				}
				if (page != game.page) {
					throw new ApiException(ErrorCode.GAME_MOVED_ON);
				}
			}
			switch (game.phase) {
				case LOBBY -> {
					if (game.players.isEmpty()) {
						throw new ApiException(ErrorCode.NO_PLAYERS);
					}
					goOn(game, now);
					log.info("Game {} started with {} players", game.id, game.players.size());
				}
				// Only time ends the reading, so that a press meant to go on cannot cut it short.
				case QUESTION_READING -> throw new ApiException(ErrorCode.GAME_MOVED_ON);
				case QUESTION_OPEN -> {
					if (game.step < game.question().steps(types)) {
						showStep(game, game.step + 1, now);
					}
					else {
						close(game);
					}
				}
				case QUESTION_CLOSED -> {
					// A player of the question has no result only while the host has not ruled.
					if (game.players.values().stream().anyMatch(p -> p.playing() && p.result == null)) {
						throw new ApiException(ErrorCode.ANSWERS_WAITING);
					}
					if (questionNumber < game.questions.size()) {
						game.phase = GameState.Phase.LEADERBOARD;
					}
					else {
						goOn(game, now);
					}
				}
				case LEADERBOARD, PAGE -> goOn(game, now);
				case FINISHED -> throw new ApiException(ErrorCode.GAME_MOVED_ON);
			}
			changed(game);
		}
		finally {
			game.lock.unlock();
		}
	}

	/** The host's verdict on every answer with this key. */
	record Ruling(String ask, String key, boolean correct) {
	}

	/**
	 * Takes the host's rulings on the answers to the current question, from its opening through its
	 * leaderboard. The last ruling on a key counts; keys that no answer has are ignored.
	 *
	 * @throws ApiException {@code game_moved_on} at any other time
	 */
	void rule(String pin, String token, int questionNumber, List<Ruling> rulings) {
		Participant caller = identify(pin, token);
		Game game = caller.game;
		game.lock.lock();
		try {
			requireHost(caller);
			if (closeIfDue(game, clock.instant())) {
				changed(game);
			}
			boolean current = game.questionNumber == questionNumber && switch (game.phase) {
				case QUESTION_OPEN, QUESTION_CLOSED, LEADERBOARD -> true;
				case LOBBY, QUESTION_READING, PAGE, FINISHED -> false;
			};
			if (!current) {
				throw new ApiException(ErrorCode.GAME_MOVED_ON);
			}
			Set<String> sent = game.players.values()
					.stream()
					.map(player -> player.answers.get(questionNumber))
					.filter(Objects::nonNull)
					.flatMap(answer -> LiveQuestion.keys(answer.key()))
					.collect(Collectors.toSet());
			boolean changes = false;
			for (Ruling ruling : rulings) {
				// In a design, the same text in two fields is ruled on for each.
				String key = ruling.ask() + ":" + ruling.key();
				if (sent.contains(key)) {
					changes |= !Boolean.valueOf(ruling.correct()).equals(game.rulings.put(key, ruling.correct()));
				}
			}
			if (!changes) {
				return;
			}
			if (game.phase == GameState.Phase.QUESTION_OPEN) {
				// Judged when the question closes. Players must not learn of it before.
				changedForHost(game);
			}
			else {
				give(game, judge(game));
				changed(game);
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/** Ends the game from any state; an open question then gives no points. */
	void finish(String pin, String token) {
		Participant caller = identify(pin, token);
		Game game = caller.game;
		game.lock.lock();
		try {
			requireHost(caller);
			// A question whose time is up gives its points, even if the ticker has not seen it yet.
			try {
				closeIfDue(game, clock.instant());
			}
			catch (RuntimeException failure) {
				// The host can always end a game, also one whose question cannot be judged.
				report(game, failure);
			}
			if (game.phase != GameState.Phase.FINISHED) {
				finished(game, clock.instant());
				changed(game);
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/**
	 * Takes a player's answer, which is timed by its arrival here. The same answer to the same
	 * question is accepted again, whatever has happened since.
	 *
	 * @param sent the answer as the player sent it, or null if it was left out
	 */
	void answer(String pin, String token, int questionNumber, JsonNode sent) {
		// Before the lock, so that waiting for others costs no points.
		Instant arrived = clock.instant();
		Participant caller = identify(pin, token);
		Game game = caller.game;
		// Also before the lock: the options may be shown while this answer waits for it.
		int optionsShownFor = game.optionsShownFor;
		// And the next step, which is not the one that the answer arrived at.
		int shownStep = game.step;
		game.lock.lock();
		try {
			requireRunning(game);
			if (!(caller instanceof Player player)) {
				throw new ApiException(ErrorCode.NOT_ALLOWED);
			}
			requireNotRemoved(player);
			boolean movedMeanwhile = game.step != shownStep;
			if (closeIfDue(game, arrived)) {
				changed(game);
			}
			int step = movedMeanwhile ? Math.min(shownStep, game.step) : game.step;
			accept(game, player, questionNumber, sent, arrived, optionsShownFor, step);
		}
		finally {
			game.lock.unlock();
		}
	}

	private void accept(Game game, Player player, int questionNumber, JsonNode sent, Instant arrived,
			int optionsShownFor, int step) {
		Player.Submitted stored = player.answers.get(questionNumber);
		if (stored != null) {
			// Null for an invalid answer, which is then another one than the stored.
			LiveQuestion question = game.questions.get(questionNumber - 1);
			JsonNode value = question.checkAnswer(types, sent, new ArrayList<>());
			if (value != null && question.same(types, stored, value)) {
				return;
			}
			// On an info page, the latest question is over.
			boolean onPage = game.phase == GameState.Phase.PAGE && questionNumber == game.questionNumber;
			throw new ApiException(onPage ? ErrorCode.QUESTION_CLOSED : ErrorCode.ALREADY_ANSWERED);
		}
		// The last test is for an answer that arrived before the options were shown and then waited
		// for the lock.
		if (game.phase != GameState.Phase.QUESTION_OPEN || game.questionNumber != questionNumber
				|| optionsShownFor < questionNumber) {
			throw new ApiException(ErrorCode.QUESTION_CLOSED);
		}
		if (!player.playing()) {
			throw new ApiException(ErrorCode.NOT_PLAYING);
		}
		var errors = new ArrayList<FieldError>();
		JsonNode value = game.question().checkAnswer(types, sent, errors);
		ValidationFailedException.throwIfAny(errors);
		keep(game, player, value, elapsed(game, arrived), step, null);
		if (closeIfDue(game, arrived)) {
			changed(game);
			return;
		}
		// Only this player and the host see the answer. The host is told by the next tick: many
		// players answer at once, and the host's state holds all of them.
		game.revision++;
		game.hostBehind = true;
		if (!player.sessions.isEmpty()) {
			publisher.publish(player, views(game, arrived).of(player));
		}
	}

	/**
	 * Takes what a player has filled in so far, which is the answer if none has been sent when the
	 * question closes, timed as one sent then. The last one counts, and nothing is sent to anyone
	 * for it.
	 */
	void draft(String pin, String token, int questionNumber, JsonNode sent) {
		// Before the lock, as for an answer.
		Instant arrived = clock.instant();
		Participant caller = identify(pin, token);
		Game game = caller.game;
		int optionsShownFor = game.optionsShownFor;
		game.lock.lock();
		try {
			requireRunning(game);
			if (!(caller instanceof Player player)) {
				throw new ApiException(ErrorCode.NOT_ALLOWED);
			}
			requireNotRemoved(player);
			if (closeIfDue(game, arrived)) {
				changed(game);
			}
			if (game.phase == GameState.Phase.PAGE) {
				throw new ApiException(ErrorCode.QUESTION_CLOSED);
			}
			if (player.answers.containsKey(questionNumber)) {
				throw new ApiException(ErrorCode.ALREADY_ANSWERED);
			}
			if (game.phase != GameState.Phase.QUESTION_OPEN || game.questionNumber != questionNumber
					|| optionsShownFor < questionNumber) {
				throw new ApiException(ErrorCode.QUESTION_CLOSED);
			}
			if (!player.playing()) {
				throw new ApiException(ErrorCode.NOT_PLAYING);
			}
			var errors = new ArrayList<FieldError>();
			JsonNode value = types.asks().checkDraft(game.question().design(), sent, errors);
			ValidationFailedException.throwIfAny(errors);
			player.draft = value.isEmpty() ? null : new Player.Draft(questionNumber, value);
		}
		finally {
			game.lock.unlock();
		}
	}

	private static Duration elapsed(Game game, Instant arrived) {
		Duration elapsed = Duration.between(game.openedAt, arrived);
		// Negative if the server's clock has been set back since the options were shown.
		return elapsed.isNegative() ? Duration.ZERO : elapsed;
	}

	/** Stores the answer to the current question. */
	private void keep(Game game, Player player, JsonNode value, Duration elapsed, int step, Boolean fromDraft) {
		String key = game.question().key(types, value);
		player.answers.put(game.questionNumber,
				new Player.Submitted(value, elapsed, key, step > 1 ? step : null, fromDraft));
		LiveQuestion.keys(key).forEach(each -> game.distinctAnswers.putIfAbsent(each, value));
	}

	/**
	 * Takes the game on to the next info page at this place, and without one to the next question,
	 * or to the end.
	 */
	private void goOn(Game game, Instant now) {
		if (game.pageIsNext()) {
			// No clock, and what the latest question gave stays until the next one opens.
			game.phase = GameState.Phase.PAGE;
			game.page++;
		}
		else if (game.questionNumber < game.questions.size()) {
			open(game, game.questionNumber + 1, now);
		}
		else {
			finished(game, now);
		}
	}

	private void open(Game game, int questionNumber, Instant now) {
		game.questionNumber = questionNumber;
		game.page = 0;
		game.players.values().forEach(player -> player.result = null);
		game.distinctAnswers.clear();
		game.earlierRulings = Map.copyOf(game.rulings);
		game.rulings.clear();
		// Without a time limit there is no clock to get ready for.
		if (game.question().isRead(types)) {
			game.phase = GameState.Phase.QUESTION_READING;
			game.readingSince = now;
		}
		else {
			showOptions(game, now);
		}
	}

	private void showOptions(Game game, Instant now) {
		game.phase = GameState.Phase.QUESTION_OPEN;
		game.openedAt = now;
		// Before the number: who reads the number then reads a step of this question.
		showStep(game, 1, now);
		game.optionsShownFor = game.questionNumber;
	}

	private static void showStep(Game game, int step, Instant now) {
		game.step = step;
		game.stepOpenedAt = now;
	}

	/** Shows the options and starts the clock if the question has been read for long enough. */
	private boolean showOptionsIfDue(Game game, Instant now) {
		if (game.phase != GameState.Phase.QUESTION_READING || now.isBefore(game.readingSince.plus(game.question().readingTime()))) {
			return false;
		}
		// Timed from now, not from when the reading was due to end: nobody had the options before.
		showOptions(game, now);
		return true;
	}

	/**
	 * Closes the open question if nobody is left to wait for, or if it has a time limit and that is
	 * up at its last step; before that, time brings the next step. Returns whether it did either.
	 */
	private boolean closeIfDue(Game game, Instant now) {
		if (game.phase != GameState.Phase.QUESTION_OPEN) {
			return false;
		}
		LiveQuestion question = game.question();
		boolean timeUp = question.timing() != Timing.NONE
				&& !now.isBefore(game.stepOpenedAt.plus(question.timeLimit(types, game.step)).plus(CLOSING_DELAY));
		if (!game.allAnswered()) {
			if (!timeUp) {
				return false;
			}
			if (game.step < question.steps(types)) {
				// Timed from now, as nobody had the clue before.
				showStep(game, game.step + 1, now);
				return true;
			}
		}
		close(game);
		return true;
	}

	/** Judges the open question and gives the points. Changes nothing if that fails. */
	private void close(Game game) {
		// What a player has filled in is the answer of one who sent none. It is timed as one sent now,
		// so that not sending never gives more than sending (ADR 0038).
		Instant now = clock.instant();
		Duration atClosing = elapsed(game, now);
		game.players.values()
				.stream()
				.filter(player -> player.playing() && !player.answers.containsKey(game.questionNumber)
						&& player.draft != null && player.draft.question() == game.questionNumber)
				// A draft has the last step (ADR 0029).
				.forEach(player -> keep(game, player, player.draft.value(), atClosing,
						game.question().steps(types), true));
		Map<Player, Player.Result> judged = judge(game);
		game.phase = GameState.Phase.QUESTION_CLOSED;
		game.questionsClosed = game.questionNumber;
		game.lastClosedAt = now;
		give(game, judged);
	}

	/**
	 * What the current question gives each player who is in it, with the host's rulings as they are
	 * now; null while the answer waits for the host. Changes nothing.
	 */
	private Map<Player, Player.Result> judge(Game game) {
		LiveQuestion question = game.question();
		List<Player> playing = game.players.values().stream().filter(Player::playing).toList();
		List<Player> answered = playing.stream()
				.filter(player -> player.answers.containsKey(game.questionNumber))
				.toList();
		List<Verdict> verdicts = question.judge(types, answered.stream().map(player -> {
			Player.Submitted sent = player.answers.get(game.questionNumber);
			return new Answer(sent.value(), sent.elapsed(), 0);
		}).toList(), game.rulings);
		var judged = new HashMap<Player, Player.Result>();
		int parts = question.several(types) ? types.asks().parts(question.design()) : 0;
		var nothing = parts == 0 ? new Player.Result(0, 0)
				: new Player.Result(0, 0, new Tally(0, 0, parts, 0), types.asks().shares(question.design(),
						JsonNodeFactory.instance.objectNode(), game.rulings));
		// What was given stands for one whose answers are not here: those of an account that was
		// deleted before a restart.
		playing.forEach(player -> judged.put(player, player.results.getOrDefault(game.questionNumber, nothing)));
		for (int i = 0; i < answered.size(); i++) {
			Player player = answered.get(i);
			Verdict verdict = verdicts.get(i);
			judged.put(player, verdict.share() == null ? null
					: new Player.Result(verdict.share(),
							question.points(types, verdict, player.answers.get(game.questionNumber).elapsed(),
									Objects.requireNonNullElse(player.answers.get(game.questionNumber).step(), 1)),
							verdict.tally(), verdict.tally() == null ? null : types.asks().shares(question.design(),
									player.answers.get(game.questionNumber).value(), game.rulings)));
		}
		return judged;
	}

	/** Records the results of the current question. Points from an earlier judging are replaced. */
	private static void give(Game game, Map<Player, Player.Result> judged) {
		judged.forEach((player, result) -> {
			Player.Result before = player.results.put(game.questionNumber, result);
			player.result = result;
			player.points += (result == null ? 0 : result.points()) - (before == null ? 0 : before.points());
		});
	}

	private void finished(Game game, Instant now) {
		game.phase = GameState.Phase.FINISHED;
		game.finishedAt = now;
		logEnd(game, "finished");
		record(game, now);
	}

	/** Of a game that was started. Its id only: the PIN and the tokens open the game. */
	private static void logEnd(Game game, String how) {
		if (game.questionNumber > 0 || game.page > 0) {
			log.info("Game {} {} at question {} with {} players", game.id, how, game.questionNumber,
					game.players.size());
		}
	}

	/**
	 * Hands over the results to be saved, once, if a question has closed and anyone in the game has
	 * an account.
	 */
	private void record(Game game, Instant finishedAt) {
		if (game.recorded || game.trial) {
			return;
		}
		game.recorded = true;
		if (game.questionsClosed == 0) {
			return;
		}
		if (game.host.accountId == null && game.players.values().stream().allMatch(p -> p.accountId == null)) {
			return;
		}
		try {
			results.save(snapshot(game, finishedAt));
		}
		catch (RuntimeException failure) {
			// The game goes on, and everyone gets the final state.
			report(game, failure);
		}
	}

	private static FinishedGame snapshot(Game game, Instant finishedAt) {
		var questions = game.questions.stream()
				.map(question -> new FinishedGame.Question(question.maxPoints(), question.timing(),
						Math.toIntExact(question.timeLimit().toSeconds()), question.design()))
				.toList();
		var players = game.players.values()
				.stream()
				.map(player -> new FinishedGame.Player(player.accountId, player.nickname,
						1 + (int) game.players.values().stream().filter(other -> other.points > player.points).count(),
						player.points, answered(game, player)))
				.toList();
		return new FinishedGame(game.id, game.quiz.quizId(), game.quiz.version(), game.quiz.title(), questions,
				game.host.accountId, finishedAt, game.questionsClosed, players);
	}

	private static List<FinishedGame.Answered> answered(Game game, Player player) {
		return player.results.entrySet()
				.stream()
				.sorted(Map.Entry.comparingByKey())
				.map(entry -> {
					Player.Submitted sent = player.answers.get(entry.getKey());
					Player.Result result = entry.getValue();
					return new FinishedGame.Answered(entry.getKey(), sent == null ? null : sent.value(),
							result == null ? null : result.share(), result == null ? null : result.points(),
							result == null ? null : result.tally(),
							result == null ? null : result.shares(), sent == null ? null : game.questions
									.get(entry.getKey() - 1)
									.maxPoints(Objects.requireNonNullElse(sent.step(), 1)));
				})
				.toList();
	}

	/**
	 * Accepts a new connection.
	 *
	 * @throws ApiException {@code game_not_found}, {@code player_removed} or
	 * {@code too_many_connections}
	 */
	Participant connect(String sessionId, String token) {
		Participant participant = token == null ? null : store.findByToken(token).orElse(null);
		if (participant == null) {
			throw new ApiException(ErrorCode.GAME_NOT_FOUND);
		}
		Game game = participant.game;
		game.lock.lock();
		try {
			requireRunning(game);
			if (participant instanceof Player player) {
				requireNotRemoved(player);
			}
			if (participant.sessions.size() >= MAX_CONNECTIONS_PER_TOKEN) {
				throw new ApiException(ErrorCode.TOO_MANY_CONNECTIONS);
			}
			participant.sessions.add(sessionId);
			if (!participant.hasConnected) {
				participant.hasConnected = true;
				game.unsaved = true;
			}
			connections.put(sessionId, participant);
			if (participant instanceof Player player && !player.connected) {
				player.connected = true;
				changedForHost(game);
			}
			return participant;
		}
		finally {
			game.lock.unlock();
		}
	}

	boolean isConnected(String sessionId) {
		return connections.containsKey(sessionId);
	}

	/** Sends the current state to a connection that has just subscribed. */
	void subscribed(String sessionId) {
		Participant participant = connections.get(sessionId);
		if (participant == null) {
			return;
		}
		Game game = participant.game;
		game.lock.lock();
		try {
			if (participant.sessions.contains(sessionId)) {
				publisher.publish(participant, sessionId, views(game, clock.instant()).of(participant));
			}
		}
		finally {
			game.lock.unlock();
		}
	}

	/** Forgets a connection that has closed. It may be told more than once. */
	void disconnected(String sessionId) {
		Participant participant = connections.remove(sessionId);
		if (participant == null) {
			return;
		}
		participant.game.lock.lock();
		try {
			if (participant.sessions.remove(sessionId)) {
				participant.lastSeen = clock.instant();
			}
		}
		finally {
			participant.game.lock.unlock();
		}
	}

	/** Does what is due by now. Called often by {@link GameTicker}. */
	void tick() {
		for (Game game : store.all()) {
			game.lock.lock();
			try {
				if (!game.ended) {
					tick(game);
				}
			}
			catch (RuntimeException failure) {
				// The other games must still get their turn.
				report(game, failure);
			}
			finally {
				game.lock.unlock();
			}
		}
		throttle.cleanUp();
		newPlayers.cleanUp();
	}

	private void tick(Game game) {
		Instant now = clock.instant();
		if (game.phase == GameState.Phase.FINISHED) {
			// Again after a restart: it may not have been saved.
			record(game, game.finishedAt);
		}
		boolean abandoned = game.host.sessions.isEmpty()
				&& !now.isBefore(game.host.lastSeen.plus(HOST_ABSENCE));
		if (abandoned || !now.isBefore(game.createdAt.plus(MAX_AGE))) {
			end(game);
			return;
		}
		boolean connectivity = false;
		boolean released = releaseUnconnected(game, now);
		for (Player player : game.players.values()) {
			boolean connected = !player.sessions.isEmpty() || now.isBefore(player.lastSeen.plus(PLAYER_GRACE));
			connectivity |= connected != player.connected;
			player.connected = connected;
		}
		if (showOptionsIfDue(game, now) || closeIfDue(game, now) || released) {
			changed(game);
		}
		else if (connectivity) {
			changedForHost(game);
		}
		else if (game.hostBehind) {
			publishToHost(game, views(game, now));
		}
	}

	/** Logs the first failure of a game only. The caller holds the lock. */
	private void report(Game game, RuntimeException failure) {
		if (!game.failureLogged) {
			game.failureLogged = true;
			log.error("A game failed at question {}; later failures of it are not logged", game.questionNumber,
					failure);
		}
	}

	private void end(Game game) {
		// A game that nobody finished is kept too, dated by its latest result.
		if (game.phase != GameState.Phase.FINISHED) {
			logEnd(game, "ended unfinished");
		}
		record(game, game.lastClosedAt);
		game.ended = true;
		// Removed before anyone is told, so that the game is gone for whoever acts on it.
		store.remove(game);
		game.participants().forEach(participant -> disconnect(participant, ErrorCode.GAME_NOT_FOUND));
	}

	/**
	 * Who the token proves the caller of a request on this game to be: {@code game_not_found} for
	 * an unknown PIN or a token that is not one of this game. Check the role and whether a player
	 * is removed again under the lock.
	 */
	private Participant identify(String pin, String token) {
		Participant participant = token == null ? null : store.findByToken(token).orElse(null);
		if (participant == null || !participant.game.pin.equals(pin)) {
			throw new ApiException(ErrorCode.GAME_NOT_FOUND);
		}
		return participant;
	}

	private static void requireHost(Participant caller) {
		requireRunning(caller.game);
		if (caller instanceof Player player) {
			requireNotRemoved(player);
			throw new ApiException(ErrorCode.NOT_ALLOWED);
		}
	}

	private static void requireRunning(Game game) {
		if (game.ended) {
			throw new ApiException(ErrorCode.GAME_NOT_FOUND);
		}
	}

	private static void requireNotRemoved(Player player) {
		if (player.removed) {
			throw new ApiException(ErrorCode.PLAYER_REMOVED);
		}
	}

	private void disconnect(Participant participant, ErrorCode why) {
		for (String sessionId : participant.sessions) {
			connections.remove(sessionId);
			publisher.refuse(sessionId, why);
		}
		participant.sessions.clear();
	}

	/** After a change that everyone sees. The caller holds the lock. */
	private void changed(Game game) {
		game.unsaved = true;
		game.revision++;
		var views = views(game, clock.instant());
		publishToHost(game, views);
		for (Player player : game.players.values()) {
			if (!player.sessions.isEmpty()) {
				publisher.publish(player, views.of(player));
			}
		}
	}

	/** After a change that only the host sees. The caller holds the lock. */
	private void changedForHost(Game game) {
		game.revision++;
		publishToHost(game, views(game, clock.instant()));
	}

	private GameViews views(Game game, Instant now) {
		return new GameViews(game, types, now);
	}

	private void publishToHost(Game game, GameViews views) {
		game.hostBehind = false;
		if (!game.host.sessions.isEmpty()) {
			publisher.publish(game.host, views.of(game.host));
		}
	}

	/** After a restart only hashes of the tokens are known, so one who asks gets another. */
	private <P extends Participant> P withToken(P participant) {
		if (participant.token == null) {
			participant.token = newToken();
			participant.tokens.add(SavedGame.hash(participant.token));
			store.addToken(participant);
			participant.game.unsaved = true;
		}
		return participant;
	}

	private String newToken() {
		var bytes = new byte[32];
		random.nextBytes(bytes);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
	}
}
