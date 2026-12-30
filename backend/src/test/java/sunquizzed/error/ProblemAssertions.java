package sunquizzed.error;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;

import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

public final class ProblemAssertions {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private ProblemAssertions() {
	}

	/** Compares the whole body, so nothing but the documented fields can be in it. */
	public static void assertProblem(HttpResponse<String> response, int status, String body) {
		assertThat(response.statusCode()).as(response.body()).isEqualTo(status);
		assertThat(response.headers().firstValue("content-type")).hasValue("application/problem+json");
		var sent = (ObjectNode) JSON.readTree(response.body());
		// A server error has an id, which differs every time; no other error has one.
		if (status >= 500) {
			assertThat(sent.path("id").asString("")).as(response.body()).matches("[0-9a-f-]{36}");
			sent.remove("id");
		}
		assertThat(sent).isEqualTo(JSON.readTree(body));
	}

	public static void assertProblem(HttpResponse<String> response, int status, String title, String code) {
		assertProblem(response, status,
				"{\"status\":%d,\"title\":\"%s\",\"code\":\"%s\"}".formatted(status, title, code));
	}
}
