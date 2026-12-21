package learnx.com.assig2.exception;

// Thrown when a controller looks up an id that doesn't exist.
// Handled by GlobalExceptionHandler and turned into a 404 response.
public class ResourceNotFoundException extends RuntimeException {
    public ResourceNotFoundException(String message) {
        super(message);
    }
}
