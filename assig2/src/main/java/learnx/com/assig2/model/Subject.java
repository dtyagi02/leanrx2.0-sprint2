package learnx.com.assig2.model;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;

// A top-level subject in the curriculum, e.g. "Java Programming".
// Mirrors the Subject shape in the frontend's packages/shared/src/data/models.js.
@Entity
@Table(name = "subject")
public class Subject {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotBlank
    private String name;

    @Column(length = 1000)
    private String description;

    private String image;

    private String difficulty; // Beginner | Intermediate | Advanced

    public Subject() {
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }

    public String getImage() { return image; }
    public void setImage(String image) { this.image = image; }

    public String getDifficulty() { return difficulty; }
    public void setDifficulty(String difficulty) { this.difficulty = difficulty; }

}
