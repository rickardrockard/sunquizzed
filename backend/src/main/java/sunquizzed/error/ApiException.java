package sunquizzed.error;

/**
 * Ends a request with an error, for example {@code new ApiException(ErrorCode.QUIZ_CHANGED)}. For
 * faults in the request body, throw {@link ValidationFailedException} instead.
 */
public class ApiException extends RuntimeException {

	private final ErrorCode code;

	public ApiException(ErrorCode code) {
		super(code.code());
		this.code = code;
	}

	public ErrorCode code() {
		return code;
	}
}
