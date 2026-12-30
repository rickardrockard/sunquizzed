package sunquizzed.error;

import java.util.EnumMap;
import java.util.Map;
import java.util.concurrent.atomic.LongAdder;

import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.FunctionCounter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;

/**
 * How many errors clients have been given, by code: the metric {@code sunquizzed.errors}. Kept in
 * one place for the whole process, as Tomcat answers some errors outside the application's beans.
 */
@Component
public class ErrorCounts implements MeterBinder {

	private static final Map<ErrorCode, LongAdder> COUNTS = new EnumMap<>(ErrorCode.class);

	static {
		for (ErrorCode code : ErrorCode.values()) {
			COUNTS.put(code, new LongAdder());
		}
	}

	/** Errors of HTTP requests are counted already: this is for those sent in other ways. */
	public static void count(ErrorCode code) {
		COUNTS.get(code).increment();
	}

	@Override
	public void bindTo(MeterRegistry registry) {
		COUNTS.forEach((code, count) -> FunctionCounter.builder("sunquizzed.errors", count, LongAdder::sum)
				.tag("code", code.code())
				.register(registry));
	}
}
