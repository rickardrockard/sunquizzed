package sunquizzed.questiontype;

import java.util.ArrayList;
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
 * Pick among options. They belong to the type if it has them, and otherwise to each question.
 */
@Component
class ChoiceBlock implements InputBlock {

	static final int MIN_OPTIONS = 2;
	static final int MAX_OPTIONS = 6;
	static final int MAX_TEXT_LENGTH = 100;

	private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,36}");

	@Override
	public String name() {
		return "choice";
	}

	@Override
	public String scoring() {
		return "choice-match";
	}

	/** Without options, each question of the type has its own. */
	@Override
	public Map<String, Object> typeSettings(JsonNode input, ValueReader reader, List<FieldError> errors) {
		Settings sent = reader.read(input, Settings.class);
		var settings = new LinkedHashMap<String, Object>();
		if (sent.multiple() == null) {
			errors.add(FieldError.required("/input/multiple"));
		}
		else {
			settings.put("multiple", sent.multiple());
		}
		if (sent.options() != null) {
			var faults = new ArrayList<FieldError>();
			checkOptions(sent.options(), faults);
			checkLettered(sent.options(), faults);
			errors.addAll(faults);
			settings.put("options", sent.options());
		}
		return settings;
	}

	/** The ids of fixed options are a, b and so on, so that equal lists are equal. */
	private static void checkLettered(List<Option> options, List<FieldError> faults) {
		if (options.size() > MAX_OPTIONS) {
			return;
		}
		for (int i = 0; i < options.size(); i++) {
			Option option = options.get(i);
			String pointer = "/input/options/" + i + "/id";
			if (option != null && !String.valueOf((char) ('a' + i)).equals(option.id())
					&& faults.stream().noneMatch(fault -> fault.pointer().equals(pointer))) {
				faults.add(FieldError.invalid(pointer));
			}
		}
	}

	@Override
	public Input read(JsonNode settings, JsonNode value, ValueReader reader) {
		Settings type = settings(settings, reader);
		if (type.options() != null) {
			// The question holds nothing, and options that a client sends are an unknown field.
			Nothing sent = reader.read(value, Nothing.class);
			return new Value(type.multiple(), type.options(), sent != null, false, sent);
		}
		Options sent = reader.read(value, Options.class);
		return new Value(type.multiple(), sent == null ? null : sent.options(), sent != null, true, sent);
	}

	@Override
	public BlockValue readAnswer(JsonNode input, JsonNode value, ValueReader reader) {
		Settings question = settings(input, reader);
		if (question.options() == null) {
			throw new IllegalStateException("A choice question without options: " + input);
		}
		List<String> options = question.options().stream().map(Option::id).toList();
		Selection sent = reader.read(value, Selection.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/answer"));
				}
				else {
					int max = question.multiple() ? options.size() : 1;
					checkSelection(sent.selected(), options, max, "/answer/selected", errors);
				}
			}

			@Override
			public Object stored() {
				return new Selection(options.stream().filter(sent.selected()::contains).toList());
			}
		};
	}

	@Override
	public Map<String, Integer> counts(JsonNode input, JsonNode scoring, List<JsonNode> answers,
			ValueReader reader) {
		var counts = new LinkedHashMap<String, Integer>();
		settings(input, reader).options().forEach(option -> counts.put(option.id(), 0));
		for (JsonNode answer : answers) {
			reader.read(answer, Selection.class).selected().forEach(id -> counts.merge(id, 1, Integer::sum));
		}
		return counts;
	}

	/**
	 * Adds the faults of a list of picked option ids: 1 to {@code max} of them, each once.
	 *
	 * @param options the ids to pick among, or null if they are not known
	 */
	static void checkSelection(List<String> picked, List<String> options, int max, String pointer,
			List<FieldError> errors) {
		if (picked == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		if (picked.isEmpty()) {
			errors.add(FieldError.tooFew(pointer, 1));
		}
		if (picked.size() > max) {
			errors.add(FieldError.tooMany(pointer, max));
			return;
		}
		var known = options == null ? null : new HashSet<>(options);
		var seen = new HashSet<String>();
		for (int i = 0; i < picked.size(); i++) {
			String id = picked.get(i);
			String at = pointer + "/" + i;
			if (TextChecks.isBlank(id)) {
				errors.add(FieldError.required(at));
			}
			else if (!seen.add(id)) {
				errors.add(FieldError.duplicate(at));
			}
			else if (known != null && !known.contains(id)) {
				errors.add(FieldError.unknown(at));
			}
		}
	}

	private static Settings settings(JsonNode settings, ValueReader reader) {
		Settings type = reader.settings(settings, Settings.class);
		var faults = new ArrayList<FieldError>();
		if (type.options() != null) {
			checkOptions(type.options(), faults);
		}
		if (type.multiple() == null || !faults.isEmpty()) {
			throw new IllegalStateException("Broken settings of a stored choice block: " + settings);
		}
		return type;
	}

	private record Value(boolean multiple, List<Option> options, boolean present, boolean ownOptions,
			Object stored) implements Input {

		@Override
		public List<String> optionIds() {
			boolean complete = options != null && options.stream()
					.allMatch(option -> option != null && !TextChecks.isBlank(option.id()));
			return complete ? options.stream().map(Option::id).toList() : null;
		}

		@Override
		public void check(List<FieldError> errors) {
			if (!present) {
				errors.add(FieldError.required("/input"));
			}
			else if (ownOptions) {
				checkOptions(options, errors);
			}
		}
	}

	private static void checkOptions(List<Option> options, List<FieldError> errors) {
		String pointer = "/input/options";
		if (options == null) {
			errors.add(FieldError.required(pointer));
			return;
		}
		if (options.size() < MIN_OPTIONS) {
			errors.add(FieldError.tooFew(pointer, MIN_OPTIONS));
		}
		if (options.size() > MAX_OPTIONS) {
			errors.add(FieldError.tooMany(pointer, MAX_OPTIONS));
			return;
		}
		var ids = new HashSet<String>();
		for (int i = 0; i < options.size(); i++) {
			Option option = options.get(i);
			String at = pointer + "/" + i;
			if (option == null) {
				errors.add(FieldError.required(at));
				continue;
			}
			if (TextChecks.isBlank(option.id())) {
				errors.add(FieldError.required(at + "/id"));
			}
			else if (!ID.matcher(option.id()).matches()) {
				errors.add(FieldError.invalid(at + "/id"));
			}
			else if (!ids.add(option.id())) {
				errors.add(FieldError.duplicate(at + "/id"));
			}
			TextChecks.check(option.text(), at + "/text", MAX_TEXT_LENGTH, errors);
		}
	}

	record Settings(Boolean multiple, List<Option> options) {
	}

	record Options(List<Option> options) {
	}

	record Option(String id, String text) {
	}

	record Nothing() {
	}

	record Selection(List<String> selected) {
	}
}
