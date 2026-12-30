package sunquizzed.questiontype;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import tools.jackson.databind.JsonNode;

/**
 * A type as the API shows it to one account.
 *
 * @param own whether that account made it, and so may rename and hide it
 * @param hidden whether its maker has taken it from the choices; quizzes may still use it
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record ListedType(UUID id, String name, boolean own, boolean hidden, List<JsonNode> content, JsonNode input,
		JsonNode scoring, JsonNode design) {
}
