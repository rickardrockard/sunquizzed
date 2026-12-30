package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.string;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** Something to type in, which only designs have: a text, a number, or a choice from a list. */
@Component
class FieldBlock implements ContentBlock {

	static final int MAX_UNIT = 20;
	static final int MIN_LIST = 2;
	static final int MAX_LIST = 500;

	private final Outlines outlines;

	FieldBlock(Outlines outlines) {
		this.outlines = outlines;
	}

	@Override
	public String name() {
		return "field";
	}

	/** Host types of blocks have only text and files, so no question of them reads a field. */
	@Override
	public BlockValue read(JsonNode value, String pointer, ValueReader reader) {
		throw new IllegalStateException("A field is only in a design");
	}

	@Override
	public Set<String> fields() {
		return Set.of("number", "unit", "list");
	}

	@Override
	public boolean mustBeAsked() {
		return true;
	}

	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		JsonNode number = block.get("number");
		if (number != null && !number.isNull() && !number.isBoolean()) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		boolean numbers = block.path("number").asBoolean(false);
		String unit = string(block.get("unit"));
		if (unit != null) {
			if (!numbers) {
				errors.add(FieldError.invalid(pointer + "/unit"));
			}
			else {
				TextChecks.check(unit, pointer + "/unit", MAX_UNIT, errors);
			}
		}
		JsonNode list = block.get("list");
		if (list == null || list.isNull()) {
			return;
		}
		if (numbers) {
			errors.add(FieldError.invalid(pointer + "/list"));
		}
		else if (list.isArray()) {
			checkOwn(list, pointer + "/list", errors);
		}
		else {
			String name = string(list);
			boolean known = name.equals("countries") || name.equals("places")
					|| name.startsWith("regions/") && outlines.hasRegions(name.substring("regions/".length()));
			if (!known) {
				errors.add(FieldError.unknown(pointer + "/list"));
			}
		}
	}

	private static void checkOwn(JsonNode list, String pointer, List<FieldError> errors) {
		if (list.size() < MIN_LIST) {
			errors.add(FieldError.tooFew(pointer, MIN_LIST));
			return;
		}
		if (list.size() > MAX_LIST) {
			errors.add(FieldError.tooMany(pointer, MAX_LIST));
			return;
		}
		var seen = new HashSet<String>();
		for (int i = 0; i < list.size(); i++) {
			String text = string(list.get(i));
			int before = errors.size();
			TypedText.check(text, pointer + "/" + i, errors);
			if (errors.size() == before && !seen.add(TextChecks.caseless(text))) {
				errors.add(FieldError.duplicate(pointer + "/" + i));
			}
		}
	}

	@Override
	public void layout(JsonNode block, ObjectNode layout) {
		if (block.path("number").asBoolean(false)) {
			layout.put("number", true);
		}
		for (String field : List.of("unit", "list")) {
			if (block.hasNonNull(field)) {
				layout.set(field, block.get(field));
			}
		}
	}
}
