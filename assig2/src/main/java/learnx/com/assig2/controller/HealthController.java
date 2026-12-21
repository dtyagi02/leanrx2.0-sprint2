package learnx.com.assig2.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

// A trivial endpoint to confirm the frontend and backend can talk to each
// other - visit http://localhost:8080/api/health directly, or check the
// "Connected to API" indicator on the admin/student dashboards.
@RestController
public class HealthController {

    @GetMapping("/api/health")
    public Map<String, String> health() {
        return Map.of("status", "ok", "service", "LearnX API");
    }
}
