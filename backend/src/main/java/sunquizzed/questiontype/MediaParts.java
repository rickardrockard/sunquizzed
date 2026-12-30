package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** The parts of a sound or video that are played, in their order (ADR 0033). */
final class MediaParts {

	static final int MAX_PARTS = 12;
	static final int MAX_SECONDS = 14_400;

	private MediaParts() {
	}

	/** @param block the block with the parts, whose own step has its faults told elsewhere */
	static void check(ObjectNode block, String pointer, List<FieldError> errors) {
		ArrayNode parts = array(block.get("parts"));
		String at = pointer + "/parts";
		if (parts == null) {
			return;
		}
		if (parts.isEmpty()) {
			errors.add(FieldError.tooFew(at, 1));
			return;
		}
		if (parts.size() > MAX_PARTS) {
			errors.add(FieldError.tooMany(at, MAX_PARTS));
			return;
		}
		int own = block.path("step").asInt(1);
		boolean withTheBlock = false;
		for (int i = 0; i < parts.size(); i++) {
			ObjectNode part = object(parts.get(i));
			String each = at + "/" + i;
			if (part == null) {
				errors.add(FieldError.required(each));
				continue;
			}
			refuseOthers(part, Set.of("from", "to", "step"), each, errors);
			Long from = time(part, "from", each, errors);
			Long to = time(part, "to", each, errors);
			// At least half a second.
			if (from != null && to != null && to - from < 50) {
				errors.add(FieldError.invalid(each + "/to"));
			}
			if (part.hasNonNull("step")) {
				Asks.checkStep(part, "step", each + "/step", errors);
				if (part.path("step").isNumber() && part.path("step").asDouble() < own) {
					errors.add(FieldError.invalid(each + "/step"));
				}
			}
			withTheBlock |= !part.hasNonNull("step") || part.path("step").asInt(0) == own;
		}
		if (!withTheBlock) {
			errors.add(FieldError.invalid(at));
		}
	}

	/** In hundredths of a second, or null with a fault. */
	private static Long time(ObjectNode part, String field, String pointer, List<FieldError> errors) {
		Double value = Numbers.within(part.get(field), pointer + "/" + field, 0, MAX_SECONDS, errors);
		if (value == null) {
			return null;
		}
		if (BigDecimal.valueOf(value).stripTrailingZeros().scale() > 2) {
			errors.add(FieldError.invalid(pointer + "/" + field));
			return null;
		}
		return Math.round(value * 100);
	}

	/** The step at which a part of a checked block comes. */
	static int step(JsonNode block, JsonNode part) {
		return part.path("step").asInt(block.path("step").asInt(1));
	}

	/**
	 * How long the parts that come at a step take, with half a second between them and 1 s more, in
	 * whole seconds rounded up; 0 without any.
	 */
	static long seconds(Iterable<? extends JsonNode> blocks, int step) {
		long hundredths = 0;
		int count = 0;
		for (JsonNode block : blocks) {
			for (JsonNode part : block.path("parts")) {
				if (step(block, part) == step) {
					hundredths += Math.round(part.path("to").asDouble() * 100)
							- Math.round(part.path("from").asDouble() * 100);
					count++;
				}
			}
		}
		return count == 0 ? 0 : (hundredths + 50L * (count - 1) + 100 + 99) / 100;
	}
}
