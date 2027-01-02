package sunquizzed.share;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.time.Instant;

import org.junit.jupiter.api.Test;

import sunquizzed.questiontype.TestQuestionTypes;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.json.JsonMapper;

/** The clock of a run, from times alone. */
class RunClockTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();
	private static final Instant START = Instant.parse("2026-12-30T12:00:00Z");

	private static final String ONE_FIELD = """
			{"rows":[[{"id":"a1","blocks":[{"id":"t","block":"text","text":"Which?"},{"id":"f","block":"field"}]}]],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""";

	private static final String CLUES = """
			{"rows":[[{"id":"a1","blocks":[{"id":"c2","block":"text","text":"Second","step":2},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""";

	/** Four seconds of sound at once, and six with the clue. */
	private static final String SOUND = """
			{"rows":[[{"id":"a1","blocks":[{"id":"s","block":"media",
			   "file":"0b7e9a2e-0000-4000-8000-000000000000.mp3","kind":"sound",
			   "parts":[{"from":0,"to":4},{"from":10,"to":16,"step":2}]},
			  {"id":"t","block":"text","text":"Which?"},
			  {"id":"f","block":"field"}]}]],
			 "stepPoints":[500],
			 "asks":[{"id":"k1","do":"type","blocks":["f"],"right":{"texts":["Oslo"]}}]}""";

	private final RunClock course = new RunClock(TestQuestionTypes.create());

	private static Asked asked(Timing timing, int readingSeconds, String design) {
		return new Asked(timing, 20, readingSeconds, 1000, JSON.readTree(design));
	}

	@Test
	void noTimeRunsOnAPage() {
		var asked = asked(Timing.SPEED, 5, ONE_FIELD);
		var run = begun(asked);
		course.show(run, 1, START);

		course.bringTo(run, asked, START.plus(Duration.ofDays(3)));

		assertThat(run.phase).isEqualTo(Run.Phase.PAGE);
		assertThat(run.page).isEqualTo(1);
		course.begin(run, asked, 2, START.plus(Duration.ofDays(3)));
		assertThat(run.page).isZero();
		assertThat(run.since).isEqualTo(START.plus(Duration.ofDays(3)));
	}

	private Run begun(Asked asked) {
		var run = new Run();
		course.begin(run, asked, 1, START);
		return run;
	}

	private Run at(Run run, Asked asked, double seconds) {
		course.bringTo(run, asked, START.plusMillis(Math.round(seconds * 1000)));
		return run;
	}

	@Test
	void afterTheReadingTheAnswersOpenAndASecondAfterTheTimeTheQuestionCloses() {
		var asked = asked(Timing.LIMIT, 5, ONE_FIELD);
		var run = begun(asked);

		assertThat(run.phase).isEqualTo(Run.Phase.QUESTION_READING);
		assertThat(at(run, asked, 4.9).phase).isEqualTo(Run.Phase.QUESTION_READING);
		assertThat(at(run, asked, 5.5).phase).isEqualTo(Run.Phase.QUESTION_OPEN);
		// From when it was due, not from when it was asked about.
		assertThat(run.openedAt).isEqualTo(START.plusSeconds(5));
		assertThat(at(run, asked, 25.9).phase).isEqualTo(Run.Phase.QUESTION_OPEN);
		assertThat(at(run, asked, 26).phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
		assertThat(run.points).isZero();
		assertThat(run.scores).hasSize(1);
	}

	@Test
	void whoComesBackAfterAnHourFindsItClosedWithTheDraftAsTheAnswer() {
		var asked = asked(Timing.LIMIT, 5, ONE_FIELD);
		var run = begun(asked);
		at(run, asked, 6);
		run.draft = JSON.readTree("{\"k1\":\"oslo\"}");

		at(run, asked, 3600);

		assertThat(run.phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
		assertThat(run.points).isEqualTo(1000);
		// Once only.
		at(run, asked, 7200);
		assertThat(run.points).isEqualTo(1000);
		assertThat(run.scores).hasSize(1);
	}

	@Test
	void eachClueHasTheTimeAndADraftGetsThePointsOfTheLast() {
		var asked = asked(Timing.LIMIT, 0, CLUES);
		var run = begun(asked);
		run.draft = JSON.readTree("{\"k1\":\"Oslo\"}");

		assertThat(at(run, asked, 20.9).step).isEqualTo(1);
		assertThat(at(run, asked, 21).step).isEqualTo(2);
		assertThat(run.since).isEqualTo(START.plusSeconds(20));
		assertThat(at(run, asked, 40.9).phase).isEqualTo(Run.Phase.QUESTION_OPEN);
		assertThat(at(run, asked, 41).phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
		assertThat(run.points).isEqualTo(500);
	}

	@Test
	void thePartsOfASoundAddToTheTimeOfTheirStep() {
		var asked = asked(Timing.LIMIT, 3, SOUND);
		var run = begun(asked);

		// A second more than the parts last: 3 s of reading, then 20 + 5 - 3 s for the first step and 20 + 7 s
		// for the second.
		assertThat(at(run, asked, 25.9).step).isEqualTo(1);
		assertThat(at(run, asked, 26).step).isEqualTo(2);
		assertThat(run.since).isEqualTo(START.plusSeconds(25));
		assertThat(at(run, asked, 52.9).phase).isEqualTo(Run.Phase.QUESTION_OPEN);
		assertThat(at(run, asked, 53).phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
	}

	@Test
	void severalStepsMayPassAtOnce() {
		var asked = asked(Timing.LIMIT, 0, CLUES);
		var run = at(begun(asked), asked, Duration.ofDays(1).toSeconds());

		assertThat(run.phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
		assertThat(run.step).isEqualTo(2);
	}

	@Test
	void withoutTimingNothingHappensByItself() {
		var asked = asked(Timing.NONE, 5, CLUES);
		var run = begun(asked);

		assertThat(run.phase).isEqualTo(Run.Phase.QUESTION_OPEN);
		assertThat(at(run, asked, 86400).step).isEqualTo(1);
		course.onward(run, asked, START.plusSeconds(86400));
		assertThat(run.step).isEqualTo(2);
		course.onward(run, asked, START.plusSeconds(86401));
		assertThat(run.phase).isEqualTo(Run.Phase.QUESTION_CLOSED);
	}

	@Test
	void aDraftIsAsFastAsTheClosingAndNotAsTheChoice() {
		var asked = asked(Timing.SPEED, 0, ONE_FIELD);
		var timedOut = begun(asked);
		timedOut.draft = JSON.readTree("{\"k1\":\"Oslo\"}");
		at(timedOut, asked, 3600);
		assertThat(timedOut.points).isEqualTo(500);
		// Kept, as it says that it was never sent.
		assertThat(timedOut.draft).isNotNull();

		var movedOn = begun(asked);
		movedOn.draft = JSON.readTree("{\"k1\":\"Oslo\"}");
		course.close(movedOn, asked, START.plusSeconds(10));
		assertThat(movedOn.points).isEqualTo(750);

		var sent = begun(asked);
		sent.draft = JSON.readTree("{\"k1\":\"Oslo\"}");
		sent.answer = new Run.Sent(sent.draft, 1000, 1);
		course.close(sent, asked, START.plusSeconds(1));
		assertThat(sent.points).isEqualTo(975);
		assertThat(sent.draft).isNull();
	}
}
