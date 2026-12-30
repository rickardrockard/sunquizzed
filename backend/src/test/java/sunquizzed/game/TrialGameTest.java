package sunquizzed.game;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.result.FinishedGame;

/** What sets a trial apart from other games, see "Trying a quiz" in {@code docs/contracts/studio.md}. */
class TrialGameTest {

	private final MutableClock clock = new MutableClock();
	private final InMemoryGameStore store = new InMemoryGameStore();
	private final List<FinishedGame> saved = new ArrayList<>();
	private final GameService games = new GameService(store, new Recorder(), new PinThrottle(clock), clock,
			TestQuestionTypes.create(), saved::add);
	private final UUID host = UUID.randomUUID();

	private GameService.Trial tried() {
		return games.createTrial(Games.quiz(1), host, "Anna");
	}

	@Test
	void anAccountHasOneAtATime() {
		var first = tried();
		var other = games.createTrial(Games.quiz(1), UUID.randomUUID(), "Bo");

		var second = tried();

		assertThat(store.all()).containsExactlyInAnyOrder(other.game(), second.game());
		assertThatThrownBy(() -> games.finish(first.game().pin, first.game().host.token))
				.extracting(failure -> ((ApiException) failure).code())
				.isEqualTo(ErrorCode.GAME_NOT_FOUND);
	}

	@Test
	void itDoesNotCountAmongTheGamesThatAnAccountMayHost() {
		tried();
		for (int i = 0; i < GameService.MAX_GAMES_PER_HOST; i++) {
			games.create(Games.quiz(1), host);
		}

		var trial = tried();

		assertThat(store.all()).contains(trial.game()).hasSize(GameService.MAX_GAMES_PER_HOST + 1);
	}

	@Test
	void itIsNotInTheMetrics() {
		var trial = tried();
		games.connect("phone", trial.player().token);

		assertThat(games.running()).isEqualTo(new GameService.Running(0, 0));
		assertThat(games.liveConnections()).isZero();
	}

	@Test
	void itIsNotHandedOverToTheHistory() {
		var trial = tried();
		Game game = trial.game();

		games.advance(game.pin, game.host.token, GameState.Phase.LOBBY, 0);
		games.answer(game.pin, trial.player().token, 1, Games.json("{\"selected\":[\"a\"]}"));
		games.advance(game.pin, game.host.token, GameState.Phase.QUESTION_CLOSED, 1);

		assertThat(game.phase).isEqualTo(GameState.Phase.FINISHED);
		assertThat(saved).isEmpty();
	}
}
