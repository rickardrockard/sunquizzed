package sunquizzed.media;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The administrator's way to delete anyone's file, see {@code docs/contracts/admin.md}. */
@RestController
class AdminMediaController {

	private final MediaService media;

	AdminMediaController(MediaService media) {
		this.media = media;
	}

	@DeleteMapping("/api/admin/media/{file}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String file) {
		media.deleteAnyones(file);
	}
}
