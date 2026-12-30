package sunquizzed.questiontype;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The numbers that are typed and placed: within ±10^12, with at most 6 decimals. */
final class Numbers {

	static final double MAX = 1e12;
	static final int MAX_DECIMALS = 6;

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private Numbers() {
	}

	/** A number from {@code min} to {@code max}, or null with a fault. */
	static Double check(JsonNode value, String pointer, double min, double max, List<FieldError> errors) {
		Double number = within(value, pointer, min, max, errors);
		if (number != null && BigDecimal.valueOf(number).stripTrailingZeros().scale() > MAX_DECIMALS) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		return number;
	}

	/** As {@link #check}, with any number of decimals. */
	static Double within(JsonNode value, String pointer, double min, double max, List<FieldError> errors) {
		if (value == null || value.isNull()) {
			errors.add(FieldError.required(pointer));
			return null;
		}
		if (!value.isNumber()) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		// Never throws, however large: it then is infinite.
		double number = value.numberValue().doubleValue();
		if (!(number >= min && number <= max)) {
			errors.add(FieldError.outOfRange(pointer, (long) min, (long) max));
			return null;
		}
		return number;
	}

	/** Rounded to 6 decimals, and written as it is read back, so that equal answers are equal. */
	static JsonNode node(double number) {
		return JSON.readTree(BigDecimal.valueOf(number)
				.setScale(MAX_DECIMALS, RoundingMode.HALF_UP)
				.stripTrailingZeros()
				.toPlainString());
	}
}
