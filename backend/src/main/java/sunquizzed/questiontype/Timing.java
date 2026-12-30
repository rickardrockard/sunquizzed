package sunquizzed.questiontype;

import java.util.Locale;

import com.fasterxml.jackson.annotation.JsonValue;

/**
 * Whether time matters in a question (ADR 0014). Any question type can have any. In JSON and in the
 * database it is its {@link #code}.
 */
public enum Timing {

	/** A time limit, and a faster answer gives more. */
	SPEED,
	/** A time limit only. */
	LIMIT,
	/** No time limit. */
	NONE;

	@JsonValue
	public String code() {
		return name().toLowerCase(Locale.ROOT);
	}

}
