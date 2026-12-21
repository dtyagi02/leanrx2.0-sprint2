package learnx.com.assig2.repository;

import learnx.com.assig2.model.Resource;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ResourceRepository extends JpaRepository<Resource, Long> {
    List<Resource> findByTopicId(Long topicId);

    // Used when a topic is deleted, so its resources don't outlive it.
    @Modifying
    @Query("DELETE FROM Resource r WHERE r.topicId = :topicId")
    void deleteByTopicId(@Param("topicId") Long topicId);

    // Used when a whole subject is deleted - Resource only knows its
    // topicId, so this reaches the right rows via a subquery on Topic.
    @Modifying
    @Query("DELETE FROM Resource r WHERE r.topicId IN (SELECT t.id FROM Topic t WHERE t.subjectId = :subjectId)")
    void deleteBySubjectId(@Param("subjectId") Long subjectId);
}
