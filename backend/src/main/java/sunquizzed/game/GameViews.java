package sunquizzed.game;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

import sunquizzed.questiontype.Answer;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.questiontype.Verdict;
import tools.jackson.databind.JsonNode;

/**
 * The states of one game at one moment. What all participants share is worked out once. This is the
 * only place that decides what a participant is told: a correct answer and the answers of others
 * stay out until the question has closed. Made and used while holding the game's lock.
 */
class GameViews {

	private final Game game;
	/** By points: how many have them or more is what gives a rank. */
	private final Map<Integer, Integer> ranks = new HashMap<>();
	private final boolean showsQuestion;
	private final boolean closed;
	private final GameState.Question question;
	private final GameState.Answers answers;
	private final JsonNode solution;
	private final List<GameState.Standing> leaderboard;

	GameViews(Game game, QuestionTypes types, Instant now) {
		this.game = game;
		List<Player> ranked = game.players.values()
				.stream()
				.sorted(Comparator.comparingInt((Player player) -> player.points).reversed())
				.toList();
		for (int i = 0; i < ranked.size(); i++) {
			// Ties share the rank of the first of them.
			ranks.putIfAbsent(ranked.get(i).points, i + 1);
		}
		showsQuestion = switch (game.phase) {
			case LOBBY, FINISHED -> false;
			case QUESTION_READING, QUESTION_OPEN, QUESTION_CLOSED, LEADERBOARD -> true;
		};
		// Named one by one: what is secret until the closing must not follow from what a state is not.
		closed = game.phase == GameState.Phase.QUESTION_CLOSED || game.phase == GameState.Phase.LEADERBOARD;
		question = showsQuestion ? question(types, now) : null;
		List<GameState.Group> groups = showsQuestion && game.question().ruledByHost(types) ? groups(types)
				: null;
		answers = showsQuestion ? answers(types, groups) : null;
		solution = closed ? solution(types, groups) : null;
		boolean showsLeaderboard = game.phase == GameState.Phase.LEADERBOARD || game.phase == GameState.Phase.FINISHED;
		leaderboard = showsLeaderboard ? ranked.stream()
				.map(player -> new GameState.Standing(ranks.get(player.points), player.nickname, player.points,
						player.result == null ? 0 : player.result.points()))
				.toList() : null;
	}

	private GameState.Question question(QuestionTypes types, Instant now) {
		LiveQuestion current = game.question();
		boolean reading = game.phase == GameState.Phase.QUESTION_READING;
		boolean limited = current.timing() != Timing.NONE;
		Long left = limited && game.phase == GameState.Phase.QUESTION_OPEN
				? millisUntil(now, game.openedAt.plus(current.timeLimit()))
				: null;
		return new GameState.Question(current.typeId(), current.timing(),
				limited ? current.timeLimit().toMillis() : null, left,
				reading ? current.readingTime().toMillis() : null,
				reading ? millisUntil(now, game.readingSince.plus(current.readingTime())) : null, current.maxPoints(),
				game.quiz.playback(), current.content(), reading ? null : current.input(),
				current.design() == null ? null : types.asks().shown(current.design(), reading, closed));
	}

	private static long millisUntil(Instant now, Instant then) {
		return Math.max(0, Duration.between(now, then).toMillis());
	}

	/** The distinct answers that someone in the game has given, by first arrival. */
	private List<GameState.Group> groups(QuestionTypes types) {
		var counts = new HashMap<String, Integer>();
		for (Player player : game.players.values()) {
			Player.Submitted sent = player.answers.get(game.questionNumber);
			if (sent != null) {
				counts.merge(sent.key(), 1, Integer::sum);
			}
		}
		var keys = game.distinctAnswers.keySet().stream().filter(counts::containsKey).toList();
		LiveQuestion current = game.question();
		List<Verdict> verdicts = current.judge(types, keys.stream().map(key -> {
			Boolean ruling = game.rulings.get(key);
			return new Answer(game.distinctAnswers.get(key), Duration.ZERO, 0,
					ruling == null ? null : ruling ? 1.0 : 0.0);
		}).toList());
		var groups = new ArrayList<GameState.Group>();
		for (int i = 0; i < keys.size(); i++) {
			String key = keys.get(i);
			Double share = verdicts.get(i).share();
			groups.add(new GameState.Group(key, game.distinctAnswers.get(key).path("text").asString(), counts.get(key),
					share == null ? null : share == 1));
		}
		return groups;
	}

