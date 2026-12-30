package sunquizzed;

import java.sql.Connection;
import java.sql.SQLException;

import javax.sql.DataSource;

import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * Replaces Spring Boot's {@code db} indicator, which validates the connection without a time limit.
 * The pool hands out a connection that was used in the last half second without checking it, so if
 * the database stops answering just after such a use, that indicator hangs for as long as the
 * socket does.
 */
@Component
class DatabaseHealthIndicator implements HealthIndicator {

	private static final int TIMEOUT_SECONDS = 2;

	private final DataSource dataSource;

	DatabaseHealthIndicator(DataSource dataSource) {
		this.dataSource = dataSource;
	}

	@Override
	public Health health() {
		try (Connection connection = dataSource.getConnection()) {
			return connection.isValid(TIMEOUT_SECONDS) ? Health.up().build() : Health.down().build();
		}
		catch (SQLException exception) {
			return Health.down(exception).build();
		}
	}
}
