package sunquizzed;

import java.util.List;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.servers.Server;

@Configuration(proxyBeanMethods = false)
class OpenApiConfiguration {

	/** A relative server, or the document would name the address that the proxy uses to reach us. */
	@Bean
	OpenAPI apiDescription() {
		return new OpenAPI().info(new Info().title("Sunquizzed API").version("1"))
				.servers(List.of(new Server().url("/")));
	}
}
