package sunquizzed;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerExceptionResolver;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/**
 * How much memory requests may take at once (ADR 0020), in one table: how large the body of each may
 * be, which is checked before it is parsed, and which requests take much of it, of which only a few
 * are served at a time while the rest wait their turn.
 *
 * <p>
 * It runs after the security filters, so that who may not call a path takes no turn.
 */
@Component
@Order(0)
class RequestLimits extends OncePerRequestFilter {

	/** Of a path that the table does not name. */
	static final int BYTES = 16 * 1024;
	/**
	 * One player's answer. The largest honest one, four typed texts of 100 characters in any script
	 * and 500 marks named, is below 20 kB. A larger body than this also takes a turn.
	 */
	static final int ANSWER_BYTES = 32 * 1024;
	/** The host's rulings on what 200 players typed, 100 characters each. */
	static final int RULINGS_BYTES = 128 * 1024;
	/** A question or a type as it is sent; as stored it may be half of this. */
	static final int QUESTION_BYTES = 256 * 1024;
	/** All the answers of a quiz practised. nginx takes no more. */
	static final int RESULTS_BYTES = 1024 * 1024;
	/** How many requests that take much memory are served at a time. */
	static final int TURNS = 4;
	/** How many may wait for a turn; each holds a thread of the server. */
	static final int MAX_WAITING = 100;

	private static final Set<String> WITH_BODY = Set.of("POST", "PUT", "PATCH", "DELETE");

	/**
	 * @param method null for any
	 * @param whole whether it reads or makes a whole quiz, or as much
	 */
	private record Limit(HttpMethod method, PathPatternRequestMatcher path, int bytes, boolean whole,
			ErrorCode tooLarge) {

		boolean covers(HttpServletRequest request) {
			String asked = request.getMethod().equals("HEAD") ? "GET" : request.getMethod();
			return (method == null || method.name().equals(asked)) && path.matches(request);
		}
	}

	/** The first that covers a request counts. Uploads are not here: they have limits of their own. */
	private static final List<Limit> LIMITS = List.of(
			limit(HttpMethod.POST, "/api/games/*/answers", ANSWER_BYTES),
			limit(HttpMethod.PUT, "/api/games/*/draft", ANSWER_BYTES),
			limit(HttpMethod.POST, "/api/games/*/rulings", RULINGS_BYTES),
			limit(HttpMethod.POST, "/api/shares/*/run/answers", ANSWER_BYTES),
			limit(HttpMethod.PUT, "/api/shares/*/run/draft", ANSWER_BYTES),
			question(HttpMethod.POST, "/api/quizzes/*/questions"),
			question(HttpMethod.PUT, "/api/quizzes/*/questions/*"),
			question(HttpMethod.POST, "/api/question-types"),
			limit(HttpMethod.POST, "/api/admin/invites/remove", RULINGS_BYTES),
			whole(HttpMethod.POST, "/api/practice/check", ANSWER_BYTES),
			whole(HttpMethod.POST, "/api/practice/results", RESULTS_BYTES),
			whole(null, "/api/practice/**", BYTES),
			whole(HttpMethod.POST, "/api/games", BYTES),
			whole(HttpMethod.POST, "/api/quizzes", BYTES),
			whole(null, "/api/quizzes/*/**", BYTES),
			whole(HttpMethod.GET, "/api/admin/quizzes/*", BYTES),
			whole(HttpMethod.GET, "/api/shares", BYTES),
			whole(HttpMethod.POST, "/api/shares", BYTES),
			whole(HttpMethod.GET, "/api/results/*/*", BYTES),
			whole(HttpMethod.GET, "/api/question-types", BYTES));

	private static final Limit OTHER = limit(null, "/**", BYTES);
	private static final PathPatternRequestMatcher UPLOAD = matcher(HttpMethod.POST, "/api/media");

	private final HandlerExceptionResolver errors;
	private final Duration patience;
	private final Semaphore turns = new Semaphore(TURNS, true);
	private final AtomicInteger waiting = new AtomicInteger();

	@Autowired
	RequestLimits(@Qualifier("handlerExceptionResolver") HandlerExceptionResolver errors) {
		this(errors, Duration.ofSeconds(10));
	}

