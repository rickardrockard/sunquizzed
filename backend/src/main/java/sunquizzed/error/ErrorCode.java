package sunquizzed.error;

import java.util.Locale;

import org.springframework.http.HttpStatus;

import com.fasterxml.jackson.annotation.JsonValue;

/** The {@code code} of an API error, as listed under "Errors" in {@code docs/architecture.md}. */
public enum ErrorCode {

	VALIDATION_FAILED(HttpStatus.BAD_REQUEST),
	MALFORMED_REQUEST(HttpStatus.BAD_REQUEST),
	QUIZ_NOT_FOUND(HttpStatus.NOT_FOUND),
	QUESTION_NOT_FOUND(HttpStatus.NOT_FOUND),
	QUESTION_TYPE_NOT_FOUND(HttpStatus.NOT_FOUND),
	RESULT_NOT_FOUND(HttpStatus.NOT_FOUND),
	NOT_FOUND(HttpStatus.NOT_FOUND),
	METHOD_NOT_ALLOWED(HttpStatus.METHOD_NOT_ALLOWED),
	LOGIN_REQUIRED(HttpStatus.UNAUTHORIZED),
	CSRF_FAILED(HttpStatus.FORBIDDEN),
	ADMIN_LOGIN_REQUIRED(HttpStatus.UNAUTHORIZED),
	WRONG_PASSWORD(HttpStatus.FORBIDDEN),
	REGISTRATION_CLOSED(HttpStatus.FORBIDDEN),
	INVITE_NEEDED(HttpStatus.FORBIDDEN),
	INVITE_NOT_FOUND(HttpStatus.NOT_FOUND),
	INVITE_EXISTS(HttpStatus.CONFLICT),
	NO_INVITES_LEFT(HttpStatus.CONFLICT),
	USER_NOT_FOUND(HttpStatus.NOT_FOUND),
	LOGIN_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE),
	QUIZ_CHANGED(HttpStatus.CONFLICT),
	NOT_ALLOWED(HttpStatus.FORBIDDEN),
	PLAYER_REMOVED(HttpStatus.FORBIDDEN),
	GAME_NOT_FOUND(HttpStatus.NOT_FOUND),
	QUIZ_NOT_PLAYABLE(HttpStatus.CONFLICT),
	NICKNAME_TAKEN(HttpStatus.CONFLICT),
	GAME_FULL(HttpStatus.CONFLICT),
	GAME_FINISHED(HttpStatus.CONFLICT),
	NO_PLAYERS(HttpStatus.CONFLICT),
	GAME_MOVED_ON(HttpStatus.CONFLICT),
	QUESTION_CLOSED(HttpStatus.CONFLICT),
	ALREADY_ANSWERED(HttpStatus.CONFLICT),
	ANSWERS_WAITING(HttpStatus.CONFLICT),
	MEDIA_IN_USE(HttpStatus.CONFLICT),
	TOO_MANY_GAMES(HttpStatus.CONFLICT),
	TOO_MANY_QUESTION_TYPES(HttpStatus.CONFLICT),
	TOO_MANY_QUIZZES(HttpStatus.CONFLICT),
	TOO_MANY_LINKS(HttpStatus.CONFLICT),
	FILE_TOO_LARGE(HttpStatus.CONTENT_TOO_LARGE),
	UNSUPPORTED_FILE(HttpStatus.UNSUPPORTED_MEDIA_TYPE),
	STORAGE_FULL(HttpStatus.INSUFFICIENT_STORAGE),
	OWN_STORAGE_FULL(HttpStatus.INSUFFICIENT_STORAGE),
	NOT_PLAYING(HttpStatus.CONFLICT),
	TOO_MANY_CONNECTIONS(HttpStatus.TOO_MANY_REQUESTS),
	TOO_MANY_UPLOADS(HttpStatus.TOO_MANY_REQUESTS),
	TOO_MANY_ATTEMPTS(HttpStatus.TOO_MANY_REQUESTS),
	INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR),
	DATABASE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE);

	private final HttpStatus status;

	ErrorCode(HttpStatus status) {
		this.status = status;
	}

	HttpStatus status() {
		return status;
	}

	/** As sent to clients, also as the message of a STOMP {@code ERROR}. */
	@JsonValue
	public String code() {
		return name().toLowerCase(Locale.ROOT);
	}
}
