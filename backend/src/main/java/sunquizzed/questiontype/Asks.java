package sunquizzed.questiontype;

import static sunquizzed.questiontype.Json.array;
import static sunquizzed.questiontype.Json.object;
import static sunquizzed.questiontype.Json.refuseOthers;
import static sunquizzed.questiontype.Json.string;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.flag.Flags;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * Everything about a question's design, see {@code docs/contracts/studio.md}: rows of areas of
 * blocks, and what the player is asked to do with them. A design that asks nothing is an info page,
 * see {@code docs/contracts/pages.md}. It keeps no state, and changes no value
 * that it is given. Pointers are into a request that holds the design in {@code design}.
 */
public final class Asks {

	static final int MAX_AREAS_IN_ROW = 3;
	static final int MAX_AREAS = 8;
	static final int MAX_BLOCKS = 30;
	static final int MAX_ASKS = 4;
	static final int MAX_PARTS = 250;
	/** On all maps of a question together, those that a set stands for too. */
	static final int MAX_MARKS = 500;
	static final int MAX_MINUS = 2000;
	static final int MAX_STEPS = 8;
	static final int MAX_STEP_POINTS = 2000;
	/** Of an ask's own points, and of each number of {@code pointsByCount} (ADR 0036). */
	static final int MAX_OWN_POINTS = 2000;
	static final int MAX_COUNTED_PARTS = 20;

	/** How many blocks of sound or video a design may hold. */
	static final int MAX_PLAYABLE = 3;

