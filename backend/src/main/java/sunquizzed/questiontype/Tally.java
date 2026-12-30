package sunquizzed.questiontype;

/**
 * How the parts of an answer to a question with several went.
 *
 * @param sum of the shares of the parts
 */
public record Tally(int right, int wrong, int missed, double sum) {
}
