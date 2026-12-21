package learnx.com.assig2.config;

import org.springframework.boot.CommandLineRunner;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class UserAccountSchemaMigration implements CommandLineRunner {
    private final JdbcTemplate jdbc;

    public UserAccountSchemaMigration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(String... args) {
        Integer legacyEmailColumn = jdbc.queryForObject(
                "SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'USER_ACCOUNT' AND COLUMN_NAME = 'EMAIL'",
                Integer.class);
        if (legacyEmailColumn == null || legacyEmailColumn == 0) return;

        Integer usernameColumn = jdbc.queryForObject(
            "SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'USER_ACCOUNT' AND COLUMN_NAME = 'USERNAME'",
            Integer.class);
        if (usernameColumn != null && usernameColumn == 0) {
            jdbc.execute("ALTER TABLE user_account ADD COLUMN username VARCHAR(30)");
        }
        jdbc.update("UPDATE user_account SET username = CASE "
                + "WHEN LOWER(email) = 'admin@learnx.com' THEN 'admin' "
                + "WHEN LOWER(email) = 'student@learnx.com' THEN 'student' "
                + "ELSE LOWER(TRIM(email)) END "
                + "WHERE username IS NULL OR TRIM(username) = ''");
        jdbc.execute("ALTER TABLE user_account DROP CONSTRAINT IF EXISTS uk_user_account_email");
        jdbc.execute("ALTER TABLE user_account DROP COLUMN email");
    }
}