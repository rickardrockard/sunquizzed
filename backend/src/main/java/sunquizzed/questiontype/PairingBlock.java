package sunquizzed.questiontype;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import tools.jackson.databind.JsonNode;

/**
 * Pair the items of a left list with those of a right one (ADR 0019). It has no settings. Players
 * see both lists, so neither ids nor order may tell the pairs: clients choose random ids, and
 * {@code right} is stored sorted by them.
 */
@Component
class PairingBlock implements InputBlock {

	static final int MIN_PAIRS = 2;
	static final int MAX_PAIRS = 6;
	static final int MAX_TEXT_LENGTH = 60;

	private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,36}");

	@Override
	public String name() {
		return "pairing";
	}

	@Override
	public String scoring() {
		return "pair-match";
	}

	@Override
	public Items read(JsonNode settings, JsonNode value, ValueReader reader) {
		return new Items(reader.read(value, Lists.class));
	}

	@Override
	public BlockValue readAnswer(JsonNode input, JsonNode value, ValueReader reader) {
		Lists question = lists(input, reader);
		List<String> left = ids(question.left());
		List<String> right = ids(question.right());
		if (left == null || right == null) {
			throw new IllegalStateException("A pairing question without its lists: " + input);
		}
		Pairs sent = reader.read(value, Pairs.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/answer"));
				}
				else {
					checkPairs(sent.pairs(), left, right, "/answer/pairs", errors);
				}
			}

			@Override
			public Object stored() {
				var pairs = new LinkedHashMap<String, String>();
				left.forEach(id -> pairs.put(id, sent.pairs().get(id)));
				return new Pairs(pairs);
			}
		};
	}

	/** For each left id, how many of the answers paired it rightly. */
	@Override
	public Map<String, Integer> counts(JsonNode input, JsonNode scoring, List<JsonNode> answers, ValueReader reader) {
		Map<String, String> correct = reader.settings(scoring, Pairs.class).pairs();
		var counts = new LinkedHashMap<String, Integer>();
		ids(lists(input, reader).left()).forEach(id -> counts.put(id, 0));
		for (JsonNode answer : answers) {
			reader.read(answer, Pairs.class).pairs().forEach((left, right) -> {
				if (right.equals(correct.get(left))) {
					counts.merge(left, 1, Integer::sum);
				}
			});
		}
		return counts;
	}

	/**
	 * Adds the faults of the pairs of a solution or an answer: every left id once, each with a right
	 * id of its own.
	 *
	 * @param left the ids of the left list, or null if they are not known
	 * @param right likewise
	 */
	static void checkPairs(Map<String, String> pairs, List<String> left, List<String> right, String pointer,
			List<FieldError> errors) {
		if (pairs == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		int max = left == null ? MAX_PAIRS : left.size();
		if (pairs.size() > max) {
			errors.add(FieldError.tooMany(pointer, max));
			return;
		}
		if (left != null && pairs.size() < left.size()) {
			errors.add(FieldError.tooFew(pointer, left.size()));
		}
		var used = new HashSet<String>();
		pairs.forEach((from, to) -> {
			// Only a well-formed id is repeated in a pointer.
			if (!ID.matcher(from).matches()) {
				errors.add(FieldError.invalid(pointer));
				return;
			}
			String at = pointer + "/" + from;
			if (left != null && !left.contains(from)) {
				errors.add(FieldError.unknown(at));
			}
			else if (TextChecks.isBlank(to)) {
				errors.add(FieldError.required(at));
			}
			else if (!used.add(to)) {
				errors.add(FieldError.duplicate(at));
			}
			else if (right != null && !right.contains(to)) {
				errors.add(FieldError.unknown(at));
			}
		});
	}

	/** The ids of a list, or null if the list or one of the ids is missing, or there are too many. */
	private static List<String> ids(List<Item> items) {
		if (items == null || items.size() > MAX_PAIRS
				|| !items.stream().allMatch(item -> item != null && !TextChecks.isBlank(item.id()))) {
			return null;
		}
		return items.stream().map(Item::id).toList();
	}

	private static Lists lists(JsonNode input, ValueReader reader) {
		return reader.settings(input, Lists.class);
	}

	private static void checkList(List<Item> items, String pointer, List<FieldError> errors) {
		if (items == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		if (items.size() < MIN_PAIRS) {
			errors.add(FieldError.tooFew(pointer, MIN_PAIRS));
		}
		if (items.size() > MAX_PAIRS) {
			errors.add(FieldError.tooMany(pointer, MAX_PAIRS));
			return;
		}
		var ids = new HashSet<String>();
		var texts = new HashSet<String>();
		for (int i = 0; i < items.size(); i++) {
			Item item = items.get(i);
			String at = pointer + "/" + i;
			if (item == null) {
				errors.add(FieldError.required(at));
				continue;
			}
			if (TextChecks.isBlank(item.id())) {
				errors.add(FieldError.required(at + "/id"));
			}
			else if (!ID.matcher(item.id()).matches()) {
				errors.add(FieldError.invalid(at + "/id"));
			}
			else if (!ids.add(item.id())) {
				errors.add(FieldError.duplicate(at + "/id"));
			}
			TextChecks.check(item.text(), at + "/text", MAX_TEXT_LENGTH, errors);
			// Equal as players see them: case and spacing do not tell two items apart.
			if (!TextChecks.isBlank(item.text())
					&& !texts.add(TypedText.key(TypedText.normalize(item.text())))) {
				errors.add(FieldError.duplicate(at + "/text"));
			}
		}
	}

	/** The lists of a question, as a client sent them. */
	static final class Items implements Input {

		private final Lists sent;

		private Items(Lists sent) {
			this.sent = sent;
		}

		/** Null if they are not known. */
		List<String> leftIds() {
			return sent == null ? null : ids(sent.left());
		}

		/** Likewise. */
		List<String> rightIds() {
			return sent == null ? null : ids(sent.right());
		}

		@Override
		public void check(List<FieldError> errors) {
			if (sent == null) {
				errors.add(FieldError.required("/input"));
				return;
			}
			checkList(sent.left(), "/input/left", errors);
			checkList(sent.right(), "/input/right", errors);
			if (sent.left() != null && sent.right() != null && sent.left().size() != sent.right().size()) {
				errors.add(FieldError.mismatch("/input/right"));
			}
		}

		@Override
		public Object stored() {
			return new Lists(sent.left(), sent.right().stream().sorted(Comparator.comparing(Item::id)).toList());
		}

		@Override
		public boolean multiple() {
			return false;
		}

		@Override
		public List<String> optionIds() {
			return null;
		}
	}

	record Lists(List<Item> left, List<Item> right) {
	}

	record Item(String id, String text) {
	}

	record Pairs(Map<String, String> pairs) {
	}
}
