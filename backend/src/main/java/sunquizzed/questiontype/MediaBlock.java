package sunquizzed.questiontype;

import java.util.List;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;

/**
 * An uploaded image, sound or video. Only its name is the client's to choose; that the file is the
 * quiz owner's, and the size of an image, are filled in by whoever stores the question.
 */
@Component
class MediaBlock implements ContentBlock {

	@Override
	public String name() {
		return "media";
	}

	@Override
	public BlockValue read(JsonNode value, String pointer, ValueReader reader) {
		Media media = reader.read(value, Media.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (media == null) {
					errors.add(FieldError.required(pointer));
				}
				else if (TextChecks.isBlank(media.file())) {
					errors.add(FieldError.required(pointer + "/file"));
				}
			}

			@Override
			public Object stored() {
				return media;
			}
		};
	}

	@Override
	public String file(JsonNode value) {
		String file = value == null ? "" : value.path("file").asString("");
		return TextChecks.isBlank(file) ? null : file;
	}

	record Media(String file) {
	}
}
