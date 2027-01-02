package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * An uploaded image, sound or video, or a flag that comes with the app (ADR 0037). Only its name is
 * the client's to choose; that the file is the quiz owner's or a flag, and the size of an image, are
 * filled in by whoever stores the question.
 */
@Component
class MediaBlock implements ContentBlock {

	@Override
	public String name() {
		return "media";
	}

	@Override
	public boolean canBeLater() {
		return true;
	}

	@Override
	public Set<String> fields() {
		return Set.of("file", "width", "height", "kind", "parts");
	}

	/** {@code sound} or {@code video}, which the extension of a stored file tells; null for a picture. */
	static String kindOf(String file) {
		if (file.endsWith(".mp3") || file.endsWith(".m4a")) {
			return "sound";
		}
		return file.endsWith(".mp4") ? "video" : null;
	}

	/** Whether a block of a design is a sound or video: by its file, without one by what it says. */
	static boolean playable(JsonNode block) {
		if (!block.path("block").asString("").equals("media")) {
			return false;
		}
		String file = block.path("file").asString("");
		if (!file.isEmpty()) {
			return kindOf(file) != null;
		}
		String kind = block.path("kind").asString("");
		return kind.equals("sound") || kind.equals("video");
	}

	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		String file = Json.string(block.get("file"));
		// What the server sets for a question, and a type may say of an empty place.
		String kind = Json.string(block.get("kind"));
		if (!type) {
			if (TextChecks.isBlank(reader.read(block, Media.class).file())) {
				errors.add(FieldError.required(pointer + "/file"));
			}
			if (block.hasNonNull("parts")) {
				if (file != null && kindOf(file) != null) {
					MediaParts.check(block, pointer, errors);
				}
				else if (!TextChecks.isBlank(file)) {
					errors.add(FieldError.invalid(pointer + "/parts"));
				}
			}
			return;
		}
		if (kind != null && !kind.equals("sound") && !kind.equals("video") && !kind.equals("flag")) {
			errors.add(FieldError.invalid(pointer + "/kind"));
		}
		for (String field : List.of("file", "width", "height", "parts")) {
			if (block.hasNonNull(field)) {
				errors.add(FieldError.invalid(pointer + "/" + field));
			}
		}
	}

	@Override
	public void layout(JsonNode block, ObjectNode layout) {
		if (block.hasNonNull("kind")) {
			layout.put("kind", block.path("kind").asString());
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
