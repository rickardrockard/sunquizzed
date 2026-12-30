package sunquizzed.media;

import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;

/** A file that is not of an accepted format, or is broken or hostile. */
class UnsupportedFileException extends ApiException {

	UnsupportedFileException() {
		super(ErrorCode.UNSUPPORTED_FILE);
	}
}
