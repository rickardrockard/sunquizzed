package sunquizzed.error;

import java.util.List;

/**
 * Ends a request with an error, for example {@code new ApiException(ErrorCode.QUIZ_CHANGED)}. For
 * faults in the request body, throw {@link ValidationFailedException} instead.
 */
public class ApiException extends RuntimeException {

	private final ErrorCode code;
	private final transient List<FieldError> errors;

	public ApiException(ErrorCode code) {
		this(code, List.of());
	}

	/** With the places in the request, or in what it names, that are at fault. */
	public ApiException(ErrorCode code, List<FieldError> errors) {
		super(code.code());
		this.code = code;
		this.errors = List.copyOf(errors);
	}

	public ErrorCode code() {
		return code;
	}

	public List<FieldError> errors() {
		return errors;
	}
}
