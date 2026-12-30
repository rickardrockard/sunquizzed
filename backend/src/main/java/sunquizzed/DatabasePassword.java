package sunquizzed;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.ConfigurableEnvironment;

import com.zaxxer.hikari.HikariDataSource;

/** Gives the pool {@code DB_PASSWORD} as it is written, see {@link Secrets}. */
@Configuration(proxyBeanMethods = false)
class DatabasePassword {

	@Bean
	static BeanPostProcessor databasePasswordAsWritten(ConfigurableEnvironment environment) {
		return new BeanPostProcessor() {
			@Override
			public Object postProcessAfterInitialization(Object bean, String name) {
				if (bean instanceof HikariDataSource pool) {
					String password = Secrets.read(environment, "DB_PASSWORD");
					if (!password.isEmpty()) {
						pool.setPassword(password);
					}
				}
				return bean;
			}
		};
	}
}
