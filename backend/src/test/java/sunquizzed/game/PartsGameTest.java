package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Drafts, and a question of several parts that the host rules on. */
class PartsGameTest {

	/** Two free texts and a number. */
	static final String DESIGN = """
			{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"},{"id":"g","block":"field"},
			  {"id":"n","block":"field","number":true}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}},
			   {"id":"k2","do":"type","blocks":["g"],"right":{"texts":["Bergen"]}},
			   {"id":"k3","do":"type","blocks":["n"],"right":{"value":7,"full":0,"none":0}}],
			 "minus":{"wrong":10,"missed":5}}""";

	private final MutableClock clock = new MutableClock();
	private final QuestionTypes types = TestQuestionTypes.create();
	private final Recorder publisher = new Recorder();
	private final GameService games = new GameService(new InMemoryGameStore(), publisher, new PinThrottle(clock),
			clock, types, finished -> { });

	private Game started(String design) {
		var question = new QuizCopy.Question(Timing.LIMIT, 20, 0, 100, Games.json(design));
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Parts", QuizCopy.Playback.HOST, List.of(question)));
		return game;
	}

	private Player join(Game game, String nickname) {
		return games.join(game.pin, UUID.randomUUID(), nickname, "a", null);
	}

	private JsonNode view(Game game, Participant participant) {
		game.lock.lock();
		try {
			return Games.json(Games.JSON.writeValueAsString(new GameViews(game, types, clock.instant()).of(participant)));
		}
		finally {
			game.lock.unlock();
		}
	}

	private void draft(Game game, Player player, String answer) {
		games.draft(game.pin, player.token, 1, Games.json(answer));
	}

	private void answer(Game game, Player player, String answer) {
		games.answer(game.pin, player.token, 1, Games.json(answer));
	}

	private static void assertRefused(Runnable action, ErrorCode code) {
		assertThatThrownBy(action::run).isInstanceOf(ApiException.class)
				.extracting(failure -> ((ApiException) failure).code())
				.isEqualTo(code);
	}

	@Test
	void aDraftSurvivesAReloadAndIsTheAnswerWhenTimeRunsOut() {
		Game game = started(DESIGN);
		Player anna = join(game, "Anna");
		Player bo = join(game, "Bo");
		Player cleo = join(game, "Cleo");
		assertRefused(() -> draft(game, anna, "{\"k3\":7}"), ErrorCode.QUESTION_CLOSED);
		games.advance(game.pin, game.host.token, game.phase, 0);
		long revision = game.revision;

		draft(game, anna, "{\"k1\":\"Oslo\"}");
		draft(game, anna, "{\"k1\":\"Oslo\",\"k3\":7}");
		draft(game, bo, "{\"k3\":8}");
		draft(game, cleo, "{\"k3\":7}");
		draft(game, cleo, "{}");

		assertThat(game.revision).isEqualTo(revision);
		// A reload asks for the state again: it has the draft, for that player alone.
		assertThat(view(game, anna).path("draft")).isEqualTo(Games.json("{\"k1\":\"Oslo\",\"k3\":7}"));
		assertThat(view(game, bo).toString()).doesNotContain("Oslo");
		assertThat(view(game, game.host).toString()).doesNotContain("Oslo\"}", "\"draft\"");
		assertThat(view(game, game.host).at("/answers/received").asInt()).isZero();

		clock.advance(Duration.ofSeconds(21));
		games.tick();

		assertThat(game.phase).isEqualTo(GameState.Phase.QUESTION_CLOSED);
		assertThat(view(game, anna).path("result"))
				.isEqualTo(Games.json("{\"share\":0.6666666666666666,\"points\":195,\"right\":2,\"wrong\":0,\"missed\":1,\"shares\":{\"k1\":1.0,\"k3\":1.0},\"maxPoints\":100}"));
		assertThat(view(game, anna).has("draft")).isFalse();
		assertThat(view(game, anna).path("answer")).isEqualTo(Games.json("{\"k1\":\"Oslo\",\"k3\":7}"));
		assertThat(view(game, bo).at("/result/points").asInt()).isZero();
		assertThat(view(game, cleo).path("result"))
				.isEqualTo(Games.json("{\"share\":0.0,\"points\":0,\"right\":0,\"wrong\":0,\"missed\":3,\"shares\":{},\"maxPoints\":100}"));
		assertRefused(() -> draft(game, anna, "{}"), ErrorCode.ALREADY_ANSWERED);
		assertRefused(() -> draft(game, cleo, "{}"), ErrorCode.QUESTION_CLOSED);
		// Sent again as the answer, it is a retry.
		answer(game, anna, "{\"k3\":7,\"k1\":\"oslo\"}");
		assertRefused(() -> answer(game, anna, "{\"k1\":\"Oslo\"}"), ErrorCode.ALREADY_ANSWERED);
	}

