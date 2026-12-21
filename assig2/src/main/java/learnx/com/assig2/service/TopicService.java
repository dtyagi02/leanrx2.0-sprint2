package learnx.com.assig2.service;

import learnx.com.assig2.repository.QuestionRepository;
import learnx.com.assig2.repository.ResourceRepository;
import learnx.com.assig2.repository.TopicRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// Deleting a topic should take its questions and resources with it, for
// the same reason as SubjectService - no JPA relationship means nothing
// cascades automatically.
@Service
public class TopicService {

    private final TopicRepository topics;
    private final QuestionRepository questions;
    private final ResourceRepository resources;

    public TopicService(TopicRepository topics, QuestionRepository questions, ResourceRepository resources) {
        this.topics = topics;
        this.questions = questions;
        this.resources = resources;
    }

    @Transactional
    public void deleteCascade(Long topicId) {
        questions.deleteByTopicId(topicId);
        resources.deleteByTopicId(topicId);
        topics.deleteById(topicId);
    }
}
