package sunquizzed;

import org.slf4j.LoggerFactory;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class SunquizzedApplication {

	public static void main(String[] args) {
		if (!start(new SpringApplication(SunquizzedApplication.class), args)) {
			System.exit(1);
		}
	}

	/** False if the app did not start, and the last line of the log says why. */
	static boolean start(SpringApplication application, String... args) {
		var check = new StartCheck();
		application.addListeners(check);
		try {
			application.run(args);
			return true;
		}
		catch (RuntimeException failure) {
			String line = check.lineFor(failure);
			if (line == null) {
				throw failure;
			}
			LoggerFactory.getLogger(SunquizzedApplication.class).error(line);
			return false;
		}
	}
}
