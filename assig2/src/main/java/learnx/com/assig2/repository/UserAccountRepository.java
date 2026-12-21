package learnx.com.assig2.repository;

import learnx.com.assig2.model.Role;
import learnx.com.assig2.model.UserAccount;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;
import java.util.List;

public interface UserAccountRepository extends JpaRepository<UserAccount, Long> {
    Optional<UserAccount> findByUsernameIgnoreCase(String username);
    boolean existsByUsernameIgnoreCase(String username);
    long countByRole(Role role);
    List<UserAccount> findAllByRole(Role role);
}