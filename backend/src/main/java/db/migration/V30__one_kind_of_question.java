package db.migration;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Turns every question, type and history entry of blocks into a design (ADR 0030), and then drops
 * what only they used. It changes the shape and judges nothing: a missing file, or a text over a
 * later limit, does not stop it. What it cannot read does, and then nothing is changed.
 *
 * <p>It uses no class of the application, which changes, while this must go on doing the same.
 */
public class V30__one_kind_of_question extends BaseJavaMigration {

	private static final Logger log = LoggerFactory.getLogger(V30__one_kind_of_question.class);

	private static final JsonMapper JSON = JsonMapper.builder().build();

	/** The built-in types whose options the app translated, "True" and "False". */
	private static final List<String> TRUE_OR_FALSE = List.of("aa69e2f4-b35f-41c8-ab8b-4b4d17367812",
			"7a3f1c58-2e94-4b07-9c6d-1f5a8b0d3e72");

	@Override
	public void migrate(Context context) throws SQLException {
		Connection db = context.getConnection();
		execute(db, "ALTER TABLE question DROP CONSTRAINT question_kind",
				"ALTER TABLE question_type DROP CONSTRAINT question_type_kind",
				"ALTER TABLE played_quiz DROP CONSTRAINT played_quiz_format_check",
				"ALTER TABLE game_result DROP CONSTRAINT game_result_format_check");
		Map<String, ObjectNode> types = oldTypes(db);
		keepFinishedGames(db);
		questions(db, types);
		history(db);
		types(db);
		execute(db, "DELETE FROM saved_game",
				// Else a table with a deferred check of the changes above cannot be altered.
				"SET CONSTRAINTS ALL IMMEDIATE",
				"ALTER TABLE question DROP COLUMN type_id, DROP COLUMN block_values",
				"ALTER TABLE question ALTER COLUMN design SET NOT NULL",
				"ALTER TABLE question ADD CONSTRAINT question_format_check CHECK (format = 2)",
				"ALTER TABLE question_type DROP COLUMN blocks",
				"ALTER TABLE question_type ALTER COLUMN design SET NOT NULL, ALTER COLUMN design_key SET NOT NULL",
				"ALTER TABLE question_type ADD CONSTRAINT question_type_format_check CHECK (format = 2)",
				"ALTER TABLE played_quiz ADD CONSTRAINT played_quiz_format_check CHECK (format = 2)",
				"ALTER TABLE game_result ADD CONSTRAINT game_result_format_check CHECK (format = 2)");
	}

	private static void execute(Connection db, String... statements) throws SQLException {
		try (Statement statement = db.createStatement()) {
			for (String sql : statements) {
				statement.execute(sql);
			}
		}
	}

	private static List<Map<String, Object>> query(Connection db, String sql, Object... params) throws SQLException {
		try (PreparedStatement statement = db.prepareStatement(sql)) {
			for (int i = 0; i < params.length; i++) {
				statement.setObject(i + 1, params[i]);
			}
			try (ResultSet rows = statement.executeQuery()) {
				var found = new ArrayList<Map<String, Object>>();
				var columns = rows.getMetaData();
				while (rows.next()) {
					var row = new HashMap<String, Object>();
					for (int i = 1; i <= columns.getColumnCount(); i++) {
						row.put(columns.getColumnLabel(i), rows.getObject(i));
					}
					found.add(row);
				}
				return found;
			}
		}
	}

	private static int update(Connection db, String sql, Object... params) throws SQLException {
		try (PreparedStatement statement = db.prepareStatement(sql)) {
			for (int i = 0; i < params.length; i++) {
				statement.setObject(i + 1, params[i]);
			}
			return statement.executeUpdate();
		}
	}

	private static Map<String, ObjectNode> oldTypes(Connection db) throws SQLException {
		var types = new HashMap<String, ObjectNode>();
		for (var row : query(db, "SELECT id::text AS id, blocks::text AS blocks FROM question_type "
				+ "WHERE blocks IS NOT NULL")) {
			types.put((String) row.get("id"), object(JSON.readTree((String) row.get("blocks"))));
		}
		return types;
	}

