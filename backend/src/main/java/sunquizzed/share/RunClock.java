package sunquizzed.share;

import java.time.Duration;
import java.time.Instant;

import sunquizzed.questiontype.Judging;
import sunquizzed.questiontype.QuestionTypes;
import sunquizzed.questiontype.Timing;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * The course of a run, from times alone: each request brings it to where it should be by now, also
 * after hours away or a restart of the server. Times count from when each thing was due.
 */
class RunClock {

	/** As a live game closes a question a second after its time, for an answer that is on its way. */
	static final Duration CLOSING_DELAY = Duration.ofSeconds(1);

	private final QuestionTypes types;

	RunClock(QuestionTypes types) {
		this.types = types;
	}

	/** Shows the question of this number, from {@code now}. */
	void begin(Run run, Asked asked, int number, Instant now) {
		run.question = number;
		run.page = 0;
		run.answer = null;
		run.draft = null;
		run.result = null;
		run.openedAt = null;
		run.step = 1;
		run.since = now;
		if (Judging.isRead(types.asks(), asked.design(), asked.timing(), asked.readingTime())) {
			run.phase = Run.Phase.QUESTION_READING;
		}
		else {
			run.phase = Run.Phase.QUESTION_OPEN;
			run.openedAt = now;
		}
	}

	/**
	 * Shows an info page after the latest question. No time runs on it, and what is kept of that
	 * question stays, so that its answer may arrive again.
	 */
	void show(Run run, int page, Instant now) {
		run.phase = Run.Phase.PAGE;
		run.page = page;
		run.since = now;
	}

	/** After the last question and its pages. */
	void finish(Run run, Instant now) {
		run.phase = Run.Phase.FINISHED;
		run.page = 0;
		run.finishedAt = now;
		run.answer = null;
		run.draft = null;
		run.result = null;
	}

	/**
	 * Nothing happens on an info page or once finished.
	 *
	 * @param asked the run's current question
	 */
	void bringTo(Run run, Asked asked, Instant now) {
		if (run.phase == Run.Phase.QUESTION_READING) {
			Instant due = run.since.plus(asked.readingTime());
			if (now.isBefore(due)) {
				return;
			}
			run.phase = Run.Phase.QUESTION_OPEN;
			run.since = due;
			run.openedAt = due;
		}
		while (run.phase == Run.Phase.QUESTION_OPEN && asked.timing() != Timing.NONE) {
			Instant due = run.since.plus(stepTime(asked, run.step));
			if (now.isBefore(due.plus(CLOSING_DELAY))) {
				return;
			}
			if (run.step < types.asks().steps(asked.design())) {
				run.step++;
				run.since = due;
			}
			else {
				close(run, asked, due.plus(CLOSING_DELAY));
			}
		}
	}

	/** The next clue, or else the question closes. The run must be open. */
	void onward(Run run, Asked asked, Instant now) {
		if (run.step < types.asks().steps(asked.design())) {
			run.step++;
			run.since = now;
		}
		else {
			close(run, asked, now);
		}
	}

	/**
	 * Judges what was answered, or else what was filled in, and gives the points.
	 *
	 * @param closedAt when the question closes, which is when a draft counts as sent, so that not
	 * sending never gives more than sending (ADR 0038)
	 */
	void close(Run run, Asked asked, Instant closedAt) {
		JsonNode design = asked.design();
		// A draft has the last step (ADR 0029).
		if (run.answer == null && run.draft != null) {
			run.answer = new Run.Sent(run.draft, Math.max(0, Duration.between(run.openedAt, closedAt).toMillis()),
					types.asks().steps(design));
		}
		else {
			run.draft = null;
		}
		JsonNode value = run.answer == null ? JsonNodeFactory.instance.objectNode() : run.answer.value();
		int maxPoints = Judging.maxPoints(design, asked.maxPoints(), run.answer == null ? run.step : run.answer.step());
		var judged = Judging.judge(types, design, value, Judging.unlisted(types.asks(), design, value), asked.timing(),
				maxPoints, Duration.ofMillis(run.answer == null ? 0 : run.answer.elapsedMillis()), asked.timeLimit());
		run.result = judged;
		run.scores.add(new Run.Score(judged.share(), judged.points()));
		run.points += judged.points();
		run.phase = Run.Phase.QUESTION_CLOSED;
	}

	Duration stepTime(Asked asked, int step) {
		return Judging.stepTime(types.asks(), asked.design(), step, asked.timing(), asked.timeLimit(),
				asked.readingTime());
	}
}
