package sunquizzed.account;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/** See "Registration", "Invites from users" and "Invites" in {@code docs/contracts/admin.md}. */
@RestController
class InviteController {

	static final int MAX_EMAIL = 254;
	static final int MAX_REMOVED = 100;

	/** What browsers require of an email field, with a dot in the domain. */
	private static final Pattern EMAIL = Pattern.compile("[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+"
			+ "@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
			+ "(?:\\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+");

	private final Invites invites;
	private final InviteRequestLimit limit;
	private final Registration registration;

	private final Accounts accounts;

	InviteController(Invites invites, InviteRequestLimit limit, Registration registration, Accounts accounts) {
		this.accounts = accounts;
		this.invites = invites;
		this.limit = limit;
		this.registration = registration;
	}

	/** The answer says only that the request was received, whatever is known of the address. */
	@PostMapping("/api/invite-requests")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void request(@RequestBody Address body, HttpServletRequest request) {
		if (TextChecks.isBlank(body.email())) {
			throw new ValidationFailedException(List.of(FieldError.required("/email")));
		}
		String email = email(body.email());
		if (registration.mode() != Registration.Mode.APPROVAL) {
			throw new ApiException(ErrorCode.REGISTRATION_CLOSED);
		}
		if (!limit.take(request.getRemoteAddr())) {
			throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS);
		}
		invites.request(email);
	}

	/** Keeps the invite for the login that is to come. It does not use it up. */
	@PostMapping("/api/invite")
	Opened open(@RequestBody Token body, HttpServletRequest request, HttpServletResponse response) {
		if (TextChecks.isBlank(body.token())) {
			throw new ValidationFailedException(List.of(FieldError.required("/token")));
		}
		Invites.Invite invite = invites.find(body.token())
				.orElseThrow(() -> new ApiException(ErrorCode.INVITE_NOT_FOUND));
		InviteCookie.set(request, response, body.token());
		return new Opened(invite.email());
	}

	@GetMapping("/api/invites")
	OwnInvites own() {
		Invites.Owned owned = invites.owned(accounts.current());
		return new OwnInvites(owned.left(), registration.publicUrl(), owned.invites());
	}

	@PostMapping("/api/invites")
	@ResponseStatus(HttpStatus.CREATED)
	Invites.Link createOwn() {
		return invites.createOwn(accounts.current());
	}

	@DeleteMapping("/api/invites/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void cancel(@PathVariable String id) {
		if (!Ids.isId(id)) {
			throw new ApiException(ErrorCode.INVITE_NOT_FOUND);
		}
		invites.cancel(accounts.current(), UUID.fromString(id));
	}

	@GetMapping("/api/admin/invites")
	InviteList list() {
		return new InviteList(invites.list()
				.stream()
				.map(row -> new ListedInvite(row.id(), row.email(), seconds(row.requestedAt()), seconds(row.expiresAt()),
						row.from()))
				.toList());
	}

	@PostMapping("/api/admin/invites")
	@ResponseStatus(HttpStatus.CREATED)
	Invites.Link create(@RequestBody Address body) {
		return invites.create(TextChecks.isBlank(body.email()) ? null : email(body.email()));
	}

	@PostMapping("/api/admin/invites/{id}/link")
	Invites.Link link(@PathVariable String id) {
		if (!Ids.isId(id)) {
			throw new ApiException(ErrorCode.INVITE_NOT_FOUND);
		}
		return invites.link(UUID.fromString(id));
	}

	@PostMapping("/api/admin/invites/remove")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void remove(@RequestBody Removal removal) {
		List<String> ids = removal.ids();
		var errors = new ArrayList<FieldError>();
		if (ids == null) {
			errors.add(FieldError.required("/ids"));
		}
		else if (ids.isEmpty()) {
			errors.add(FieldError.tooFew("/ids", 1));
		}
		else if (ids.size() > MAX_REMOVED) {
			errors.add(FieldError.tooMany("/ids", MAX_REMOVED));
		}
		else {
			for (int i = 0; i < ids.size(); i++) {
				if (TextChecks.isBlank(ids.get(i))) {
					errors.add(FieldError.required("/ids/" + i));
				}
			}
		}
		ValidationFailedException.throwIfAny(errors);
		// What is no id is that of no invite.
		invites.remove(ids.stream().filter(Ids::isId).map(UUID::fromString).toList());
	}

	/** The address without the spaces around it. It is not blank. */
	private static String email(String written) {
		String email = TextChecks.trim(written);
		if (email.length() > MAX_EMAIL) {
			throw new ValidationFailedException(List.of(FieldError.tooLong("/email", MAX_EMAIL)));
		}
		if (!EMAIL.matcher(email).matches()) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/email")));
		}
		return email;
	}

	private static Instant seconds(Instant time) {
		return time == null ? null : time.truncatedTo(ChronoUnit.SECONDS);
	}

	record Address(String email) {
	}

	record Token(String token) {
	}

	record Removal(List<String> ids) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Opened(String email) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record ListedInvite(UUID id, String email, Instant requestedAt, Instant expiresAt, String from) {
	}

	record InviteList(List<ListedInvite> invites) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record OwnInvites(int left, String publicUrl, List<Invites.Own> invites) {
	}
}