	// ---- Questions of quizzes

	private void questions(Connection db, Map<String, ObjectNode> types) throws SQLException {
		// A later game of the same version would be taken for the one that the history holds, whose
		// blocks get ids of their own.
		update(db, "UPDATE quiz SET version = version + 1 WHERE id IN (SELECT quiz_id FROM question WHERE format = 1)");
		for (var id : query(db, "SELECT id FROM question WHERE format = 1")) {
			var row = query(db, "SELECT type_id::text AS type_id, max_points, block_values::text AS values "
					+ "FROM question WHERE id = ?", id.get("id")).getFirst();
			String typeId = (String) row.get("type_id");
			try {
				ObjectNode type = types.get(typeId);
				JsonNode values = JSON.readTree((String) row.get("values"));
				var content = new ArrayList<ObjectNode>();
				for (int i = 0; i < type.path("content").size(); i++) {
					content.add(merge(type.path("content").get(i), values.path("content").get(i)));
				}
				Converted converted = convert(typeId, content, merge(type.path("input"), values.path("input")),
						merge(type.path("scoring"), values.path("scoring")));
				int maxPoints = (Integer) row.get("max_points");
				// Each pair is now a part of its own, which the maximum is for.
				if (converted.pairs > 0 && maxPoints > 0) {
					maxPoints = Math.max(1, maxPoints / converted.pairs);
				}
				update(db, "UPDATE question SET design = ?::jsonb, type_id = NULL, block_values = NULL, format = 2, "
						+ "max_points = ? WHERE id = ?", JSON.writeValueAsString(converted.design), maxPoints,
						id.get("id"));
			}
			catch (RuntimeException failure) {
				throw new IllegalStateException("Question " + id.get("id") + " cannot be converted", failure);
			}
		}
	}

	/** A block of a type with a question's values for it. */
	private static ObjectNode merge(JsonNode block, JsonNode value) {
		ObjectNode merged = object(block.deepCopy());
		if (value instanceof ObjectNode fields) {
			merged.setAll(fields);
		}
		return merged;
	}

	/**
	 * A question as a design.
	 *
	 * @param ids of the block that each option, or item of a list of pairs, became: by
	 * {@code left} or {@code right} and its old id
	 * @param pairs how many there are, 0 if the question was not of pairs
	 */
	private record Converted(ObjectNode design, String input, Map<String, String> ids, int pairs) {

		JsonNode answer(JsonNode answer) {
			ObjectNode converted = JSON.createObjectNode();
			switch (input) {
				case "choice" -> {
					var picked = new LinkedHashSet<String>();
					answer.required("selected").forEach(id -> picked.add(known("option " + id.asString())));
					ArrayNode list = converted.putArray("k1");
					ids.values().stream().filter(picked::contains).forEach(list::add);
				}
				case "free-text" -> converted.put("k1", answer.required("text").asString());
				default -> {
					var placed = new TreeMap<String, String>();
					answer.required("pairs").properties().forEach(pair -> placed.put(
							known("right " + pair.getValue().asString()), known("left " + pair.getKey())));
					ObjectNode each = converted.putObject("k1");
					placed.forEach(each::put);
				}
			}
			return converted;
		}

		private String known(String old) {
			String id = ids.get(old);
			if (id == null) {
				throw new IllegalStateException("An answer names what the question does not have");
			}
			return id;
		}
	}

