package sunquizzed.practice;

import java.time.Instant;

/** A round with all questions: {@code right} is the parts with a share above 0. */
record Result(int right, int parts, int points, int maxPoints, Instant at) {
}
