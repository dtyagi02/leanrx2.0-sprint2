package learnx.com.assig2.controller;

import jakarta.validation.Valid;
import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.model.Topic;
import learnx.com.assig2.repository.TopicRepository;
import learnx.com.assig2.service.TopicService;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;

import java.util.List;

// GET/POST/PUT/DELETE /api/topics - matches topicService.js on the frontend.
// GET /api/topics?subjectId=1 filters to one subject's topics, in order.
@RestController
@RequestMapping("/api/topics")
public class TopicController {

    private final TopicRepository topics;
    private final TopicService topicService;

    public TopicController(TopicRepository topics, TopicService topicService) {
        this.topics = topics;
        this.topicService = topicService;
    }

    @GetMapping
    public List<Topic> getAll(@RequestParam(required = false) Long subjectId) {
        if (subjectId != null) return topics.findBySubjectIdOrderByOrderAsc(subjectId);
        return topics.findAll();
    }

    @GetMapping("/{id}")
    public Topic getById(@PathVariable Long id) {
        return topics.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Topic " + id + " not found"));
    }

    @PostMapping
    public Topic create(@Valid @RequestBody Topic topic) {
        topic.setId(null);
        return topics.save(topic);
    }

    @PutMapping("/{id}")
    public Topic update(@PathVariable Long id, @Valid @RequestBody Topic topic) {
        if (!topics.existsById(id)) throw new ResourceNotFoundException("Topic " + id + " not found");
        topic.setId(id);
        return topics.save(topic);
    }

    // Deleting a topic also deletes its questions and resources
    // (see TopicService for why that isn't automatic).
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        if (!topics.existsById(id)) throw new ResourceNotFoundException("Topic " + id + " not found");
        topicService.deleteCascade(id);
    }
}
