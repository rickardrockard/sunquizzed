package sunquizzed.share;

import org.springframework.web.bind.annotation.ControllerAdvice;

@ControllerAdvice(assignableTypes = RunController.class)
class ShareBodyLimit extends sunquizzed.error.BodyLimit {
}