	@Test
	void anAnswerAfterADraftCountsAndTheHostClosingTakesTheDrafts() {
		Game game = started(DESIGN);
		Player anna = join(game, "Anna");
		Player bo = join(game, "Bo");
		games.advance(game.pin, game.host.token, game.phase, 0);
		draft(game, anna, "{\"k1\":\"Olso\",\"k2\":\"Olso\"}");
		draft(game, bo, "{\"k3\":8}");
		answer(game, bo, "{\"k3\":7}");
		assertRefused(() -> draft(game, bo, "{}"), ErrorCode.ALREADY_ANSWERED);
		assertRefused(() -> games.draft(game.pin, game.host.token, 1, Games.json("{}")), ErrorCode.NOT_ALLOWED);

		games.advance(game.pin, game.host.token, game.phase, 1);

		// The same text in two fields is ruled on for each.
		var host = view(game, game.host);
		assertThat(host.at("/answers/groups").toString()).isEqualTo(
				"[{\"ask\":\"k1\",\"key\":\"olso\",\"text\":\"Olso\",\"count\":1},{\"ask\":\"k2\",\"key\":\"olso\",\"text\":\"Olso\",\"count\":1}]");
		assertThat(view(game, anna).has("result")).isFalse();
		assertThat(view(game, bo).at("/result/points").asInt()).isEqualTo(90);
		assertRefused(() -> games.advance(game.pin, game.host.token, game.phase, 1), ErrorCode.ANSWERS_WAITING);

		games.rule(game.pin, game.host.token, 1, List.of(new GameService.Ruling("k1", "olso", true),
				new GameService.Ruling("k2", "olso", false)));

		assertThat(view(game, anna).at("/result/points").asInt()).isEqualTo(85);
		assertThat(view(game, anna).at("/result/shares")).isEqualTo(Games.json("{\"k1\":1.0,\"k2\":0.0}"));
		assertThat(view(game, game.host).at("/solution/k1/texts").toString()).isEqualTo("[\"Oslo\",\"Olso\"]");
		assertThat(view(game, game.host).at("/solution/k2/texts").toString()).isEqualTo("[\"Bergen\"]");
		assertThat(view(game, game.host).at("/answers/given/k1/0/share").asDouble()).isEqualTo(1);
		games.advance(game.pin, game.host.token, game.phase, 1);
	}

