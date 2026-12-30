package sunquizzed.questiontype;

import java.util.List;

import sunquizzed.error.FieldError;

/** A value that a client sent for a block: of the right JSON types, but not yet checked. */
interface BlockValue {

	/** Adds every fault of the value. */
	void check(List<FieldError> errors);

	/** What to store: only the fields that the block knows. Meaningful only without faults. */
	Object stored();
}
