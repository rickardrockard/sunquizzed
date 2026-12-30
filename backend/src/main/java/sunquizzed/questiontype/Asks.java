package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.string;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Everything about a question's design, see {@code docs/contracts/studio.md}: rows of areas of
 * blocks, and what the player is asked to do with them. It keeps no state, and changes no value
 * that it is given. Pointers are into a request that holds the design in {@code design}.
 */
public final class Asks {

	static final int MAX_AREAS_IN_ROW = 3;
	static final int MAX_AREAS = 8;
	static final int MAX_BLOCKS = 30;
	static final int ASKS = 1;

	private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,36}");

	private final JsonMapper json;
	private final ValueReader reader;
	private final Map<String, ContentBlock> blocks;
	private final Map<String, AskKind> kinds;

	Asks(JsonMapper json, Map<String, ContentBlock> blocks, List<AskKind> kinds) {
		this.json = json;
		this.reader = new ValueReader(json);
		this.blocks = blocks;
		this.kinds = kinds.stream().collect(Collectors.toMap(AskKind::name, Function.identity()));
	}

	/**
	 * Checks the design of a question, adding every fault. Who may use its files is for the caller
	 * to check, see {@link #files}.
	 *
	 * @return the design to store, without sizes of pictures; or null if {@code errors} is not empty
	 * afterwards
	 * @throws sunquizzed.error.ApiException {@code malformed_request} for a wrong JSON type
	 */
	public JsonNode check(JsonNode design, List<FieldError> errors) {
		validate(design, false, errors);
		if (!errors.isEmpty()) {
			return null;
		}
		ObjectNode stored = (ObjectNode) design.deepCopy();
		blocksOf(stored).values().forEach(block -> {
			block.remove("width");
			block.remove("height");
		});
		return stored;
	}

	/** A type's layout as it is stored, and what is the same for equal layouts. */
	record Layout(String design, String key) {
	}

	/** As {@link #check}, for the layout of a type. */
	Layout layout(JsonNode design, List<FieldError> errors) {
		validate(design, true, errors);
		if (!errors.isEmpty()) {
			return null;
		}
		return new Layout(json.writeValueAsString(renumbered(design, false)),
				sha256(json.writeValueAsString(renumbered(design, true))));
	}

	/** The files that a checked design names: by the pointer to the name. */
	public Map<String, String> files(JsonNode design) {
		var files = new LinkedHashMap<String, String>();
		int row = 0;
		for (JsonNode areas : design.path("rows")) {
			int area = 0;
			for (JsonNode each : areas) {
				int block = 0;
				for (JsonNode value : each.path("blocks")) {
					if (value.has("file")) {
						files.put("/design/rows/" + row + "/" + area + "/blocks/" + block + "/file",
								value.path("file").asString());
					}
					block++;
				}
				area++;
			}
			row++;
		}
		return files;
	}

	/** A copy of a checked design with the size of each picture, by the pointers of {@link #files}. */
	public JsonNode sized(JsonNode design, Map<String, int[]> sizes) {
		ObjectNode sized = (ObjectNode) design.deepCopy();
		sizes.forEach((pointer, size) -> {
			String block = pointer.substring("/design".length(), pointer.length() - "/file".length());
			((ObjectNode) sized.at(block)).put("width", size[0]).put("height", size[1]);
		});
		return sized;
	}

	/**
	 * The design as players and the screen may see it while the question is open: without any right
	 * answer. While it is read, the blocks to answer with are hidden too, but keep their room.
	 */
	public JsonNode shown(JsonNode design, boolean reading) {
		ObjectNode shown = (ObjectNode) design.deepCopy();
		shown.path("asks").forEach(ask -> ((ObjectNode) ask).remove("right"));
		if (reading) {
			Set<String> asked = asked(design);
			blocksOf(shown).forEach((id, block) -> {
				if (asked.contains(id)) {
					block.remove(List.of("text", "file"));
					block.put("hidden", true);
				}
			});
		}
		return shown;
	}

	/** Whether reading would show nothing, as every block is one to answer with. */
	public boolean hidesAll(JsonNode design) {
		return asked(design).containsAll(blocksOf((ObjectNode) design).keySet());
	}

	/**
	 * Checks what a player answered, adding every fault.
	 *
	 * @param answer null if the player sent none
	 * @return the answer to keep and judge, the same for equal answers; or null if {@code errors} is
	 * not empty afterwards
	 */
	public JsonNode checkAnswer(JsonNode design, JsonNode answer, List<FieldError> errors) {
		ObjectNode sent = object(answer);
		if (sent == null) {
			errors.add(FieldError.required("/answer"));
			return null;
		}
		List<String> order = List.copyOf(blocksOf((ObjectNode) design).keySet());
		ObjectNode kept = json.createObjectNode();
		var ids = new LinkedHashSet<String>();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			ids.add(id);
			JsonNode value = kind(ask).checkAnswer(ask, sent.get(id), "/answer/" + id, order, errors);
			if (value != null) {
				kept.set(id, value);
			}
		}
		refuseOthers(sent, ids, "/answer", errors);
		return errors.isEmpty() ? kept : null;
	}

	/**
	 * One verdict per answer, in the same order: all asks must be right.
	 *
	 * @param answers with values from {@link #checkAnswer} for this design
	 */
	public List<Verdict> judge(JsonNode design, List<Answer> answers) {
		return answers.stream().map(answer -> {
			boolean right = design.path("asks").valueStream()
					.allMatch(ask -> kind(ask).right(ask, answer.value().path(ask.path("id").asString())));
			return new Verdict(right ? 1.0 : 0.0);
		}).toList();
	}

	/** The right answer, by ask. */
	public JsonNode solution(JsonNode design) {
		List<String> order = List.copyOf(blocksOf((ObjectNode) design.deepCopy()).keySet());
		ObjectNode solution = json.createObjectNode();
		design.path("asks")
				.forEach(ask -> solution.set(ask.path("id").asString(), kind(ask).solution(ask, order)));
		return solution;
	}

	/** By ask, how many answered with each block, 0 included. */
	public Map<String, Map<String, Integer>> counts(JsonNode design, List<JsonNode> answers) {
		var counts = new LinkedHashMap<String, Map<String, Integer>>();
		List<String> order = List.copyOf(blocksOf((ObjectNode) design.deepCopy()).keySet());
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			counts.put(id, kind(ask).counts(ask, answers.stream().map(answer -> answer.path(id)).toList(), order));
		}
		return counts;
	}

	private AskKind kind(JsonNode ask) {
		AskKind kind = kinds.get(ask.path("do").asString());
		if (kind == null) {
			throw new IllegalStateException("No such ask: " + ask);
		}
		return kind;
	}

	private static Set<String> asked(JsonNode design) {
		return design.path("asks").valueStream()
				.flatMap(ask -> ask.path("blocks").valueStream())
				.map(JsonNode::asString)
				.collect(Collectors.toSet());
	}

	/** The blocks of a design of the right shape, by id, in the order of the design. */
	private static Map<String, ObjectNode> blocksOf(ObjectNode design) {
		var found = new LinkedHashMap<String, ObjectNode>();
		design.path("rows")
				.forEach(row -> row.forEach(area -> area.path("blocks")
						.forEach(block -> found.put(block.path("id").asString(), (ObjectNode) block))));
		return found;
	}

	private static void refuseOthers(ObjectNode value, Set<String> known, String pointer, List<FieldError> errors) {
		// Only the first: a large request is not to give a far larger answer.
		value.propertyNames()
				.stream()
				.filter(name -> !known.contains(name))
				.findFirst()
				.ifPresent(name -> errors.add(
						FieldError.unknown(pointer + "/" + name.replace("~", "~0").replace("/", "~1"))));
	}

	private void validate(JsonNode sent, boolean type, List<FieldError> errors) {
		ObjectNode design = object(sent);
		if (design == null) {
			errors.add(FieldError.required("/design"));
			return;
		}
		refuseOthers(design, Set.of("rows", "asks"), "/design", errors);
		var ids = new LinkedHashSet<String>();
		var blockIds = new LinkedHashSet<String>();
		boolean read = checkRows(array(design.get("rows")), type, ids, blockIds, errors);
		ArrayNode asks = array(design.get("asks"));
		if (asks == null) {
			errors.add(FieldError.required("/design/asks"));
		}
		else if (asks.size() < ASKS) {
			errors.add(FieldError.tooFew("/design/asks", ASKS));
		}
		else if (asks.size() > ASKS) {
			errors.add(FieldError.tooMany("/design/asks", ASKS));
		}
		// Without the blocks, nothing can be said of the ids that an ask names.
		else if (read) {
			for (int i = 0; i < asks.size(); i++) {
				checkAsk(asks.get(i), "/design/asks/" + i, type, ids, blockIds, errors);
			}
		}
	}

	/** False if the rows as a whole are refused, and their blocks not looked at. */
	private boolean checkRows(ArrayNode rows, boolean type, Set<String> ids, Set<String> blockIds,
			List<FieldError> errors) {
		if (rows == null) {
			errors.add(FieldError.required("/design/rows"));
			return false;
		}
		if (rows.isEmpty()) {
			errors.add(FieldError.tooFew("/design/rows", 1));
			return false;
		}
		// Counted first, so that too many are not looked at.
		int areaCount = 0;
		int blockCount = 0;
		for (JsonNode row : rows) {
			areaCount += row.isArray() ? row.size() : 0;
			for (JsonNode area : row) {
				blockCount += area.path("blocks").isArray() ? area.path("blocks").size() : 0;
			}
		}
		if (rows.size() > MAX_AREAS || areaCount > MAX_AREAS) {
			errors.add(FieldError.tooMany("/design/rows", MAX_AREAS));
			return false;
		}
		if (blockCount > MAX_BLOCKS) {
			errors.add(FieldError.tooMany("/design/rows", MAX_BLOCKS));
			return false;
		}
		for (int r = 0; r < rows.size(); r++) {
			String rowPointer = "/design/rows/" + r;
			ArrayNode row = array(rows.get(r));
			if (row == null) {
				errors.add(FieldError.required(rowPointer));
			}
			else if (row.isEmpty()) {
				errors.add(FieldError.tooFew(rowPointer, 1));
			}
			else if (row.size() > MAX_AREAS_IN_ROW) {
				errors.add(FieldError.tooMany(rowPointer, MAX_AREAS_IN_ROW));
			}
			else {
				for (int a = 0; a < row.size(); a++) {
					checkArea(row.get(a), rowPointer + "/" + a, type, ids, blockIds, errors);
				}
			}
		}
		return true;
	}

	private void checkArea(JsonNode sent, String pointer, boolean type, Set<String> ids, Set<String> blockIds,
			List<FieldError> errors) {
		ObjectNode area = object(sent);
		if (area == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		refuseOthers(area, Set.of("id", "blocks"), pointer, errors);
		checkId(area, pointer, ids, errors);
		ArrayNode content = array(area.get("blocks"));
		if (content == null) {
			errors.add(FieldError.required(pointer + "/blocks"));
		}
		else if (content.isEmpty()) {
			errors.add(FieldError.tooFew(pointer + "/blocks", 1));
		}
		else {
			for (int i = 0; i < content.size(); i++) {
				checkBlock(content.get(i), pointer + "/blocks/" + i, type, ids, blockIds, errors);
			}
		}
	}

	private void checkBlock(JsonNode sent, String pointer, boolean type, Set<String> ids, Set<String> blockIds,
			List<FieldError> errors) {
		ObjectNode block = object(sent);
		if (block == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		String id = checkId(block, pointer, ids, errors);
		if (id != null) {
			blockIds.add(id);
		}
		String name = string(block.get("block"));
		if (TextChecks.isBlank(name)) {
			errors.add(FieldError.required(pointer + "/block"));
			return;
		}
		if (!blocks.containsKey(name)) {
			errors.add(FieldError.unknown(pointer + "/block"));
			return;
		}
		boolean media = name.equals("media");
		refuseOthers(block, media ? Set.of("id", "block", "file", "width", "height") : Set.of("id", "block", "text"),
				pointer, errors);
		string(block.get(media ? "file" : "text"));
		if (!type) {
			blocks.get(name).read(block, pointer, reader).check(errors);
		}
		else if (media) {
			for (String field : List.of("file", "width", "height")) {
				if (block.hasNonNull(field)) {
					errors.add(FieldError.invalid(pointer + "/" + field));
				}
			}
		}
		// A layout may leave its texts for the host to fill in.
		else if (!TextChecks.isBlank(string(block.get("text")))) {
			blocks.get(name).read(block, pointer, reader).check(errors);
		}
	}

	/** The id, if it can be one. */
	private static String checkId(ObjectNode value, String pointer, Set<String> ids, List<FieldError> errors) {
		String id = string(value.get("id"));
		if (TextChecks.isBlank(id)) {
			errors.add(FieldError.required(pointer + "/id"));
		}
		else if (!ID.matcher(id).matches()) {
			errors.add(FieldError.invalid(pointer + "/id"));
		}
		else {
			if (!ids.add(id)) {
				errors.add(FieldError.duplicate(pointer + "/id"));
			}
			return id;
		}
		return null;
	}

	private void checkAsk(JsonNode sent, String pointer, boolean type, Set<String> ids, Set<String> blockIds,
			List<FieldError> errors) {
		ObjectNode ask = object(sent);
		if (ask == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		checkId(ask, pointer, ids, errors);
		String name = string(ask.get("do"));
		if (TextChecks.isBlank(name)) {
			errors.add(FieldError.required(pointer + "/do"));
		}
		else if (!kinds.containsKey(name)) {
			errors.add(FieldError.unknown(pointer + "/do"));
		}
		else {
			AskKind kind = kinds.get(name);
			var fields = new LinkedHashSet<>(kind.fields());
			fields.add("id");
			fields.add("do");
			refuseOthers(ask, fields, pointer, errors);
			kind.check(ask, pointer, blockIds, type, errors);
		}
	}

	/**
	 * The layout with ids by order, and each ask's blocks in that order.
	 *
	 * @param collapsed whether neighbours in an area that are empty, of the same block and in the
	 * same asks are made one, so that their number makes no difference
	 */
	private ObjectNode renumbered(JsonNode design, boolean collapsed) {
		ObjectNode layout = json.createObjectNode();
		var renamed = new LinkedHashMap<String, String>();
		ArrayNode rows = layout.putArray("rows");
		int areas = 0;
		int count = 0;
		for (JsonNode row : design.path("rows")) {
			ArrayNode newRow = rows.addArray();
			for (JsonNode area : row) {
				ObjectNode newArea = newRow.addObject().put("id", "a" + ++areas);
				ArrayNode content = newArea.putArray("blocks");
				String earlier = null;
				for (JsonNode block : area.path("blocks")) {
					String id = block.path("id").asString();
					String name = block.path("block").asString();
					String text = block.path("text").asString("");
					String empty = !TextChecks.isBlank(text) ? null
							: name + design.path("asks").valueStream()
									.map(ask -> String.valueOf(ask.path("blocks").valueStream()
											.anyMatch(asked -> asked.asString().equals(id))))
									.collect(Collectors.joining(","));
					if (collapsed && empty != null && Objects.equals(empty, earlier)) {
						continue;
					}
					earlier = empty;
					ObjectNode newBlock = content.addObject().put("id", "b" + ++count).put("block", name);
					if (empty == null) {
						newBlock.put("text", text);
					}
					renamed.put(id, "b" + count);
				}
			}
		}
		ArrayNode asks = layout.putArray("asks");
		int number = 0;
		for (JsonNode ask : design.path("asks")) {
			ObjectNode newAsk = asks.addObject().put("id", "k" + ++number).put("do", ask.path("do").asString());
			Set<String> asked = ask.path("blocks").valueStream().map(JsonNode::asString).collect(Collectors.toSet());
			ArrayNode members = newAsk.putArray("blocks");
			renamed.forEach((old, id) -> {
				if (asked.contains(old)) {
					members.add(id);
				}
			});
			kind(ask).layout(ask, newAsk);
		}
		return layout;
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
}
