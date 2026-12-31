package sunquizzed.link;

import java.time.Clock;
import java.util.concurrent.TimeUnit;

import org.springframework.beans.factory.annotation.Autowired;

import sunquizzed.media.MediaIntake;

/** Lets a test take the steps of the fetches, and restart between them. */
public class LinkControl {

	@Autowired
	private FetchRepository repository;
	@Autowired
	private Metube metube;
	@Autowired
	private MediaIntake media;
	@Autowired
	private Clock clock;

	private FetchWorker worker;

	public void tick() {
		if (worker == null) {
			restart();
		}
		try {
			worker.tick().get(20, TimeUnit.SECONDS);
		}
		catch (Exception failure) {
			throw new IllegalStateException(failure);
		}
	}

	/** Forgets all that the worker holds in memory. */
	public void restart() {
		worker = new FetchWorker(repository, metube, media, clock, false);
	}
}
