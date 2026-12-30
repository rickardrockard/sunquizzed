package sunquizzed.practice;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;
import java.util.List;

import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;

/**
 * Refuses a large body before it is read as JSON. The proxy in front lets through bodies as large as
 * a video, which would become many times that in memory.
 */
@ControllerAdvice(assignableTypes = PracticeController.class)
class BodyLimit extends RequestBodyAdviceAdapter {

	/** Twice what the answers to the largest quiz come to. */
	static final int MAX_BYTES = 1 << 20;

	@Override
	public boolean supports(MethodParameter parameter, Type type,
			Class<? extends HttpMessageConverter<?>> converter) {
		return true;
	}

	@Override
	public HttpInputMessage beforeBodyRead(HttpInputMessage message, MethodParameter parameter, Type type,
			Class<? extends HttpMessageConverter<?>> converter) throws IOException {
		byte[] body = message.getBody().readNBytes(MAX_BYTES + 1);
		if (body.length > MAX_BYTES) {
			throw new ValidationFailedException(List.of(FieldError.tooLong("", MAX_BYTES)));
		}
		return new HttpInputMessage() {
			@Override
			public InputStream getBody() {
				return new ByteArrayInputStream(body);
			}

			@Override
			public HttpHeaders getHeaders() {
				return message.getHeaders();
			}
		};
	}
}