	@Test
	void pointsOfTheirOwnAreSeenAndFollowTheHostsRuling() {
		var own = Games.json(DESIGN);
		((ObjectNode) own.path("asks").path(0)).put("points", 7);
		((ObjectNode) own.path("asks").path(2)).put("points", 40);
		var counted = (ObjectNode) Games.json(DESIGN);
		counted.remove("minus");
		counted.putArray("pointsByCount").add(1).add(2).add(5);
		var questions = List.of(new QuizCopy.Question(Timing.LIMIT, 20, 0, 100, own),
				new QuizCopy.Question(Timing.LIMIT, 20, 0, 5, counted));
		Game game = games.create(new QuizCopy(UUID.randomUUID(), 1, "Parts", QuizCopy.Playback.HOST, questions));
		Player anna = join(game, "Anna");
		games.advance(game.pin, game.host.token, game.phase, 0);

		for (Participant who : List.of(anna, game.host)) {
			assertThat(view(game, who).at("/question/design/asks/0/points").asInt()).isEqualTo(7);
			assertThat(view(game, who).at("/question/design/asks/1").has("points")).isFalse();
			assertThat(view(game, who).at("/question/design/asks/2/points").asInt()).isEqualTo(40);
		}
		String sent = "{\"k1\":\"Olso\",\"k2\":\"Bergen\",\"k3\":7}";
		answer(game, anna, sent);
		rule(game, 1, true);
		assertThat(view(game, anna).at("/result/points").asInt()).isEqualTo(147);
		rule(game, 1, false);
		assertThat(view(game, anna).at("/result/points").asInt()).isEqualTo(130);
		assertThat(anna.points).isEqualTo(130);
		rule(game, 1, true);
		assertThat(anna.points).isEqualTo(147);

		games.advance(game.pin, game.host.token, game.phase, 1);
		games.advance(game.pin, game.host.token, game.phase, 1);
		for (Participant who : List.of(anna, game.host)) {
			assertThat(view(game, who).at("/question/design/pointsByCount").toString()).isEqualTo("[1,2,5]");
		}
		games.answer(game.pin, anna.token, 2, Games.json(sent));
		rule(game, 2, true);
		assertThat(view(game, anna).at("/result/points").asInt()).isEqualTo(5);
		rule(game, 2, false);
		assertThat(view(game, anna).at("/result/points").asInt()).isEqualTo(2);
		assertThat(anna.points).isEqualTo(149);
		rule(game, 2, true);
		assertThat(anna.points).isEqualTo(152);
	}

	private void rule(Game game, int question, boolean correct) {
		games.rule(game.pin, game.host.token, question, List.of(new GameService.Ruling("k1", "olso", correct)));
	}

	@Test
	void aQuestionOfOnePartTakesNoDraft() {
		Game game = started("""
				{"rows":[[{"id":"a1","blocks":[{"id":"f","block":"field"}]}]],
				 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""");
		Player anna = join(game, "Anna");
		games.advance(game.pin, game.host.token, game.phase, 0);

		assertRefused(() -> draft(game, anna, "{\"k1\":\"Oslo\"}"), ErrorCode.QUESTION_CLOSED);
		answer(game, anna, "{\"k1\":\"Oslo\"}");

		assertThat(view(game, anna).path("result")).isEqualTo(Games.json("{\"share\":1.0,\"points\":100,\"maxPoints\":100}"));
	}

	@Test
	void theStateOfAnOpenNamingQuestionTellsWhereItsPlacesAre() {
		Game game = started("""
				{"rows":[[{"id":"a1","blocks":[{"id":"m","block":"map",
				  "view":{"west":-25,"south":34,"east":45,"north":71},"layers":["borders"],
				  "marks":[{"lat":59.33,"lon":18.07,"name":"Town","place":"p1159151573"},{"area":"ML"}]}]}]],
				 "asks":[{"id":"k1","do":"name","blocks":["m"]}]}""");
		Player anna = join(game, "Anna");
		games.connect("s", anna.token);
		games.advance(game.pin, game.host.token, game.phase, 0);

		draft(game, anna, "{\"k1\":{\"m0\":\"p1159151573\"}}");
		// Her own choice is all that names a place.
		var open = view(game, anna);
		assertThat(open.path("draft")).isEqualTo(Games.json("{\"k1\":{\"m0\":\"p1159151573\"}}"));
		assertThat(open.at("/question/design").toString()).doesNotContain("p1159151573");
		assertThat(view(game, game.host).toString()).doesNotContain("p1159151573");

		answer(game, anna, "{\"k1\":{\"m0\":\"p1159151573\"}}");
		// Only she was to answer, so the question has closed.
		var closed = view(game, anna);
		assertThat(closed.at("/question/design/rows/0/0/blocks/0/marks/0/place").asString()).isEqualTo("p1159151573");
		assertThat(closed.at("/answer/k1/p1159151573").asString()).isEqualTo("p1159151573");
		assertThat(closed.at("/result/shares/k1/p1159151573").asDouble()).isEqualTo(1);
	}
}
