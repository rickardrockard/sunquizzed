package sunquizzed.questiontype;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The module's public service: the stored question types, the checks of values for them, and the
 * judging of answers. It keeps no state, so it may be called from many threads at once.
 *
 * <p>Where a method takes the {@code input} or {@code scoring} of a question, it means the block of
 * the type, with its {@code block} name and settings, merged with the question's value for it.
 */
@Service
public class QuestionTypes {

	/** The most content blocks that a type can have. */
	static final int MAX_CONTENT = 10;

	/** The most files that a type made by a host can have. */
	static final int MAX_FILES = 3;

	private final QuestionTypeRepository repository;
	private final JsonMapper json;
	private final ValueReader reader;
	private final Map<String, ContentBlock> contentBlocks;
	private final Map<String, InputBlock> inputBlocks;
	private final Map<String, ScoringBlock> scoringBlocks;
	private final Asks asks;

	QuestionTypes(QuestionTypeRepository repository, JsonMapper json, List<ContentBlock> contentBlocks,
			List<InputBlock> inputBlocks, List<ScoringBlock> scoringBlocks, List<AskKind> askKinds) {
		this.repository = repository;
		this.json = json;
		this.reader = new ValueReader(json);
		this.contentBlocks = byName(contentBlocks, ContentBlock::name);
		this.inputBlocks = byName(inputBlocks, InputBlock::name);
		this.scoringBlocks = byName(scoringBlocks, ScoringBlock::name);
		this.asks = new Asks(json, this.contentBlocks, askKinds);
	}

	private static <T> Map<String, T> byName(List<T> blocks, Function<T, String> name) {
		return blocks.stream().collect(Collectors.toMap(name, Function.identity()));
	}

	/** What there is to know about questions with a design. */
	public Asks asks() {
		return asks;
	}

	/** The type, if it is stored, is of blocks, and this application knows all of its blocks. */
	public Optional<QuestionType> findUsable(UUID id) {
		return repository.find(id)
				.filter(type -> type.content().stream().allMatch(block -> contentBlocks.containsKey(name(block)))
						&& inputBlocks.containsKey(name(type.input()))
						&& scoringBlocks.containsKey(name(type.scoring())));
	}

	/**
	 * As {@link #findUsable(UUID)}, of those that a host may choose for a new question: the built-in
	 * types, the shared ones, which are not hidden, and the host's own.
	 *
	 * @param account of the host, or null for a guest
	 */
	public Optional<QuestionType> findUsable(UUID id, UUID account) {
		return repository.isOffered(id, account) ? findUsable(id) : Optional.empty();
	}

	/**
	 * The blocks of a type that a host makes (ADR 0018): one text, up to 3 files, an input with its
	 * settings, and the scoring that goes with the input. Adds every fault to {@code errors}.
	 *
	 * @param content as sent, or null
	 * @param input as sent, or null
	 * @return the JSON to store, the same for equal types; or null if {@code errors} is not empty
	 * afterwards
	 * @throws sunquizzed.error.ApiException {@code malformed_request} for a wrong JSON type
	 */
	String blocksOf(List<JsonNode> content, JsonNode input, List<FieldError> errors) {
		var blocks = json.createObjectNode();
		var shown = blocks.putArray("content");
		if (content == null) {
			errors.add(FieldError.required("/content"));
		}
		else if (content.isEmpty()) {
			errors.add(FieldError.tooFew("/content", 1));
		}
		else if (content.size() > 1 + MAX_FILES) {
			errors.add(FieldError.tooMany("/content", 1 + MAX_FILES));
		}
		else {
			for (int i = 0; i < content.size(); i++) {
				String pointer = "/content/" + i;
				BlockName block = reader.read(content.get(i), BlockName.class);
				if (block == null) {
					errors.add(FieldError.required(pointer));
				}
				else if (checkName(block.block(), contentBlocks, pointer + "/block", errors)) {
					if (!block.block().equals(i == 0 ? "text" : "media")) {
						errors.add(FieldError.invalid(pointer + "/block"));
					}
					shown.addObject().put("block", block.block());
				}
			}
		}
		BlockName name = reader.read(input, BlockName.class);
		if (name == null) {
			errors.add(FieldError.required("/input"));
		}
		else if (checkName(name.block(), inputBlocks, "/input/block", errors)) {
			InputBlock block = inputBlocks.get(name.block());
			var settings = blocks.putObject("input").put("block", name.block());
			block.typeSettings(input, reader, errors).forEach((key, value) -> settings.set(key, tree(value)));
			blocks.putObject("scoring").put("block", block.scoring());
		}
		return errors.isEmpty() ? json.writeValueAsString(blocks) : null;
	}

