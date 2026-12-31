package sunquizzed.link;

import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static sunquizzed.account.AccessRule.login;

import java.util.List;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Conditional;
import org.springframework.context.annotation.Configuration;

import sunquizzed.account.AccessRule;

/** Who may call the paths of links, which are there only with a MeTube. */
@Configuration(proxyBeanMethods = false)
@Conditional(MetubeSet.class)
class LinkConfiguration {

	@Bean
	List<AccessRule> linkAccessRules() {
		return List.of(login(GET, "/api/media/links"), login(POST, "/api/media/links"),
				login(DELETE, "/api/media/links/{id}"));
	}
}
