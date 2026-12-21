package learnx.com.assig2.model;

import jakarta.persistence.Embeddable;

// One topic's result within a quiz attempt. Embedded as a small table
// (quiz_attempt_topic_scores) rather than its own entity, since it only
// ever exists attached to a QuizAttempt.
@Embeddable
public class TopicScore {

    private Long topicId;
    private Integer correct;
    private Integer total;
    private Integer score;

    public TopicScore() {
    }

    public TopicScore(Long topicId, Integer correct, Integer total, Integer score) {
        this.topicId = topicId;
        this.correct = correct;
        this.total = total;
        this.score = score;
    }

    public Long getTopicId() { return topicId; }
    public void setTopicId(Long topicId) { this.topicId = topicId; }

    public Integer getCorrect() { return correct; }
    public void setCorrect(Integer correct) { this.correct = correct; }

    public Integer getTotal() { return total; }
    public void setTotal(Integer total) { this.total = total; }

    public Integer getScore() { return score; }
    public void setScore(Integer score) { this.score = score; }
}
