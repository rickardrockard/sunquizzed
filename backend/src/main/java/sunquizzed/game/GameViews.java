package sunquizzed.game;

import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Tally;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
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
	private final GameState.Question playerQuestion;
	private final GameState.Answers answers;
	private final QuestionTypes types;
	private final JsonNode solution;
	private final List<GameState.Standing> leaderboard;
	private final GameState.Page page;
	private final GameState.Page playerPage;
	private final Boolean nextPage;

	GameViews(Game game, QuestionTypes types, Instant now) {
		this.game = game;
		this.types = types;
		List<Player> ranked = game.players.values()
				.stream()
				.sorted(Comparator.comparingInt((Player player) -> player.points).reversed())
				.toList();
		for (int i = 0; i < ranked.size(); i++) {
			// Ties share the rank of the first of them.
			ranks.putIfAbsent(ranked.get(i).points, i + 1);
		}
		showsQuestion = switch (game.phase) {
			case LOBBY, PAGE, FINISHED -> false;
			case QUESTION_READING, QUESTION_OPEN, QUESTION_CLOSED, LEADERBOARD -> true;
		};
		// Named one by one: what is secret until the closing must not follow from what a state is not.
		closed = game.phase == GameState.Phase.QUESTION_CLOSED || game.phase == GameState.Phase.LEADERBOARD;
		question = showsQuestion ? question(types, now) : null;
		playerQuestion = forPlayers(types);
		List<GameState.Group> groups = showsQuestion && game.question().ruledByHost(types) ? groups(types)
				: null;
		answers = showsQuestion ? answers(types, groups) : null;
		solution = closed ? solution(types, groups) : null;
		boolean showsLeaderboard = game.phase == GameState.Phase.LEADERBOARD || game.phase == GameState.Phase.FINISHED;
		leaderboard = showsLeaderboard ? ranked.stream()
				.map(player -> new GameState.Standing(ranks.get(player.points), player.nickname, player.points,
						player.result == null ? 0 : player.result.points()))
				.toList() : null;
		page = game.phase == GameState.Phase.PAGE ? page(types) : null;
		playerPage = pageForPlayers(types);
		nextPage = game.pageIsNext() ? true : null;
	}

	/** Shown as an open question is: what the next one may ask for is not to be told. */
	private GameState.Page page(QuestionTypes types) {
		var here = game.pagesHere();
		return new GameState.Page(game.page, here.size(), game.quiz.playback(),
				types.asks().shown(here.get(game.page - 1).design(), false, false, 1));
	}

	/** As {@link #forPlayers}, for a page. */
	private GameState.Page pageForPlayers(QuestionTypes types) {
		if (page == null || game.quiz.playback() != QuizCopy.Playback.HOST) {
			return page;
		}
		return new GameState.Page(page.number(), page.count(), page.playback(),
				types.asks().withoutFilesOfParts(page.design()));
	}

	private GameState.Question question(QuestionTypes types, Instant now) {
		LiveQuestion current = game.question();
		boolean reading = game.phase == GameState.Phase.QUESTION_READING;
		boolean limited = current.timing() != Timing.NONE;
		Long left = limited && game.phase == GameState.Phase.QUESTION_OPEN
				? millisUntil(now, game.stepOpenedAt.plus(current.timeLimit(types, Math.min(game.step, current.steps(types)))))
				: null;
		int steps = current.steps(types);
		// A game that was restored at rest has only been told that all were seen.
		int step = reading ? 1 : Math.min(game.step, steps);
		Duration limit = current.timeLimit(types, step);
		return new GameState.Question(current.timing(),
				limited ? limit.toMillis() : null, left,
				reading ? current.readingTime().toMillis() : null,
				reading ? millisUntil(now, game.readingSince.plus(current.readingTime())) : null,
				current.maxPoints(step), steps > 1 ? step : null,
				steps > 1 ? steps : null,
				game.quiz.playback(), types.asks().shown(current.design(), reading, closed, step));
	}

	/**
	 * The question as a player sees it: while the big screen plays parts of a file, the phones do not
	 * get it until the question is closed (ADR 0033).
	 */
	private GameState.Question forPlayers(QuestionTypes types) {
		if (question == null || closed || game.quiz.playback() != QuizCopy.Playback.HOST) {
			return question;
		}
		return question.withDesign(types.asks().withoutFilesOfParts(question.design()));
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
				LiveQuestion.keys(sent.key()).forEach(key -> counts.merge(key, 1, Integer::sum));
			}
		}
		var keys = game.distinctAnswers.keySet().stream().filter(counts::containsKey).toList();
		LiveQuestion current = game.question();
		return keys.stream().map(key -> {
			// The id of the ask holds no colon.
			int colon = key.indexOf(':');
			String ask = key.substring(0, colon);
			JsonNode answer = game.distinctAnswers.get(key);
			Double share = types.asks().share(current.design(), ask, answer, game.rulings);
			return new GameState.Group(ask, key.substring(colon + 1), answer.path(ask).asString(), counts.get(key),
					share == null ? null : share == 1);
		}).toList();
	}

	private JsonNode solution(QuestionTypes types, List<GameState.Group> groups) {
		var correct = new LinkedHashMap<String, String>();
		if (groups != null) {
			groups.forEach(group -> {
				String key = group.ask() + ":" + group.key();
				if (Boolean.TRUE.equals(game.rulings.get(key))) {
					correct.put(key, group.text());
				}
			});
		}
		return types.asks().solution(game.question().design(), correct, game.rulings);
	}

	private GameState.Answers answers(QuestionTypes types, List<GameState.Group> groups) {
		List<JsonNode> received = game.players.values()
				.stream()
				.map(player -> player.answers.get(game.questionNumber))
				.filter(Objects::nonNull)
				.map(Player.Submitted::value)
				.toList();
		Map<String, ?> counts = closed ? game.question().counts(types, received) : null;
		Map<String, List<GameState.Given>> given = closed ? given(types, counts) : null;
		// Null and not empty, so that it is left out where all asks are answered as given.
		return new GameState.Answers(received.size(), game.expectedAnswers(),
				counts == null || counts.isEmpty() ? null : counts, given, groups);
	}

	/**
	 * Of each ask of a design whose answers are not counted: each answer, the most right first, and
	 * among equals by arrival. Null if there is no such ask.
	 */
	private Map<String, List<GameState.Given>> given(QuestionTypes types, Map<String, ?> counts) {
		JsonNode design = game.question().design();
		var given = new LinkedHashMap<String, List<GameState.Given>>();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			if (!counts.containsKey(id)) {
				given.put(id, game.players.values()
						.stream()
						.filter(player -> player.answers.containsKey(game.questionNumber)
								&& player.answers.get(game.questionNumber).value().has(id))
						.map(player -> {
							Player.Submitted sent = player.answers.get(game.questionNumber);
							return Map.entry(sent.elapsed(), new GameState.Given(sent.value().path(id), player.nickname,
									types.asks().share(design, id, sent.value(), game.rulings)));
						})
						// Those that wait for the host last.
						.sorted(Comparator
								.comparing((Map.Entry<Duration, GameState.Given> entry) -> entry.getValue().share(),
										Comparator.nullsLast(Comparator.reverseOrder()))
								.thenComparing(Map.Entry::getKey))
						.map(Map.Entry::getValue)
						.toList());
			}
		}
		return given.isEmpty() ? null : given;
	}

	GameState of(Participant participant) {
		GameState.Me me = null;
		Boolean playing = null;
		JsonNode answer = null;
		JsonNode draft = null;
		Boolean fromDraft = null;
		GameState.Result result = null;
		List<GameState.PlayerEntry> players = null;
		if (participant instanceof Player player) {
			me = new GameState.Me(player.nickname, player.points, ranks.get(player.points));
			if (showsQuestion) {
				playing = player.playing();
				Player.Submitted sent = player.answers.get(game.questionNumber);
				answer = sent == null ? null : sent.value();
				// Only once closed has a draft become an answer.
				fromDraft = sent == null ? null : sent.fromDraft();
				// Their own only, so that a reload of the page loses nothing.
				if (sent == null && game.phase == GameState.Phase.QUESTION_OPEN && player.draft != null
						&& player.draft.question() == game.questionNumber) {
					draft = player.draft.value();
				}
				// As the marks of the question are named while it is open.
				if (!closed && game.question().design() != null) {
					answer = types.asks().shownAnswer(game.question().design(), answer);
					draft = types.asks().shownAnswer(game.question().design(), draft);
				}
				if (closed && player.result != null) {
					// What the answer could give at the step where it was sent, and without one what is shown.
					int maxPoints = sent == null ? question.maxPoints()
							: game.question().maxPoints(Objects.requireNonNullElse(sent.step(), 1));
					Tally tally = player.result.tally();
					result = new GameState.Result(player.result.share(), player.result.points(),
							tally == null ? null : tally.right(), tally == null ? null : tally.wrong(),
							tally == null ? null : tally.missed(),
							player.result.shares(), maxPoints);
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
				game.questionNumber, game.questions.size(), game.players.size(),
				participant instanceof Player ? playerQuestion : question,
				solution, me, playing, answer, draft, fromDraft, result,
				host ? answers : null,
				players, leaderboard, game.trial ? true : null, host && game.locked ? true : null,
				participant instanceof Player ? playerPage : page, nextPage);
	}
}
