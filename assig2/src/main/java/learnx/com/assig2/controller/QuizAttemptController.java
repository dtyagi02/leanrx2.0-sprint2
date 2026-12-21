package learnx.com.assig2.controller;

import jakarta.validation.Valid;
import learnx.com.assig2.model.QuizAttempt;
import learnx.com.assig2.model.Question;
import learnx.com.assig2.model.QuestionResult;
import learnx.com.assig2.model.TopicScore;
import learnx.com.assig2.model.QuizType;
import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.repository.QuestionRepository;
import learnx.com.assig2.repository.QuizAttemptRepository;
import learnx.com.assig2.service.AccountService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

// GET/POST /api/quiz-attempts - matches progressService.js on the frontend.
// Attempts are read back newest-first, since that's what the personalization
// logic (learningPathService.js) expects.
@RestController
@RequestMapping("/api/quiz-attempts")
public class QuizAttemptController {

    private final QuizAttemptRepository attempts;
    private final AccountService accounts;
    private final QuestionRepository questions;

    public QuizAttemptController(QuizAttemptRepository attempts, AccountService accounts, QuestionRepository questions) {
        this.attempts = attempts;
        this.accounts = accounts;
        this.questions = questions;
    }

    @GetMapping
    public List<QuizAttempt> getAll(Authentication authentication) {
        return attempts.findAllByStudentOrderByDateDescIdDesc(accounts.findByUsername(authentication.getName()));
    }

    @PostMapping
    public QuizAttempt create(@Valid @RequestBody QuizAttempt attempt, Authentication authentication) {
        attempt.setId(null);
        attempt.setStudent(accounts.findByUsername(authentication.getName()));
        recalculateFromQuestions(attempt);
        return attempts.save(attempt);
    }

    private void recalculateFromQuestions(QuizAttempt attempt) {
        List<QuestionResult> submitted = attempt.getQuestionResults();
        if (submitted == null || submitted.isEmpty()) return;
        if (attempt.getQuizType() == QuizType.TOPIC && attempt.getTopicId() == null) {
            throw new IllegalArgumentException("Topic quizzes require a topic");
        }
        if (submitted.stream().map(QuestionResult::getQuestionId).distinct().count() != submitted.size()) {
            throw new IllegalArgumentException("A quiz attempt cannot contain the same question twice");
        }

        Map<Long, Question> questionById = submitted.stream()
                .map(QuestionResult::getQuestionId)
                .distinct()
                .map(id -> questions.findById(id)
                        .orElseThrow(() -> new ResourceNotFoundException("Question " + id + " not found")))
                .collect(Collectors.toMap(Question::getId, Function.identity()));

        Map<Long, List<QuestionResult>> resultsByTopic = submitted.stream().collect(Collectors.groupingBy(result -> {
            Question question = questionById.get(result.getQuestionId());
                if (question == null || (result.getSubjectId() != null && !question.getSubjectId().equals(result.getSubjectId()))
                    || (result.getTopicId() != null && !question.getTopicId().equals(result.getTopicId()))) {
                throw new IllegalArgumentException("Question subject and topic do not match the submitted result");
            }
            int selected = result.getSelectedAnswer() == null ? -1 : result.getSelectedAnswer();
            boolean correct = selected == question.getCorrectAnswer();
            result.setSubjectId(question.getSubjectId());
            result.setTopicId(question.getTopicId());
            result.setCorrectAnswer(question.getCorrectAnswer());
            result.setCorrect(correct);
            return question.getTopicId();
        }));

        int correctCount = submitted.stream().mapToInt(result -> result.isCorrect() ? 1 : 0).sum();
        attempt.setTotal(submitted.size());
        attempt.setScore(Math.round(correctCount * 100f / submitted.size()));
        attempt.setTopicScores(resultsByTopic.entrySet().stream()
                .map(entry -> {
                    int topicCorrect = (int) entry.getValue().stream().filter(QuestionResult::isCorrect).count();
                    int topicTotal = entry.getValue().size();
                    return new TopicScore(entry.getKey(), topicCorrect, topicTotal,
                            Math.round(topicCorrect * 100f / topicTotal));
                })
                .toList());
    }
}
