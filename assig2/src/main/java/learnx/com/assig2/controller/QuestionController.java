package learnx.com.assig2.controller;

import jakarta.validation.Valid;
import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.model.Question;
import learnx.com.assig2.repository.QuestionRepository;
import org.springframework.web.bind.annotation.*;

import java.util.List;

// GET/POST/PUT/DELETE /api/questions - matches questionService.js on the frontend.
// GET /api/questions?topicId=1 filters to one topic's questions.
@RestController
@RequestMapping("/api/questions")
public class QuestionController {

    private final QuestionRepository questions;

    public QuestionController(QuestionRepository questions) {
        this.questions = questions;
    }

    @GetMapping
    public List<Question> getAll(@RequestParam(required = false) Long topicId) {
        if (topicId != null) return questions.findByTopicId(topicId);
        return questions.findAll();
    }

    @GetMapping("/{id}")
    public Question getById(@PathVariable Long id) {
        return questions.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Question " + id + " not found"));
    }

    @PostMapping
    public Question create(@Valid @RequestBody Question question) {
        question.setId(null);
        return questions.save(question);
    }

    @PutMapping("/{id}")
    public Question update(@PathVariable Long id, @Valid @RequestBody Question question) {
        if (!questions.existsById(id)) throw new ResourceNotFoundException("Question " + id + " not found");
        question.setId(id);
        return questions.save(question);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        if (!questions.existsById(id)) throw new ResourceNotFoundException("Question " + id + " not found");
        questions.deleteById(id);
    }
}
