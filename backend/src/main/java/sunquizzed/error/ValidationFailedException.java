package sunquizzed.error;

import java.util.List;

/**
 * A request body with one or more faults, all reported at once:
 *
 * <pre>
 * var errors = new ArrayList&lt;FieldError&gt;();
 * if (title.isBlank()) {
 *     errors.add(FieldError.required("/title"));
 * }
 * ValidationFailedException.throwIfAny(errors);
 * </pre>
 */
public class ValidationFailedException extends ApiException {

	public ValidationFailedException(List<FieldError> errors) {
		super(ErrorCode.VALIDATION_FAILED, errors);
		if (errors.isEmpty()) {
			throw new IllegalArgumentException("A validation failure needs at least one field error");
		}
	}

	public static void throwIfAny(List<FieldError> errors) {
		if (!errors.isEmpty()) {
			throw new ValidationFailedException(errors);
		}
	}
}
