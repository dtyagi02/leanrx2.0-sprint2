package learnx.com.assig2.model;

import jakarta.persistence.*;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

// A single multiple-choice question, always exactly 4 options.
// Mirrors the Question shape in the frontend's data model.
@Entity
@Table(name = "question")
public class Question {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotNull
    private Long subjectId;

    @NotNull
    private Long topicId;

    @NotBlank
    @Column(length = 1000)
    private String question;

    @ElementCollection
    @CollectionTable(name = "question_options", joinColumns = @JoinColumn(name = "question_id"))
    @Column(name = "option_text")
    @OrderColumn(name = "option_index")
    @NotNull
    @Size(min = 4, max = 4)
    private List<String> options;

    // Must point at a real index in `options`, which is always exactly 4
    // entries (see the @Size constraint above) - so 0-3 is always valid,
    // and anything else (e.g. a tampered request body) is rejected here
    // rather than becoming `options[27]` -> undefined on the frontend.
    @NotNull
    @Min(0)
    @Max(3)
    private Integer correctAnswer;

    @Column(length = 1000)
    private String explanation;

    private String difficulty; // Easy | Medium | Hard

    public Question() {
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public Long getSubjectId() { return subjectId; }
    public void setSubjectId(Long subjectId) { this.subjectId = subjectId; }

    public Long getTopicId() { return topicId; }
    public void setTopicId(Long topicId) { this.topicId = topicId; }

    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question = question; }

    public List<String> getOptions() { return options; }
    public void setOptions(List<String> options) { this.options = options; }

    public Integer getCorrectAnswer() { return correctAnswer; }
    public void setCorrectAnswer(Integer correctAnswer) { this.correctAnswer = correctAnswer; }

    public String getExplanation() { return explanation; }
    public void setExplanation(String explanation) { this.explanation = explanation; }

    public String getDifficulty() { return difficulty; }
    public void setDifficulty(String difficulty) { this.difficulty = difficulty; }
}