	private static boolean checkName(String name, Map<String, ?> known, String pointer, List<FieldError> errors) {
		if (TextChecks.isBlank(name)) {
			errors.add(FieldError.required(pointer));
			return false;
		}
		if (!known.containsKey(name)) {
			errors.add(FieldError.unknown(pointer));
			return false;
		}
		return true;
	}

	private record BlockName(String block) {
	}

	/**
	 * Checks what a client sent for a question, adding every fault to {@code errors}.
	 *
	 * @param type null if the request names no usable type: then only the presence of the parts is
	 * checked
	 * @param sent the parts of the request, each null if left out
	 * @return the values to store, or null if {@code errors} is not empty afterwards
	 * @throws sunquizzed.error.ApiException {@code malformed_request} for a wrong JSON type
	 */
	public QuestionValues check(QuestionType type, QuestionValues sent, List<FieldError> errors) {
		if (type == null) {
			checkPresent(sent, errors);
			return null;
		}
		// Everything is read before anything is checked: a wrong JSON type wins over other faults.
		List<BlockValue> content = new ArrayList<>();
		int sentContent = sent.content() == null ? 0 : sent.content().size();
		// Too many values are not looked at, so that a large request cannot give a far larger answer.
		int readContent = sentContent > type.content().size() ? 0 : sentContent;
		for (int i = 0; i < readContent; i++) {
			ContentBlock block = contentBlocks.get(name(type.content().get(i)));
			content.add(block.read(sent.content().get(i), "/content/" + i, reader));
		}
		InputBlock.Input input = inputBlocks.get(name(type.input())).read(type.input(), sent.input(), reader);
		BlockValue scoring = scoringBlocks.get(name(type.scoring())).read(sent.scoring(), input, reader);

		if (sent.content() == null) {
			errors.add(FieldError.required("/content"));
		}
		else if (sentContent < type.content().size()) {
			errors.add(FieldError.tooFew("/content", type.content().size()));
		}
		else if (sentContent > type.content().size()) {
			errors.add(FieldError.tooMany("/content", type.content().size()));
		}
		content.forEach(value -> value.check(errors));
		input.check(errors);
		scoring.check(errors);

		if (!errors.isEmpty()) {
			return null;
		}
		return new QuestionValues(content.stream().map(value -> tree(value.stored())).toList(),
				tree(input.stored()), tree(scoring.stored()));
	}

	/**
	 * The uploaded files that the content of a question names, by the index of their block. Call it
	 * after {@link #check}, which refuses wrong JSON types; who owns a file is for the caller to check.
	 *
	 * @param content as sent, or null
	 */
	public Map<Integer, String> files(QuestionType type, List<JsonNode> content) {
		var files = new LinkedHashMap<Integer, String>();
		// Too many values are not looked at, as in check.
		if (content != null && content.size() <= type.content().size()) {
			for (int i = 0; i < content.size(); i++) {
				String file = contentBlocks.get(name(type.content().get(i))).file(content.get(i));
				if (file != null) {
					files.put(i, file);
				}
			}
		}
		return files;
	}

	/**
	 * Checks an answer that a player sent, adding every fault to {@code errors}.
	 *
	 * @param answer null if the player sent none
	 * @return the answer to keep and judge, the same for equal answers; or null if {@code errors} is
	 * not empty afterwards
	 * @throws sunquizzed.error.ApiException {@code malformed_request} for a wrong JSON type
	 */
	public JsonNode checkAnswer(JsonNode input, JsonNode answer, List<FieldError> errors) {
		BlockValue value = block(inputBlocks, input).readAnswer(input, answer, reader);
		value.check(errors);
		return errors.isEmpty() ? tree(value.stored()) : null;
	}

