package sunquizzed.error;

import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;

@Configuration(proxyBeanMethods = false)
class ContainerErrorConfiguration {

	/**
	 * Last, so that the valve is added after the one from Spring Boot: the later valve is the
	 * inner one, which gets to answer first.
	 */
	@Bean
	@Order(Ordered.LOWEST_PRECEDENCE)
	WebServerFactoryCustomizer<TomcatServletWebServerFactory> problemsFromTomcat() {
		return factory -> factory.addContextCustomizers(
				context -> context.getParent().getPipeline().addValve(new ProblemErrorReportValve()));
	}
}
