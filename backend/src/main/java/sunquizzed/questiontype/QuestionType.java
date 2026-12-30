package sunquizzed.questiontype;

import java.util.List;
import java.util.UUID;

import tools.jackson.databind.JsonNode;

/** A stored question type. Each block is an object with its name in {@code block}, and its settings. */
public record QuestionType(UUID id, String name, List<JsonNode> content, JsonNode input, JsonNode scoring) {
}