	private static Converted convert(String typeId, List<ObjectNode> content, ObjectNode input, ObjectNode scoring) {
		ObjectNode design = JSON.createObjectNode();
		ArrayNode rows = design.putArray("rows");
		for (ObjectNode old : content) {
			String name = old.required("block").asString();
			ObjectNode block = area(rows.addArray()).addObject().put("id", newId()).put("block", name);
			if (name.equals("text")) {
				block.put("text", old.required("text").asString());
			}
			else if (name.equals("media")) {
				String file = old.required("file").asString();
				block.put("file", file);
				for (String size : List.of("width", "height")) {
					if (old.hasNonNull(size)) {
						block.set(size, old.get(size));
					}
				}
				if (file.endsWith(".mp3") || file.endsWith(".m4a")) {
					block.put("kind", "sound");
				}
				else if (file.endsWith(".mp4")) {
					block.put("kind", "video");
				}
			}
			else {
				throw new IllegalStateException("Unknown content block " + name);
			}
		}
		ObjectNode ask = design.putArray("asks").addObject().put("id", "k1");
		var ids = new LinkedHashMap<String, String>();
		String kind = input.required("block").asString();
		int pairs = 0;
		switch (kind) {
			case "choice" -> {
				ArrayNode options = area(rows.addArray());
				ArrayNode blocks = ask.put("do", "click").putArray("blocks");
				for (JsonNode option : input.required("options")) {
					String old = option.required("id").asString();
					String text = option.required("text").asString();
					if (TRUE_OR_FALSE.contains(typeId)) {
						text = old.equals("true") ? "Sant" : "Falskt";
					}
					String id = newId();
					options.addObject().put("id", id).put("block", "text").put("text", text);
					blocks.add(id);
					ids.put("option " + old, id);
				}
				ask.put("pick", input.required("multiple").asBoolean() ? "many" : "one");
				ArrayNode right = ask.putArray("right");
				var correct = new LinkedHashSet<String>();
				scoring.required("correct").forEach(id -> correct.add("option " + id.asString()));
				for (String old : correct) {
					if (!ids.containsKey(old)) {
						throw new IllegalStateException("A correct option that is no option");
					}
				}
				ids.forEach((old, id) -> {
					if (correct.contains(old)) {
						right.add(id);
					}
				});
			}
			case "free-text" -> {
				String id = newId();
				area(rows.addArray()).addObject().put("id", id).put("block", "field");
				ask.put("do", "type").putArray("blocks").add(id);
				var texts = new LinkedHashSet<String>();
				scoring.required("accepted").forEach(text -> texts.add(text.asString()));
				ArrayNode accepted = ask.putObject("right").putArray("texts");
				texts.forEach(accepted::add);
			}
			case "pairing" -> {
				ArrayNode row = rows.addArray();
				ArrayNode left = area(row);
				ArrayNode right = area(row);
				var rightTexts = new HashMap<String, String>();
				input.required("right").forEach(item -> rightTexts.put(item.required("id").asString(),
						item.required("text").asString()));
				ArrayNode things = ask.put("do", "drag").putArray("blocks");
				ArrayNode to = ask.putArray("to");
				ObjectNode placed = ask.putObject("right");
				// What belongs to each left item comes in its place, so that the studio shows pairs side by
				// side. Players get what is dragged sorted by its random ids.
				for (JsonNode item : input.required("left")) {
					String old = item.required("id").asString();
					String partner = scoring.required("pairs").required(old).asString();
					String text = rightTexts.remove(partner);
					if (text == null) {
						throw new IllegalStateException("A pair without its right item");
					}
					String target = newId();
					String thing = newId();
					left.addObject().put("id", target).put("block", "text").put("text", item.required("text").asString());
					right.addObject().put("id", thing).put("block", "text").put("text", text);
					things.add(thing);
					to.add(target);
					placed.put(thing, target);
					ids.put("left " + old, target);
					ids.put("right " + partner, thing);
					pairs++;
				}
				if (!rightTexts.isEmpty()) {
					throw new IllegalStateException("A right item without its pair");
				}
			}
			default -> throw new IllegalStateException("Unknown input " + kind);
		}
		return new Converted(design, kind, ids, pairs);
	}

	/** A new area of a row: its blocks. */
	private static ArrayNode area(ArrayNode row) {
		return row.addObject().put("id", newId()).putArray("blocks");
	}

	/** Random, as players see the ids, and they must tell nothing. */
	private static String newId() {
		return UUID.randomUUID().toString();
	}

	// ---- History

