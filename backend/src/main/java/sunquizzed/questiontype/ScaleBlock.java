package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.string;

import java.util.List;
import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** A line to place things on, between two numbers or two words. Only designs have it. */
@Component
class ScaleBlock implements ContentBlock {

	static final int MAX_WORD = 40;
	static final int MAX_UNIT = 20;

	@Override
	public String name() {
		return "scale";
	}

	@Override
	public BlockValue read(JsonNode value, String pointer, ValueReader reader) {
		throw new IllegalStateException("A scale is only in a design");
	}

	@Override
	public Set<String> fields() {
		return Set.of("min", "max", "low", "high", "unit", "growing");
	}

	@Override
	public boolean mustBeAsked() {
		return true;
	}

	static boolean words(JsonNode scale) {
		return scale.hasNonNull("low") || scale.hasNonNull("high");
	}

	/** A type's layout may leave the ends out, for the host to fill in. */
	@Override
	public void checkDesign(ObjectNode block, String pointer, boolean type, ValueReader reader,
			List<FieldError> errors) {
		JsonNode growing = block.get("growing");
		if (growing != null && !growing.isNull() && !growing.isBoolean()) {
			throw new ApiException(ErrorCode.MALFORMED_REQUEST);
		}
		boolean grows = block.path("growing").asBoolean(false);
		String unit = string(block.get("unit"));
		boolean numbers = block.hasNonNull("min") || block.hasNonNull("max");
		if (words(block)) {
			for (String field : List.of("min", "max")) {
				if (block.hasNonNull(field)) {
					errors.add(FieldError.invalid(pointer + "/" + field));
				}
			}
			if (grows) {
				errors.add(FieldError.invalid(pointer + "/growing"));
			}
			if (!TextChecks.isBlank(unit)) {
				errors.add(FieldError.invalid(pointer + "/unit"));
			}
			for (String end : List.of("low", "high")) {
				TextChecks.check(string(block.get(end)), pointer + "/" + end, MAX_WORD, errors);
			}
			return;
		}
		if (!TextChecks.isBlank(unit)) {
			TextChecks.check(unit, pointer + "/unit", MAX_UNIT, errors);
		}
		if (type && !numbers) {
			return;
		}
		Double min = Numbers.check(block.get("min"), pointer + "/min", -Numbers.MAX, Numbers.MAX, errors);
		Double max = Numbers.check(block.get("max"), pointer + "/max", -Numbers.MAX, Numbers.MAX, errors);
		if (min != null && max != null && !(min < max)) {
			errors.add(FieldError.invalid(pointer + "/max"));
		}
		if (grows && min != null && !(min > 0)) {
			errors.add(FieldError.invalid(pointer + "/min"));
		}
	}

	@Override
	public void layout(JsonNode block, ObjectNode layout) {
		for (String end : List.of("min", "max")) {
			if (block.hasNonNull(end)) {
				layout.put(end, block.path(end).numberValue().doubleValue());
			}
		}
		for (String end : List.of("low", "high")) {
			if (block.hasNonNull(end)) {
				layout.set(end, block.get(end));
			}
		}
		if (!TextChecks.isBlank(block.path("unit").asString(""))) {
			layout.set("unit", block.get("unit"));
		}
		if (block.path("growing").asBoolean(false)) {
			layout.put("growing", true);
		}
	}
}
