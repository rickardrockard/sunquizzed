package sunquizzed.quiz;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import sunquizzed.questiontype.Timing;

record Quiz(UUID id, String title, Timing timing, QuizCopy.Playback playback, int version, Instant updatedAt, List<Question> questions) {
}