	/** Each quiz as it was played, and the answers of its games, which name the same new ids. */
	private void history(Connection db) throws SQLException {
		for (var id : query(db, "SELECT id FROM played_quiz")) {
			try {
				playedQuiz(db, (UUID) id.get("id"));
			}
			catch (RuntimeException failure) {
				throw new IllegalStateException("The played quiz " + id.get("id") + " cannot be converted", failure);
			}
		}
		update(db, "UPDATE played_quiz SET format = 2");
		update(db, "UPDATE game_result SET format = 2");
	}

	private void playedQuiz(Connection db, UUID id) throws SQLException {
		String stored = (String) query(db, "SELECT questions::text AS questions FROM played_quiz WHERE id = ?", id)
				.getFirst()
				.get("questions");
		ArrayNode questions = JSON.createArrayNode();
		var converted = new HashMap<Integer, Converted>();
		int number = 0;
		for (JsonNode old : JSON.readTree(stored)) {
			number++;
			ObjectNode question = object(old.deepCopy());
			if (!old.hasNonNull("design")) {
				var content = new ArrayList<ObjectNode>();
				old.required("content").forEach(block -> content.add(object(block)));
				// The type is not stored with a played question. Only the built-in "True or false" had
				// these two options, in English, with these ids.
				ObjectNode input = object(old.required("input"));
				Converted each = convert(wasTrueOrFalse(input) ? TRUE_OR_FALSE.getFirst() : "", content, input,
						object(old.required("scoring")));
				question.set("design", each.design);
				converted.put(number, each);
			}
			question.remove(List.of("content", "input", "scoring"));
			questions.add(question);
		}
		update(db, "UPDATE played_quiz SET questions = ?::jsonb WHERE id = ?", JSON.writeValueAsString(questions), id);
		if (converted.isEmpty()) {
			return;
		}
		// One game at a time: a quiz may have been played more often than fits in memory at once.
		for (var game : query(db, "SELECT id FROM game WHERE played_quiz_id = ?", id)) {
			answers(db, (UUID) game.get("id"), converted);
		}
	}

	private void answers(Connection db, UUID game, Map<Integer, Converted> converted) throws SQLException {
		for (var result : query(db, "SELECT number, answers::text AS answers FROM game_result "
				+ "WHERE game_id = ? AND answers IS NOT NULL", game)) {
			JsonNode answers = JSON.readTree((String) result.get("answers"));
			for (JsonNode answered : answers) {
				Converted question = converted.get(answered.required("number").asInt());
				JsonNode answer = answered.get("answer");
				if (question != null && answer != null && !answer.isNull()) {
					object(answered).set("answer", question.answer(answer));
				}
			}
			update(db, "UPDATE game_result SET answers = ?::jsonb WHERE game_id = ? AND number = ?",
					JSON.writeValueAsString(answers), game, result.get("number"));
		}
	}

	private static boolean wasTrueOrFalse(ObjectNode input) {
		JsonNode options = input.path("options");
		return input.path("block").asString("").equals("choice") && !input.path("multiple").asBoolean()
				&& options.size() == 2 && isOption(options.get(0), "true", "True")
				&& isOption(options.get(1), "false", "False");
	}

	private static boolean isOption(JsonNode option, String id, String text) {
		return option.path("id").asString("").equals(id) && option.path("text").asString("").equals(text);
	}

	// ---- Types

