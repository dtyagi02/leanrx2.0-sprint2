package learnx.com.assig2.repository;

import learnx.com.assig2.model.QuizAttempt;
import learnx.com.assig2.model.UserAccount;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface QuizAttemptRepository extends JpaRepository<QuizAttempt, Long> {
    List<QuizAttempt> findAllByOrderByDateDesc();
    List<QuizAttempt> findAllByStudentOrderByDateDescIdDesc(UserAccount student);
    long countByStudent(UserAccount student);
    @Query("SELECT AVG(a.score) FROM QuizAttempt a WHERE a.student = :student")
    Double findAverageScoreByStudent(@Param("student") UserAccount student);
    @Query("SELECT AVG(a.score) FROM QuizAttempt a")
    Double findOverallAverageScore();
    @Query("SELECT COUNT(DISTINCT a.student.id) FROM QuizAttempt a")
    long countDistinctStudentsWithAttempts();
    Optional<QuizAttempt> findByIdAndStudent(Long id, UserAccount student);
    void deleteAllByStudent(UserAccount student);
}
