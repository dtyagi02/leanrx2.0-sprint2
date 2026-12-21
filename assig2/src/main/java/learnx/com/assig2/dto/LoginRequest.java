package learnx.com.assig2.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record LoginRequest(@NotBlank @Size(min = 3, max = 30) String username, @NotBlank String password) {}