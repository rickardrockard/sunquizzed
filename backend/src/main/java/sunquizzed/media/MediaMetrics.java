package sunquizzed.media;

import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;

/** The space that uploaded files take, and may take. */
@Component
class MediaMetrics implements MeterBinder {

	private final MediaRepository repository;
	private final MediaSettings settings;

	MediaMetrics(MediaRepository repository, MediaSettings settings) {
		this.repository = repository;
		this.settings = settings;
	}

	@Override
	public void bindTo(MeterRegistry registry) {
		// Without the database there is no value, which Micrometer then leaves as NaN.
		Gauge.builder("sunquizzed.media.used", repository, MediaRepository::totalBytes).baseUnit("bytes")
				.register(registry);
		Gauge.builder("sunquizzed.media.allowed", settings, limits -> limits.total).baseUnit("bytes")
				.register(registry);
	}
}
