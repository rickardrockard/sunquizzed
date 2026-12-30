package sunquizzed.questiontype;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;

/** An answer is correct if it is exactly the listed options. */
@Component
class ChoiceMatchBlock implements ScoringBlock {

	@Override
	public String name() {
		return "choice-match";
	}

	@Override
	public BlockValue read(JsonNode value, InputBlock.Input input, ValueReader reader) {
		Correct sent = reader.read(value, Correct.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/scoring"));
				}
				else {
					checkCorrect(sent.correct(), input, errors);
				}
			}

			@Override
			public Object stored() {
				return sent;
			}
		};
	}

	private static void checkCorrect(List<String> correct, InputBlock.Input input, List<FieldError> errors) {
		int max = input.multiple() ? ChoiceBlock.MAX_OPTIONS : 1;
		ChoiceBlock.checkSelection(correct, input.optionIds(), max, "/scoring/correct", errors);
	}

	@Override
	public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
		Set<String> correct = ids(scoring.path("correct"));
		if (correct.isEmpty()) {
			throw new IllegalStateException("A choice-match question without correct options: " + scoring);
		}
		return answers.stream()
				.map(answer -> new Verdict(ids(answer.value().path("selected")).equals(correct) ? 1.0 : 0.0))
				.toList();
	}

	private static Set<String> ids(JsonNode list) {
		return list.valueStream().map(JsonNode::asString).collect(Collectors.toSet());
	}

	record Correct(List<String> correct) {
	}
}
