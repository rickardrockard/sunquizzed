package sunquizzed.error;

import java.util.List;

import org.apache.catalina.connector.ClientAbortException;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;

/** Turns every exception from request handling into an {@link ApiError}. */
@RestControllerAdvice
class ApiExceptionHandler extends ResponseEntityExceptionHandler {

	private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

	@ExceptionHandler
	ResponseEntity<Object> refused(ApiException exception) {
		List<FieldError> errors = exception instanceof ValidationFailedException validation
				? validation.errors()
				: List.of();
		return ApiError.response(exception.code().status(), exception.code(), errors, new HttpHeaders(), exception);
	}

	/** A query string or form that Tomcat cannot decode, found when a parameter is first read. */
	@ExceptionHandler
	ResponseEntity<Object> undecodable(InvalidParameterException exception) {
		return ApiError.response(HttpStatusCode.valueOf(exception.getErrorCode()), new HttpHeaders(), exception);
	}

	/** Everything else. This is also where the OpenAPI document gets the error format from. */
	@ExceptionHandler
	@ApiResponse(responseCode = "default", description = "Error",
			content = @Content(mediaType = "application/problem+json",
					schema = @Schema(implementation = ApiError.class)))
	ResponseEntity<Object> failed(Exception exception) {
		if (clientDisconnected(exception)) {
			return null;
		}
		ErrorCode code = DatabaseFailures.unavailable(exception) ? ErrorCode.DATABASE_UNAVAILABLE
				: ErrorCode.INTERNAL_ERROR;
		return ApiError.response(code, exception);
	}

	/** The exceptions of Spring MVC itself, such as bad JSON or an unknown path. */
	@Override
	protected ResponseEntity<Object> handleExceptionInternal(Exception exception, Object body, HttpHeaders headers,
			HttpStatusCode status, WebRequest request) {
		if (clientDisconnected(exception)) {
			return null;
		}
		return ApiError.response(status, headers, exception);
	}

	/**
	 * Whether writing the response failed because the client is gone, as happens to phones with a
	 * poor connection. There is then nobody to answer and nothing to repair. Only Tomcat's own
	 * exception counts: a reset connection to the database is a failure.
	 */
	private static boolean clientDisconnected(Throwable failure) {
		for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
			if (cause instanceof ClientAbortException) {
				log.debug("The client disconnected before the response was sent");
				return true;
			}
		}
		return false;
	}
}
