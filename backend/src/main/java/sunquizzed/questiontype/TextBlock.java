package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Component
class TextBlock implements ContentBlock {

	static final int MAX_LENGTH = 300;

	@Override
	public String name() {
		return "text";
	}

	@Override
	public BlockValue read(JsonNode value, String pointer, ValueReader reader) {
		Text text = reader.read(value, Text.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (text == null) {
					errors.add(FieldError.required(pointer));
				}
				else {
					TextChecks.check(text.text(), pointer + "/text", MAX_LENGTH, errors);
				}
			}

			@Override
			public Object stored() {
				return text;
			}
		};
	}

	@Override
	public boolean canBeLater() {
		return true;
	}

	@Override
	public Set<String> fields() {
		return Set.of("text");
	}

	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		// A layout may leave its texts for the host to fill in.
		if (!TextChecks.isBlank(Json.string(block.get("text"))) || !type) {
			read(block, pointer, reader).check(errors);
		}
	}

	@Override
	public void layout(JsonNode block, ObjectNode layout) {
		String text = block.path("text").asString("");
		if (!TextChecks.isBlank(text)) {
			layout.put("text", text);
		}
	}

	record Text(String text) {
	}
}
