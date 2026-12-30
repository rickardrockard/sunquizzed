package sunquizzed.result;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.Timing;
import tools.jackson.databind.json.JsonMapper;

/** The stored form of a saved question, which rows of before must still be read as. */
class FinishedGameTest {

	private final JsonMapper json = JsonMapper.builder().build();

	@Test
	void aSavedQuestionWithoutATimingHadTheSpeedBonus() {
		var old = json.readValue("""
				{"maxPoints":1000,"timeLimitSeconds":20,"content":[],"input":{},"scoring":{}}""",
				FinishedGame.Question.class);

		assertThat(old.timing()).isEqualTo(Timing.SPEED);
	}

	@Test
	void theTimingIsStoredByItsCode() {
		for (Timing timing : Timing.values()) {
			var question = new FinishedGame.Question(1000, timing, 20, List.of(), json.createObjectNode(),
					json.createObjectNode());
			String stored = json.writeValueAsString(question);

			assertThat(stored).contains("\"timing\":\"" + timing.code() + "\"");
			assertThat(json.readValue(stored, FinishedGame.Question.class)).isEqualTo(question);
		}
	}
}