	/**
	 * The types that hosts made become layouts, with the id, name and maker that they had. The
	 * built-in ones of blocks are removed. Of two that become equal, one stays: a visible one before a
	 * hidden one, and then the older. If the one that stays is hidden, also a built-in one that the
	 * administrator has hidden, and the one that goes is not, it is shown again: as when somebody
	 * makes an equal type, and so that its maker is not left without both.
	 */
	private void types(Connection db) throws SQLException {
		var byKey = new HashMap<String, Map<String, Object>>();
		for (var row : query(db, "SELECT id, design_key, hidden, built_in FROM question_type WHERE design IS NOT NULL")) {
			byKey.put((String) row.get("design_key"), row);
		}
		update(db, "DELETE FROM question_type WHERE blocks IS NOT NULL AND built_in");
		var rows = query(db, "SELECT id, name, blocks::text AS blocks, hidden, owner_id, created_at "
				+ "FROM question_type WHERE blocks IS NOT NULL");
		rows.sort(Comparator.<Map<String, Object>, Boolean>comparing(row -> (Boolean) row.get("hidden"))
				.thenComparing(row -> (java.sql.Timestamp) row.get("created_at"))
				.thenComparing(row -> row.get("id").toString()));
		for (var row : rows) {
			UUID id = (UUID) row.get("id");
			Layout layout;
			try {
				layout = layout(object(JSON.readTree((String) row.get("blocks"))));
			}
			catch (RuntimeException failure) {
				throw new IllegalStateException("The question type " + id + " cannot be converted", failure);
			}
			var equal = byKey.get(layout.key());
			if (equal == null) {
				update(db, "UPDATE question_type SET design = ?::jsonb, design_key = ?, blocks = NULL, format = 2 "
						+ "WHERE id = ?", layout.design(), layout.key(), id);
				byKey.put(layout.key(), Map.of("id", id, "hidden", row.get("hidden"), "built_in", false));
				continue;
			}
			log.warn("The question type {} \"{}\" is equal to the type {} as a layout, and is removed", id,
					row.get("name"), equal.get("id"));
			// A built-in type keeps its name, which the app translates, and gets no maker.
			if ((Boolean) equal.get("hidden") && !(Boolean) row.get("hidden")) {
				update(db, "UPDATE question_type SET hidden = false, name = CASE WHEN built_in THEN name ELSE ? END, "
						+ "owner_id = CASE WHEN built_in THEN NULL ELSE ?::uuid END WHERE id = ?", row.get("name"),
						row.get("owner_id"), equal.get("id"));
			}
			update(db, "DELETE FROM question_type WHERE id = ?", id);
		}
	}

	/** A layout as stored, and what is the same for equal ones, both as the application makes them. */
	private record Layout(String design, String key) {
	}

	private static Layout layout(ObjectNode type) {
		var content = new ArrayList<String>();
		type.required("content").forEach(block -> {
			String name = block.required("block").asString();
			if (!name.equals("text") && !name.equals("media")) {
				throw new IllegalStateException("Unknown content block " + name);
			}
			content.add(name);
		});
		return new Layout(JSON.writeValueAsString(layout(content, object(type.required("input")), false)),
				sha256(JSON.writeValueAsString(layout(content, object(type.required("input")), true))));
	}

	/**
	 * @param collapsed whether empty neighbours of the same kind are made one, as for the key, so that
	 * their number makes no difference
	 */
	private static ObjectNode layout(List<String> content, ObjectNode input, boolean collapsed) {
		var builder = new Builder();
		for (String name : content) {
			builder.row().area().block(name, null);
		}
		ObjectNode ask = JSON.createObjectNode().put("id", "k1");
		String kind = input.required("block").asString();
		switch (kind) {
			case "choice" -> {
				builder.row().area();
				ArrayNode blocks = ask.put("do", "click").putArray("blocks");
				if (input.hasNonNull("options")) {
					input.get("options")
							.forEach(option -> blocks.add(builder.block("text", option.required("text").asString())));
				}
				else {
					// As many as the built-in "Pick the right answer" has.
					for (int i = 0; i < (collapsed ? 1 : 4); i++) {
						blocks.add(builder.block("text", null));
					}
				}
				ask.put("pick", input.required("multiple").asBoolean() ? "many" : "one");
			}
			case "free-text" -> {
				builder.row().area();
				ask.put("do", "type").putArray("blocks").add(builder.block("field", null));
			}
			case "pairing" -> {
				// As the built-in "Make pairs": three to drag onto three.
				int count = collapsed ? 1 : 3;
				var targets = new ArrayList<String>();
				builder.row().area();
				for (int i = 0; i < count; i++) {
					targets.add(builder.block("text", null));
				}
				builder.area();
				ArrayNode things = ask.put("do", "drag").putArray("blocks");
				for (int i = 0; i < count; i++) {
					things.add(builder.block("text", null));
				}
				ArrayNode to = ask.putArray("to");
				targets.forEach(to::add);
			}
			default -> throw new IllegalStateException("Unknown input " + kind);
		}
		builder.design.putArray("asks").add(ask);
		return builder.design;
	}

