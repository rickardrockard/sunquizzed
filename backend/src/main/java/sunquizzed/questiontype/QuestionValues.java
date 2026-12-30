package sunquizzed.questiontype;

import java.util.List;

import tools.jackson.databind.JsonNode;

/** What a question holds for the blocks of its type. The content is in the order of the type. */
public record QuestionValues(List<JsonNode> content, JsonNode input, JsonNode scoring) {
}
