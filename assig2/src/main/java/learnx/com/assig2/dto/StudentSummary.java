package learnx.com.assig2.dto;

import java.util.List;

public record StudentSummary(Long id, String name, String username, String role, List<String> subjects,
										 long attempts, Integer accuracy, Integer latestScore, boolean blocked) {}
