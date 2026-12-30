package sunquizzed.questiontype;

import tools.jackson.databind.JsonNode;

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
}
