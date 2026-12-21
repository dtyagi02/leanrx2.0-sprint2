package learnx.com.assig2.controller;

import jakarta.validation.Valid;
import learnx.com.assig2.exception.ResourceNotFoundException;
import learnx.com.assig2.model.Resource;
import learnx.com.assig2.repository.ResourceRepository;
import org.springframework.web.bind.annotation.*;

import java.util.List;

// GET/POST/PUT/DELETE /api/resources - matches resourceService.js on the frontend.
// GET /api/resources?topicId=1 filters to one topic's resources.
@RestController
@RequestMapping("/api/resources")
public class ResourceController {

    private final ResourceRepository resources;

    public ResourceController(ResourceRepository resources) {
        this.resources = resources;
    }

    @GetMapping
    public List<Resource> getAll(@RequestParam(required = false) Long topicId) {
        if (topicId != null) return resources.findByTopicId(topicId);
        return resources.findAll();
    }

    @GetMapping("/{id}")
    public Resource getById(@PathVariable Long id) {
        return resources.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Resource " + id + " not found"));
    }

    @PostMapping
    public Resource create(@Valid @RequestBody Resource resource) {
        resource.setId(null);
        return resources.save(resource);
    }

    @PutMapping("/{id}")
    public Resource update(@PathVariable Long id, @Valid @RequestBody Resource resource) {
        if (!resources.existsById(id)) throw new ResourceNotFoundException("Resource " + id + " not found");
        resource.setId(id);
        return resources.save(resource);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        if (!resources.existsById(id)) throw new ResourceNotFoundException("Resource " + id + " not found");
        resources.deleteById(id);
    }
}
