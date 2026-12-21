package learnx.com.assig2;

import learnx.com.assig2.repository.UserAccountRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
class AuthBootstrapTest {

    @Autowired
    private UserAccountRepository userAccountRepository;

    @Test
    void demoCredentialsAreSeededForLogin() {
        assertThat(userAccountRepository.findByUsernameIgnoreCase("admin")).isPresent();
        assertThat(userAccountRepository.findByUsernameIgnoreCase("student")).isPresent();
    }
}