	/** @param patience how long a request waits for a turn */
	RequestLimits(HandlerExceptionResolver errors, Duration patience) {
		this.errors = errors;
		this.patience = patience;
	}

	private static Limit limit(HttpMethod method, String path, int bytes) {
		return new Limit(method, matcher(null, path), bytes, false, ErrorCode.REQUEST_TOO_LARGE);
	}

	private static Limit whole(HttpMethod method, String path, int bytes) {
		return new Limit(method, matcher(null, path), bytes, true, ErrorCode.REQUEST_TOO_LARGE);
	}

	private static Limit question(HttpMethod method, String path) {
		return new Limit(method, matcher(null, path), QUESTION_BYTES, true, ErrorCode.QUESTION_TOO_LARGE);
	}

	private static PathPatternRequestMatcher matcher(HttpMethod method, String path) {
		return PathPatternRequestMatcher.withDefaults().matcher(method, path);
	}

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		if (UPLOAD.matches(request)) {
			chain.doFilter(request, response);
			return;
		}
		Limit limit = LIMITS.stream().filter(each -> each.covers(request)).findFirst().orElse(OTHER);
		boolean turn = false;
		try {
			HttpServletRequest read = request;
			if (WITH_BODY.contains(request.getMethod())) {
				if (request.getContentLengthLong() > limit.bytes()) {
					refuse(request, response, limit.tooLarge());
					return;
				}
				InputStream in = request.getInputStream();
				var body = new ByteArrayOutputStream();
				// What anyone may send at any time; more waits for its turn before it is read.
				body.write(in.readNBytes(Math.min(limit.bytes(), ANSWER_BYTES) + 1));
				if (body.size() > ANSWER_BYTES && limit.bytes() > ANSWER_BYTES) {
					turn = take();
					if (!turn) {
						refuse(request, response, ErrorCode.SERVER_BUSY);
						return;
					}
					body.write(in.readNBytes(limit.bytes() + 1 - body.size()));
				}
				if (body.size() > limit.bytes()) {
					refuse(request, response, limit.tooLarge());
					return;
				}
				read = new Read(request, body.toByteArray());
			}
			if (limit.whole() && !turn) {
				turn = take();
				if (!turn) {
					refuse(request, response, ErrorCode.SERVER_BUSY);
					return;
				}
			}
			chain.doFilter(read, response);
		}
		finally {
			if (turn) {
				turns.release();
			}
		}
	}

	/** Returns false if there is no turn to be had in time. */
	private boolean take() {
		if (waiting.incrementAndGet() > MAX_WAITING) {
			waiting.decrementAndGet();
			return false;
		}
		try {
			return turns.tryAcquire(patience.toMillis(), TimeUnit.MILLISECONDS);
		}
		catch (InterruptedException interrupted) {
			Thread.currentThread().interrupt();
			return false;
		}
		finally {
			waiting.decrementAndGet();
		}
	}

	private void refuse(HttpServletRequest request, HttpServletResponse response, ErrorCode code) {
		errors.resolveException(request, response, null, new ApiException(code));
	}

	/** The request with its body, which has been read already. */
	private static final class Read extends HttpServletRequestWrapper {

		private final byte[] body;

		private Read(HttpServletRequest request, byte[] body) {
			super(request);
			this.body = body;
		}

		@Override
		public ServletInputStream getInputStream() {
			var in = new ByteArrayInputStream(body);
			return new ServletInputStream() {

				@Override
				public int read() {
					return in.read();
				}

				@Override
				public int read(byte[] into, int offset, int length) {
					return in.read(into, offset, length);
				}

				@Override
				public boolean isFinished() {
					return in.available() == 0;
				}

				@Override
				public boolean isReady() {
					return true;
				}

				@Override
				public void setReadListener(ReadListener listener) {
					throw new UnsupportedOperationException();
				}
			};
		}

		@Override
		public BufferedReader getReader() {
			String named = getCharacterEncoding();
			Charset charset = named == null ? StandardCharsets.UTF_8 : Charset.forName(named);
			return new BufferedReader(new InputStreamReader(getInputStream(), charset));
		}
	}
}
