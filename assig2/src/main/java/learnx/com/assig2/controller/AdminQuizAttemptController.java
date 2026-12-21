package learnx.com.assig2.controller;

import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.model.QuizAttempt;
import learnx.com.assig2.repository.QuizAttemptRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** ADMIN-only via SecurityConfig; deliberately separate from student-owned attempt endpoints. */
@RestController
@RequestMapping("/api/admin/quiz-attempts")
public class AdminQuizAttemptController {
    private final QuizAttemptRepository attempts;

    public AdminQuizAttemptController(QuizAttemptRepository attempts) { this.attempts = attempts; }

    @GetMapping("/{attemptId}")
    public QuizAttempt getAttempt(@PathVariable Long attemptId) {
        return attempts.findById(attemptId)
            .orElseThrow(() -> new ResourceNotFoundException("Quiz attempt " + attemptId + " not found"));
    }
}
