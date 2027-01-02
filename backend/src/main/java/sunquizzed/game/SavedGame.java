package sunquizzed.game;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import sunquizzed.quiz.QuizCopy;

/**
 * A game as it is saved (ADR 0021): always at rest, so that a question that is being read or open is
 * as if it had not been shown: the game is then at the step before it. A field added here needs a
 * default for rows that lack it, or {@link #FORMAT} must be raised.
 */
record SavedGame(UUID id, Instant createdAt, QuizCopy quiz, Progress progress) {

	static final int FORMAT = 2;
	/** The nickname of one whose account has been deleted. */
	static final String FORGOTTEN = "–";

	record Progress(String pin, GameState.Phase phase, int questionNumber, int questionsClosed, Instant lastClosedAt,
			Instant finishedAt, Map<String, Boolean> rulings, Someone host, List<Someone> players, Boolean locked,
			Integer page) {

		/** The accounts that are in the game, in an order that is the same for all who ask. */
		List<UUID> accounts() {
			return Stream.concat(Stream.of(host), players.stream())
					.map(Someone::account)
					.filter(Objects::nonNull)
					.distinct()
					.sorted()
					.toList();
		}

		/**
		 * Without what deleted accounts leave behind (ADR 0010): a player keeps the place and the
		 * points, not the nickname or the answers. An account is replaced by one that nobody has, and
		 * not by none, so that the history treats the results as those of a deleted account.
		 */
		Progress forget(Set<UUID> deleted) {
			// A guest has no account, and not every set can be asked about null.
			var gone = new HashSet<>(deleted);
			Someone newHost = gone.contains(host.account()) ? host.forgotten() : host;
			List<Someone> newPlayers = players.stream()
					.map(player -> gone.contains(player.account()) ? player.forgotten() : player)
					.toList();
			// A ruling is kept by what was typed: only while somebody still here typed it.
			Set<String> typed = newPlayers.stream()
					.map(player -> player.answers().get(questionNumber))
					.filter(sent -> sent != null && sent.key() != null)
					.flatMap(sent -> LiveQuestion.keys(sent.key()))
					.collect(Collectors.toSet());
			var newRulings = new HashMap<>(rulings);
			newRulings.keySet().retainAll(typed);
			return new Progress(pin, phase, questionNumber, questionsClosed, lastClosedAt, finishedAt, newRulings,
					newHost, newPlayers, locked, page);
		}
	}

	/** The host has only the first three. */
	record Someone(UUID account, Set<String> tokens, boolean hasConnected, UUID id, String nickname, Set<String> joins,
			boolean removed, int firstQuestion, int points, Map<Integer, Player.Submitted> answers,
			Map<Integer, Player.Result> results) {

		private Someone forgotten() {
			Map<Integer, Player.Result> settled = null;
			if (results != null) {
				// An answer that waits for the host is gone, so there is nothing left to rule on.
				settled = new HashMap<>();
				for (var result : results.entrySet()) {
					settled.put(result.getKey(),
							result.getValue() == null ? new Player.Result(0, 0) : result.getValue());
				}
			}
			return new Someone(UUID.randomUUID(), tokens, hasConnected, id, nickname == null ? null : FORGOTTEN, joins,
					removed, firstQuestion, points, answers == null ? null : Map.of(), settled);
		}
	}

