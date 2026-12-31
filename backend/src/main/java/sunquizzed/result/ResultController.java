package sunquizzed.result;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;

import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.Ids;
import sunquizzed.questiontype.QuestionTypes;

/**
 * A user's own history. A guest has none, so these need login. A game of anyone else is as one that
 * does not exist. Each answer is read from one snapshot.
 */
@RestController
@RequestMapping("/api/results")
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
class ResultController {

	static final int PAGE_SIZE = 20;

	private final ResultRepository repository;
	private final Accounts accounts;

	private final QuestionTypes types;

	ResultController(ResultRepository repository, Accounts accounts, QuestionTypes types) {
		this.types = types;
		this.repository = repository;
		this.accounts = accounts;
	}

	@GetMapping("/played")
	Results.Page<Results.Played> played(@RequestParam(required = false) String before) {
		UUID account = account();
		UUID cursor = before == null ? null : Ids.parse(before);
		if (cursor != null && !repository.hasPlayed(account, cursor)) {
			throw new ApiException(ErrorCode.RESULT_NOT_FOUND);
		}
		var rows = repository.played(account, cursor, PAGE_SIZE + 1);
		return page(rows.stream()
				.map(row -> new Results.Played(row.gameId(), row.finishedAt(), row.quizTitle(), row.place(),
						row.points(), row.playerCount(), correct(row.answers()), row.questionsPlayed(),
						row.questionCount()))
				.toList(), Results.Played::gameId);
	}

	@GetMapping("/played/{gameId}")
	Results.PlayedDetail playedGame(@PathVariable String gameId) {
		var row = repository.playedGame(account(), Ids.parse(gameId))
				.orElseThrow(() -> new ApiException(ErrorCode.RESULT_NOT_FOUND));
		var questions = repository.questions(row.playedQuiz());
		var answered = new ArrayList<Results.PlayedQuestion>();
		for (int i = 0; i < row.questionsPlayed(); i++) {
			int number = i + 1;
			var question = questions.get(i);
			var own = row.answers().stream().filter(each -> each.number() == number).findFirst().orElse(null);
			var tally = own == null ? null : own.tally();
			answered.add(new Results.PlayedQuestion(number,
					own == null || own.maxPoints() == null ? question.maxPoints() : own.maxPoints(),
					types.asks().shown(question.design(), false, true, 1), types.asks().solution(question.design()),
					own == null ? null : own.answer(),
					own == null ? null : own.share(), own == null ? null : own.points(),
					tally == null ? null : tally.right(), tally == null ? null : tally.wrong(),
					tally == null ? null : tally.missed(), own == null ? null : own.shares()));
		}
		return new Results.PlayedDetail(row.gameId(), row.finishedAt(), row.quizTitle(), row.place(), row.points(),
				row.playerCount(), correct(row.answers()), row.questionsPlayed(), row.questionCount(), answered);
	}

	@GetMapping("/hosted")
	Results.Page<Results.Hosted> hosted(@RequestParam(required = false) String before) {
		UUID account = account();
		UUID cursor = before == null ? null : Ids.parse(before);
		if (cursor != null && repository.hostedGame(account, cursor).isEmpty()) {
			throw new ApiException(ErrorCode.RESULT_NOT_FOUND);
		}
		return page(repository.hosted(account, cursor, PAGE_SIZE + 1), Results.Hosted::gameId);
	}

	@GetMapping("/hosted/{gameId}")
	Results.HostedDetail hostedGame(@PathVariable String gameId) {
		UUID account = account();
		var game = repository.hostedGame(account, Ids.parse(gameId))
				.orElseThrow(() -> new ApiException(ErrorCode.RESULT_NOT_FOUND));
		var questions = repository.questions(repository.playedQuizOf(game.gameId()))
				.subList(0, game.questionsPlayed());
		return new Results.HostedDetail(game.gameId(), game.finishedAt(), game.quizTitle(), game.playerCount(),
				game.questionsPlayed(), game.questionCount(), repository.players(game.gameId(), account),
				HostedQuestions.of(types.asks(), questions, repository.answers(game.gameId())));
	}

	private UUID account() {
		UUID account = accounts.current();
		if (account == null) {
			throw new ApiException(ErrorCode.LOGIN_REQUIRED);
		}
		return account;
	}

	private static int correct(List<FinishedGame.Answered> answers) {
		return (int) answers.stream().filter(answer -> answer.share() != null && answer.share() == 1).count();
	}

	/** @param rows one more than a page, if there are that many */
	private static <T> Results.Page<T> page(List<T> rows, Function<T, UUID> id) {
		if (rows.size() <= PAGE_SIZE) {
			return new Results.Page<>(rows, null);
		}
		var games = rows.subList(0, PAGE_SIZE);
		return new Results.Page<>(games, id.apply(games.getLast()));
	}
}
