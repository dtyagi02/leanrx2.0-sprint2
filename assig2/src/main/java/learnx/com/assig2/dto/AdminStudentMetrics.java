package learnx.com.assig2.dto;

/** Aggregate values for the admin dashboard; no user or attempt data is exposed. */
public record AdminStudentMetrics(long activeStudents, Integer averageAccuracy) {}
