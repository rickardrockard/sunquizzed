package sunquizzed.quiz;

/** A new quiz: an empty one with a {@code title}, or an own copy of one that comes with the app. */
record NewQuizRequest(String title, String readyId, String language, Boolean smallIslands) {
}
