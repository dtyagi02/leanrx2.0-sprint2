package learnx.com.assig2.config;

import learnx.com.assig2.model.Role;
import learnx.com.assig2.model.UserAccount;
import learnx.com.assig2.repository.UserAccountRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.Comparator;
import java.util.List;

@Component
public class AdminInitializer implements CommandLineRunner {
    private static final String DEMO_ADMIN_USERNAME = "admin";
    private static final String DEMO_STUDENT_USERNAME = "student";
    private static final String DEMO_ADMIN_PASSWORD = "Admin@123";
    private static final String DEMO_STUDENT_PASSWORD = "Student@123";

    private final UserAccountRepository accounts;
    private final PasswordEncoder passwordEncoder;
    private final String username;
    private final String configuredPassword;

    public AdminInitializer(UserAccountRepository accounts, PasswordEncoder passwordEncoder,
                            @Value("${learnx.admin.username:admin}") String username,
                            @Value("${learnx.admin.password:}") String configuredPassword) {
        this.accounts = accounts;
        this.passwordEncoder = passwordEncoder;
        this.username = username.trim().toLowerCase();
        this.configuredPassword = configuredPassword == null ? "" : configuredPassword.trim();
    }

    @Override
    public void run(String... args) {
        ensureDemoStudentAccount();
        ensureAdminAccount();
    }

    private void ensureAdminAccount() {
        String initialPassword = configuredPassword.isBlank() ? DEMO_ADMIN_PASSWORD : configuredPassword;

        if (accounts.existsByUsernameIgnoreCase(username)) {
            UserAccount admin = accounts.findByUsernameIgnoreCase(username).orElseThrow();
            admin.setPasswordHash(passwordEncoder.encode(initialPassword));
            accounts.save(admin);
            return;
        }

        if (accounts.existsByUsernameIgnoreCase(DEMO_ADMIN_USERNAME)) {
            UserAccount admin = accounts.findByUsernameIgnoreCase(DEMO_ADMIN_USERNAME).orElseThrow();
            admin.setPasswordHash(passwordEncoder.encode(initialPassword));
            accounts.save(admin);
            return;
        }

        UserAccount admin = new UserAccount();
        admin.setUsername(username);
        admin.setPasswordHash(passwordEncoder.encode(initialPassword));
        admin.setRole(Role.ADMIN);
        accounts.save(admin);

        if (configuredPassword.isBlank()) {
            System.out.println("LearnX admin account initialized for " + username + " with the demo password: " + DEMO_ADMIN_PASSWORD);
        }
    }

    private void ensureDemoStudentAccount() {
        List<UserAccount> demoStudents = accounts.findAllByRole(Role.STUDENT).stream()
                .filter(account -> DEMO_STUDENT_USERNAME.equalsIgnoreCase(account.getUsername()))
                .sorted(Comparator.comparing(UserAccount::getId))
                .toList();

        if (demoStudents.isEmpty()) {
            UserAccount student = new UserAccount();
            student.setUsername(DEMO_STUDENT_USERNAME);
            student.setPasswordHash(passwordEncoder.encode(DEMO_STUDENT_PASSWORD));
            student.setRole(Role.STUDENT);
            student.setName("Demo Student");
            accounts.save(student);
            return;
        }

        UserAccount primary = demoStudents.get(0);
        primary.setPasswordHash(passwordEncoder.encode(DEMO_STUDENT_PASSWORD));
        primary.setName("Demo Student");
        accounts.save(primary);

        if (demoStudents.size() > 1) {
            List<UserAccount> extraDemoStudents = demoStudents.subList(1, demoStudents.size());
            accounts.deleteAll(extraDemoStudents);
        }
    }
}