	/** Makes a layout with ids by order, as the application renumbers one. */
	private static final class Builder {

		private final ObjectNode design = JSON.createObjectNode();
		private final ArrayNode rows = design.putArray("rows");
		private ArrayNode row;
		private ArrayNode blocks;
		private int areas;
		private int count;

		Builder row() {
			row = rows.addArray();
			return this;
		}

		Builder area() {
			blocks = row.addObject().put("id", "a" + ++areas).putArray("blocks");
			return this;
		}

		String block(String name, String text) {
			String id = "b" + ++count;
			ObjectNode block = blocks.addObject().put("id", id).put("block", name);
			if (text != null) {
				block.put("text", text);
			}
			return id;
		}
	}

	private static String sha256(String text) {
		try {
			return HexFormat.of()
					.formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
		}
		catch (NoSuchAlgorithmException impossible) {
			throw new IllegalStateException(impossible);
		}
	}

	// ---- Finished games whose results were not saved yet

	/**
	 * Running games are dropped, but one that has finished is kept until the history has it (ADR
	 * 0021), and may not have it yet. It is written to the history first, in the old shape, which is
	 * then converted with the rest.
	 */
	private void keepFinishedGames(Connection db) throws SQLException {
		for (var found : query(db, "SELECT id FROM saved_game "
				+ "WHERE format = 1 AND progress ->> 'phase' = 'FINISHED' "
				+ "AND NOT EXISTS (SELECT FROM game WHERE game.id = saved_game.id)")) {
			UUID id = (UUID) found.get("id");
			// One at a time, as they may be large together.
			var row = query(db, "SELECT quiz::text AS quiz, progress::text AS progress FROM saved_game WHERE id = ?",
					id).getFirst();
			FinishedGame game;
			try {
				game = finished(JSON.readTree((String) row.get("quiz")), JSON.readTree((String) row.get("progress")));
			}
			catch (RuntimeException failure) {
				// The application could not read it either. Its message may quote the row.
				log.error("Saved game {} cannot be read ({})", id, failure.getClass().getName());
				continue;
			}
			if (game != null) {
				write(db, id, game);
			}
		}
	}

	private record FinishedGame(JsonNode quiz, ArrayNode questions, String host, Instant finishedAt,
			int questionsClosed, List<ObjectNode> players) {
	}

	/** Null if there is nothing for the history. */
	private static FinishedGame finished(JsonNode quiz, JsonNode progress) {
		int closed = progress.required("questionsClosed").asInt();
		if (closed == 0) {
			return null;
		}
		ArrayNode questions = JSON.createArrayNode();
		for (JsonNode each : quiz.required("questions")) {
			ObjectNode question = questions.addObject();
			for (String field : List.of("maxPoints", "timing", "timeLimitSeconds")) {
				question.set(field, each.required(field));
			}
			if (each.hasNonNull("design")) {
				question.set("design", each.get("design"));
				continue;
			}
			JsonNode type = each.required("type");
			JsonNode values = each.required("values");
			ArrayNode content = question.putArray("content");
			for (int i = 0; i < type.path("content").size(); i++) {
				content.add(merge(type.path("content").get(i), values.path("content").get(i)));
			}
			question.set("input", merge(type.required("input"), values.path("input")));
			question.set("scoring", merge(type.required("scoring"), values.path("scoring")));
		}
		var present = new ArrayList<JsonNode>();
		progress.required("players").forEach(player -> {
			if (!player.path("removed").asBoolean()) {
				present.add(player);
			}
		});
		var players = new ArrayList<ObjectNode>();
		for (JsonNode player : present) {
			int points = player.required("points").asInt();
			ObjectNode saved = JSON.createObjectNode();
			saved.put("account", player.path("account").asString(null));
			saved.put("nickname", player.path("nickname").asString(null));
			saved.put("place", 1 + (int) present.stream().filter(other -> other.path("points").asInt() > points).count());
			saved.put("points", points);
			var results = new TreeMap<Integer, JsonNode>();
			player.path("results")
					.properties()
					.forEach(entry -> results.put(Integer.valueOf(entry.getKey()), entry.getValue()));
			ArrayNode answers = saved.putArray("answers");
			results.forEach((number, result) -> {
				ObjectNode answered = answers.addObject().put("number", number);
				JsonNode sent = player.path("answers").get(Integer.toString(number));
				if (sent != null) {
					answered.set("answer", sent.required("value"));
					JsonNode question = questions.get(number - 1);
					int step = sent.path("step").asInt(1);
					answered.set("maxPoints", step > 1 ? question.path("design").path("stepPoints").path(step - 2)
							: question.path("maxPoints"));
				}
				for (String field : List.of("share", "points", "tally", "shares")) {
					if (result.hasNonNull(field)) {
						answered.set(field, result.get(field));
					}
				}
			});
			players.add(saved);
		}
		JsonNode at = progress.required("finishedAt");
		return new FinishedGame(quiz, questions, progress.required("host").path("account").asString(null),
				at.isString() ? Instant.parse(at.asString())
						: Instant.ofEpochMilli(at.decimalValue().movePointRight(3).longValue()),
				closed, players);
	}

