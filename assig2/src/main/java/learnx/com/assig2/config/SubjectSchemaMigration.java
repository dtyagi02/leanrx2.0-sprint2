package learnx.com.assig2.config;

import org.springframework.boot.CommandLineRunner;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 1)
public class SubjectSchemaMigration implements CommandLineRunner {
    private final JdbcTemplate jdbc;

    public SubjectSchemaMigration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(String... args) {
        Integer legacyColumn = jdbc.queryForObject(
                "SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS "
                        + "WHERE TABLE_NAME = 'SUBJECT' AND COLUMN_NAME = 'ESTIMATED_TIME'",
                Integer.class);
        if (legacyColumn != null && legacyColumn > 0) {
            jdbc.execute("ALTER TABLE subject DROP COLUMN estimated_time");
        }
    }
}
