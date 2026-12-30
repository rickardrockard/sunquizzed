package sunquizzed.questiontype;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import tools.jackson.databind.JsonNode;

/**
 * A type as the administrator sees it.
 *
 * @param maker the user's id, or null for a built-in type and one whose maker is deleted
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record AdminType(UUID id, String name, boolean hidden, boolean builtIn, String maker, List<JsonNode> content,
		JsonNode input, JsonNode scoring, JsonNode design) {
}
