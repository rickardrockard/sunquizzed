package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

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

	@Override
	public boolean canBeLater() {
		return true;
	}

	@Override
	public Set<String> fields() {
		return Set.of("file", "width", "height");
	}

	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		Json.string(block.get("file"));
		if (!type) {
			read(block, pointer, reader).check(errors);
			return;
		}
		for (String field : List.of("file", "width", "height")) {
			if (block.hasNonNull(field)) {
				errors.add(FieldError.invalid(pointer + "/" + field));
			}
		}
	}

	/** A picture keeps its room. */
	@Override
	public Set<String> shownWhileHidden() {
		return Set.of("width", "height");
	}

	record Media(String file) {
	}
}