	/**
	 * One verdict per answer, in the same order. Give all answers to the question at once, as some
	 * rules compare players. No side effects; call again when the host has ruled.
	 *
	 * @param answers with values from {@link #checkAnswer} for this question
	 */
	public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
		return block(scoringBlocks, scoring).judge(input, scoring, answers);
	}

	/** Whether the host can rule on the answers to this input. */
	public boolean ruledByHost(JsonNode input) {
		return block(inputBlocks, input).ruledByHost();
	}

	/**
	 * Equal for two answers that the host rules on as one, or null if the host does not rule on the
	 * answers to this input.
	 *
	 * @param answer from {@link #checkAnswer} for this question
	 */
	public String key(JsonNode input, JsonNode answer) {
		return block(inputBlocks, input).key(answer, reader);
	}

	/**
	 * The solution as shown once the question has closed.
	 *
	 * @param ruledCorrect the answers that the host has accepted: by key, the text of each
	 * @param ruledWrong the keys of those that the host has refused
	 */
	public JsonNode solution(JsonNode scoring, Map<String, String> ruledCorrect, Set<String> ruledWrong) {
		return block(scoringBlocks, scoring).solution(scoring, ruledCorrect, ruledWrong);
	}

	/**
	 * The numbers of the answers to show the host, 0 included: for a choice how many picked each
	 * option, for pairing how many paired each left id rightly. Null if the answers to this input
	 * are not counted.
	 *
	 * @param answers with values from {@link #checkAnswer} for this question
	 */
	public Map<String, Integer> counts(JsonNode input, JsonNode scoring, List<JsonNode> answers) {
		return block(inputBlocks, input).counts(input, scoring, answers, reader);
	}

	/**
	 * The points for a judged answer. A player without an answer is not judged, and gets 0.
	 *
	 * @param share from the verdict; there are no points while it is null. A partly right answer is
	 * rounded down, so that 1 point is only for a fully right one.
	 * @param elapsed from the opening of the question to the arrival of the answer
	 * @param timing of the question; only {@link Timing#SPEED} looks at {@code elapsed}
	 * @param step the last part of the question that was shown when the answer arrived
	 */
	public int points(int maxPoints, double share, Timing timing, Duration elapsed, Duration timeLimit, int step) {
		double speed = timing == Timing.SPEED ? Speed.factor(elapsed, timeLimit, step) : 1;
		double points = maxPoints * share * speed;
		// The little added keeps what is whole but for the last bits of a double.
		return Math.toIntExact(share == 1 ? Math.round(points) : (long) Math.floor(points + 1e-9));
	}

	/**
	 * The points for a judged answer to a question with several parts (ADR 0029): for each right
	 * part, less what the wrong and missed ones cost, never below 0, and without a speed bonus.
	 *
	 * @param minus of the design: {@code wrong} and {@code missed}, each 0 if left out
	 */
	public int points(int maxPoints, Tally tally, JsonNode minus) {
		// The little added keeps what is whole but for the last bits of a double.
		long points = (long) Math.floor(tally.sum() * maxPoints + 1e-9)
				- (long) tally.wrong() * minus.path("wrong").asInt(0)
				- (long) tally.missed() * minus.path("missed").asInt(0);
		return Math.toIntExact(Math.max(0, points));
	}

	private static <T> T block(Map<String, T> blocks, JsonNode value) {
		T block = blocks.get(name(value));
		if (block == null) {
			throw new IllegalStateException("No such block: " + value);
		}
		return block;
	}

	private static void checkPresent(QuestionValues sent, List<FieldError> errors) {
		if (sent.content() == null) {
			errors.add(FieldError.required("/content"));
		}
		else if (sent.content().size() > MAX_CONTENT) {
			errors.add(FieldError.tooMany("/content", MAX_CONTENT));
		}
		else {
			for (int i = 0; i < sent.content().size(); i++) {
				if (missing(sent.content().get(i))) {
					errors.add(FieldError.required("/content/" + i));
				}
			}
		}
		if (missing(sent.input())) {
			errors.add(FieldError.required("/input"));
		}
		if (missing(sent.scoring())) {
			errors.add(FieldError.required("/scoring"));
		}
	}

	private static boolean missing(JsonNode value) {
		return value == null || value.isNull();
	}

	private static String name(JsonNode block) {
		return block.path("block").asString("");
	}

	private JsonNode tree(Object value) {
		return json.valueToTree(value);
	}
}
