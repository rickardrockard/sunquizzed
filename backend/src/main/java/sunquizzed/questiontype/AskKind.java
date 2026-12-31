package sunquizzed.questiontype;

import java.util.List;
import java.util.Map;
import java.util.Set;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * What a player does with some blocks of a design: one for each {@code do}. An ask has one or more
 * {@link Part parts}, each judged by itself.
 *
 * <p>{@code blocks} is every block of the design by its id, in the order of the design.
 */
interface AskKind {

	String name();

	/** The fields of such an ask, besides {@code id} and {@code do}. */
	Set<String> fields();

	/**
	 * @param blocks as sent, also where they have faults
	 * @param type whether it is the layout of a type, which holds no right answer
	 */
	void check(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, boolean type, List<FieldError> errors);

	/** The other blocks that the ask takes for itself, as the scale that things are placed on. */
	default List<String> uses(JsonNode ask) {
		return List.of();
	}

	/**
	 * Whether the order of the blocks in the design may tell what is right, so that it is not shown
	 * before the question is closed.
	 */
	default boolean hidesOrder() {
		return false;
	}

	/** Adds to the layout of a type the ids that the ask names besides {@code blocks}, as renamed. */
	default void rename(JsonNode ask, ObjectNode layout, Map<String, String> renamed) {
	}

	/**
	 * Checks what the ask names that is no block to answer with, once all asks are known.
	 *
	 * @param areas the ids of the areas
	 * @param asked the ids of the blocks that are in an ask
	 */
	default void checkTargets(ObjectNode ask, String pointer, Map<String, JsonNode> blocks, Set<String> areas,
			Set<String> asked, boolean type, List<FieldError> errors) {
	}

	/** Adds what the layout of a type keeps of the ask, besides {@code blocks}. */
	default void layout(JsonNode ask, ObjectNode layout) {
	}

	/**
	 * @param value what the player sent for this ask; null if nothing was sent, which the kind of an
	 * ask with one part refuses. Where a question has several parts, such an ask is not given here.
	 * @return the value to keep; null if it has faults, or, without adding one, if no part of it is
	 * filled in
	 */
	JsonNode checkAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode value, String pointer,
			List<FieldError> errors);

	/** How many parts the ask has, at least 1, whatever is answered. */
	default int partCount(JsonNode ask, Map<String, JsonNode> blocks) {
		return 1;
	}

	/**
	 * What the answer calls each of the {@link #parts}, in their order, or null for an ask whose
	 * answer is one value, which is one part.
	 */
	default List<String> partIds(JsonNode ask, Map<String, JsonNode> blocks) {
		return null;
	}

	/**
	 * Every part of the ask, {@link #partCount} of them, as an answer did.
	 *
	 * @param answer from {@link #checkAnswer}, or null if the ask was left out
	 * @param ruling the host's on the answer, or null; only where {@link #ruledByHost}
	 */
	List<Part> parts(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer, Boolean ruling);

	/** Whether the answer is a text that the host rules on if it is not listed (ADR 0015). */
	default boolean ruledByHost(JsonNode ask, Map<String, JsonNode> blocks) {
		return false;
	}

	JsonNode solution(JsonNode ask, Map<String, JsonNode> blocks);

	/**
	 * How many answered in each way, or null where answers cannot be counted: the host then sees each
	 * one as it was given.
	 *
	 * @param answers of those who filled in the ask
	 */
	default Map<String, Integer> counts(JsonNode ask, Map<String, JsonNode> blocks, List<JsonNode> answers) {
		return null;
	}

	/** The layers of maps that would name what is right, see {@link ContentBlock#conceal}. */
	default Set<String> telling(JsonNode ask, Map<String, JsonNode> blocks) {
		return Set.of();
	}

	/** The answer to the ask as players see it while the question is open. */
	default JsonNode shownAnswer(JsonNode ask, Map<String, JsonNode> blocks, JsonNode answer) {
		return answer;
	}
}
