package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import org.slf4j.LoggerFactory;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers
class OpenApiTest extends PostgresTest {

	@Container
	static final PostgreSQLContainer postgres = new PostgreSQLContainer(IMAGE);

	@DynamicPropertySource
	static void database(DynamicPropertyRegistry registry) {
		databaseSettings(registry, postgres);
	}

	/** It would do so at every start. */
	@Test
	void thatTheDocumentIsServedIsNoWarning() {
		assertThat(LoggerFactory.getLogger("org.springdoc.core.events.SpringDocAppInitializer").isWarnEnabled())
				.isFalse();
	}

	@Test
	void theDocumentDescribesTheAuthoringEndpoints() throws Exception {
		JsonNode paths = JsonMapper.builder().build().readTree(get("/api/openapi").body()).path("paths");

		assertThat(paths.propertyNames()).contains("/api/question-types", "/api/question-types/{id}",
				"/api/quizzes", "/api/quizzes/{quizId}",
				"/api/quizzes/{quizId}/questions", "/api/quizzes/{quizId}/questions/{questionId}",
				"/api/quizzes/{quizId}/question-order", "/api/games", "/api/games/{pin}/players",
				"/api/games/{pin}/players/{playerId}", "/api/games/{pin}/answers", "/api/games/{pin}/advance",
				"/api/games/{pin}/finish", "/api/games/{pin}/lock", "/api/account", "/api/logout", "/api/results/played",
				"/api/results/played/{gameId}", "/api/results/hosted", "/api/results/hosted/{gameId}");
		assertThat(paths.at("/~1api~1quizzes/post/responses").propertyNames()).contains("201", "default");
		assertThat(paths.at("/~1api~1quizzes~1{quizId}/delete/responses").propertyNames())
				.contains("204", "default");
		// Where a new question or info page is put.
		assertThat(paths.at("/~1api~1quizzes~1{quizId}~1questions/post/parameters").valueStream()
				.filter(parameter -> parameter.path("name").asString().equals("before")))
				.singleElement()
				.satisfies(parameter -> {
					assertThat(parameter.path("required").asBoolean(false)).isFalse();
					assertThat(parameter.at("/schema/format").asString()).isEqualTo("uuid");
				});
	}

	@Test
	void theDocumentDescribesInfoAndTheErrorFormat() throws Exception {
		var response = get("/api/openapi");
		assertThat(response.statusCode()).isEqualTo(200);
		JsonNode document = JsonMapper.builder().build().readTree(response.body());

		assertThat(document.at("/servers/0/url").asString()).isEqualTo("/");
		assertThat(document.at("/paths").propertyNames()).contains("/api/info");
		JsonNode info = document.at("/paths/~1api~1info/get/responses");
		assertThat(info.propertyNames()).containsExactlyInAnyOrder("200", "default");
		assertThat(info.at("/default/content/application~1problem+json/schema/$ref").asString())
				.isEqualTo("#/components/schemas/ApiError");

		JsonNode error = document.at("/components/schemas/ApiError/properties");
		assertThat(error.propertyNames()).containsExactlyInAnyOrder("status", "title", "code", "errors", "id");
		assertThat(error.at("/code/enum").valueStream().map(JsonNode::asString)).containsExactlyInAnyOrder(
				"validation_failed", "malformed_request", "quiz_not_found", "question_not_found", "question_type_not_found", "result_not_found", "not_found",
				"method_not_allowed", "login_required", "csrf_failed", "admin_login_required", "wrong_password", "registration_closed", "invite_needed", "invite_not_found", "invite_exists", "no_invites_left", "user_not_found", "login_unavailable", "quiz_changed", "not_allowed", "player_removed", "game_not_found",
				"quiz_not_playable", "nickname_taken", "game_full", "game_locked", "game_finished", "too_many_attempts", "no_players",
				"game_moved_on", "question_closed", "already_answered", "answers_waiting", "media_in_use", "file_too_large", "unsupported_file", "storage_full", "not_playing", "too_many_games",
				"too_many_question_types", "own_storage_full", "too_many_connections", "too_many_quizzes", "too_many_links", "too_many_uploads", "internal_error", "database_unavailable",
				"question_too_large", "quiz_too_large", "server_full", "too_many_joins", "request_too_large", "server_busy",
				"too_many_shares", "quiz_not_shareable", "share_not_found", "share_closed", "share_full");
		assertThat(error.at("/errors/items/$ref").asString()).isEqualTo("#/components/schemas/FieldError");
		assertThat(document.at("/components/schemas/FieldError/properties").propertyNames())
				.containsExactlyInAnyOrder("pointer", "code", "params");
	}
}
