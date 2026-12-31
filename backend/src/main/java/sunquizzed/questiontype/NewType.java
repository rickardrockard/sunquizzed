package sunquizzed.questiontype;

import tools.jackson.databind.JsonNode;

/** What a host sends to make a type: a name and a {@code design}. */
record NewType(String name, JsonNode design) {
}
