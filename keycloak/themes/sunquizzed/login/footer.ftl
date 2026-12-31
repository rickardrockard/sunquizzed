<#--
  The one template of this theme. Keycloak's own footer.ftl is an empty macro, meant to be replaced:
  check at an upgrade that template.ftl still calls it.
-->
<#macro content>
    <#--
      Two tabs that log in at the same moment: Keycloak answers one with a new form that says that
      logging in took too long, while the other has logged the browser in. That tab goes to the app
      instead. Nothing shows until the app has been asked, for 3 seconds at most; if nobody is logged
      in then, the page shows as it is.
    -->
    <#if message?has_content && message.summary == msg("loginTimeout")>
        <script>
            (async () => {
                const card = document.querySelector('.pf-v5-c-login__container');
                card.style.visibility = 'hidden';
                for (const end = Date.now() + 3000; Date.now() < end; ) {
                    const account = await fetch('/api/account', { signal: AbortSignal.timeout(2000) })
                        .then((response) => (response.status === 200 ? response.json() : null))
                        .catch(() => null);
                    if (account?.username) {
                        location.replace('/');
                        return;
                    }
                    await new Promise((resolve) => setTimeout(resolve, 200));
                }
                card.style.visibility = '';
            })();
        </script>
    </#if>
    <#--
      "Register" shows only while one may register (ADR 0023). It keeps its place until the app has
      answered, so that nothing moves. Without scripts it shows, and the app's proxy refuses.
      The form itself can be opened without it, by "prompt=create" in the address of the login: then
      the page leads back to the app, as the proxy does when the form is sent.
    -->
    <script>
        (() => {
            const register = document.getElementById('kc-registration-container');
            const form = document.getElementById('kc-register-form');
            const part = register ?? (form && document.querySelector('.pf-v5-c-login__container'));
            if (!part) return;
            part.style.visibility = 'hidden';
            fetch('/api/registration').then((response) => {
                if (response.ok) part.style.visibility = '';
                else if (form) location.replace(response.status === 403 ? '/?login=closed' : '/?login=failed');
            });
        })();
    </script>
    <#-- Shown by the stylesheet on the page where a name is chosen after Google. -->
    <p class="name-seen">${msg("nameSeen")}</p>
    <#-- Google refuses a login that is not made over https: no button for what cannot work. -->
    <script>
        if (location.protocol !== 'https:') {
            document.querySelectorAll('#kc-social-providers, .kc-login-divider').forEach((part) => part.remove());
        }
    </script>
    <#-- Keycloak's button beside the name runs a script. Without scripts, this link does its work. -->
    <#if auth?has_content && auth.showUsername() && !auth.showResetCredentials()>
        <noscript><a class="quiet-link" href="${url.loginRestartFlowUrl}">${msg("restartLoginTooltip")}</a></noscript>
    </#if>
    <a class="quiet-link" id="back-to-app" href="/">${msg("backToApplication")}</a>
</#macro>
