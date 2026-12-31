package sunquizzed.keycloak;

import jakarta.ws.rs.core.Response;

import org.keycloak.authentication.RequiredActionContext;
import org.keycloak.broker.provider.IdpLinkAction;
import org.keycloak.common.util.Time;
import org.keycloak.forms.login.LoginFormsProvider;
import org.keycloak.models.Constants;
import org.keycloak.services.messages.Messages;
import org.keycloak.sessions.AuthenticationSessionModel;

/**
 * Keycloak's linking of an account to an identity provider, but no link comes of a login that was
 * begun before the user was last logged out everywhere, which the app's new password from the
 * administrator does. Keycloak ends the sessions then, not a login that is under way.
 */
public class LinkNotAfterReset extends IdpLinkAction {

	/** When this login got as far as knowing the user. */
	private static final String BEGUN = "sunquizzed_begun";

	/** Keycloak's own, which this replaces, has the order 0. */
	@Override
	public int order() {
		return 1;
	}

	/** Called for every login once the user is known. */
	@Override
	public void evaluateTriggers(RequiredActionContext context) {
		AuthenticationSessionModel login = context.getAuthenticationSession();
		if (login.getAuthNote(BEGUN) == null) {
			login.setAuthNote(BEGUN, String.valueOf(Time.currentTime()));
		}
	}

	/** Called to go to the provider, and again on the way back, when Keycloak has written the link. */
	@Override
	public void processAction(RequiredActionContext context) {
		AuthenticationSessionModel login = context.getAuthenticationSession();
		String begun = login.getAuthNote(BEGUN);
		int ended = context.getSession().users().getNotBeforeOfUser(context.getRealm(), context.getUser());
		if (begun != null && ended < Integer.parseInt(begun)) {
			super.processAction(context);
			return;
		}
		// Only a link that this login made: one that failed may have left another's in place.
		if (RequiredActionContext.KcActionStatus.SUCCESS.name().equals(login.getAuthNote(IDP_LINK_STATUS))) {
			context.getSession().users().removeFederatedIdentity(context.getRealm(), context.getUser(),
					login.getClientNote(Constants.KC_ACTION_PARAMETER));
		}
		// A page that says to log in anew, and nothing more of this login: Keycloak would otherwise go
		// on to the new password that the reset demands.
		Response page = context.getSession().getProvider(LoginFormsProvider.class).setAuthenticationSession(login)
				.setError(Messages.EXPIRED_ACTION).createErrorPage(Response.Status.BAD_REQUEST);
		context.challenge(page);
	}
}
