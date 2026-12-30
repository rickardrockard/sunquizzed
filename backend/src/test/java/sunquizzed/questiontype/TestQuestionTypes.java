package sunquizzed.questiontype;

import java.util.List;

import tools.jackson.databind.json.JsonMapper;

/** The real blocks without the stored types, for unit tests in other modules. */
public final class TestQuestionTypes {

	private TestQuestionTypes() {
	}

	public static QuestionTypes create() {
		return new QuestionTypes(null, JsonMapper.builder().build(), List.of(new TextBlock(), new MediaBlock()),
				List.of(new ChoiceBlock(), new FreeTextBlock(), new PairingBlock()),
				List.of(new ChoiceMatchBlock(), new TextMatchBlock(), new PairMatchBlock()), List.of(new ClickAsk()));
	}
}
