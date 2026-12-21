package learnx.com.assig2.repository;

import learnx.com.assig2.model.Question;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface QuestionRepository extends JpaRepository<Question, Long> {
    List<Question> findByTopicId(Long topicId);
    List<Question> findBySubjectId(Long subjectId);

    // Used when a topic is deleted, so its questions don't outlive it.
    @Modifying
    @Query("DELETE FROM Question q WHERE q.topicId = :topicId")
    void deleteByTopicId(@Param("topicId") Long topicId);

    // Used when a whole subject is deleted.
    @Modifying
    @Query("DELETE FROM Question q WHERE q.subjectId = :subjectId")
    void deleteBySubjectId(@Param("subjectId") Long subjectId);
}
