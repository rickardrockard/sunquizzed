package sunquizzed.questiontype;

import java.util.List;

import tools.jackson.databind.json.JsonMapper;

/** The real blocks without the stored types, for unit tests in other modules. */
public final class TestQuestionTypes {

	private TestQuestionTypes() {
	}

	private static final Outlines OUTLINES = new Outlines();

	public static QuestionTypes create() {
		return new QuestionTypes(null, JsonMapper.builder().build(),
				List.of(new TextBlock(), new MediaBlock(), new MapBlock(OUTLINES), new FieldBlock(OUTLINES),
						new ScaleBlock()),
				List.of(new ChoiceBlock(), new FreeTextBlock(), new PairingBlock()),
				List.of(new ChoiceMatchBlock(), new TextMatchBlock(), new PairMatchBlock()), List.of(new ClickAsk(), new PinAsk(OUTLINES), new TypeAsk(OUTLINES),
						new PlaceAsk(), new DragAsk()));
	}
}
