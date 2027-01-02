package sunquizzed.game;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import jakarta.servlet.http.HttpServletRequest;
import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaLibrary;
import sunquizzed.quiz.QuizCopies;
import tools.jackson.databind.JsonNode;

/** The commands of a live game, see "Commands" in {@code docs/contracts/live-game.md}. */
@RestController
@RequestMapping("/api/games")
class GameController {

	static final String TOKEN_HEADER = "Game-Token";
	/** One for each player, at most. */
	static final int MAX_RULINGS = GameService.MAX_PLAYERS;

	private final GameService games;
	private final QuizCopies quizzes;

	private final Accounts accounts;
	private final MediaLibrary media;

	private static final Logger log = LoggerFactory.getLogger(GameController.class);

	GameController(GameService games, QuizCopies quizzes, Accounts accounts, MediaLibrary media) {
		this.media = media;
		this.accounts = accounts;
		this.games = games;
		this.quizzes = quizzes;
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	CreatedGame create(@RequestBody NewGame request) {
		UUID account = accounts.current();
		boolean ready = request.readyId() != null;
		if (ready && request.quizId() != null) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/readyId")));
		}
		UUID quizId = ready ? null : required(request.quizId(), "/quizId");
		boolean trial = Boolean.TRUE.equals(request.trial());
		if ((trial || ready) && account == null) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
		String name = trial ? accounts.playerName() : null;
		// Until the game is there to say that it holds them, no file of the quiz may be removed.
		return media.holding(() -> {
			var copy = ready ? quizzes.readyCopy(request.readyId(), request.language(),
					!Boolean.FALSE.equals(request.smallIslands()))
					: quizzes.playableCopy(quizId, account);
			if (!trial) {
				Game game = games.create(copy, account);
				return new CreatedGame(game.pin, game.host.token, null);
			}
			var created = games.createTrial(copy, account, name);
			return new CreatedGame(created.game().pin, created.game().host.token, created.player().token);
		});
	}

	@PostMapping("/{pin}/players")
	@ResponseStatus(HttpStatus.CREATED)
	Joined join(@PathVariable String pin, @RequestBody Join request, HttpServletRequest client) {
		UUID joinId = required(request.joinId(), "/joinId");
		UUID account = null;
		if (Boolean.TRUE.equals(request.asAccount())) {
			account = accounts.current();
			// Never a guest's place for one who believes to be logged in (ADR 0010).
			if (account == null) {
				throw new ApiException(ErrorCode.LOGIN_REQUIRED);
			}
		}
		Player player = games.join(pin, joinId, request.nickname(), client.getRemoteAddr(), account);
		if (account != null) {
			remember(account, player.nickname);
		}
		return new Joined(player.token);
	}

	/** The player is in the game whatever happens here, so a failure does not refuse the join. */
	private void remember(UUID account, String nickname) {
		try {
			accounts.rememberNickname(account, nickname);
		}
		catch (RuntimeException failure) {
			log.warn("Could not remember the nickname of an account: {}", failure.toString());
		}
	}

	/** The running games of the account, so that it can go on with them in another browser. */
	@GetMapping
	RunningGames running() {
		UUID account = accounts.current();
		if (account == null) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
		return new RunningGames(games.gamesOf(account));
	}

	@PostMapping("/{pin}/answers")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void answer(@PathVariable String pin, @RequestBody SentAnswer request,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		var errors = new ArrayList<FieldError>();
		if (request.questionNumber() == null) {
			errors.add(FieldError.required("/questionNumber"));
			// Whether an answer fits depends on the question, so only its absence can be told.
			if (request.answer() == null || request.answer().isNull()) {
				errors.add(FieldError.required("/answer"));
			}
		}
		ValidationFailedException.throwIfAny(errors);
		games.answer(pin, token, request.questionNumber(), request.answer());
	}

	@PutMapping("/{pin}/draft")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void draft(@PathVariable String pin, @RequestBody SentAnswer request,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		if (request.questionNumber() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/questionNumber")));
		}
		games.draft(pin, token, request.questionNumber(), request.answer());
	}

