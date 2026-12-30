package sunquizzed.error;

import java.io.IOException;
import java.io.Writer;

import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ErrorReportValve;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatusCode;

import tools.jackson.databind.json.JsonMapper;

/**
 * Tomcat refuses some requests before the application sees them, such as a path with an encoded
 * slash, and would answer them with an HTML page.
 */
class ProblemErrorReportValve extends ErrorReportValve {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	@Override
	protected void report(Request request, Response response, Throwable throwable) {
		int status = response.getStatus();
		// The same conditions as in the overridden method: an error that nothing has answered yet.
		if (status < 400 || response.getContentWritten() > 0 || !response.setErrorReported()) {
			return;
		}
		var error = ApiError.response(HttpStatusCode.valueOf(status), new HttpHeaders(), throwable);
		try {
			// Not always the status that Tomcat chose: 501 and 505 become 500.
			response.setStatus(error.getStatusCode().value());
			response.setContentType("application/problem+json");
			response.setCharacterEncoding("UTF-8");
			Writer writer = response.getReporter();
			if (writer != null) {
				writer.write(JSON.writeValueAsString(error.getBody()));
				response.finishResponse();
			}
		}
		catch (IOException | IllegalStateException exception) {
			// The client has gone, or the response can no longer be changed.
			container.getLogger().debug("Could not send the error response", exception);
		}
	}
}
