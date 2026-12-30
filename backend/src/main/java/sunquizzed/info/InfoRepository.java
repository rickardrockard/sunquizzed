package sunquizzed.info;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
class InfoRepository {

	private final JdbcClient jdbc;

	InfoRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	String welcomeMessage() {
		return jdbc.sql("SELECT message FROM app_info").query(String.class).single();
	}
}
