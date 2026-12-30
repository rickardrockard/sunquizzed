package sunquizzed.media;

import java.io.IOException;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.web.util.UriUtils;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.Parameters;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.parameters.RequestBody;
import jakarta.servlet.http.HttpServletRequest;
import sunquizzed.account.Accounts;

/** See "Media" in {@code docs/contracts/authoring.md}. */
@RestController
@RequestMapping("/api/media")
class MediaController {

	private final MediaService media;
	private final Accounts accounts;

	MediaController(MediaService media, Accounts accounts) {
		this.media = media;
		this.accounts = accounts;
	}

	@GetMapping
	MediaService.Library list() {
		return media.library(accounts.current());
	}

	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	@RequestBody(required = true,
			content = @Content(mediaType = "application/octet-stream",
					schema = @Schema(type = "string", format = "binary")))
	@Parameters(@Parameter(name = "name", in = ParameterIn.QUERY, schema = @Schema(type = "string")))
	MediaLibrary.MediaFile upload(HttpServletRequest request) throws IOException {
		return media.upload(accounts.current(), request.getInputStream(), request.getContentLengthLong(),
				name(request.getQueryString()));
	}

	@DeleteMapping("/{file}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void delete(@PathVariable String file) {
		media.delete(accounts.current(), file);
	}

	/**
	 * The {@code name} in the query. Not asked of the request: for a body that claims to be a form,
	 * that would read the body as one.
	 */
	private static String name(String query) {
		try {
			String sent = UriComponentsBuilder.newInstance().query(query).build().getQueryParams().getFirst("name");
			return sent == null ? null : UriUtils.decode(sent, java.nio.charset.StandardCharsets.UTF_8);
		}
		catch (IllegalArgumentException undecodable) {
			return null;
		}
	}
}
