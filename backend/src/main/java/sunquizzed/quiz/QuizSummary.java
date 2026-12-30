package sunquizzed.quiz;

import java.time.Instant;
import java.util.UUID;

record QuizSummary(UUID id, String title, int version, Instant updatedAt, int questionCount) {
}
