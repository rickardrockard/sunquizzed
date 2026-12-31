package sunquizzed.link;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.context.annotation.Conditional;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import sunquizzed.account.Accounts;
import sunquizzed.error.FieldError;
import sunquizzed.error.Ids;
import sunquizzed.error.ValidationFailedException;
import sunquizzed.media.MediaIntake;
import sunquizzed.media.MediaLibrary.MediaFile;

/** See {@code docs/contracts/links.md}. */
@RestController
@RequestMapping("/api/media/links")
@Conditional(MetubeSet.class)
class LinkController {

	static final int MAX_URL = 2000;
	private static final double MAX_TIME = 14_400;

	private final FetchService fetches;
	private final Accounts accounts;

	private final MediaIntake media;

	LinkController(FetchService fetches, Accounts accounts, MediaIntake media) {
		this.media = media;
		this.fetches = fetches;
		this.accounts = accounts;
	}

	record Request(String url, String as, Double from, Double to) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	record Link(UUID id, String as, String state, Integer percent, String title, Integer seconds,
			MediaFile file, String code, Integer max) {

		/** @param file of a done one */
		static Link of(Fetch fetch, MediaFile file) {
			return new Link(fetch.id(), fetch.sound() ? "sound" : "video", fetch.state(),
					fetch.state().equals("fetching") ? fetch.percent() : null, fetch.title(), fetch.seconds(),
					file, fetch.code(), fetch.max());
		}
	}

	record Links(List<Link> links) {
	}

	@GetMapping
	Links list() {
		UUID account = accounts.current();
		List<Fetch> list = fetches.list(account);
		Map<String, MediaFile> files = list.stream().anyMatch(Fetch::done) ? media.files(account) : Map.of();
		// A done one whose file the owner has deleted has nothing left to show.
		return new Links(list.stream()
				.filter(fetch -> !fetch.done() || files.containsKey(fetch.file()))
				.map(fetch -> Link.of(fetch, fetch.done() ? files.get(fetch.file()) : null))
				.toList());
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	Link fetch(@RequestBody Request request) {
		var errors = new ArrayList<FieldError>();
		String video = null;
		if (request.url() == null || request.url().isBlank()) {
			errors.add(FieldError.required("/url"));
		}
		else if (request.url().length() > MAX_URL) {
			errors.add(FieldError.tooLong("/url", MAX_URL));
		}
		else {
			video = YoutubeLink.video(request.url()).orElse(null);
			if (video == null) {
				errors.add(FieldError.invalid("/url"));
			}
		}
		if (request.as() == null) {
			errors.add(FieldError.required("/as"));
		}
		else if (!request.as().equals("sound") && !request.as().equals("video")) {
			errors.add(FieldError.unknown("/as"));
		}
		if (request.from() != null || request.to() != null) {
			time(request.from(), "/from", errors);
			time(request.to(), "/to", errors);
			if (request.from() != null && request.to() != null && !(request.from() < request.to())) {
				errors.add(FieldError.invalid("/to"));
			}
		}
		ValidationFailedException.throwIfAny(errors);
		return Link.of(fetches.create(accounts.current(), video, request.as().equals("sound"), request.from(),
				request.to()), null);
	}

	private static void time(Double value, String pointer, List<FieldError> errors) {
		if (value == null) {
			errors.add(FieldError.required(pointer));
		}
		else if (!(value >= 0 && value <= MAX_TIME)) {
			errors.add(FieldError.outOfRange(pointer, 0, (int) MAX_TIME));
		}
	}

	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void remove(@PathVariable String id) {
		fetches.remove(accounts.current(), Ids.parse(id));
	}
}
