package sunquizzed.questiontype;

import java.util.List;

import org.springframework.stereotype.Component;

import sunquizzed.error.FieldError;
import tools.jackson.databind.JsonNode;

/** An answer is correct if every pair is (ADR 0019). */
@Component
class PairMatchBlock implements ScoringBlock {

	@Override
	public String name() {
		return "pair-match";
	}

	@Override
	public BlockValue read(JsonNode value, InputBlock.Input input, ValueReader reader) {
		// It judges only the pairing input.
		var items = (PairingBlock.Items) input;
		PairingBlock.Pairs sent = reader.read(value, PairingBlock.Pairs.class);
		return new BlockValue() {
			@Override
			public void check(List<FieldError> errors) {
				if (sent == null) {
					errors.add(FieldError.required("/scoring"));
				}
				else {
					PairingBlock.checkPairs(sent.pairs(), items.leftIds(), items.rightIds(), "/scoring/pairs", errors);
				}
			}

			@Override
			public Object stored() {
				return sent;
			}
		};
	}

	@Override
	public List<Verdict> judge(JsonNode input, JsonNode scoring, List<Answer> answers) {
		JsonNode correct = scoring.path("pairs");
		if (correct.isEmpty()) {
			throw new IllegalStateException("A pair-match question without pairs: " + scoring);
		}
		return answers.stream()
				.map(answer -> new Verdict(answer.value().path("pairs").equals(correct) ? 1.0 : 0.0))
				.toList();
	}
}
