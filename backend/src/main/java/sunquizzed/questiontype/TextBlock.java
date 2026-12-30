package sunquizzed.questiontype;

import java.util.List;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;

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

	record Text(String text) {
	}
}