	@PostMapping("/{pin}/advance")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void advance(@PathVariable String pin, @RequestBody Advance request,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		var errors = new ArrayList<FieldError>();
		if (request.state() == null || request.state().isNull()) {
			errors.add(FieldError.required("/state"));
		}
		if (request.questionNumber() == null) {
			errors.add(FieldError.required("/questionNumber"));
		}
		ValidationFailedException.throwIfAny(errors);
		games.advance(pin, token, phase(request.state()), request.questionNumber(), request.step(),
				request.page());
	}

	@PostMapping("/{pin}/rulings")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void rule(@PathVariable String pin, @RequestBody SentRulings request,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		var errors = new ArrayList<FieldError>();
		if (request.questionNumber() == null) {
			errors.add(FieldError.required("/questionNumber"));
		}
		var rulings = rulings(request.rulings(), errors);
		ValidationFailedException.throwIfAny(errors);
		games.rule(pin, token, request.questionNumber(), rulings);
	}

	/** Adds the faults of the sent rulings; only those without any are returned. */
	private static List<GameService.Ruling> rulings(List<SentRuling> sent, List<FieldError> errors) {
		var rulings = new ArrayList<GameService.Ruling>();
		if (sent == null) {
			errors.add(FieldError.required("/rulings"));
		}
		else if (sent.isEmpty()) {
			errors.add(FieldError.tooFew("/rulings", 1));
		}
		else if (sent.size() > MAX_RULINGS) {
			errors.add(FieldError.tooMany("/rulings", MAX_RULINGS));
		}
		else {
			for (int i = 0; i < sent.size(); i++) {
				SentRuling ruling = sent.get(i);
				String at = "/rulings/" + i;
				if (ruling == null) {
					errors.add(FieldError.required(at));
					continue;
				}
				if (TextChecks.isBlank(ruling.ask())) {
					errors.add(FieldError.required(at + "/ask"));
				}
				if (TextChecks.isBlank(ruling.key())) {
					errors.add(FieldError.required(at + "/key"));
				}
				if (ruling.correct() == null) {
					errors.add(FieldError.required(at + "/correct"));
				}
				else {
					rulings.add(new GameService.Ruling(ruling.ask(), ruling.key(), ruling.correct()));
				}
			}
		}
		return rulings;
	}

	@PostMapping("/{pin}/finish")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void finish(@PathVariable String pin, @RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		games.finish(pin, token);
	}

	@PutMapping("/{pin}/lock")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void lock(@PathVariable String pin, @RequestBody Lock request,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		if (request.locked() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/locked")));
		}
		games.lock(pin, token, request.locked());
	}

	/** Only the names of the states: a mapper would also take their ordinal numbers. */
	private static GameState.Phase phase(JsonNode name) {
		for (GameState.Phase phase : GameState.Phase.values()) {
			if (name.isString() && phase.name().equals(name.asString())) {
				return phase;
			}
		}
		throw new ApiException(ErrorCode.MALFORMED_REQUEST);
	}

	@DeleteMapping("/{pin}/players/{playerId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void removePlayer(@PathVariable String pin, @PathVariable String playerId,
			@RequestHeader(name = TOKEN_HEADER, required = false) String token) {
		games.removePlayer(pin, token, Ids.parse(playerId));
	}

	private static UUID required(JsonNode value, String pointer) {
		UUID id = Ids.read(value);
		if (id == null) {
			throw new ValidationFailedException(List.of(FieldError.required(pointer)));
		}
		return id;
	}

	record NewGame(JsonNode quizId, String readyId, String language, Boolean smallIslands, Boolean trial) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record CreatedGame(String pin, String token, String playerToken) {
	}

	record Join(JsonNode joinId, String nickname, Boolean asAccount) {
	}

	record Joined(String token) {
	}

	record Lock(Boolean locked) {
	}

	record RunningGames(List<GameService.RunningGame> games) {
	}

	record SentAnswer(Integer questionNumber, JsonNode answer) {
	}

	record Advance(JsonNode state, Integer questionNumber, Integer step, Integer page) {
	}

	record SentRulings(Integer questionNumber, List<SentRuling> rulings) {
	}

	record SentRuling(String ask, String key, Boolean correct) {
	}
}
