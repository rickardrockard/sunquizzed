package sunquizzed.admin;

import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Users;
import sunquizzed.error.FieldError;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaLibrary;
import sunquizzed.media.OwnedFiles;
import sunquizzed.quiz.OwnedQuizzes;

/** See "Users" in {@code docs/contracts/admin.md}. */
@RestController
class UserController {

	static final int MAX_INVITES = 100;

	private final Users users;
	private final OwnedQuizzes quizzes;
	private final OwnedFiles files;

	UserController(Users users, OwnedQuizzes quizzes, OwnedFiles files) {
		this.users = users;
		this.quizzes = quizzes;
		this.files = files;
	}

	@GetMapping("/api/admin/users")
	UserList list() {
		List<Users.User> found = users.list();
		Map<UUID, Integer> quizCounts = quizzes.counts();
		Map<UUID, OwnedFiles.Totals> totals = files.totals();
		var none = new OwnedFiles.Totals(0, 0);
		Comparator<Users.User> order = Comparator.comparing(Users.User::hasAccount)
				.thenComparing(Users.User::username, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
				.thenComparing(Users.User::id);
		return new UserList(found.stream().sorted(order).map(user -> {
			OwnedFiles.Totals owned = totals.getOrDefault(user.accountId(), none);
			return new Listed(user.id(), user.username(), user.registeredAt(), user.hasAccount(),
					user.email(), quizCounts.getOrDefault(user.accountId(), 0), owned.files(), owned.bytes(),
					user.invitesLeft(), user.administrator());
		}).toList());
	}

	@GetMapping("/api/admin/users/{id}")
	One get(@PathVariable String id) {
		Users.User user = users.get(id);
		List<MediaLibrary.MediaFile> owned = files.of(user.accountId());
		return new One(user.id(), user.username(), user.registeredAt(), user.hasAccount(), user.email(),
				users.locked(user), user.invitesLeft(),
				user.administrator(),
				quizzes.of(user.accountId()), owned, owned.stream().mapToLong(MediaLibrary.MediaFile::bytes).sum());
	}

	@PostMapping("/api/admin/users/{id}/password")
	Password resetPassword(@PathVariable String id) {
		return new Password(users.resetPassword(id));
	}

	@PostMapping("/api/admin/users/{id}/unlock")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void unlock(@PathVariable String id) {
		users.unlock(id);
	}

	@PutMapping("/api/admin/users/{id}/invites")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void setInvites(@PathVariable String id, @RequestBody Invited body) {
		if (body.left() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/left")));
		}
		if (body.left() < 0 || body.left() > MAX_INVITES) {
			throw new ValidationFailedException(List.of(FieldError.outOfRange("/left", 0, MAX_INVITES)));
		}
		users.setInvites(id, body.left());
	}

	@PutMapping("/api/admin/users/{id}/administrator")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void setAdministrator(@PathVariable String id, @RequestBody Mark body) {
		if (body.administrator() == null) {
			throw new ValidationFailedException(List.of(FieldError.required("/administrator")));
		}
		users.setAdministrator(id, body.administrator());
	}

	@DeleteMapping("/api/admin/users/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id) {
		users.delete(id);
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Listed(String id, String username, Instant registeredAt, boolean account, String email,
			int quizzes, int files, long bytes, int invitesLeft,
			boolean administrator) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record One(String id, String username, Instant registeredAt, boolean account, String email, boolean locked,
			int invitesLeft, boolean administrator,
			List<OwnedQuizzes.Owned> quizzes, List<MediaLibrary.MediaFile> files, long bytes) {
	}

	record UserList(List<Listed> users) {
	}

	record Password(String password) {
	}

	record Invited(Integer left) {
	}

	record Mark(Boolean administrator) {
	}
}
