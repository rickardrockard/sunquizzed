package sunquizzed.questiontype;

import java.util.List;
import java.util.Map;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;

/** A block that a player answers with. */
interface InputBlock {

	String name();

	/** The name of the scoring block that judges this one in a type that a host makes. */
	String scoring();

	/**
	 * The settings that a type made by a host gets, besides the block's name, from what the host
	 * sent; adds their faults. Equal settings give equal values.
	 *
	 * @param input as sent, with its {@code block} name
	 */
	default Map<String, Object> typeSettings(JsonNode input, ValueReader reader, List<FieldError> errors) {
		return Map.of();
	}

	/** @param value null if the client sent none */
	Input read(JsonNode settings, JsonNode value, ValueReader reader);

	/**
	 * What a player sent as an answer. Its stored form is the same for equal answers.
	 *
	 * @param input the settings of the type merged with the values of the question
	 * @param value null if the player sent none
	 */
	BlockValue readAnswer(JsonNode input, JsonNode value, ValueReader reader);

	/**
	 * A number of the answers for each id that the block chooses, in the question's order and 0
	 * included, such as how many picked each option; or null if the answers to this block are not
	 * counted.
	 *
	 * @param input the settings of the type merged with the values of the question
	 * @param scoring likewise
	 * @param answers as stored by {@link #readAnswer}
	 */
	default Map<String, Integer> counts(JsonNode input, JsonNode scoring, List<JsonNode> answers,
			ValueReader reader) {
		return null;
	}

	/** Whether the host can rule on the answers to this block (ADR 0015). */
	default boolean ruledByHost() {
		return false;
	}

	/**
	 * Equal for two answers that the host rules on as one. Only for a block that is ruled by the
	 * host.
	 *
	 * @param answer as stored by {@link #readAnswer}
	 */
	default String key(JsonNode answer, ValueReader reader) {
		return null;
	}

	/** What the scoring block needs to know about the possible answers. */
	interface Input extends BlockValue {

		boolean multiple();

		/** The ids that can be answered, or null if the client left out the options or one of the ids. */
		List<String> optionIds();
	}
}
