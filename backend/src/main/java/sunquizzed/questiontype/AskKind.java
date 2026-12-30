package sunquizzed.questiontype;

import java.util.List;
import java.util.Map;
import java.util.Set;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** What a player does with some blocks of a design: one for each {@code do}. */
interface AskKind {

	String name();

	/** The fields of such an ask, besides {@code id} and {@code do}. */
	Set<String> fields();

	/**
	 * @param blockIds of the whole design
	 * @param type whether it is the layout of a type, which holds no right answer
	 */
	void check(ObjectNode ask, String pointer, Set<String> blockIds, boolean type, List<FieldError> errors);

	/** Adds what the layout of a type keeps of the ask, besides {@code blocks}. */
	void layout(JsonNode ask, ObjectNode layout);

	/**
	 * @param value what the player sent for this ask, or null
	 * @param order the ids of the design's blocks, in its order
	 * @return the value to keep, or null if it has faults
	 */
	JsonNode checkAnswer(JsonNode ask, JsonNode value, String pointer, List<String> order, List<FieldError> errors);

	/**
	 * @param answer from {@link #checkAnswer}
	 * @return how right it is, from 0 to 1
	 */
	double share(JsonNode ask, JsonNode answer);

	JsonNode solution(JsonNode ask, List<String> order);

	Map<String, Integer> counts(JsonNode ask, List<JsonNode> answers, List<String> order);
}
