package sunquizzed.questiontype;

import java.util.List;

import sunquizzed.flag.Flags;
import tools.jackson.databind.json.JsonMapper;

/** The real blocks without the stored types, for unit tests in other modules. */
public final class TestQuestionTypes {

	private TestQuestionTypes() {
	}

	private static final Outlines OUTLINES = new Outlines();

	private static final Atlas ATLAS = new Atlas();

	public static QuestionTypes create() {
		var map = new MapBlock(OUTLINES, ATLAS);
		var json = JsonMapper.builder().build();
		return new QuestionTypes(json,
				List.of(new TextBlock(), new MediaBlock(), map, new FieldBlock(OUTLINES), new ScaleBlock()),
				List.of(new ClickAsk(), new PinAsk(OUTLINES), new TypeAsk(OUTLINES), new NameAsk(map, OUTLINES, ATLAS),
						new PlaceAsk(), new DragAsk()),
				new Flags(json));
	}
}