	private JsonNode solution(QuestionTypes types, List<GameState.Group> groups) {
		if (game.question().design() != null) {
			return types.asks().solution(game.question().design());
		}
		JsonNode scoring = game.question().scoring();
		if (groups == null) {
			return scoring;
		}
		var correct = new LinkedHashMap<String, String>();
		groups.stream()
				.filter(group -> Boolean.TRUE.equals(game.rulings.get(group.key())))
				.forEach(group -> correct.put(group.key(), group.text()));
		var wrong = game.rulings.entrySet()
				.stream()
				.filter(ruling -> !ruling.getValue())
				.map(Map.Entry::getKey)
				.collect(Collectors.toSet());
		return types.solution(scoring, correct, wrong);
	}

	private GameState.Answers answers(QuestionTypes types, List<GameState.Group> groups) {
		List<JsonNode> received = game.players.values()
				.stream()
				.map(player -> player.answers.get(game.questionNumber))
				.filter(Objects::nonNull)
				.map(Player.Submitted::value)
				.toList();
		Map<String, ?> counts = closed ? game.question().counts(types, received) : null;
		Map<String, List<GameState.Given>> given = closed ? given(counts) : null;
		// Null and not empty, so that it is left out where all asks are answered as given.
		return new GameState.Answers(received.size(), game.expectedAnswers(),
				counts == null || counts.isEmpty() ? null : counts, given, groups);
	}

	/**
	 * Of each ask of a design whose answers are not counted: each answer, the most right first, and
	 * among equals by arrival. Null if there is no such ask.
	 */
	private Map<String, List<GameState.Given>> given(Map<String, ?> counts) {
		JsonNode design = game.question().design();
		if (design == null) {
			return null;
		}
		var given = new LinkedHashMap<String, List<GameState.Given>>();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			if (!counts.containsKey(id)) {
				given.put(id, game.players.values()
						.stream()
						.filter(player -> player.answers.containsKey(game.questionNumber))
						.sorted(Comparator.comparing((Player player) -> share(player)).reversed()
								.thenComparing(player -> player.answers.get(game.questionNumber).elapsed()))
						.map(player -> new GameState.Given(player.answers.get(game.questionNumber).value().path(id),
								player.nickname, share(player)))
						.toList());
			}
		}
		return given.isEmpty() ? null : given;
	}

	/** Of an answer to the current question, once that has closed. */
	private double share(Player player) {
		return player.results.get(game.questionNumber).share();
	}

	GameState of(Participant participant) {
		GameState.Me me = null;
		Boolean playing = null;
		JsonNode answer = null;
		GameState.Result result = null;
		List<GameState.PlayerEntry> players = null;
		if (participant instanceof Player player) {
			me = new GameState.Me(player.nickname, player.points, ranks.get(player.points));
			if (showsQuestion) {
				playing = player.playing();
				Player.Submitted sent = player.answers.get(game.questionNumber);
				answer = sent == null ? null : sent.value();
				if (closed && player.result != null) {
					result = new GameState.Result(player.result.share(), player.result.points());
				}
			}
		}
		else {
			players = game.players.values()
					.stream()
					.map(player -> new GameState.PlayerEntry(player.id, player.nickname, player.connected))
					.toList();
		}
		boolean host = players != null;
		return new GameState(game.revision, host ? "host" : "player", game.phase, game.quiz.title(),
				game.questionNumber, game.questions.size(), game.players.size(), question,
				solution, me, playing, answer, result, host ? answers : null,
				players, leaderboard, game.trial ? true : null);
	}
}
