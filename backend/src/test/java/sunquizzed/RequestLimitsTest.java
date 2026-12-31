package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.servlet.HandlerExceptionResolver;

import jakarta.servlet.FilterChain;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** How large a body may be, and how many requests that take much memory are served at once. */
class RequestLimitsTest {

	/** Writes what the refusal is, where the application writes a problem. */
	private final HandlerExceptionResolver errors = (request, response, handler, failure) -> {
		response.setStatus(((ApiException) failure).code() == ErrorCode.SERVER_BUSY ? 503 : 413);
		response.addHeader("code", ((ApiException) failure).code().code());
		return null;
	};
	private final RequestLimits limits = new RequestLimits(errors, Duration.ofMillis(200));
	private final ExecutorService threads = Executors.newCachedThreadPool();
	private final CountDownLatch done = new CountDownLatch(1);

	@AfterEach
	void stop() {
		done.countDown();
		threads.shutdown();
	}

	@ParameterizedTest
	@CsvSource({ "POST,/api/games/000000/answers,32768,request_too_large",
			"PUT,/api/games/000000/draft,32768,request_too_large",
			"POST,/api/games/000000/rulings,131072,request_too_large",
			"POST,/api/games/000000/players,16384,request_too_large",
			"POST,/api/shares/x/run/answers,32768,request_too_large",
			"PUT,/api/shares/x/run/draft,32768,request_too_large",
			"POST,/api/shares/x/runs,16384,request_too_large",
			"POST,/api/practice/check,32768,request_too_large",
			"POST,/api/practice/results,1048576,request_too_large",
			"POST,/api/quizzes/x/questions,262144,question_too_large",
			"PUT,/api/quizzes/x/questions/y,262144,question_too_large",
			"POST,/api/question-types,262144,question_too_large",
			"POST,/api/admin/login,16384,request_too_large",
			"POST,/api/admin/invites/remove,131072,request_too_large",
			"POST,/api/invites/open,16384,request_too_large",
			"POST,/api/nothing,16384,request_too_large" })
	void eachPathTakesABodyOfItsSize(String method, String path, int bytes, String code) throws Exception {
		var taken = send(limits, method, path, bytes, new MockFilterChain() {
			@Override
			public void doFilter(jakarta.servlet.ServletRequest request, jakarta.servlet.ServletResponse response)
					throws java.io.IOException {
				assertThat(request.getInputStream().readAllBytes()).hasSize(bytes);
			}
		});
		assertThat(taken.getStatus()).isEqualTo(200);

		var refused = send(limits, method, path, bytes + 1, new MockFilterChain());

		assertThat(refused.getStatus()).isEqualTo(413);
		assertThat(refused.getHeader("code")).isEqualTo(code);
	}

	/** A body that does not say how long it is, is read no further than to the limit. */
	@Test
	void aBodyWithoutALengthHasTheSameLimit() throws Exception {
		var request = new MockHttpServletRequest("POST", "/api/games/000000/answers") {
			@Override
			public long getContentLengthLong() {
				return -1;
			}
		};
		request.setContent(new byte[40_000]);
		var response = new MockHttpServletResponse();

		limits.doFilter(request, response, new MockFilterChain());

		assertThat(response.getStatus()).isEqualTo(413);
	}

	@Test
	void uploadsHaveLimitsOfTheirOwn() throws Exception {
		assertThat(send(limits, "POST", "/api/media", 5_000_000, new MockFilterChain()).getStatus()).isEqualTo(200);
	}

	@ParameterizedTest
	@CsvSource({ "POST,/api/games", "GET,/api/practice", "GET,/api/practice/question", "POST,/api/practice/check",
			"GET,/api/quizzes/x", "PUT,/api/quizzes/x/questions/y", "POST,/api/quizzes", "GET,/api/results/played/x",
			"GET,/api/shares", "POST,/api/shares", "GET,/api/question-types", "GET,/api/admin/quizzes/x" })
	void onlyAFewThatTakeMuchMemoryAreServedAtOnce(String method, String path) throws Exception {
		List<CompletableFuture<MockHttpServletResponse>> busy = holdAllTurns();

		var one = send(limits, method, path, 0, new MockFilterChain());
		var large = send(limits, "POST", "/api/games/000000/rulings", 100_000, new MockFilterChain());
		var answer = send(limits, "POST", "/api/games/000000/answers", 100, new MockFilterChain());

		assertThat(one.getStatus()).isEqualTo(503);
		assertThat(one.getHeader("code")).isEqualTo("server_busy");
		assertThat(large.getStatus()).isEqualTo(503);
		// What takes little does not wait.
		assertThat(answer.getStatus()).isEqualTo(200);
		done.countDown();
		for (var each : busy) {
			assertThat(each.get(5, TimeUnit.SECONDS).getStatus()).isEqualTo(200);
		}
		assertThat(send(limits, method, path, 0, new MockFilterChain()).getStatus()).isEqualTo(200);
	}

	@Test
	void aTurnIsGivenBackAfterAFailure() throws Exception {
		for (int i = 0; i <= RequestLimits.TURNS; i++) {
			try {
				send(limits, "POST", "/api/games", 10, (request, response) -> {
					throw new IllegalStateException("Failed");
				});
			}
			catch (IllegalStateException expected) {
			}
		}

		assertThat(send(limits, "POST", "/api/games", 10, new MockFilterChain()).getStatus()).isEqualTo(200);
	}

	private List<CompletableFuture<MockHttpServletResponse>> holdAllTurns() throws InterruptedException {
		var started = new CountDownLatch(RequestLimits.TURNS);
		var busy = new ArrayList<CompletableFuture<MockHttpServletResponse>>();
		for (int i = 0; i < RequestLimits.TURNS; i++) {
			busy.add(CompletableFuture.supplyAsync(() -> {
				try {
					return send(limits, "POST", "/api/games", 10, (request, response) -> {
						started.countDown();
						try {
							done.await();
						}
						catch (InterruptedException interrupted) {
							throw new IllegalStateException(interrupted);
						}
					});
				}
				catch (Exception failure) {
					throw new IllegalStateException(failure);
				}
			}, threads));
		}
		assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
		return busy;
	}

	private static MockHttpServletResponse send(RequestLimits limits, String method, String path, int bytes,
			FilterChain chain) throws Exception {
		var request = new MockHttpServletRequest(method, path);
		if (bytes > 0) {
			request.setContent(new byte[bytes]);
		}
		var response = new MockHttpServletResponse();
		limits.doFilter(request, response, chain);
		return response;
	}
}
