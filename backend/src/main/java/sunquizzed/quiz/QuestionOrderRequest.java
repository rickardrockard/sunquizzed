package sunquizzed.quiz;

import java.util.List;

/** The ids are read as text, because an empty UUID would silently become null. */
record QuestionOrderRequest(List<String> questionIds) {
}
