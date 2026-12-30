package sunquizzed.quiz;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;

class RequestChecksTest {

	@Test
	void aTitleHasOneTo100Characters() {
		assertThat(RequestChecks.title(new TitleRequest("x"))).isEqualTo("x");
		assertThat(RequestChecks.title(new TitleRequest("x".repeat(100)))).hasSize(100);
		assertTitleFault("x".repeat(101), FieldError.tooLong("/title", 100));
		assertTitleFault("", FieldError.required("/title"));
		assertTitleFault("  ", FieldError.required("/title"));
		assertTitleFault(null, FieldError.required("/title"));
		assertTitleFault("a\0", FieldError.invalid("/title"));
		assertTitleFault("a\uD800", FieldError.invalid("/title"));
	}

	@Test
	void theTimeLimitIs5To120Seconds() {
		assertThat(faults(5, 1000)).isEmpty();
		assertThat(faults(120, 1000)).isEmpty();
		assertThat(faults(4, 1000)).containsExactly(FieldError.outOfRange("/timeLimitSeconds", 5, 120));
		assertThat(faults(121, 1000)).containsExactly(FieldError.outOfRange("/timeLimitSeconds", 5, 120));
	}

	@Test
	void theReadingTimeIs0To60Seconds() {
		assertThat(faults(20, 0, 1000)).isEmpty();
		assertThat(faults(20, 60, 1000)).isEmpty();
		assertThat(faults(20, -1, 1000)).containsExactly(FieldError.outOfRange("/readingTimeSeconds", 0, 60));
		assertThat(faults(20, 61, 1000)).containsExactly(FieldError.outOfRange("/readingTimeSeconds", 0, 60));
		assertThat(faults(20, null, 1000)).containsExactly(FieldError.required("/readingTimeSeconds"));
	}

	@Test
	void thePointsAre0To2000() {
		assertThat(faults(20, 0)).isEmpty();
		assertThat(faults(20, 2000)).isEmpty();
		assertThat(faults(20, -1)).containsExactly(FieldError.outOfRange("/maxPoints", 0, 2000));
		assertThat(faults(20, 2001)).containsExactly(FieldError.outOfRange("/maxPoints", 0, 2000));
		assertThat(faults(null, null, null)).containsExactly(FieldError.required("/timeLimitSeconds"),
				FieldError.required("/readingTimeSeconds"),
				FieldError.required("/maxPoints"));
	}

	@Test
	void anOrderHasAtMost100Ids() {
		assertThat(RequestChecks.questionOrder(order(100, UUID.randomUUID().toString()))).hasSize(100);
		// Nothing else is checked, not even what would be a malformed request.
		for (String element : new String[] { null, "x" }) {
			assertThatThrownBy(() -> RequestChecks.questionOrder(order(101, element)))
					.isInstanceOfSatisfying(ValidationFailedException.class,
							e -> assertThat(e.errors()).containsExactly(FieldError.tooMany("/questionIds", 100)));
		}
	}

	private static QuestionOrderRequest order(int size, String id) {
		return new QuestionOrderRequest(Collections.nCopies(size, id));
	}

	private static void assertTitleFault(String title, FieldError fault) {
		assertThatThrownBy(() -> RequestChecks.title(new TitleRequest(title)))
				.isInstanceOfSatisfying(ValidationFailedException.class,
						e -> assertThat(e.errors()).containsExactly(fault));
	}

	private static List<FieldError> faults(Integer timeLimit, Integer points) {
		return faults(timeLimit, 3, points);
	}

	private static List<FieldError> faults(Integer timeLimit, Integer readingTime, Integer points) {
		var errors = new ArrayList<FieldError>();
		RequestChecks.timeAndPoints(new QuestionRequest(null, null, null, timeLimit, readingTime, points, null, null, null, null), false, errors);
		return errors;
	}
}
