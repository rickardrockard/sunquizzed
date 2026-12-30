package sunquizzed.questiontype;

import java.util.List;
import java.util.Map;
import java.util.Set;

import tools.jackson.databind.JsonNode;

/** A block that decides which answers are correct. */
interface ScoringBlock {

	String name();

	/** @param value null if the client sent none */
	BlockValue read(JsonNode value, InputBlock.Input input, ValueReader reader);

	/**
	 * One verdict per answer, in the same order. All answers to the question are given at once, so
	 * that players can be compared. No side effects; may be called again.
	 *
	 * @param input the settings of the type merged with the values of the question
	 * @param scoring likewise
	 */
	List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers);

	/**
	 * The solution as shown once the question has closed, which the host's rulings may change.
	 *
	 * @param ruledCorrect the answers that the host has accepted: by key, the text of each
	 * @param ruledWrong the keys of those that the host has refused
	 */
	default JsonNode solution(JsonNode scoring, Map<String, String> ruledCorrect, Set<String> ruledWrong) {
		return scoring;
	}
}