	/** As the application saves results, see ADR 0010 for what deleted accounts leave. */
	private static void write(Connection db, UUID id, FinishedGame game) throws SQLException {
		UUID host = account(db, game.host());
		var players = new ArrayList<ObjectNode>();
		boolean anyone = host != null;
		for (ObjectNode player : game.players()) {
			String stored = player.path("account").asString(null);
			UUID account = account(db, stored);
			anyone |= account != null;
			ObjectNode row = player.deepCopy().put("number", players.size() + 1);
			row.remove("account");
			row.put("account_id", account == null ? null : account.toString());
			// Nobody can see the guests of a game without a host, and nothing is kept of a deleted account.
			if (stored != null && account == null || host == null && account == null) {
				row.putNull("nickname").putNull("answers");
			}
			players.add(row);
		}
		if (!anyone) {
			return;
		}
		UUID quizId = UUID.fromString(game.quiz().required("quizId").asString());
		int version = game.quiz().required("version").asInt();
		update(db, "INSERT INTO played_quiz (id, quiz_id, version, title, questions, format) "
				+ "VALUES (?, ?, ?, ?, ?::jsonb, 1) ON CONFLICT (quiz_id, version) DO NOTHING", UUID.randomUUID(), quizId,
				version, game.quiz().required("title").asString(), JSON.writeValueAsString(game.questions()));
		var playedQuiz = query(db, "SELECT id FROM played_quiz WHERE quiz_id = ? AND version = ?", quizId, version)
				.getFirst()
				.get("id");
		update(db, "INSERT INTO game (id, played_quiz_id, host_id, finished_at, questions_closed) "
				+ "VALUES (?, ?, ?, ?, ?)", id, playedQuiz, host, game.finishedAt().atOffset(ZoneOffset.UTC),
				game.questionsClosed());
		update(db, "INSERT INTO game_result (game_id, number, account_id, nickname, place, points, answers, format) "
				+ "SELECT ?, number, account_id, nickname, place, points, answers, 1 "
				+ "FROM jsonb_to_recordset(?::jsonb) AS sent (number integer, account_id uuid, nickname text, "
				+ "place integer, points integer, answers jsonb)", id, JSON.writeValueAsString(players));
		log.info("The results of the finished game {} are kept", id);
	}

	/** The account, if it still exists. */
	private static UUID account(Connection db, String id) throws SQLException {
		if (id == null || query(db, "SELECT FROM account WHERE id = ?::uuid", id).isEmpty()) {
			return null;
		}
		return UUID.fromString(id);
	}

	private static ObjectNode object(JsonNode value) {
		if (value instanceof ObjectNode object) {
			return object;
		}
		throw new IllegalStateException("Not an object");
	}
}
