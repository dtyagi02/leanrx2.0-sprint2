package learnx.com.assig2.service;

import learnx.com.assig2.repository.QuestionRepository;
import learnx.com.assig2.repository.ResourceRepository;
import learnx.com.assig2.repository.SubjectRepository;
import learnx.com.assig2.repository.TopicRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

// Deleting a subject should take everything under it with it - otherwise
// its topics, questions and resources become orphaned rows that still
// reference a subjectId/topicId that no longer exists (see SubjectId/
// TopicId being plain foreign keys rather than JPA relationships: nothing
// cascades automatically, so this has to be done explicitly).
@Service
public class SubjectService {

    private final SubjectRepository subjects;
    private final TopicRepository topics;
    private final QuestionRepository questions;
    private final ResourceRepository resources;

    public SubjectService(SubjectRepository subjects, TopicRepository topics,
                           QuestionRepository questions, ResourceRepository resources) {
        this.subjects = subjects;
        this.topics = topics;
        this.questions = questions;
        this.resources = resources;
    }

    // All four deletes happen in one transaction: if any step fails, none
    // of them are applied, so a subject is never left half-deleted.
    @Transactional
    public void deleteCascade(Long subjectId) {
        resources.deleteBySubjectId(subjectId); // resources only know topicId, not subjectId
        questions.deleteBySubjectId(subjectId);
        topics.deleteBySubjectId(subjectId);
        subjects.deleteById(subjectId);
    }
}
