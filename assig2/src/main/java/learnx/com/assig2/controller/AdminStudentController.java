package learnx.com.assig2.controller;

import learnx.com.assig2.dto.StudentSummary;
import learnx.com.assig2.dto.AdminStudentMetrics;
import learnx.com.assig2.model.QuizAttempt;
import learnx.com.assig2.model.Role;
import learnx.com.assig2.model.UserAccount;
import learnx.com.assig2.repository.QuizAttemptRepository;
import learnx.com.assig2.repository.SubjectRepository;
import learnx.com.assig2.repository.TopicRepository;
import learnx.com.assig2.repository.UserAccountRepository;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import learnx.com.assig2.exception.ResourceNotFoundException;

import java.util.List;
import java.util.Objects;

@RestController
@RequestMapping("/api/admin/students")
public class AdminStudentController {
    private final UserAccountRepository accounts;
    private final QuizAttemptRepository attempts;
    private final TopicRepository topics;
    private final SubjectRepository subjects;

    public AdminStudentController(UserAccountRepository accounts, QuizAttemptRepository attempts,
                                  TopicRepository topics, SubjectRepository subjects) {
        this.accounts = accounts;
        this.attempts = attempts;
        this.topics = topics;
        this.subjects = subjects;
    }

    @GetMapping
    public List<StudentSummary> getStudents() {
        return accounts.findAllByRole(Role.STUDENT).stream().map(this::listSummary).toList();
    }

    @GetMapping("/{id}")
    public StudentSummary getStudent(@PathVariable Long id) {
        return summarize(findStudent(id));
    }

    @GetMapping("/metrics")
    public AdminStudentMetrics getMetrics() {
        Double average = attempts.findOverallAverageScore();
        long activeStudents = attempts.countDistinctStudentsWithAttempts();
        return new AdminStudentMetrics(activeStudents, average == null ? null : (int) Math.round(average));
    }

    @GetMapping("/{id}/quiz-attempts")
    public List<QuizAttempt> getStudentAttempts(@PathVariable Long id) {
        return attempts.findAllByStudentOrderByDateDescIdDesc(findStudent(id));
    }

    @GetMapping("/{id}/quiz-attempts/{attemptId}")
    public QuizAttempt getStudentAttempt(@PathVariable Long id, @PathVariable Long attemptId) {
        UserAccount student = findStudent(id);
        return attempts.findByIdAndStudent(attemptId, student)
            .orElseThrow(() -> new ResourceNotFoundException("Quiz attempt " + attemptId + " not found for student " + id));
    }

    @PatchMapping("/{id}/block")
    public StudentSummary blockStudent(@PathVariable Long id) {
        UserAccount student = findStudent(id);
        student.setBlocked(true);
        return summarize(accounts.save(student));
    }

    @PatchMapping("/{id}/unblock")
    public StudentSummary unblockStudent(@PathVariable Long id) {
        UserAccount student = findStudent(id);
        student.setBlocked(false);
        return summarize(accounts.save(student));
    }

    private UserAccount findStudent(Long id) {
        return accounts.findById(id)
            .filter(account -> account.getRole() == Role.STUDENT)
            .orElseThrow(() -> new ResourceNotFoundException("Student " + id + " not found"));
    }

    /** Keeps the roster lightweight: detailed history is loaded only after opening a student. */
    private StudentSummary listSummary(UserAccount student) {
        String name = student.getName() == null || student.getName().isBlank() ? student.getUsername() : student.getName();
        long attemptCount = attempts.countByStudent(student);
        Double average = attempts.findAverageScoreByStudent(student);
        return new StudentSummary(student.getId(), name, student.getUsername(), student.getRole().name(), List.of(),
            attemptCount, average == null ? null : (int) Math.round(average), null, student.isBlocked());
    }

    private StudentSummary summarize(UserAccount student) {
        List<QuizAttempt> studentAttempts = attempts.findAllByStudentOrderByDateDescIdDesc(student);
        List<Long> topicIds = studentAttempts.stream()
            .filter(attempt -> attempt.getTopicScores() != null)
            .flatMap(attempt -> attempt.getTopicScores().stream())
            .map(score -> score.getTopicId()).filter(Objects::nonNull).distinct().toList();
        List<Long> subjectIds = topicIds.stream().map(id -> topics.findById(id).orElse(null))
            .filter(Objects::nonNull).map(topic -> topic.getSubjectId()).filter(Objects::nonNull).distinct().toList();
        List<String> subjectNames = subjectIds.stream().map(id -> subjects.findById(id).orElse(null))
            .filter(Objects::nonNull).map(subject -> subject.getName()).toList();
        String name = student.getName() == null || student.getName().isBlank() ? student.getUsername() : student.getName();
        if (studentAttempts.isEmpty()) {
            return new StudentSummary(student.getId(), name, student.getUsername(), student.getRole().name(), subjectNames, 0, null, null, student.isBlocked());
        }
        List<Integer> scoredAttempts = studentAttempts.stream().map(QuizAttempt::getScore)
            .filter(Objects::nonNull).toList();
        Integer accuracy = scoredAttempts.isEmpty() ? null
            : Math.round((float) scoredAttempts.stream().mapToInt(Integer::intValue).sum() / scoredAttempts.size());
        return new StudentSummary(student.getId(), name, student.getUsername(), student.getRole().name(), subjectNames, studentAttempts.size(), accuracy,
            studentAttempts.get(0).getScore(), student.isBlocked());
    }
}
