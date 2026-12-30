package sunquizzed.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;

final class Sessions {

	private Sessions() {
	}

	/** Ends the session of the request, if it has one. */
	static void end(HttpServletRequest request) {
		HttpSession session = request.getSession(false);
		if (session != null) {
			try {
				session.invalidate();
			}
			catch (IllegalStateException ended) {
				// By another request at the same moment.
			}
		}
	}
}
