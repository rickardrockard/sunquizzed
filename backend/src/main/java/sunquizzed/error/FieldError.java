package sunquizzed.error;

import java.util.Map;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * One fault in a request body.
 *
 * @param pointer JSON Pointer into the request body, empty for the whole body
 * @param code one of the field codes under "Errors" in {@code docs/architecture.md}
 * @param params the limits that were broken, if the code has any
 */
public record FieldError(String pointer, String code,
		@JsonInclude(JsonInclude.Include.NON_EMPTY) Map<String, Object> params) {

	public static FieldError required(String pointer) {
		return new FieldError(pointer, "required", Map.of());
	}

	public static FieldError tooLong(String pointer, int max) {
		return new FieldError(pointer, "too_long", Map.of("max", max));
	}

	public static FieldError outOfRange(String pointer, int min, int max) {
		return new FieldError(pointer, "out_of_range", Map.of("min", min, "max", max));
	}

	public static FieldError outOfRange(String pointer, long min, long max) {
		return new FieldError(pointer, "out_of_range", Map.of("min", min, "max", max));
	}

	public static FieldError tooFew(String pointer, int min) {
		return new FieldError(pointer, "too_few", Map.of("min", min));
	}

	public static FieldError tooMany(String pointer, int max) {
		return new FieldError(pointer, "too_many", Map.of("max", max));
	}

	public static FieldError duplicate(String pointer) {
		return new FieldError(pointer, "duplicate", Map.of());
	}

	public static FieldError unknown(String pointer) {
		return new FieldError(pointer, "unknown", Map.of());
	}

	public static FieldError invalid(String pointer) {
		return new FieldError(pointer, "invalid", Map.of());
	}

	public static FieldError mismatch(String pointer) {
		return new FieldError(pointer, "mismatch", Map.of());
	}
}
