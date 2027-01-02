package sunquizzed.share;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import sunquizzed.questiontype.Judging;
import tools.jackson.databind.JsonNode;

/** Where one player of a share is. {@link RunClock} moves it; nothing of it lives between requests. */
class Run {

	enum Phase {
		QUESTION_READING, QUESTION_OPEN, QUESTION_CLOSED, PAGE, FINISHED
	}

	/** What was right in one question, and what it gave. */
	record Score(double share, int points) {
	}

	/** An answer, with the time it took from the opening, and the step it arrived at. */
	record Sent(JsonNode value, long elapsedMillis, int step) {
	}

	UUID share;
	int number;
	UUID account;
	/** Null once its account is deleted. */
	String nickname;
	boolean removed;
	/** The latest question, from 1; 0 on an info page before the first. */
	int question;
	Phase phase;
	/** On an info page: its number, from 1, among those that stand after the question. Otherwise 0. */
	int page;
	int step;
	/** Since when it has been read, or since when the step has been open. */
	Instant since;
	Instant openedAt;
	Sent answer;
	/** What is filled in. Once closed, it is kept only if it became the answer. */
	JsonNode draft;
	/** No draft is taken before this. */
	Instant draftAfter;
	Judging.Judged result;
	List<Score> scores = new ArrayList<>();
	int points;
	Instant finishedAt;
}
