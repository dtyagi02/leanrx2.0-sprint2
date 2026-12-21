package learnx.com.assig2.model;

import jakarta.persistence.*;
import com.fasterxml.jackson.annotation.JsonIgnore;

import java.time.Instant;
import java.util.List;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

@Entity
@Table(name = "quiz_attempt")
public class QuizAttempt {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @JsonIgnore
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "student_account_id")
    private UserAccount student;

    @NotNull
    private Integer score; // 0-100
    @NotNull
    private Integer total; // number of questions

    @NotNull
    private Long subjectId;

    private Long topicId;

    @NotNull
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private QuizType quizType;

    @ElementCollection
    @CollectionTable(name = "quiz_attempt_topic_scores", joinColumns = @JoinColumn(name = "quiz_attempt_id"))
    @NotNull
    @Size(min = 1)
    private List<TopicScore> topicScores;

    @ElementCollection
    @CollectionTable(name = "quiz_attempt_question_results", joinColumns = @JoinColumn(name = "quiz_attempt_id"))
    private List<QuestionResult> questionResults;

    private Instant date;

    public QuizAttempt() {
    }

    @PrePersist
    void onCreate() {
        this.date = Instant.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public UserAccount getStudent() { return student; }
    public void setStudent(UserAccount student) { this.student = student; }

    public Integer getScore() { return score; }
    public void setScore(Integer score) { this.score = score; }

    public Integer getTotal() { return total; }
    public void setTotal(Integer total) { this.total = total; }

    public Long getSubjectId() { return subjectId; }
    public void setSubjectId(Long subjectId) { this.subjectId = subjectId; }

    public Long getTopicId() { return topicId; }
    public void setTopicId(Long topicId) { this.topicId = topicId; }

    public QuizType getQuizType() { return quizType; }
    public void setQuizType(QuizType quizType) { this.quizType = quizType; }

    public List<TopicScore> getTopicScores() { return topicScores; }
    public void setTopicScores(List<TopicScore> topicScores) { this.topicScores = topicScores; }

    public List<QuestionResult> getQuestionResults() { return questionResults; }
    public void setQuestionResults(List<QuestionResult> questionResults) { this.questionResults = questionResults; }

    public Instant getDate() { return date; }
    public void setDate(Instant date) { this.date = date; }
}
