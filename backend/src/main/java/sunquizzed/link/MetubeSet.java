package sunquizzed.link;

import org.springframework.context.annotation.Condition;
import org.springframework.context.annotation.ConditionContext;
import org.springframework.core.type.AnnotatedTypeMetadata;

/** Whether the host has named a MeTube: without one, its paths are not there at all. */
class MetubeSet implements Condition {

	@Override
	public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
		return !context.getEnvironment().getProperty("sunquizzed.metube.address", "").isBlank();
	}
}
