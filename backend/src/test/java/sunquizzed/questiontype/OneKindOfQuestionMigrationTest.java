package sunquizzed.questiontype;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
import org.flywaydb.core.api.configuration.Configuration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.postgresql.PostgreSQLContainer;

import db.migration.V30__one_kind_of_question;
import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A database of version 1.1 (schema 18) and one of 1.5 (schema 26), with every kind of question,
 * type and played game, is converted to designs (ADR 0030).
 */
class OneKindOfQuestionMigrationTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

	private static final String ANNA = "00000000-0000-0000-0000-00000000000a";
	private static final String QUIZ = "00000000-0000-0000-0000-000000000001";
	private static final String PLAYED = "00000000-0000-0000-0000-000000000002";
	private static final String GAME = "00000000-0000-0000-0000-000000000003";
	private static final String UNSAVED = "00000000-0000-0000-0000-000000000004";
	private static final String RUNNING = "00000000-0000-0000-0000-000000000005";

	private static final String PICTURE = "11111111-1111-4111-8111-111111111111.jpg";
	/** Nothing has this file: the conversion does not look for it. */
	private static final String MISSING = "22222222-2222-4222-8222-222222222222.png";

	private static final String TEXT = "[{\"block\":\"text\"}]";
	private static final String TEXT_AND_FILE = "[{\"block\":\"text\"},{\"block\":\"media\"}]";

	private static final String CHOICE_VALUES = """
			{"options":[{"id":"z","text":"Oslo"},{"id":"a","text":"Bergen"},{"id":"m","text":"Moss"}]}""";
	private static final String PAIR_VALUES = """
			{"left":[{"id":"n","text":"Norway"},{"id":"s","text":"Sweden"},{"id":"d","text":"Denmark"}],
			 "right":[{"id":"c","text":"Copenhagen"},{"id":"o","text":"Oslo"},{"id":"t","text":"Stockholm"}]}""";
	private static final String PAIRS = "{\"pairs\":{\"n\":\"o\",\"s\":\"t\",\"d\":\"c\"}}";

	/** A type of the old form, with what a question of it was asked and what is right. */
	private record Old(String typeId, String content, String input, String scoring, String values, String right) {

		boolean media() {
			return content.contains("media");
		}
	}

	private static Old choice(String typeId, boolean file, boolean multiple) {
		return new Old(typeId, file ? TEXT_AND_FILE : TEXT,
				"{\"block\":\"choice\",\"multiple\":%s}".formatted(multiple), "{\"block\":\"choice-match\"}",
				CHOICE_VALUES, multiple ? "{\"correct\":[\"m\",\"z\"]}" : "{\"correct\":[\"a\"]}");
	}

	private static Old trueOrFalse(String typeId, boolean file) {
		return new Old(typeId, file ? TEXT_AND_FILE : TEXT, """
				{"block":"choice","multiple":false,
				 "options":[{"id":"true","text":"True"},{"id":"false","text":"False"}]}""",
				"{\"block\":\"choice-match\"}", "{}", "{\"correct\":[\"false\"]}");
	}

	private static Old freeText(String typeId, boolean file) {
		return new Old(typeId, file ? TEXT_AND_FILE : TEXT, "{\"block\":\"free-text\"}",
				"{\"block\":\"text-match\"}", "{}", "{\"accepted\":[\"Oslo\",\"Christiania\"]}");
	}

	private static Old pairing(String typeId, boolean file) {
		return new Old(typeId, file ? TEXT_AND_FILE : TEXT, "{\"block\":\"pairing\"}",
				"{\"block\":\"pair-match\"}", PAIR_VALUES, PAIRS);
	}

	/** Every built-in type of blocks. */
	private static final List<Old> BUILT_IN = List.of(
			choice("0d7835a3-52f2-4291-9a76-09498e903d3f", false, true),
			trueOrFalse("aa69e2f4-b35f-41c8-ab8b-4b4d17367812", false),
			choice("5b0e8c1f-9d2a-4f67-8a34-c1e7b6d90f25", false, false),
			freeText("c4f2a9d6-3b71-4e58-9a0c-7d15e8b2f634", false),
			choice("5b0e6a41-9d2c-4f6e-b1a7-3c8d2e9f4a10", true, true),
			trueOrFalse("7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72", true),
			choice("9d4b2e07-6c1a-43f8-a5e2-8b7c0d1f6a35", true, false),
			freeText("e1c7a930-4f5b-4d26-8e1b-6a2f9c3d5b84", true),
			pairing("3e9a6b12-8d45-4c7f-9a21-5f0b7c3e8d64", false),
			pairing("b84d1f07-2a6c-4e93-8c5a-91d7e0a4f23b", true));

	/** Types of hosts: with fixed options and two files, and one that no built-in design equals. */
	private static final Old FIXED = new Old("aaaaaaaa-0000-4000-8000-000000000001",
			"[{\"block\":\"text\"},{\"block\":\"media\"},{\"block\":\"media\"}]", """
					{"block":"choice","multiple":false,"options":[{"id":"l","text":"Left"},{"id":"r","text":"Right"}]}""",
			"{\"block\":\"choice-match\"}", "{}", "{\"correct\":[\"r\"]}");
	private static final Old TWO_TEXTS = new Old("aaaaaaaa-0000-4000-8000-000000000002",
			"[{\"block\":\"text\"},{\"block\":\"text\"}]", "{\"block\":\"free-text\"}",
			"{\"block\":\"text-match\"}", "{}", "{\"accepted\":[\"x\"]}");
	/** Equal, as a layout, to the built-in "True or false". */
	private static final String LIKE_A_BUILT_IN = "aaaaaaaa-0000-4000-8000-000000000003";
	/** Two that are equal as layouts: the older is hidden, and the visible one stays. */
	private static final String HIDDEN_TWIN = "aaaaaaaa-0000-4000-8000-000000000004";
	private static final String SHOWN_TWIN = "aaaaaaaa-0000-4000-8000-000000000005";

	private static final class Database implements AutoCloseable {

		final PostgreSQLContainer postgres = new PostgreSQLContainer("postgres:18.7-trixie");
		final Connection connection;

		Database(String version) throws SQLException {
			postgres.start();
			flyway(version).migrate();
			connection = DriverManager.getConnection(postgres.getJdbcUrl(), postgres.getUsername(),
					postgres.getPassword());
		}

		Flyway flyway(String target) {
			var configuration = Flyway.configure()
					.dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
					.group(true);
			return (target == null ? configuration : configuration.target(target)).load();
		}

		void execute(String sql) throws SQLException {
			try (Statement statement = connection.createStatement()) {
				statement.execute(sql);
			}
		}

		void insert(String sql, Object... params) throws SQLException {
			try (var statement = connection.prepareStatement(sql)) {
				for (int i = 0; i < params.length; i++) {
					statement.setObject(i + 1, params[i]);
				}
				statement.executeUpdate();
			}
		}

		List<String> rows(String sql) throws SQLException {
			try (Statement statement = connection.createStatement(); var result = statement.executeQuery(sql)) {
				var rows = new ArrayList<String>();
				while (result.next()) {
					rows.add(result.getString(1));
				}
				return rows;
			}
		}

		String one(String sql) throws SQLException {
			return rows(sql).getFirst();
		}

		@Override
		public void close() throws SQLException {
			connection.close();
			postgres.stop();
		}
	}

	private static String questionId(int position) {
		return "bbbbbbbb-0000-4000-8000-%012d".formatted(position);
	}

	/** The values of a question's content blocks, in the order of its type. */
	private static String contentValues(Old type, String text) {
		var values = JSON.createArrayNode();
		int files = 0;
		for (JsonNode block : JSON.readTree(type.content())) {
			if (block.path("block").asString().equals("text")) {
				values.addObject().put("text", text);
			}
			else {
				values.addObject().put("file", files++ == 0 ? PICTURE : MISSING).put("width", 40).put("height", 30);
			}
		}
		return values.toString();
	}

	/** A question as a game and the history held it: each block with its values merged in. */
	private static String merged(Old type) {
		var question = JSON.createObjectNode();
		var content = question.putArray("content");
		var values = JSON.readTree(contentValues(type, "Capitals?"));
		var blocks = JSON.readTree(type.content());
		for (int i = 0; i < blocks.size(); i++) {
			var block = content.addObject();
			block.setAll((tools.jackson.databind.node.ObjectNode) blocks.get(i));
			block.setAll((tools.jackson.databind.node.ObjectNode) values.get(i));
		}
		var input = (tools.jackson.databind.node.ObjectNode) JSON.readTree(type.input());
		input.setAll((tools.jackson.databind.node.ObjectNode) JSON.readTree(type.values()));
		question.set("input", input);
		var scoring = (tools.jackson.databind.node.ObjectNode) JSON.readTree(type.scoring());
		scoring.setAll((tools.jackson.databind.node.ObjectNode) JSON.readTree(type.right()));
		question.set("scoring", scoring);
		return question.put("maxPoints", 1000).put("timing", "speed").put("timeLimitSeconds", 20).toString();
	}

	private static List<Old> allTypes() {
		var all = new ArrayList<>(BUILT_IN);
		all.add(FIXED);
		all.add(TWO_TEXTS);
		return all;
	}

	private static String answerTo(Old type) {
		String input = JSON.readTree(type.input()).path("block").asString();
		return switch (input) {
			case "free-text" -> "{\"text\":\"Bergen\"}";
			case "pairing" -> "{\"pairs\":{\"n\":\"o\",\"s\":\"c\",\"d\":\"t\"}}";
			default -> {
				if (type == FIXED) {
					yield "{\"selected\":[\"l\"]}";
				}
				yield type.right().contains("false") ? "{\"selected\":[\"true\"]}" : "{\"selected\":[\"a\",\"z\"]}";
			}
		};
	}

	private static void fill(Database db) throws SQLException {
		db.insert("INSERT INTO account (id, subject, created_at) VALUES (?::uuid, 'anna', now())", ANNA);
		for (Old type : List.of(FIXED, TWO_TEXTS)) {
			hostType(db, type.typeId(), type.content(), type.input(), type.scoring(), false, 1);
		}
		String fixed = "{\"block\":\"choice\",\"multiple\":false,\"options\":[{\"id\":\"%s\",\"text\":\"%s\"},"
				+ "{\"id\":\"%s\",\"text\":\"%s\"}]}";
		String choiceMatch = "{\"block\":\"choice-match\"}";
		hostType(db, LIKE_A_BUILT_IN, TEXT_AND_FILE, fixed.formatted("y", "True", "n", "False"), choiceMatch, false, 1);
		// Other ids for the options are another combination of blocks, and the same layout.
		hostType(db, HIDDEN_TWIN, TEXT, fixed.formatted("1", "Up", "2", "Down"), choiceMatch, true, 1);
		hostType(db, SHOWN_TWIN, TEXT, fixed.formatted("u", "Up", "d", "Down"), choiceMatch, false, 2);

		db.insert("INSERT INTO quiz (id, title, timing, version, updated_at, owner_id) "
				+ "VALUES (?::uuid, 'Before', 'speed', 7, now(), ?::uuid)", QUIZ, ANNA);
		var types = allTypes();
		for (int i = 0; i < types.size(); i++) {
			Old type = types.get(i);
			String values = "{\"content\":%s,\"input\":%s,\"scoring\":%s}".formatted(
					contentValues(type, "Capitals?"), type.values(), type.right());
			question(db, i + 1, type.typeId(), values);
		}
		// Larger than the limit of a question, which came after it was stored.
		question(db, types.size() + 1, BUILT_IN.getFirst().typeId(),
				"{\"content\":[{\"text\":\"%s\"}],\"input\":%s,\"scoring\":{\"correct\":[\"a\"]}}"
						.formatted("?".repeat(200_000), CHOICE_VALUES));

		var played = new ArrayList<String>();
		types.forEach(type -> played.add(merged(type)));
		db.insert("INSERT INTO played_quiz (id, quiz_id, version, title, questions, format) "
				+ "VALUES (?::uuid, ?::uuid, 7, 'Before', ?::jsonb, 1)", PLAYED, QUIZ,
				"[" + String.join(",", played) + "]");
		db.insert("INSERT INTO game (id, played_quiz_id, host_id, finished_at, questions_closed) "
				+ "VALUES (?::uuid, ?::uuid, ?::uuid, now(), ?)", GAME, PLAYED, ANNA, types.size());
		var answers = JSON.createArrayNode();
		var guest = JSON.createArrayNode();
		for (int i = 0; i < types.size(); i++) {
			boolean waiting = types.get(i).input().contains("free-text");
			var answered = answers.addObject().put("number", i + 1).put("maxPoints", 1000);
			answered.set("answer", JSON.readTree(answerTo(types.get(i))));
			if (!waiting) {
				answered.put("share", 0.25).put("points", 250);
			}
			guest.addObject().put("number", i + 1);
		}
		result(db, 1, ANNA, "Anna", 1, 2000, answers.toString());
		result(db, 2, null, "Guest", 2, 0, guest.toString());
		savedGame(db, UNSAVED, "FINISHED");
		savedGame(db, RUNNING, "LOBBY");
	}

	private static void hostType(Database db, String id, String content, String input, String scoring,
			boolean hidden, int age) throws SQLException {
		db.insert("INSERT INTO question_type (id, name, blocks, format, created_at, owner_id, hidden) "
				+ "VALUES (?::uuid, ?, ?::jsonb, 1, now() + make_interval(secs => ?), ?::uuid, ?)", id, "Type " + id,
				"{\"content\":%s,\"input\":%s,\"scoring\":%s}".formatted(content, input, scoring), age, ANNA, hidden);
	}

	private static void question(Database db, int position, String typeId, String values) throws SQLException {
		db.insert("INSERT INTO question (id, quiz_id, position, type_id, time_limit_seconds, max_points, "
				+ "block_values, format, reading_time_seconds) VALUES (?::uuid, ?::uuid, ?, ?::uuid, 20, 1000, "
				+ "?::jsonb, 1, 3)", questionId(position), QUIZ, position, typeId, values);
	}

	private static void result(Database db, int number, String account, String nickname, int place, int points,
			String answers) throws SQLException {
		db.insert("INSERT INTO game_result (game_id, number, account_id, nickname, place, points, answers, format) "
				+ "VALUES (?::uuid, ?, ?::uuid, ?, ?, ?, ?::jsonb, 1)", GAME, number, account, nickname, place, points,
				answers);
	}

	private static void savedGame(Database db, String id, String phase) throws SQLException {
		Old type = BUILT_IN.get(2);
		String quiz = """
				{"quizId":"%s","version":3,"title":"Unsaved","playback":"host","questions":[
				  {"type":{"content":%s,"input":%s,"scoring":%s},"timing":"speed","timeLimitSeconds":20,
				   "readingTimeSeconds":0,"maxPoints":1000,"values":{"content":[{"text":"Capitals?"}],"input":%s,
				   "scoring":%s}}]}""".formatted(QUIZ, type.content(), type.input(), type.scoring(), type.values(),
				type.right());
		String progress = """
				{"pin":"%s","phase":"%s","questionNumber":1,"questionsClosed":1,"finishedAt":"2026-12-01T10:00:00Z",
				 "host":{"account":"%s"},
				 "players":[{"nickname":"Late","account":null,"removed":false,"points":700,
				   "answers":{"1":{"value":{"selected":["a"]}}},"results":{"1":{"share":1,"points":700}}}]}"""
				.formatted(phase.equals("LOBBY") ? "111111" : "222222", phase, ANNA);
		db.insert("INSERT INTO saved_game (id, created_at, format, quiz, progress) "
				+ "VALUES (?::uuid, now(), 1, ?::jsonb, ?::jsonb)", id, quiz, progress);
	}

	/** Everything of the history's results but the answers themselves, which get new ids. */
	private static List<String> results(Database db) throws SQLException {
		return db.rows("""
				SELECT concat_ws(' ', game_id, number, account_id, nickname, place, points,
				  (SELECT jsonb_agg(each - 'answer' ORDER BY each -> 'number') FROM jsonb_array_elements(answers) each))
				FROM game_result WHERE game_id = '%s' ORDER BY number""".formatted(GAME));
	}

	@ParameterizedTest
	@ValueSource(strings = { "18", "26" })
	void everyQuestionTypeAndPlayedGameIsConvertedAndJudgedAsBefore(String version) throws Exception {
		try (var db = new Database(version)) {
			fill(db);
			var before = results(db);
			String game = db.one("SELECT concat_ws(' ', host_id, finished_at, questions_closed) FROM game");

			db.flyway(null).migrate();

			assertThat(results(db)).isEqualTo(before);
			assertThat(db.one("SELECT concat_ws(' ', host_id, finished_at, questions_closed) FROM game WHERE id = '"
					+ GAME + "'")).isEqualTo(game);
			assertThat(db.one("SELECT version FROM quiz")).isEqualTo("8");
			assertQuestions(db);
			assertHistory(db);
			assertTypes(db);
			assertThat(db.rows("SELECT id::text FROM saved_game")).isEmpty();
			// The finished game that was not saved yet is in the history, and the running one is not.
			assertThat(db.rows("SELECT concat_ws(' ', nickname, place, points, answers -> 0 ->> 'share', format) "
					+ "FROM game_result WHERE game_id = '" + UNSAVED + "'")).containsExactly("Late 1 700 1 2");
			assertThat(db.rows("SELECT id::text FROM game WHERE id = '" + RUNNING + "'")).isEmpty();
		}
	}

	private static void assertQuestions(Database db) throws SQLException {
		var types = allTypes();
		var designs = db.rows("SELECT design::text FROM question ORDER BY position");
		var points = db.rows("SELECT max_points::text FROM question ORDER BY position");
		assertThat(designs).hasSize(types.size() + 1);
		var judged = TestQuestionTypes.create().asks();
		for (int i = 0; i < types.size(); i++) {
			Old type = types.get(i);
			JsonNode design = JSON.readTree(designs.get(i));
			var errors = new ArrayList<FieldError>();
			var checked = judged.check(design, errors);
			assertThat(errors).as(designs.get(i)).isEmpty();
			// The sizes of images are filled in when a question is stored, and are kept.
			var unsized = design.deepCopy();
			unsized.path("rows").forEach(row -> row.forEach(area -> area.path("blocks").forEach(
					block -> ((tools.jackson.databind.node.ObjectNode) block).remove(List.of("width", "height")))));
			assertThat(checked).isEqualTo(unsized);
			design.path("rows").forEach(row -> row.forEach(area -> area.path("blocks")
					.forEach(block -> assertThat(block.has("width")).isEqualTo(block.has("file")))));
			assertAsBefore(type, design, "Capitals?");
			// A third of the points for each of three pairs.
			assertThat(points.get(i)).isEqualTo(type.input().contains("pairing") ? "333" : "1000");
		}
		assertThat(JSON.readTree(designs.getLast()).at("/rows/0/0/blocks/0/text").asString()).hasSize(200_000);
		assertThat(db.one("SELECT concat_ws(' ', count(*), min(format), min(reading_time_seconds)) FROM question"))
				.isEqualTo("13 2 3");
	}

	/** The same content, what there is to choose from, and what is right. */
	private static void assertAsBefore(Old type, JsonNode design, String text) {
		var texts = texts(design);
		JsonNode old = JSON.readTree(merged(type));
		JsonNode ask = design.at("/asks/0");
		assertThat(design.path("asks")).hasSize(1);
		int at = 0;
		for (JsonNode block : old.path("content")) {
			JsonNode now = design.at("/rows/" + at++ + "/0/blocks/0");
			assertThat(now.path("block")).isEqualTo(block.path("block"));
			assertThat(now.path("text").asString("")).isEqualTo(block.path("text").asString(""));
			assertThat(now.path("file").asString("")).isEqualTo(block.path("file").asString(""));
		}
		assertThat(design.at("/rows/0/0/blocks/0/text").asString("")).isEqualTo(type.content()
				.startsWith("[{\"block\":\"media\"") ? "" : text);
		switch (old.at("/input/block").asString()) {
			case "choice" -> {
				boolean translated = type.right().contains("false");
				var options = new ArrayList<String>();
				var right = new ArrayList<String>();
				for (JsonNode option : old.at("/input/options")) {
					String id = option.path("id").asString();
					String shown = translated ? (id.equals("true") ? "Sant" : "Falskt") : option.path("text").asString();
					options.add(shown);
					if (old.at("/scoring/correct").valueStream().anyMatch(c -> c.asString().equals(id))) {
						right.add(shown);
					}
				}
				assertThat(named(ask.path("blocks"), texts)).isEqualTo(options);
				assertThat(named(ask.path("right"), texts)).isEqualTo(right);
				assertThat(ask.path("pick").asString())
						.isEqualTo(old.at("/input/multiple").asBoolean() ? "many" : "one");
			}
			case "free-text" -> {
				assertThat(ask.path("do").asString()).isEqualTo("type");
				assertThat(ask.at("/right/texts")).isEqualTo(old.at("/scoring/accepted"));
			}
			default -> {
				var pairs = new LinkedHashMap<String, String>();
				ask.path("right").properties().forEach(
						pair -> pairs.put(texts.get(pair.getValue().asString()), texts.get(pair.getKey())));
				assertThat(pairs).containsExactlyInAnyOrderEntriesOf(
						Map.of("Norway", "Oslo", "Sweden", "Stockholm", "Denmark", "Copenhagen"));
			}
		}
	}

	private static Map<String, String> texts(JsonNode design) {
		var texts = new LinkedHashMap<String, String>();
		design.path("rows").forEach(row -> row.forEach(area -> area.path("blocks")
				.forEach(block -> texts.put(block.path("id").asString(), block.path("text").asString("")))));
		return texts;
	}

	private static List<String> named(JsonNode ids, Map<String, String> texts) {
		return ids.valueStream().map(id -> texts.get(id.asString())).toList();
	}

	private static void assertHistory(Database db) throws SQLException {
		var types = allTypes();
		JsonNode questions = JSON.readTree(db.one("SELECT questions::text FROM played_quiz WHERE id = '" + PLAYED + "'"));
		JsonNode answers = JSON.readTree(db.one("SELECT answers::text FROM game_result WHERE game_id = '" + GAME
				+ "' AND number = 1"));
		assertThat(questions).hasSize(types.size());
		for (int i = 0; i < types.size(); i++) {
			Old type = types.get(i);
			JsonNode question = questions.get(i);
			assertThat(question.propertyNames()).containsExactlyInAnyOrder("maxPoints", "timing", "timeLimitSeconds",
					"design");
			assertThat(question.path("maxPoints").asInt()).isEqualTo(1000);
			JsonNode design = question.path("design");
			assertAsBefore(type, design, "Capitals?");

			var texts = texts(design);
			JsonNode answer = answers.get(i).path("answer").path("k1");
			JsonNode old = JSON.readTree(answerTo(type));
			if (old.has("text")) {
				assertThat(answer).isEqualTo(old.path("text"));
			}
			else if (old.has("pairs")) {
				var pairs = new LinkedHashMap<String, String>();
				answer.properties().forEach(
						pair -> pairs.put(texts.get(pair.getValue().asString()), texts.get(pair.getKey())));
				assertThat(pairs).containsExactlyInAnyOrderEntriesOf(
						Map.of("Norway", "Oslo", "Sweden", "Copenhagen", "Denmark", "Stockholm"));
			}
			else {
				var picked = type == FIXED ? List.of("Left")
						: type.right().contains("false") ? List.of("Sant") : List.of("Oslo", "Bergen");
				assertThat(named(answer, texts)).isEqualTo(picked);
			}
		}
		assertThat(db.rows("SELECT DISTINCT format::text FROM played_quiz UNION SELECT DISTINCT format::text "
				+ "FROM game_result")).containsExactly("2");
	}

	private static void assertTypes(Database db) throws SQLException {
		assertThat(db.rows("SELECT id::text FROM question_type WHERE NOT built_in ORDER BY 1"))
				.containsExactly(FIXED.typeId(), TWO_TEXTS.typeId(), SHOWN_TWIN);
		assertThat(db.rows("SELECT id::text FROM question_type WHERE id::text IN ('%s')".formatted(
				String.join("','", BUILT_IN.stream().map(Old::typeId).toList())))).isEmpty();
		assertThat(db.one("SELECT concat_ws('|', name, owner_id, hidden, format) FROM question_type WHERE id = '"
				+ FIXED.typeId() + "'")).isEqualTo("Type " + FIXED.typeId() + "|" + ANNA + "|f|2");
		JsonNode fixed = JSON.readTree(db.one("SELECT design::text FROM question_type WHERE id = '" + FIXED.typeId()
				+ "'"));
		assertThat(named(fixed.at("/asks/0/blocks"), texts(fixed))).containsExactly("Left", "Right");
		assertThat(fixed.path("rows")).hasSize(4);
		assertThat(fixed.at("/asks/0").has("right")).isFalse();
	}

	@Test
	void aFailureInTheMiddleChangesNothing() throws Exception {
		try (var db = new Database("26")) {
			fill(db);
			// Read after the questions have been converted.
			String unknown = UUID.randomUUID().toString();
			db.insert("INSERT INTO played_quiz (id, quiz_id, version, title, questions, format) "
					+ "VALUES (?::uuid, gen_random_uuid(), 1, 'Broken', ?::jsonb, 1)", unknown,
					"[{\"content\":[],\"input\":{\"block\":\"hologram\"},\"scoring\":{}}]");
			var before = everything(db);

			assertThatThrownBy(() -> db.flyway(null).migrate()).isInstanceOf(FlywayException.class)
					.hasStackTraceContaining(unknown);

			assertThat(everything(db)).isEqualTo(before);
			// The version before finds its own schema, and after a repair the next one converts it.
			db.flyway("26").validate();
			db.execute("DELETE FROM played_quiz WHERE id = '" + unknown + "'");
			db.flyway(null).migrate();
			assertThat(db.rows("SELECT DISTINCT format::text FROM question")).containsExactly("2");
		}
	}

	@Test
	void aBuiltInTypeThatTheAdministratorHidIsShownAgainForTheHostsTypeThatGoes() throws Exception {
		try (var db = new Database("26")) {
			fill(db);
			String builtIn = "7c1e5a90-3b64-4d2f-9e18-a05d6f2b8c31";
			db.execute("UPDATE question_type SET hidden = true WHERE id = '" + builtIn + "'");

			db.flyway(null).migrate();

			assertThat(db.one("SELECT concat_ws('|', name, hidden, coalesce(owner_id::text, '-')) FROM question_type "
					+ "WHERE id = '" + builtIn + "'")).isEqualTo("True or false|f|-");
			assertThat(db.rows("SELECT id::text FROM question_type WHERE id = '" + LIKE_A_BUILT_IN + "'")).isEmpty();
		}
	}

	@Test
	void theAnswersOfAQuizPlayedManyTimesAreReadOneGameAtATime() throws Exception {
		try (var db = new Database("26")) {
			fill(db);
			for (int i = 0; i < 5; i++) {
				db.execute("""
						WITH again AS (
						  INSERT INTO game SELECT (jsonb_populate_record(game, jsonb_build_object('id', gen_random_uuid()))).*
						  FROM game WHERE id = '%1$s' RETURNING id)
						INSERT INTO game_result SELECT (jsonb_populate_record(r, jsonb_build_object('game_id', again.id))).*
						FROM game_result r, again WHERE r.game_id = '%1$s'""".formatted(GAME));
			}
			var most = new AtomicInteger();

			db.connection.setAutoCommit(false);
			Connection counted = counting(db.connection, most);
			new V30__one_kind_of_question().migrate(new Context() {
				@Override
				public Configuration getConfiguration() {
					return db.flyway(null).getConfiguration();
				}

				@Override
				public Connection getConnection() {
					return counted;
				}
			});
			db.connection.commit();

			// The two players of one game, of the twelve results of the quiz.
			assertThat(most).hasValue(2);
			// Anna's answers of all six games name the new ask.
			assertThat(db.one("SELECT count(*)::text FROM game_result WHERE strpos(answers::text, '\"k1\"') > 0"
					+ " AND nickname = 'Anna'")).isEqualTo("6");
		}
	}

	/** Notes the most rows of answers that one query has given. */
	private static Connection counting(Connection connection, AtomicInteger most) {
		return wrap(Connection.class, connection, (statement, sql) -> {
			if (!(statement instanceof java.sql.PreparedStatement prepared) || !sql.contains("answers::text")) {
				return statement;
			}
			return wrap(java.sql.PreparedStatement.class, prepared, (result, ignored) -> {
				if (!(result instanceof java.sql.ResultSet rows)) {
					return result;
				}
				var read = new AtomicInteger();
				return wrap(java.sql.ResultSet.class, rows, (next, nothing) -> {
					if (Boolean.TRUE.equals(next)) {
						most.accumulateAndGet(read.incrementAndGet(), Math::max);
					}
					return next;
				}, "next");
			}, "executeQuery");
		}, "prepareStatement");
	}

	private interface Change {

		Object of(Object returned, String firstArgument);
	}

	/** The same object, but for what one of its methods returns. */
	private static <T> T wrap(Class<T> type, T target, Change change, String method) {
		InvocationHandler handler = (proxy, called, arguments) -> {
			try {
				Object returned = called.invoke(target, arguments);
				if (!called.getName().equals(method)) {
					return returned;
				}
				return change.of(returned, arguments == null ? "" : String.valueOf(arguments[0]));
			}
			catch (InvocationTargetException failure) {
				throw failure.getCause();
			}
		};
		return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[] { type }, handler));
	}

	private static List<String> everything(Database db) throws SQLException {
		var all = new ArrayList<String>();
		all.addAll(db.rows("SELECT concat_ws(' ', table_name, column_name, is_nullable) FROM information_schema.columns "
				+ "WHERE table_schema = 'public' ORDER BY 1"));
		all.addAll(db.rows("SELECT conname FROM pg_constraint ORDER BY 1"));
		for (String table : List.of("flyway_schema_history", "quiz", "question", "question_type", "played_quiz", "game",
				"game_result", "saved_game")) {
			all.addAll(db.rows("SELECT to_jsonb(t)::text FROM " + table + " t ORDER BY 1"));
		}
		return all;
	}
}
