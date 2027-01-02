package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import sunquizzed.flag.Flags;
import tools.jackson.databind.json.JsonMapper;

/** The points, without a database. The verdicts are tested with each kind of ask. */
class JudgingTest {

	private final QuestionTypes types = new QuestionTypes(JsonMapper.builder().build(), List.of(), List.of(),
			new Flags(JsonMapper.builder().build()));

	private static final Duration LIMIT = Duration.ofSeconds(20);

	@ParameterizedTest
	@CsvSource({
			// The first instant, half way, the last instant of the limit and the extra second.
			"0, 1000", "1, 1000", "10000, 750", "19999, 500", "20000, 500", "20001, 500", "21000, 500",
			// A clock that steps backwards gives no more than the maximum.
			"-1000, 1000" })
	void aCorrectAnswerGivesHalfToAllOfTheMaximumBySpeed(long millis, int points) {
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(millis), LIMIT, 0)).isEqualTo(points);
	}

	@Test
	void pointsAreRoundedToTheNearest() {
		// 1000 * (1 - 0.5 * 30 / 20000) = 999.25, and with 10 ms instead 999.75.
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(30), LIMIT, 0)).isEqualTo(999);
		assertThat(types.points(1000, 1, Timing.SPEED, Duration.ofMillis(10), LIMIT, 0)).isEqualTo(1000);
		// Halves go up for a right answer: one to a question of 1 point is worth it however late it comes.
		assertThat(types.points(1, 1, Timing.SPEED, LIMIT, LIMIT, 0)).isEqualTo(1);
		assertThat(types.points(1, 1, Timing.SPEED, Duration.ofHours(1), LIMIT, 0)).isEqualTo(1);
		// Down for a partly right one.
		assertThat(types.points(1, 0.5, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(1000, 0.5, Timing.SPEED, Duration.ofSeconds(10), LIMIT, 0)).isEqualTo(375);
	}

	@Test
	void aPartlyRightAnswerIsRoundedDown() {
		// So a question of 1 point is only given for a fully right answer.
		assertThat(types.points(1, 0.999, Timing.NONE, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(1000, 0.9996, Timing.NONE, Duration.ZERO, LIMIT, 0)).isEqualTo(999);
		// 0.57 * 100 is a little less than 57 as a double.
		assertThat(types.points(100, 0.57, Timing.LIMIT, Duration.ZERO, LIMIT, 0)).isEqualTo(57);
	}

	@Test
	void aWrongAnswerOrAMaximumOfZeroGivesNothing() {
		assertThat(types.points(1000, 0, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(0, 1, Timing.SPEED, Duration.ZERO, LIMIT, 0)).isZero();
		assertThat(types.points(0, 1, Timing.SPEED, Duration.ofSeconds(21), LIMIT, 0)).isZero();
	}

	@Test
	void withoutTheSpeedBonusTheTimeDoesNotCount() {
		for (Timing timing : List.of(Timing.LIMIT, Timing.NONE)) {
			assertThat(types.points(1000, 1, timing, Duration.ofHours(1), LIMIT, 0)).isEqualTo(1000);
			assertThat(types.points(1000, 0.5, timing, Duration.ZERO, LIMIT, 0)).isEqualTo(500);
			assertThat(types.points(1000, 0, timing, Duration.ZERO, LIMIT, 0)).isZero();
		}
	}

	@Test
	void speedDoesNotDependOnTheStep() {
		assertThat(Speed.factor(Duration.ofSeconds(5), LIMIT, 4))
				.isEqualTo(Speed.factor(Duration.ofSeconds(5), LIMIT, 0))
				.isEqualTo(0.875);
	}

	@ParameterizedTest
	@ValueSource(doubles = { -0.1, 1.1, Double.NaN })
	void aShareIsFromZeroToOne(double share) {
		assertThatThrownBy(() -> new Verdict(share)).isInstanceOf(IllegalArgumentException.class);
	}
}
