package sunquizzed.game;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

import sunquizzed.questiontype.Timing;
import sunquizzed.quiz.QuizCopy;
import tools.jackson.databind.JsonNode;

/**
 * One live game. Everything that changes, here and in the participants, is read and written only
 * while holding {@link #lock}.
 */
class Game {

	final ReentrantLock lock = new ReentrantLock();
	/** Known from the start, so that saving the results twice has no effect. */
	final UUID id;
	final String pin;
	/** A host who tries the quiz alone: see "Trying a quiz" in {@code docs/contracts/studio.md}. */
	boolean trial;
	final QuizCopy quiz;
	final Instant createdAt;
	/** In the order that they are played. */
	final List<LiveQuestion> questions;
	final Participant host;
	/** See {@link GameSizes}. Set before the game can be found, and never changed. */
	long size;
	/** The players in the game, by their id, in the order that they joined. */
	final Map<UUID, Player> players = new LinkedHashMap<>();
	/**
	 * The player that each join gave, by its secret id; those removed since are kept. Several ids
	 * can give one player.
	 */
	final Map<String, Player> joins = new LinkedHashMap<>();
	/** Every player that there has been, whose tokens go with the game. */
	final List<Player> everyone = new ArrayList<>();
	GameState.Phase phase = GameState.Phase.LOBBY;
	/** By the host: nobody new joins. */
	boolean locked;
	/** Of the latest question, counted from 1; 0 before the first. */
	int questionNumber;
	/**
	 * Of the info page that is shown, counted from 1 among those at its place; 0 between the opening
	 * of a question and the next page.
	 */
	int page;
	/**
	 * The distinct answers to the current question, if the host rules on them: by key, the first that
	 * arrived, in the order of arrival. One that no player has any longer keeps its place.
	 */
	final Map<String, JsonNode> distinctAnswers = new LinkedHashMap<>();
	/** The host's rulings on the current question: by key, whether such an answer is correct. */
	final Map<String, Boolean> rulings = new HashMap<>();
	/** Those on the question before, which is where a restart takes an open one back to. */
	Map<String, Boolean> earlierRulings = Map.of();
	/** Set by every change that is to be saved. */
	volatile boolean unsaved = true;
	Instant finishedAt;
	/** How many questions have closed, which are the first ones, and when the latest did. */
	int questionsClosed;
	Instant lastClosedAt;
	/** Set once the results have been handed over to be saved, or found not to be. */
	boolean recorded;
	/** When the current question was first shown, without its options. Unused without a reading time. */
	Instant readingSince;
	/** When the options of the current question were shown and its clock started. */
	Instant openedAt;
	/**
	 * The step of the current question that is shown, from 1 (ADR 0029). Also read without the lock,
	 * by an answer as it arrives.
	 */
	volatile int step = 1;
	/** When that step was shown: the time limit is for each. */
	Instant stepOpenedAt;
	/**
	 * The number of the latest question whose options have been shown. Also read without the lock,
	 * by an answer as it arrives: unlike a time, it stays right if the server's clock is set back.
	 */
	volatile int optionsShownFor;
	/** Set while the host has not been sent the latest answers: see {@link GameService#tick}. */
	boolean hostBehind;
	/** Set once a failure of this game has been logged: it would recur at every tick. */
	boolean failureLogged;
	/** Raised by every change that any participant can see. */
	long revision;
	/** Set when the game is removed: whoever found it just before must then treat it as unknown. */
	boolean ended;

	/** A game as saved. */
	Game(UUID id, String pin, QuizCopy quiz, Instant createdAt, Set<String> hostTokens, Instant now) {
		this.id = id;
		this.pin = pin;
		this.quiz = quiz;
		this.createdAt = createdAt;
		this.questions = quiz.questions().stream().map(LiveQuestion::of).toList();
		this.host = new Participant(this, null, now);
		this.host.tokens.addAll(hostTokens);
	}

	Game(String pin, QuizCopy quiz, String hostToken, Instant now) {
		this.id = UUID.randomUUID();
		this.pin = pin;
		this.quiz = quiz;
		this.createdAt = now;
		this.questions = quiz.questions().stream().map(LiveQuestion::of).toList();
		this.host = new Participant(this, hostToken, now);
	}

	/** The info pages that stand after the latest question, or before the first. */
	List<QuizCopy.Page> pagesHere() {
		return quiz.pages().stream().filter(each -> each.after() == questionNumber).toList();
	}

	/** Whether the step that {@code advance} takes from here is an info page. */
	boolean pageIsNext() {
		boolean place = switch (phase) {
			case LOBBY, LEADERBOARD, PAGE -> true;
			// Only after the last question: the others have the leaderboard first.
			case QUESTION_CLOSED -> questionNumber == questions.size();
			case QUESTION_READING, QUESTION_OPEN, FINISHED -> false;
		};
		return place && page < pagesHere().size();
	}

	/** The current question, which there is from the first opening. */
	LiveQuestion question() {
		return questions.get(questionNumber - 1);
	}

	/**
	 * How many answers the current question waits for in all: from the players in it who are
	 * connected, or have answered already. Without a time limit, from all who are in it, as their
	 * phones may sleep while they think (ADR 0014).
	 */
	int expectedAnswers() {
		boolean all = question().timing() == Timing.NONE;
		return (int) players.values()
				.stream()
				.filter(player -> player.playing()
						&& (all || player.connected || player.answers.containsKey(questionNumber)))
				.count();
	}

	/** True once every expected answer is in, and there is at least one. */
	boolean allAnswered() {
		int received = (int) players.values()
				.stream()
				.filter(player -> player.answers.containsKey(questionNumber))
				.count();
		return received > 0 && received == expectedAnswers();
	}

	/** The account's place among the players in the game, or null. */
	Player playerOf(UUID accountId) {
		return players.values()
				.stream()
				.filter(player -> accountId.equals(player.accountId))
				.findFirst()
				.orElse(null);
	}

	/** The host and everyone who has joined. */
	List<Participant> participants() {
		var all = new ArrayList<Participant>(everyone);
		all.add(host);
		return all;
	}
}
