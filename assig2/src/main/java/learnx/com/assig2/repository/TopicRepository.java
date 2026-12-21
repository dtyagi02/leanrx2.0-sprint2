package learnx.com.assig2.repository;

import learnx.com.assig2.model.Topic;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface TopicRepository extends JpaRepository<Topic, Long> {
    List<Topic> findBySubjectIdOrderByOrderAsc(Long subjectId);

    // Used when a whole subject is deleted.
    @Modifying
    @Query("DELETE FROM Topic t WHERE t.subjectId = :subjectId")
    void deleteBySubjectId(@Param("subjectId") Long subjectId);
}
