package learnx.com.assig2.model;

import jakarta.persistence.Embeddable;

@Embeddable
public class QuestionResult {
    private Long questionId;
    private Long subjectId;
    private Long topicId;
    private Integer selectedAnswer;
    private Integer correctAnswer;
    private Boolean correct;

    public QuestionResult() {
    }

    public QuestionResult(Long questionId, Long subjectId, Long topicId, Integer selectedAnswer,
                          Integer correctAnswer, Boolean correct) {
        this.questionId = questionId;
        this.subjectId = subjectId;
        this.topicId = topicId;
        this.selectedAnswer = selectedAnswer;
        this.correctAnswer = correctAnswer;
        this.correct = correct;
    }

    public Long getQuestionId() { return questionId; }
    public void setQuestionId(Long questionId) { this.questionId = questionId; }

    public Long getSubjectId() { return subjectId; }
    public void setSubjectId(Long subjectId) { this.subjectId = subjectId; }

    public Long getTopicId() { return topicId; }
    public void setTopicId(Long topicId) { this.topicId = topicId; }

    public Integer getSelectedAnswer() { return selectedAnswer; }
    public void setSelectedAnswer(Integer selectedAnswer) { this.selectedAnswer = selectedAnswer; }

    public Integer getCorrectAnswer() { return correctAnswer; }
    public void setCorrectAnswer(Integer correctAnswer) { this.correctAnswer = correctAnswer; }

    public boolean isCorrect() { return Boolean.TRUE.equals(correct); }
    public void setCorrect(boolean correct) { this.correct = correct; }
}
