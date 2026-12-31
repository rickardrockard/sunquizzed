package sunquizzed.practice;

import org.springframework.web.bind.annotation.ControllerAdvice;

@ControllerAdvice(assignableTypes = PracticeController.class)
class PracticeBodyLimit extends sunquizzed.error.BodyLimit {
}
