package learnx.com.assig2.exception;

import java.time.Instant;
import java.util.Map;

// The JSON shape every error response uses, so the frontend can rely on
// one consistent structure whether it's a 404, a validation error, or a
// generic server error.
public class ApiError {
    private final Instant timestamp = Instant.now();
    private final int status;
    private final String message;
    private final Map<String, String> fieldErrors;

    public ApiError(int status, String message) {
        this(status, message, null);
    }

    public ApiError(int status, String message, Map<String, String> fieldErrors) {
        this.status = status;
        this.message = message;
        this.fieldErrors = fieldErrors;
    }

    public Instant getTimestamp() { return timestamp; }
    public int getStatus() { return status; }
    public String getMessage() { return message; }
    public Map<String, String> getFieldErrors() { return fieldErrors; }
}