	private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,36}");

	private final JsonMapper json;
	private final ValueReader reader;
	private final Map<String, ContentBlock> blocks;
	private final Map<String, AskKind> kinds;
	private final Flags flags;

	Asks(JsonMapper json, Map<String, ContentBlock> blocks, List<AskKind> kinds, Flags flags) {
		this.flags = flags;
		this.json = json;
		this.reader = new ValueReader(json);
		this.blocks = blocks;
		this.kinds = kinds.stream().collect(Collectors.toMap(AskKind::name, Function.identity()));
	}

	/**
	 * Checks the design of a question, adding every fault. Who may use its files is for the caller
	 * to check, see {@link #files}.
	 *
	 * @return the design to store, without sizes of pictures other than flags; or null if
	 * {@code errors} is not empty afterwards
	 * @throws sunquizzed.error.ApiException {@code malformed_request} for a wrong JSON type
	 */
	public JsonNode check(JsonNode design, List<FieldError> errors) {
		validate(design, false, errors);
		if (!errors.isEmpty()) {
			return null;
		}
		ObjectNode stored = (ObjectNode) design.deepCopy();
		dropNulls(stored);
		blocksOf(stored).values().forEach(block -> {
			block.remove("width");
			block.remove("height");
			if (block.path("block").asString().equals("media")) {
				block.remove("kind");
				String kind = MediaBlock.kindOf(block.path("file").asString(""));
				if (kind != null) {
					block.put("kind", kind);
				}
				fillInFlag(block);
			}
		});
		return stored;
	}

	/**
	 * A copy of a design with what the server knows of each flag in it filled in, as {@link #check}
	 * does: for a design that comes with the app, which is not checked.
	 */
	public JsonNode withFlags(JsonNode design) {
		ObjectNode filled = (ObjectNode) design.deepCopy();
		blocksOf(filled).values().forEach(this::fillInFlag);
		return filled;
	}

	private void fillInFlag(ObjectNode block) {
		Flags.Flag flag = flagOf(block);
		if (flag != null) {
			block.put("kind", "flag").put("width", flag.width()).put("height", flag.height());
		}
	}

	/** The flag that a block holds, or null. */
	private Flags.Flag flagOf(JsonNode block) {
		return block.path("block").asString("").equals("media") ? flags.of(block.path("file").asString("")) : null;
	}

	/** Whether a design, as sent or as stored, is that of an info page: it asks nothing. */
	public static boolean isPage(JsonNode design) {
		JsonNode asks = design == null ? null : design.get("asks");
		return asks != null && asks.isArray() && asks.isEmpty();
	}

	/** A field that is null counts as left out, so it is not stored. */
	private static void dropNulls(JsonNode value) {
		if (value instanceof ObjectNode object) {
			object.propertyNames()
					.stream()
					.filter(name -> object.get(name).isNull())
					.toList()
					.forEach(object::remove);
		}
		value.forEach(Asks::dropNulls);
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
	 * The design as players and the screen may see it: never with a right answer in it, and until the
	 * question is closed without what would tell it, and without anything of what comes after
	 * {@code step}. While it is read, the blocks to answer with are hidden too, but keep their room.
	 * A flag's country is named only once the question is closed, and a hidden flag's size is the
	 * same for all (ADR 0037).
	 */
	public JsonNode shown(JsonNode design, boolean reading, boolean closed, int step) {
		ObjectNode shown = (ObjectNode) design.deepCopy();
		var telling = new LinkedHashSet<String>();
		if (!closed) {
			Map<String, JsonNode> content = content(design);
			design.path("asks").forEach(ask -> telling.addAll(kind(ask).telling(ask, content)));
		}
		shown.path("asks").forEach(ask -> ((ObjectNode) ask).remove("right"));
		if (!closed) {
			hideOrder(shown);
		}
		Set<String> asked = reading ? asked(design) : Set.of();
		blocksOf(shown).forEach((id, block) -> {
			ContentBlock kind = blocks.get(block.path("block").asString(""));
			Flags.Flag flag = flagOf(block);
			if (asked.contains(id)) {
				var kept = new LinkedHashSet<>(List.of("id", "block"));
				kept.addAll(kind.shownWhileHidden());
				block.retain(kept);
				block.put("hidden", true);
				if (flag != null) {
					block.put("width", 3).put("height", 2);
				}
			}
			else if (!closed && block.path("step").asInt(1) > step) {
				// Not even its size.
				block.retain(List.of("id", "block", "step"));
				block.put("hidden", true);
			}
			else if (!closed) {
				kind.conceal(block, telling);
				// A part still to come has no times.
				if (block.get("parts") instanceof ArrayNode parts) {
					for (int i = 0; i < parts.size(); i++) {
						int at = MediaParts.step(block, parts.get(i));
						if (at > step) {
							parts.set(i, json.createObjectNode().put("step", at).put("hidden", true));
						}
					}
				}
				// A layer still to come is only named in layerSteps.
				if (block.get("layers") instanceof ArrayNode layers) {
					for (int i = layers.size() - 1; i >= 0; i--) {
						if (block.path("layerSteps").path(layers.get(i).asString()).asInt(1) > step) {
							layers.remove(i);
						}
					}
				}
			}
			else if (flag != null) {
				block.put("country", flag.country());
			}
		});
		return shown;
	}

	/** A shown design without the file of each block that is played in parts. */
	public JsonNode withoutFilesOfParts(JsonNode shown) {
		ObjectNode without = (ObjectNode) shown.deepCopy();
		blocksOf(without).values().stream().filter(block -> block.has("parts")).forEach(block -> block.remove("file"));
		return without;
	}

	/**
	 * An answer as players see it while the question is open: by the names that the marks then
	 * have, see {@link MapBlock#hiddenId}. The answers of other asks are as they are.
	 */
	public JsonNode shownAnswer(JsonNode design, JsonNode answer) {
		if (answer == null) {
			return null;
		}
		Map<String, JsonNode> content = content(design);
		ObjectNode shown = (ObjectNode) answer.deepCopy();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			if (shown.has(id)) {
				shown.set(id, kind(ask).shownAnswer(ask, content, shown.get(id)));
			}
		}
		return shown;
	}

	/**
	 * Puts the blocks of the asks whose order may tell what is right in the order of their ids,
	 * which are random: among themselves in each area, and in the ask.
	 */
	private void hideOrder(ObjectNode design) {
		for (JsonNode ask : design.path("asks")) {
			if (!kind(ask).hidesOrder()) {
				continue;
			}
			ArrayNode members = (ArrayNode) ask.path("blocks");
			List<String> ids = members.valueStream().map(JsonNode::asString).sorted().toList();
			members.removeAll();
			ids.forEach(members::add);
			for (JsonNode row : design.path("rows")) {
				for (JsonNode area : row) {
					ArrayNode content = (ArrayNode) area.path("blocks");
					var places = new ArrayList<Integer>();
					var found = new ArrayList<JsonNode>();
					for (int i = 0; i < content.size(); i++) {
						if (ids.contains(content.get(i).path("id").asString())) {
							places.add(i);
							found.add(content.get(i));
						}
					}
					found.sort(Comparator.comparing((JsonNode block) -> block.path("id").asString()));
					for (int i = 0; i < places.size(); i++) {
						content.set((int) places.get(i), found.get(i));
					}
				}
			}
		}
	}

	/** A checked design as a game plays it: each set by rule as the marks that it stands for now. */
	public JsonNode expanded(JsonNode design) {
		ObjectNode expanded = (ObjectNode) design.deepCopy();
		expanded.path("rows").forEach(row -> row.forEach(area -> {
			var content = (ArrayNode) area.path("blocks");
			for (int i = 0; i < content.size(); i++) {
				var block = (ObjectNode) content.get(i);
				content.set(i, blocks.get(block.path("block").asString()).expanded(block));
			}
		}));
		return expanded;
	}

	/** Whether reading would show nothing, as every block is one to answer with or comes later. */
	public boolean hidesAll(JsonNode design) {
		return blocksOf((ObjectNode) design).entrySet()
				.stream()
				.allMatch(block -> asked(design).contains(block.getKey())
						|| block.getValue().path("step").asInt(1) > 1);
	}

	/** How many parts a checked design has (ADR 0029). */
	public int parts(JsonNode design) {
		Map<String, JsonNode> content = content(design);
		return design.path("asks").valueStream().mapToInt(ask -> kind(ask).partCount(ask, content)).sum();
	}

	/**
	 * The most that a checked design can give, at the first step: the last number of
	 * {@code pointsByCount}, and otherwise for every part the points of its ask, or {@code maxPoints}.
	 */
	public int mostPoints(JsonNode design, int maxPoints) {
		JsonNode byCount = design.path("pointsByCount");
		if (byCount.isArray()) {
			return byCount.path(byCount.size() - 1).asInt();
		}
		Map<String, JsonNode> content = content(design);
		return design.path("asks")
				.valueStream()
				.mapToInt(ask -> kind(ask).partCount(ask, content) * ask.path("points").asInt(maxPoints))
				.sum();
	}

	/**
	 * Checks what a player answered, adding every fault. With several parts, asks may be left out,
	 * but not all of them.
	 *
	 * @param answer null if the player sent none
	 * @return the answer to keep and judge, the same for equal answers; or null if {@code errors} is
	 * not empty afterwards
	 */
	public JsonNode checkAnswer(JsonNode design, JsonNode answer, List<FieldError> errors) {
		ObjectNode kept = check(design, answer, parts(design) > 1, errors);
		if (kept != null && kept.isEmpty()) {
			errors.add(FieldError.required("/answer"));
			return null;
		}
		return kept;
	}

	/** As {@link #checkAnswer}, for what is filled in so far, which may be nothing. */
	public ObjectNode checkDraft(JsonNode design, JsonNode answer, List<FieldError> errors) {
		return check(design, answer, true, errors);
	}

	private ObjectNode check(JsonNode design, JsonNode answer, boolean mayBeLeftOut, List<FieldError> errors) {
		ObjectNode sent = object(answer);
		if (sent == null) {
			errors.add(FieldError.required("/answer"));
			return null;
		}
		Map<String, JsonNode> content = content(design);
		ObjectNode kept = json.createObjectNode();
		var ids = new LinkedHashSet<String>();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			ids.add(id);
			if (mayBeLeftOut && !sent.hasNonNull(id)) {
				continue;
			}
			JsonNode value = kind(ask).checkAnswer(ask, content, sent.get(id), "/answer/" + id, errors);
			if (value != null) {
				kept.set(id, value);
			}
		}
		refuseOthers(sent, ids, "/answer", errors);
		return errors.isEmpty() ? kept : null;
	}

	/** As {@link #judge(JsonNode, List, Map)} without rulings. */
	public List<Verdict> judge(JsonNode design, List<Answer> answers) {
		return judge(design, answers, Map.of());
	}

	/**
	 * One verdict per answer, in the same order.
	 *
	 * @param answers with values from {@link #checkAnswer} for this design
	 * @param rulings the host's, by the keys of {@link #keys}
	 */
	public List<Verdict> judge(JsonNode design, List<Answer> answers, Map<String, Boolean> rulings) {
		Map<String, JsonNode> content = content(design);
		return answers.stream().map(answer -> verdict(design, content, answer.value(), rulings)).toList();
	}

	private Verdict verdict(JsonNode design, Map<String, JsonNode> content, JsonNode answer,
			Map<String, Boolean> rulings) {
		var parts = new ArrayList<Part>();
		boolean weighted = false;
		double own = 0;
		double plain = 0;
		for (JsonNode ask : design.path("asks")) {
			List<Part> of = partsOf(ask, content, answer, rulings);
			parts.addAll(of);
			// A part that waits counts for nothing here, as there then is no tally.
			double shares = of.stream().filter(part -> part.share() != null).mapToDouble(Part::share).sum();
			if (ask.hasNonNull("points")) {
				weighted = true;
				own += shares * ask.path("points").asInt();
			}
			else {
				plain += shares;
			}
		}
		boolean waits = parts.stream().anyMatch(part -> part.share() == null);
		if (parts.size() == 1) {
			return new Verdict(parts.getFirst().share());
		}
		if (waits) {
			return new Verdict(null);
		}
		int right = (int) parts.stream().filter(part -> part.share() > 0).count();
		int missed = (int) parts.stream().filter(part -> !part.filled()).count();
		double sum = parts.stream().mapToDouble(Part::share).sum();
		return new Verdict(Math.min(1, sum / parts.size()),
				new Tally(right, parts.size() - right - missed, missed, sum),
				weighted ? new Verdict.Weighted(own, plain) : null);
	}

	private List<Part> partsOf(JsonNode ask, Map<String, JsonNode> content, JsonNode answer,
			Map<String, Boolean> rulings) {
		AskKind kind = kind(ask);
		JsonNode value = answer.get(ask.path("id").asString());
		Boolean ruling = value != null && kind.ruledByHost(ask, content) ? rulings.get(key(ask, value)) : null;
		return kind.parts(ask, content, value, ruling);
	}

	/** How right an answer is at one ask, or null while it waits for the host. */
	public Double share(JsonNode design, String ask, JsonNode answer, Map<String, Boolean> rulings) {
		Map<String, JsonNode> content = content(design);
		List<Part> parts = partsOf(ask(design, ask), content, answer, rulings);
		return parts.stream().anyMatch(part -> part.share() == null) ? null
				: parts.stream().mapToDouble(Part::share).sum() / parts.size();
	}

	/**
	 * How right each filled part of a judged answer is, by ask: for an ask whose answer is one value
	 * its share, and otherwise by {@link AskKind#partIds}. What was not filled in is left out.
	 */
	public JsonNode shares(JsonNode design, JsonNode answer, Map<String, Boolean> rulings) {
		Map<String, JsonNode> content = content(design);
		ObjectNode shares = json.createObjectNode();
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			if (!answer.has(id)) {
				continue;
			}
			List<Part> parts = partsOf(ask, content, answer, rulings);
			List<String> ids = kind(ask).partIds(ask, content);
			if (ids == null) {
				shares.put(id, parts.getFirst().share());
				continue;
			}
			ObjectNode each = shares.putObject(id);
			for (int i = 0; i < ids.size(); i++) {
				if (parts.get(i).filled()) {
					each.put(ids.get(i), parts.get(i).share());
				}
			}
		}
		return shares;
	}

	/** What is right in the parts that were answered, and how right each is. */
	public record Known(JsonNode solution, JsonNode shares) {
	}

	/**
	 * Whether each part of the ask can be told right or wrong by itself, with no word about the
	 * others: not where they depend on each other, as with several to click, nor in pairs, nor where
	 * a part is moved about before it is done, as a pin or a place on a scale.
	 */
	public boolean judgedByPart(JsonNode design, JsonNode ask) {
		return switch (ask.path("do").asString("")) {
			case "type", "name" -> true;
			// Not in pairs: a thing put wrong would take the place of the one that belongs there.
			case "drag" -> !content(design).containsKey(ask.path("to").path(0).asString(""));
			case "click" -> !ask.path("pick").asString("").equals("many");
			default -> false;
		};
	}

	/**
	 * For an answer to some of the parts: what is right in those and how right each is, by the names
	 * of the open question, and nothing of the others. An ask that waits for a ruling has no share.
	 */
	public Known known(JsonNode design, JsonNode answer, Map<String, String> correct, Map<String, Boolean> rulings) {
		JsonNode full = solution(design, correct, rulings);
		ObjectNode shares = (ObjectNode) shares(design, answer, rulings);
		shares.propertyNames().stream().filter(ask -> shares.get(ask).isNull()).toList().forEach(shares::remove);
		ObjectNode solution = json.createObjectNode();
		answer.properties().forEach(filled -> {
			String ask = filled.getKey();
			if (!(filled.getValue() instanceof ObjectNode parts)) {
				solution.set(ask, full.get(ask));
				return;
			}
			ObjectNode each = solution.putObject(ask);
			// What is named is right as itself; what is dragged, where the solution puts it.
			parts.propertyNames().forEach(part -> {
				if (full.get(ask).isObject()) {
					each.set(part, full.get(ask).get(part));
				}
				else {
					each.put(part, part);
				}
			});
		});
		return new Known(shownAnswer(design, solution), shownAnswer(design, shares));
	}

	/** Whether the host rules on texts that are typed in this design. */
	public boolean ruledByHost(JsonNode design) {
		Map<String, JsonNode> content = content(design);
		return design.path("asks").valueStream().anyMatch(ask -> kind(ask).ruledByHost(ask, content));
	}

	/**
	 * What the host rules on an answer by, one for each ask that the host rules on and that is filled
	 * in: {@code <ask id>:<the text, without case>}.
	 */
	public List<String> keys(JsonNode design, JsonNode answer) {
		Map<String, JsonNode> content = content(design);
		return design.path("asks")
				.valueStream()
				.filter(ask -> answer.has(ask.path("id").asString()) && kind(ask).ruledByHost(ask, content))
				.map(ask -> key(ask, answer.get(ask.path("id").asString())))
				.toList();
	}

	private static String key(JsonNode ask, JsonNode value) {
		return ask.path("id").asString() + ":" + TypedText.key(value.asString());
	}

	/** Whether two answers are the same, typed texts that the host rules on also in another case. */
	public boolean same(JsonNode design, JsonNode first, JsonNode second) {
		if (!first.propertyNames().equals(second.propertyNames())) {
			return false;
		}
		return keys(design, first).equals(keys(design, second)) && first.propertyNames()
				.stream()
				.allMatch(id -> first.get(id).equals(second.get(id))
						|| kind(ask(design, id)).ruledByHost(ask(design, id), content(design)));
	}

	private static JsonNode ask(JsonNode design, String id) {
		return design.path("asks")
				.valueStream()
				.filter(ask -> ask.path("id").asString().equals(id))
				.findFirst()
				.orElseThrow();
	}

	/** The right answer, by ask. */
	public JsonNode solution(JsonNode design) {
		return solution(design, Map.of(), Map.of());
	}

	/**
	 * The right answer, by ask, with what the host has ruled on typed texts.
	 *
	 * @param correct the accepted texts: by the key of {@link #keys}, the text
	 * @param rulings the host's, by those keys
	 */
	public JsonNode solution(JsonNode design, Map<String, String> correct, Map<String, Boolean> rulings) {
		Map<String, JsonNode> content = content(design);
		ObjectNode solution = json.createObjectNode();
		design.path("asks").forEach(ask -> {
			String id = ask.path("id").asString();
			JsonNode right = kind(ask).solution(ask, content);
			if (kind(ask).ruledByHost(ask, content)) {
				rule((ObjectNode) right, id + ":", correct, rulings);
			}
			solution.set(id, right);
		});
		return solution;
	}

	/** Takes refused texts from those that are listed, and adds the accepted ones. */
	private static void rule(ObjectNode right, String prefix, Map<String, String> correct,
			Map<String, Boolean> rulings) {
		var texts = new LinkedHashMap<String, String>();
		right.path("texts").forEach(text -> texts.put(prefix + TypedText.key(TypedText.normalize(text.asString())),
				text.asString()));
		correct.forEach((key, text) -> {
			if (key.startsWith(prefix)) {
				texts.putIfAbsent(key, text);
			}
		});
		ArrayNode listed = right.putArray("texts");
		texts.forEach((key, text) -> {
			if (!Boolean.FALSE.equals(rulings.get(key))) {
				listed.add(text);
			}
		});
	}

	/**
	 * By ask, how many answered in each way, 0 included. An ask that is not counted is left out.
	 */
	public Map<String, Map<String, Integer>> counts(JsonNode design, List<JsonNode> answers) {
		var counts = new LinkedHashMap<String, Map<String, Integer>>();
		Map<String, JsonNode> content = content(design);
		for (JsonNode ask : design.path("asks")) {
			String id = ask.path("id").asString();
			Map<String, Integer> counted = kind(ask).counts(ask, content,
					answers.stream().filter(answer -> answer.has(id)).map(answer -> answer.path(id)).toList());
			if (counted != null) {
				counts.put(id, counted);
			}
		}
		return counts;
	}

	private static Map<String, JsonNode> content(JsonNode design) {
		return new LinkedHashMap<String, JsonNode>(blocksOf((ObjectNode) design));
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

	private void validate(JsonNode sent, boolean type, List<FieldError> errors) {
		ObjectNode design = object(sent);
		if (design == null) {
			errors.add(FieldError.required("/design"));
			return;
		}
		refuseOthers(design, Set.of("rows", "asks", "minus", "pointsByCount", "stepPoints",
				"replaceClues"), "/design", errors);
		// A type always asks something.
		boolean page = !type && isPage(design);
		if (page) {
			// Only of points and clues, which a page has none of.
			for (String field : List.of("minus", "pointsByCount", "stepPoints", "replaceClues")) {
				if (design.hasNonNull(field)) {
					errors.add(FieldError.invalid("/design/" + field));
				}
			}
		}
		else {
			checkMinus(object(design.get("minus")), errors);
			checkPointsByCount(array(design.get("pointsByCount")), type, errors);
		}
		var ids = new LinkedHashSet<String>();
		checkRows(array(design.get("rows")), type, page, ids, errors);
		// Every block as sent, so that a fault in the rows does not make those of an ask unknown.
		var content = new LinkedHashMap<String, JsonNode>();
		design.path("rows").valueStream()
				.flatMap(row -> row.valueStream())
				.flatMap(area -> area.path("blocks").valueStream())
				.forEach(block -> content.putIfAbsent(block.path("id").asString(""), block));
		ArrayNode asks = array(design.get("asks"));
		if (asks == null) {
			errors.add(FieldError.required("/design/asks"));
		}
		else if (asks.isEmpty() && !page) {
			errors.add(FieldError.tooFew("/design/asks", 1));
		}
		else if (asks.size() > MAX_ASKS) {
			errors.add(FieldError.tooMany("/design/asks", MAX_ASKS));
		}
		else {
			var asked = new HashSet<String>();
			for (int i = 0; i < asks.size(); i++) {
				checkAsk(asks.get(i), "/design/asks/" + i, type, ids, content, errors);
				// A block is in at most one ask.
				JsonNode members = asks.get(i).path("blocks");
				var own = new HashSet<String>();
				// Not a list where the ask has a fault of its own.
				for (int j = 0; members.isArray() && j < members.size(); j++) {
					String id = members.get(j).asString("");
					if (content.containsKey(id) && asked.contains(id)) {
						errors.add(FieldError.duplicate("/design/asks/" + i + "/blocks/" + j));
					}
					own.add(id);
				}
				asked.addAll(own);
			}
			var used = new HashSet<String>(asked);
			for (int i = 0; i < asks.size(); i++) {
				AskKind kind = kinds.get(asks.get(i).path("do").asString(""));
				for (String id : kind == null ? List.<String>of() : kind.uses(asks.get(i))) {
					// Only the scale of `place` so far, which is in one ask.
					if (content.containsKey(id) && !used.add(id)) {
						errors.add(FieldError.duplicate("/design/asks/" + i + "/on"));
					}
				}
			}
			Set<String> areas = design.path("rows").valueStream()
					.flatMap(row -> row.valueStream())
					.map(area -> area.path("id").asString(""))
					.collect(Collectors.toSet());
			for (int i = 0; i < asks.size(); i++) {
				AskKind kind = kinds.get(asks.get(i).path("do").asString(""));
				if (kind != null) {
					kind.checkTargets((ObjectNode) asks.get(i), "/design/asks/" + i, content, areas, asked, type,
							errors);
				}
			}
			checkAsked(design, used, errors);
			checkPlayable(design, errors);
			if (!page) {
				checkSteps(design, type, errors);
			}
			// How many parts an ask has can only be told of one without faults.
			if (errors.isEmpty() && parts(design) > MAX_PARTS) {
				errors.add(FieldError.tooMany("/design/asks", MAX_PARTS));
			}
			if (errors.isEmpty() && marks(design) > MAX_MARKS) {
				errors.add(FieldError.tooMany("/design/rows", MAX_MARKS));
			}
			if (!type && !page) {
				checkOwnPoints(design, errors);
			}
		}
	}

	/** How many marks a checked design has on its maps, as a game holds them. */
	private int marks(JsonNode design) {
		return blocksOf((ObjectNode) design).values()
				.stream()
				.filter(block -> block.path("block").asString("").equals("map"))
				.mapToInt(block -> blocks.get("map").expanded(block).path("marks").size())
				.sum();
	}

	/** A step as sent: a whole number from 2 to {@link #MAX_STEPS}. */
	static void checkStep(ObjectNode value, String field, String pointer, List<FieldError> errors) {
		Double step = Spots.number(value, field, pointer.substring(0, pointer.length() - field.length() - 1), 2,
				MAX_STEPS, errors);
		if (step != null && step != Math.floor(step)) {
			errors.add(FieldError.invalid(pointer));
		}
	}

	/**
	 * What comes later (ADR 0029): nothing that is to answer with, something at every step, and the
	 * points of each step after the first. A type has the steps, and no points.
	 */
	private void checkSteps(ObjectNode design, boolean type, List<FieldError> errors) {
		Set<String> answeredWith = answeredWith(design);
		var steps = new TreeMap<Integer, String>();
		int row = 0;
		for (JsonNode areas : design.path("rows")) {
			int area = 0;
			for (JsonNode each : areas) {
				boolean target = answeredWith.contains(each.path("id").asString(""));
				int index = 0;
				for (JsonNode block : each.path("blocks")) {
					String pointer = "/design/rows/" + row + "/" + area + "/blocks/" + index;
					if (block.hasNonNull("step")) {
						if (target || answeredWith.contains(block.path("id").asString(""))) {
							errors.add(FieldError.invalid(pointer + "/step"));
						}
						steps.putIfAbsent(block.path("step").asInt(0), pointer + "/step");
					}
					for (int i = 0; i < block.path("parts").size(); i++) {
						JsonNode part = block.path("parts").path(i);
						if (part.hasNonNull("step")) {
							steps.putIfAbsent(part.path("step").asInt(0), pointer + "/parts/" + i + "/step");
						}
					}
					block.path("layerSteps").propertyNames().forEach(layer -> steps
							.putIfAbsent(block.path("layerSteps").path(layer).asInt(0), pointer + "/layerSteps/" + layer));
					index++;
				}
				area++;
			}
			row++;
		}
		int before = 1;
		for (var step : steps.entrySet()) {
			if (step.getKey() > before + 1) {
				errors.add(FieldError.invalid(step.getValue()));
			}
			before = step.getKey();
		}
		// Only how the app shows them: a new clue in place of the one before.
		JsonNode replace = design.get("replaceClues");
		if (replace != null && (!replace.isBoolean() || type || before == 1)) {
			errors.add(FieldError.invalid("/design/replaceClues"));
		}
		if (errors.isEmpty()) {
			checkStepPoints(design, type, before, errors);
		}
	}

	private static void checkStepPoints(ObjectNode design, boolean type, int steps, List<FieldError> errors) {
		ArrayNode points = array(design.get("stepPoints"));
		String pointer = "/design/stepPoints";
		if (points == null) {
			if (!type && steps > 1) {
				errors.add(FieldError.required(pointer));
			}
		}
		else if (type || steps == 1) {
			errors.add(FieldError.invalid(pointer));
		}
		else if (points.size() < steps - 1) {
			errors.add(FieldError.tooFew(pointer, steps - 1));
		}
		else if (points.size() > steps - 1) {
			errors.add(FieldError.tooMany(pointer, steps - 1));
		}
		else {
			double before = MAX_STEP_POINTS;
			for (int i = 0; i < points.size(); i++) {
				Double value = Numbers.check(points.get(i), pointer + "/" + i, 0, MAX_STEP_POINTS, errors);
				if (value != null) {
					if (value != Math.floor(value) || value > before) {
						errors.add(FieldError.invalid(pointer + "/" + i));
					}
					before = value;
				}
			}
		}
	}

	/**
	 * The points of a checked design against those of its question: the first step after the first may
	 * give no more, and by number right the question's are the last number.
	 */
	public void checkPoints(JsonNode design, int maxPoints, List<FieldError> errors) {
		if (design.hasNonNull("pointsByCount") && mostPoints(design, maxPoints) != maxPoints) {
			errors.add(FieldError.invalid("/maxPoints"));
		}
		if (design.path("stepPoints").path(0).asInt(0) > maxPoints) {
			errors.add(FieldError.invalid("/design/stepPoints/0"));
		}
	}

	/** At how many steps a checked design comes: 1 if nothing comes later. */
	public int steps(JsonNode design) {
		int steps = 1;
		for (JsonNode block : blocksOf((ObjectNode) design).values()) {
			steps = Math.max(steps, block.path("step").asInt(1));
			for (JsonNode layer : block.path("layerSteps")) {
				steps = Math.max(steps, layer.asInt(1));
			}
			for (JsonNode part : block.path("parts")) {
				steps = Math.max(steps, MediaParts.step(block, part));
			}
		}
		return steps;
	}

	/** How long the parts that come at a step take, see {@link MediaParts#seconds}. */
	public long partsSeconds(JsonNode design, int step) {
		return MediaParts.seconds(blocksOf((ObjectNode) design).values(), step);
	}

	private void checkAsked(JsonNode design, Set<String> asked, List<FieldError> errors) {
		int row = 0;
		for (JsonNode areas : design.path("rows")) {
			int area = 0;
			for (JsonNode each : areas) {
				int index = 0;
				for (JsonNode block : each.path("blocks")) {
					ContentBlock kind = blocks.get(block.path("block").asString(""));
					if (kind != null && kind.mustBeAsked() && !asked.contains(block.path("id").asString(""))) {
						errors.add(FieldError.invalid("/design/rows/" + row + "/" + area + "/blocks/" + index));
					}
					index++;
				}
				area++;
			}
			row++;
		}
	}

	/** Sound and video are not many, and nothing to answer with. */
	private static void checkPlayable(JsonNode design, List<FieldError> errors) {
		Set<String> answeredWith = answeredWith(design);
		int count = 0;
		int row = 0;
		for (JsonNode areas : design.path("rows")) {
			int area = 0;
			for (JsonNode each : areas) {
				boolean target = answeredWith.contains(each.path("id").asString(""));
				int index = 0;
				for (JsonNode block : each.path("blocks")) {
					if (MediaBlock.playable(block)) {
						count++;
						if (target || answeredWith.contains(block.path("id").asString(""))) {
							errors.add(FieldError.invalid("/design/rows/" + row + "/" + area + "/blocks/" + index
									+ (block.hasNonNull("file") ? "/file" : "/kind")));
						}
					}
					index++;
				}
				area++;
			}
			row++;
		}
		if (count > MAX_PLAYABLE) {
			errors.add(FieldError.tooMany("/design/rows", MAX_PLAYABLE));
		}
	}

	/** The ids of the blocks and areas that are answered with, or on. */
	private static Set<String> answeredWith(JsonNode design) {
		var found = new HashSet<>(asked(design));
		design.path("asks").forEach(ask -> ask.path("to").forEach(to -> found.add(to.asString(""))));
		return found;
	}

	private static void checkMinus(ObjectNode minus, List<FieldError> errors) {
		if (minus == null) {
			return;
		}
		refuseOthers(minus, Set.of("wrong", "missed"), "/design/minus", errors);
		for (String field : List.of("wrong", "missed")) {
			if (minus.hasNonNull(field)) {
				Double points = Spots.number(minus, field, "/design/minus", 0, MAX_MINUS, errors);
				if (points != null && points != Math.floor(points)) {
					errors.add(FieldError.invalid("/design/minus/" + field));
				}
			}
		}
	}

	/** A whole number of points, as sent. */
	private static Double checkWhole(JsonNode value, String pointer, List<FieldError> errors) {
		Double number = Numbers.check(value, pointer, 0, MAX_OWN_POINTS, errors);
		if (number != null && number != Math.floor(number)) {
			errors.add(FieldError.invalid(pointer));
			return null;
		}
		return number;
	}

	/** The list by itself; how it fits the design is for {@link #checkOwnPoints}. */
	private static void checkPointsByCount(ArrayNode points, boolean type, List<FieldError> errors) {
		if (points == null) {
			return;
		}
		String pointer = "/design/pointsByCount";
		if (type) {
			errors.add(FieldError.invalid(pointer));
		}
		else if (points.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 2));
		}
		else if (points.size() > MAX_COUNTED_PARTS) {
			// Too many are not looked at.
			errors.add(FieldError.tooMany(pointer, MAX_COUNTED_PARTS));
		}
		else {
			double before = 0;
			for (int i = 0; i < points.size(); i++) {
				Double value = checkWhole(points.get(i), pointer + "/" + i, errors);
				if (value != null) {
					// The last is to be above 0.
					if (value < before || i == points.size() - 1 && value == 0) {
						errors.add(FieldError.invalid(pointer + "/" + i));
					}
					before = value;
				}
			}
		}
	}

	/**
	 * Whether points of their own (ADR 0036) may be where they are: with several parts, without
	 * clues, and by number right with no other points. What depends on the parts is only told of a
	 * design without faults.
	 */
	private void checkOwnPoints(ObjectNode design, List<FieldError> errors) {
		boolean byCount = design.hasNonNull("pointsByCount");
		var ofAsks = new ArrayList<String>();
		JsonNode asks = design.path("asks");
		for (int i = 0; i < asks.size(); i++) {
			if (asks.get(i).hasNonNull("points")) {
				ofAsks.add("/design/asks/" + i + "/points");
			}
		}
		if (!byCount && ofAsks.isEmpty()) {
			return;
		}
		if (errors.isEmpty()) {
			int parts = parts(design);
			boolean refused = parts < 2 || steps(design) > 1;
			if (byCount) {
				int size = design.path("pointsByCount").size();
				String pointer = "/design/pointsByCount";
				if (refused || parts > MAX_COUNTED_PARTS) {
					errors.add(FieldError.invalid(pointer));
				}
				else if (size < parts) {
					errors.add(FieldError.tooFew(pointer, parts));
				}
				else if (size > parts) {
					errors.add(FieldError.tooMany(pointer, parts));
				}
			}
			else if (refused) {
				ofAsks.forEach(pointer -> errors.add(FieldError.invalid(pointer)));
			}
		}
		if (byCount) {
			if (design.hasNonNull("minus")) {
				errors.add(FieldError.invalid("/design/minus"));
			}
			ofAsks.forEach(pointer -> errors.add(FieldError.invalid(pointer)));
		}
	}

	private void checkRows(ArrayNode rows, boolean type, boolean page, Set<String> ids, List<FieldError> errors) {
		if (rows == null) {
			errors.add(FieldError.required("/design/rows"));
			return;
		}
		if (rows.isEmpty()) {
			errors.add(FieldError.tooFew("/design/rows", 1));
			return;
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
			return;
		}
		if (blockCount > MAX_BLOCKS) {
			errors.add(FieldError.tooMany("/design/rows", MAX_BLOCKS));
			return;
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
					checkArea(row.get(a), rowPointer + "/" + a, type, page, ids, errors);
				}
			}
		}
	}

	private void checkArea(JsonNode sent, String pointer, boolean type, boolean page, Set<String> ids,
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
				checkBlock(content.get(i), pointer + "/blocks/" + i, type, page, ids, errors);
			}
		}
	}

	private void checkBlock(JsonNode sent, String pointer, boolean type, boolean page, Set<String> ids,
			List<FieldError> errors) {
		ObjectNode block = object(sent);
		if (block == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		checkId(block, pointer, ids, errors);
		String name = string(block.get("block"));
		if (TextChecks.isBlank(name)) {
			errors.add(FieldError.required(pointer + "/block"));
			return;
		}
		if (!blocks.containsKey(name)) {
			errors.add(FieldError.unknown(pointer + "/block"));
			return;
		}
		ContentBlock kind = blocks.get(name);
		var fields = new LinkedHashSet<>(kind.fields());
		fields.add("id");
		fields.add("block");
		if (kind.canBeLater()) {
			fields.add("step");
			if (!page && block.hasNonNull("step")) {
				checkStep(block, "step", pointer + "/step", errors);
			}
			// Stays when a new clue takes the place of the one before: not one that comes itself.
			fields.add("stays");
			JsonNode stays = block.get("stays");
			if (!page && stays != null && (!stays.isBoolean() || !stays.asBoolean() || type || block.hasNonNull("step"))) {
				errors.add(FieldError.invalid(pointer + "/stays"));
			}
		}
		refuseOthers(block, fields, pointer, errors);
		kind.checkDesign(page ? withoutLater(block, fields, pointer, errors) : block, pointer, type, reader, errors);
	}

	/**
	 * Nothing of a page comes later. A copy of a block without what one of its kind could say of that,
	 * each such field being refused: so that it has no other faults.
	 */
	private static ObjectNode withoutLater(ObjectNode block, Set<String> fields, String pointer,
			List<FieldError> errors) {
		ObjectNode without = block.deepCopy();
		for (String field : List.of("step", "stays", "layerSteps")) {
			if (fields.contains(field) && without.hasNonNull(field)) {
				errors.add(FieldError.invalid(pointer + "/" + field));
				without.remove(field);
			}
		}
		JsonNode parts = without.path("parts");
		// Too many are not looked at.
		for (int i = 0; fields.contains("parts") && parts.size() <= MediaParts.MAX_PARTS && i < parts.size(); i++) {
			if (parts.get(i) instanceof ObjectNode part && part.hasNonNull("step")) {
				errors.add(FieldError.invalid(pointer + "/parts/" + i + "/step"));
				part.remove("step");
			}
		}
		return without;
	}

	private static void checkId(ObjectNode value, String pointer, Set<String> ids, List<FieldError> errors) {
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
		}
	}

	private void checkAsk(JsonNode sent, String pointer, boolean type, Set<String> ids, Map<String, JsonNode> content,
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
			// Any ask may have points of its own, but not in a type.
			fields.add("points");
			if (ask.hasNonNull("points")) {
				if (type) {
					errors.add(FieldError.invalid(pointer + "/points"));
				}
				else {
					checkWhole(ask.get("points"), pointer + "/points", errors);
				}
			}
			refuseOthers(ask, fields, pointer, errors);
			kind.check(ask, pointer, content, type, errors);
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
				renamed.put(area.path("id").asString(), "a" + areas);
				ArrayNode content = newArea.putArray("blocks");
				String earlier = null;
				for (JsonNode block : area.path("blocks")) {
					String id = block.path("id").asString();
					String name = block.path("block").asString();
					ObjectNode newBlock = json.createObjectNode().put("id", "").put("block", name);
					blocks.get(name).layout(block, newBlock);
					if (block.hasNonNull("step")) {
						newBlock.put("step", block.path("step").asInt());
					}
					String empty = newBlock.size() > 2 ? null
							: name + design.path("asks").valueStream()
									.map(ask -> Stream.of("blocks", "to")
											.map(field -> String.valueOf(ask.path(field).valueStream()
													.anyMatch(named -> named.asString().equals(id))))
											.collect(Collectors.joining(",")))
									.collect(Collectors.joining(","));
					if (collapsed && empty != null && Objects.equals(empty, earlier)) {
						continue;
					}
					earlier = empty;
					content.add(newBlock.put("id", "b" + ++count));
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
			kind(ask).rename(ask, newAsk, renamed);
		}
		if (design.hasNonNull("minus")) {
			layout.set("minus", design.get("minus").deepCopy());
			dropNulls(layout.get("minus"));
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
