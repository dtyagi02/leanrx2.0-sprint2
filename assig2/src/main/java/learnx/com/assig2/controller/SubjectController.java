package learnx.com.assig2.controller;

import jakarta.validation.Valid;
import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.model.Subject;
import learnx.com.assig2.repository.SubjectRepository;
import learnx.com.assig2.service.SubjectService;
import org.springframework.web.bind.annotation.*;

import java.util.List;

// GET/POST/PUT/DELETE /api/subjects - matches subjectService.js on the frontend.
@RestController
@RequestMapping("/api/subjects")
public class SubjectController {

    private final SubjectRepository subjects;
    private final SubjectService subjectService;

    public SubjectController(SubjectRepository subjects, SubjectService subjectService) {
        this.subjects = subjects;
        this.subjectService = subjectService;
    }

    @GetMapping
    public List<Subject> getAll() {
        return subjects.findAll();
    }

    @GetMapping("/{id}")
    public Subject getById(@PathVariable Long id) {
        return subjects.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Subject " + id + " not found"));
    }

    @PostMapping
    public Subject create(@Valid @RequestBody Subject subject) {
        subject.setId(null); // never trust a client-supplied id on create
        return subjects.save(subject);
    }

    @PutMapping("/{id}")
    public Subject update(@PathVariable Long id, @Valid @RequestBody Subject subject) {
        if (!subjects.existsById(id)) throw new ResourceNotFoundException("Subject " + id + " not found");
        subject.setId(id);
        return subjects.save(subject);
    }

    // Deleting a subject also deletes its topics, questions and resources
    // (see SubjectService for why that isn't automatic).
    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        if (!subjects.existsById(id)) throw new ResourceNotFoundException("Subject " + id + " not found");
        subjectService.deleteCascade(id);
    }
}
