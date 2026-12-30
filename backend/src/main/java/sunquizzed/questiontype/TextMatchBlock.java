package sunquizzed.questiontype;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/** A listed text is correct at once; the host rules on any other (ADR 0015). */
@Component
class TextMatchBlock implements ScoringBlock {

	static final int MAX_ACCEPTED = 20;

	@Override
	public String name() {
		return "text-match";
	}

	@Override
	public BlockValue read(JsonNode value, InputBlock.Input input, ValueReader reader) {
		Accepted sent = reader.read(value, Accepted.class);
		List<String> accepted = sent == null || sent.accepted() == null
				// Too many texts are not looked at.
				|| sent.accepted().size() > MAX_ACCEPTED ? null
						: sent.accepted().stream().map(TypedText::normalize).toList();
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/scoring"));
				}
				else if (sent.accepted() == null) {
					errors.add(FieldError.required("/scoring/accepted"));
				}
				else if (accepted == null) {
					errors.add(FieldError.tooMany("/scoring/accepted", MAX_ACCEPTED));
				}
				else {
					for (int i = 0; i < accepted.size(); i++) {
						TypedText.check(accepted.get(i), "/scoring/accepted/" + i, errors);
					}
				}
			}

			@Override
			public Object stored() {
				return new Accepted(accepted);
			}
		};
	}

	@Override
	public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
		Set<String> accepted = scoring.path("accepted")
				.valueStream()
				.map(text -> TypedText.key(text.asString()))
				.collect(Collectors.toSet());
		return answers.stream().map(answer -> {
			if (answer.hostShare() != null) {
				return new Verdict(answer.hostShare());
			}
			return new Verdict(accepted.contains(TypedText.key(answer.value().path("text").asString())) ? 1.0 : null);
		}).toList();
	}

	@Override
	public JsonNode solution(JsonNode scoring, Map<String, String> ruledCorrect, Set<String> ruledWrong) {
		ObjectNode solution = (ObjectNode) scoring.deepCopy();
		ArrayNode accepted = solution.putArray("accepted");
		var listed = new ArrayList<String>();
		for (JsonNode text : scoring.path("accepted")) {
			String key = TypedText.key(text.asString());
			listed.add(key);
			if (!ruledWrong.contains(key)) {
				accepted.add(text.asString());
			}
		}
		ruledCorrect.forEach((key, text) -> {
			if (!listed.contains(key)) {
				accepted.add(text);
			}
		});
		return solution;
	}

	record Accepted(List<String> accepted) {
	}
}
