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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Users;
import sunquizzed.media.MediaLibrary;
import sunquizzed.media.OwnedFiles;
import sunquizzed.quiz.OwnedQuizzes;

/** See "Users" in {@code docs/contracts/admin.md}. */
@RestController
class UserController {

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
					user.email(), quizCounts.getOrDefault(user.accountId(), 0), owned.files(), owned.bytes());
		}).toList());
	}

	@GetMapping("/api/admin/users/{id}")
	One get(@PathVariable String id) {
		Users.User user = users.get(id);
		List<MediaLibrary.MediaFile> owned = files.of(user.accountId());
		return new One(user.id(), user.username(), user.registeredAt(), user.hasAccount(), user.email(),
				users.locked(user),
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

	@DeleteMapping("/api/admin/users/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String id) {
		users.delete(id);
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Listed(String id, String username, Instant registeredAt, boolean account, String email,
			int quizzes, int files, long bytes) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record One(String id, String username, Instant registeredAt, boolean account, String email, boolean locked,
			List<OwnedQuizzes.Owned> quizzes, List<MediaLibrary.MediaFile> files, long bytes) {
	}

	record UserList(List<Listed> users) {
	}

	record Password(String password) {
	}
}
