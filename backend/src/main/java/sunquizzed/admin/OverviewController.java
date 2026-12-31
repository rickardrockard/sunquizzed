package sunquizzed.admin;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.account.Invites;
import sunquizzed.account.Registration;
import sunquizzed.link.Metube;
import sunquizzed.media.OwnedFiles;

/** See {@code GET /api/admin/overview} in {@code docs/contracts/admin.md}. */
@RestController
class OverviewController {

	private final Registration registration;
	private final Invites invites;
	private final OwnedFiles files;

	private final Accounts accounts;

	private final Metube metube;

	OverviewController(Registration registration, Invites invites, OwnedFiles files, Accounts accounts,
			Metube metube) {
		this.metube = metube;
		this.accounts = accounts;
		this.registration = registration;
		this.invites = invites;
		this.files = files;
	}

	@GetMapping("/api/admin/overview")
	Overview overview() {
		return new Overview(registration.mode().code(), registration.online(), registration.publicUrl(),
				invites.requests(), files.used(), files.max(), accounts.administratorByOwnLogin() ? true : null,
				metube.configured() ? true : null);
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Overview(String registration, boolean online, String publicUrl, int requests, long used, long max,
			Boolean ownLogin, Boolean metube) {
	}
}
