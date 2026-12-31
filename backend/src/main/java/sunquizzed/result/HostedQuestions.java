package sunquizzed.result;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import sunquizzed.questiontype.Asks;
import tools.jackson.databind.JsonNode;

/**
 * How each question of a game went, from the answers that are stored, see docs/contracts/history.md.
 * What is not stored is left out, never counted as 0: the players of deleted accounts, and answers
 * that the host never judged.
 */
final class HostedQuestions {

	private HostedQuestions() {
	}

	/**
	 * @param questions those that closed
	 * @param results the answers of each player whose answers are kept
	 */
	static List<Results.HostedQuestion> of(Asks asks, List<FinishedGame.Question> questions,
			List<List<FinishedGame.Answered>> results) {
		var byNumber = new LinkedHashMap<Integer, List<FinishedGame.Answered>>();
		results.forEach(each -> each
				.forEach(answered -> byNumber.computeIfAbsent(answered.number(), number -> new ArrayList<>())
						.add(answered)));
		var all = new ArrayList<Results.HostedQuestion>();
		for (int i = 0; i < questions.size(); i++) {
			all.add(question(asks, i + 1, questions.get(i).design(), byNumber.getOrDefault(i + 1, List.of())));
		}
		return all;
	}

	private static Results.HostedQuestion question(Asks asks, int number, JsonNode design,
			List<FinishedGame.Answered> in) {
		var shares = in.stream().map(FinishedGame.Answered::share).filter(Objects::nonNull).toList();
		boolean several = asks.parts(design) > 1;
		Integer players = shares.isEmpty() ? null : shares.size();
		Integer right = players == null || several ? null
				: (int) shares.stream().filter(share -> share == 1).count();
		Double share = players == null || !several ? null
				: shares.stream().mapToDouble(Double::doubleValue).average().orElseThrow();
		var given = in.stream().map(FinishedGame.Answered::answer).filter(Objects::nonNull).toList();
		var counts = in.isEmpty() ? null : asks.counts(design, given);
		return new Results.HostedQuestion(number, asks.shown(design, false, true, 1),
				asks.solution(design, accepted(asks, design, several, in), Map.of()),
				counts == null || counts.isEmpty() ? null : counts, players, right, share);
	}

	/** The typed texts that were right, so that those that the host accepted are among the solution. */
	private static Map<String, String> accepted(Asks asks, JsonNode design, boolean several,
			List<FinishedGame.Answered> in) {
		var accepted = new LinkedHashMap<String, String>();
		for (var answered : in) {
			if (answered.answer() == null) {
				continue;
			}
			for (String key : asks.keys(design, answered.answer())) {
				String ask = key.substring(0, key.indexOf(':'));
				boolean right = several
						? answered.shares() != null && answered.shares().path(ask).asDouble(0) == 1
						: answered.share() != null && answered.share() == 1;
				if (right) {
					accepted.putIfAbsent(key, answered.answer().path(ask).asString());
				}
			}
		}
		return accepted;
	}
}
