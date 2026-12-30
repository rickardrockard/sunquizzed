package sunquizzed.error;

import org.springframework.boot.webmvc.error.ErrorController;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.Hidden;
import jakarta.servlet.RequestDispatcher;
import jakarta.servlet.http.HttpServletRequest;

/**
 * Replaces Spring Boot's error page, which answers errors that never reach
 * {@link ApiExceptionHandler}, such as an exception in a servlet filter.
 */
@Hidden
@RestController
class ApiErrorController implements ErrorController {

	@RequestMapping("${spring.web.error.path:/error}")
	ResponseEntity<Object> error(HttpServletRequest request) {
		Throwable exception = (Throwable) request.getAttribute(RequestDispatcher.ERROR_EXCEPTION);
		if (exception != null && DatabaseFailures.unavailable(exception)) {
			return ApiError.response(ErrorCode.DATABASE_UNAVAILABLE, exception);
		}
		// Without a status, the error path itself was requested.
		HttpStatus status = request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE) instanceof Integer code
				? HttpStatus.valueOf(code)
				: HttpStatus.NOT_FOUND;
		return ApiError.response(status, new HttpHeaders(), exception);
	}
}
