package sunquizzed.questiontype;

import java.util.List;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;

/** A text that the player types. It has neither settings nor values of a question's own. */
@Component
class FreeTextBlock implements InputBlock {

	@Override
	public String name() {
		return "free-text";
	}

	@Override
	public String scoring() {
		return "text-match";
	}

	@Override
	public Input read(JsonNode settings, JsonNode value, ValueReader reader) {
		Nothing sent = reader.read(value, Nothing.class);
		return new Input() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/input"));
				}
			}

			@Override
			public Object stored() {
				return sent;
			}

			@Override
			public boolean multiple() {
				return false;
			}

			@Override
			public List<String> optionIds() {
				return null;
			}
		};
	}

	@Override
	public BlockValue readAnswer(JsonNode input, JsonNode value, ValueReader reader) {
		Text sent = reader.read(value, Text.class);
		String text = sent == null ? null : TypedText.normalize(sent.text());
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/answer"));
				}
				else {
					TypedText.check(text, "/answer/text", errors);
				}
			}

			@Override
			public Object stored() {
				return new Text(text);
			}
		};
	}

	@Override
	public boolean ruledByHost() {
		return true;
	}

	@Override
	public String key(JsonNode answer, ValueReader reader) {
		return TypedText.key(reader.read(answer, Text.class).text());
	}

	record Text(String text) {
	}

	record Nothing() {
	}
}
