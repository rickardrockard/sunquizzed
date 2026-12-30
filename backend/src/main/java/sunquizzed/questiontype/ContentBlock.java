package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** A block that a question shows. */
interface ContentBlock {

	/** The {@code block} name in a type. */
	String name();

	/**
	 * @param value null if the client sent none
	 * @param pointer where the value is in the request
	 */
	BlockValue read(JsonNode value, String pointer, ValueReader reader);

	/**
	 * The uploaded file that a value names, or null. Who may use it is not for a block to say.
	 *
	 * @param value as the client sent it, of the right JSON types
	 */
	default String file(JsonNode value) {
		return null;
	}

	/** The fields of such a block in a design, besides {@code id} and {@code block}. */
	Set<String> fields();

	/**
	 * Checks such a block of a design, adding every fault.
	 *
	 * @param type whether it is the layout of a type, which holds less
	 */
	void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader, List<FieldError> errors);

	/** Whether such a block can have a {@code step}, and so come later as a clue (ADR 0029). */
	default boolean canBeLater() {
		return false;
	}

	/** A checked block of a design as a game plays it, where that differs from how it is stored. */
	default JsonNode expanded(ObjectNode block) {
		return block;
	}

	/** Whether such a block is in exactly one ask. */
	default boolean mustBeAsked() {
		return false;
	}

	/** Adds what the layout of a type keeps of the block. A block that adds nothing is empty. */
	default void layout(JsonNode block, ObjectNode layout) {
	}

	/** What of a block to answer with may be seen while it is read, besides {@code id} and {@code block}. */
	default Set<String> shownWhileHidden() {
		return Set.of();
	}

	/**
	 * Takes away what would tell the answer, while the question is not closed.
	 *
	 * @param telling what the asks of the design say would tell it, see {@link AskKind#telling}
	 */
	default void conceal(ObjectNode block, Set<String> telling) {
	}
}
