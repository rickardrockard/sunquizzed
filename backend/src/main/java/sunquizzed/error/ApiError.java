package sunquizzed.error;

import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * The body of every error response. It is built only from the status and the code, never from an
 * exception message, so that no internals can leak. It is our own record, not Spring's
 * {@code ProblemDetail}, so that the OpenAPI document describes exactly what is sent.
 *
 * <p>Every error is counted here. A server error is also logged here, under an {@code id} that the
 * response has too.
 */
record ApiError(int status, String title, ErrorCode code,
		@JsonInclude(JsonInclude.Include.NON_EMPTY) List<FieldError> errors,
		@JsonInclude(JsonInclude.Include.NON_NULL) String id) {

	private static final Logger log = LoggerFactory.getLogger(ApiError.class);

	static ResponseEntity<Object> response(ErrorCode code, Throwable cause) {
		return response(code.status(), code, List.of(), new HttpHeaders(), cause);
	}

	/** @param cause for the log, if this is a server error; may be null */
	static ResponseEntity<Object> response(HttpStatusCode status, ErrorCode code, List<FieldError> errors,
			HttpHeaders headers, Throwable cause) {
		ErrorCounts.count(code);
		String id = null;
		if (status.is5xxServerError()) {
			id = UUID.randomUUID().toString();
			// A full space of one's own is no fault of the server: no ERROR, and no stack trace.
			boolean expected = code == ErrorCode.OWN_STORAGE_FULL;
			log.atLevel(expected ? Level.INFO : Level.ERROR).log("Error {}: {}", id, code.code(), expected ? null : cause);
		}
		HttpStatus known = HttpStatus.resolve(status.value());
		ApiError body = new ApiError(status.value(), known == null ? "Error" : known.getReasonPhrase(), code, errors,
				id);
		// A content type that is already set is used whatever the request accepts.
		return ResponseEntity.status(status)
				.headers(headers)
				.contentType(MediaType.APPLICATION_PROBLEM_JSON)
				.body(body);
	}

	/** For errors that the web framework or the servlet container detected, which give only a status. */
	static ResponseEntity<Object> response(HttpStatusCode status, HttpHeaders headers, Throwable cause) {
		if (!status.is4xxClientError()) {
			// 503 is reserved for an unavailable database, so every other server error is 500.
			return response(HttpStatus.INTERNAL_SERVER_ERROR, ErrorCode.INTERNAL_ERROR, List.of(), headers, cause);
		}
		ErrorCode code = switch (status.value()) {
			case 404 -> ErrorCode.NOT_FOUND;
			case 405 -> ErrorCode.METHOD_NOT_ALLOWED;
			default -> ErrorCode.MALFORMED_REQUEST;
		};
		return response(status, code, List.of(), headers, cause);
	}
}
