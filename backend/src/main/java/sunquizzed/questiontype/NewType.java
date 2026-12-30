package sunquizzed.questiontype;

import java.util.List;

import tools.jackson.databind.JsonNode;

/** What a host sends to make a type: a {@code design}, or {@code content} and {@code input}. */
record NewType(String name, List<JsonNode> content, JsonNode input, JsonNode design) {
}
