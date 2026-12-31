package sunquizzed.account;

import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/** See "Registration" in {@code docs/contracts/admin.md}. */
@RestController
class RegistrationController {

	private static final Logger log = LoggerFactory.getLogger(RegistrationController.class);

	private final Registration registration;
	private final Invites invites;
	private final Google google;

	RegistrationController(Registration registration, Invites invites, Google google) {
		this.google = google;
		this.registration = registration;
		this.invites = invites;
	}

	/** Whether this browser may register now. nginx and Keycloak's login page ask it. */
	@GetMapping("/api/registration")
	@ApiResponse(responseCode = "200", description = "May register, and Google is on",
			content = @Content(mediaType = "application/json", schema = @Schema(implementation = May.class)))
	@ApiResponse(responseCode = "204", description = "May register", content = @Content)
	ResponseEntity<May> mayRegister(HttpServletRequest request) {
		Registration.Mode mode = registration.mode();
		if (mode == Registration.Mode.OPEN || invites.find(InviteCookie.get(request)).isPresent()) {
			return google.on() ? ResponseEntity.ok(new May(true)) : ResponseEntity.noContent().build();
		}
		throw new ApiException(mode == Registration.Mode.APPROVAL && invites.roomForRequests()
				? ErrorCode.INVITE_NEEDED
				: ErrorCode.REGISTRATION_CLOSED);
	}

	@PutMapping("/api/admin/registration")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	void choose(@RequestBody Choice choice) {
		if (TextChecks.isBlank(choice.mode())) {
			throw new ValidationFailedException(List.of(FieldError.required("/mode")));
		}
		Registration.Mode mode = Registration.Mode.of(choice.mode());
		if (mode == null) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/mode")));
		}
		registration.choose(mode);
		log.info("Registration was set to {}", mode.code());
	}

	record May(boolean google) {
	}

	record Choice(String mode) {
	}
}
