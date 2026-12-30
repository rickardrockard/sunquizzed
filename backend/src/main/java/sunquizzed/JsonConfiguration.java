package sunquizzed;

import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.type.LogicalType;

/** Request bodies must use the right JSON types: see also the Jackson settings in the properties. */
@Configuration(proxyBeanMethods = false)
class JsonConfiguration {

	/** Without this, {@code 5} and {@code true} are accepted where text is expected. */
	@Bean
	JsonMapperBuilderCustomizer noScalarsAsText() {
		return builder -> builder.withCoercionConfig(LogicalType.Textual, text -> {
			for (CoercionInputShape shape : new CoercionInputShape[] { CoercionInputShape.Integer,
					CoercionInputShape.Float, CoercionInputShape.Boolean }) {
				text.setCoercion(shape, CoercionAction.Fail);
			}
		});
	}
}