	/** The caller holds the lock. Copies what changes; values such as JSON are never changed. */
	static SavedGame of(Game game) {
		boolean interrupted = game.phase == GameState.Phase.QUESTION_READING
				|| game.phase == GameState.Phase.QUESTION_OPEN;
		int number = interrupted ? game.questionNumber - 1 : game.questionNumber;
		var phase = game.phase;
		int page = game.page;
		if (interrupted) {
			// The last page before the question, if it has any.
			page = (int) game.quiz.pages().stream().filter(each -> each.after() == number).count();
			phase = page > 0 ? GameState.Phase.PAGE
					: number == 0 ? GameState.Phase.LOBBY : GameState.Phase.LEADERBOARD;
		}
		var joins = new HashMap<Player, Set<String>>();
		game.joins.forEach((hash, player) -> joins.computeIfAbsent(player, p -> new HashSet<>()).add(hash));
		var players = new ArrayList<Someone>(game.everyone.size());
		for (Player p : game.everyone) {
			var answers = new HashMap<>(p.answers);
			if (interrupted) {
				answers.remove(game.questionNumber);
			}
			players.add(new Someone(p.accountId, Set.copyOf(p.tokens), p.hasConnected, p.id, p.nickname,
					joins.getOrDefault(p, Set.of()), p.removed, Math.min(p.firstQuestion, number + 1), p.points,
					answers, new HashMap<>(p.results)));
		}
		var host = new Someone(game.host.accountId, Set.copyOf(game.host.tokens), game.host.hasConnected, null, null,
				null, false, 0, 0, null, null);
		return new SavedGame(game.id, game.createdAt, game.quiz,
				new Progress(game.pin, phase, number, game.questionsClosed, game.lastClosedAt, game.finishedAt,
						Map.copyOf(interrupted ? game.earlierRulings : game.rulings), host, players, game.locked, page));
	}

	/** The game again, with no one connected. Fails on a row that lacks what a game must have. */
	Game restore(Instant now) {
		Objects.requireNonNull(progress.phase());
		var game = new Game(id, Objects.requireNonNull(progress.pin()), quiz, createdAt, progress.host().tokens(), now);
		game.phase = progress.phase();
		// Rows from before the lock lack it.
		game.locked = Boolean.TRUE.equals(progress.locked());
		game.questionNumber = progress.questionNumber();
		game.optionsShownFor = progress.questionNumber();
		// Rows from before info pages lack it.
		game.page = Objects.requireNonNullElse(progress.page(), 0);
		if (game.phase == GameState.Phase.PAGE) {
			Objects.checkIndex(game.page - 1, game.pagesHere().size());
		}
		// At rest, a question that has been shown is closed, with all its clues seen.
		if (game.questionNumber > 0) {
			game.step = Integer.MAX_VALUE;
		}
		game.questionsClosed = progress.questionsClosed();
		game.lastClosedAt = progress.lastClosedAt();
		game.finishedAt = progress.finishedAt();
		game.rulings.putAll(progress.rulings());
		// Above every revision that a client has seen: it ignores lower ones.
		game.revision = now.toEpochMilli();
		game.unsaved = false;
		game.host.accountId = progress.host().account();
		game.host.hasConnected = progress.host().hasConnected();
		for (Someone saved : progress.players()) {
			var player = new Player(game, saved.id(), saved.nickname(), saved.firstQuestion(), saved.tokens(), now);
			player.accountId = saved.account();
			player.hasConnected = saved.hasConnected();
			player.removed = saved.removed();
			player.points = saved.points();
			player.answers.putAll(saved.answers());
			player.results.putAll(saved.results());
			player.result = player.results.get(game.questionNumber);
			game.everyone.add(player);
			saved.joins().forEach(hash -> game.joins.put(hash, player));
			if (!player.removed) {
				game.players.put(player.id, player);
			}
		}
		game.everyone.stream()
				.map(player -> player.answers.get(game.questionNumber))
				.filter(sent -> sent != null && sent.key() != null)
				.sorted(Comparator.comparing(Player.Submitted::elapsed))
				.forEach(sent -> LiveQuestion.keys(sent.key())
						.forEach(key -> game.distinctAnswers.putIfAbsent(key, sent.value())));
		return game;
	}

	/** Of a token or a join id. They are random and long, so they need no salt or slow hash. */
	static String hash(String secret) {
		try {
			return HexFormat.of()
					.formatHex(MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8)));
		}
		catch (NoSuchAlgorithmException impossible) {
			throw new IllegalStateException(impossible);
		}
	}
}
