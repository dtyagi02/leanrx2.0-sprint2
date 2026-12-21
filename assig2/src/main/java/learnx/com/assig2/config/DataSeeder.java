package learnx.com.assig2.config;

import learnx.com.assig2.model.Question;
import learnx.com.assig2.model.Resource;
import learnx.com.assig2.model.Subject;
import learnx.com.assig2.model.Topic;
import learnx.com.assig2.repository.QuestionRepository;
import learnx.com.assig2.repository.ResourceRepository;
import learnx.com.assig2.repository.SubjectRepository;
import learnx.com.assig2.repository.TopicRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

// Seeds the starter content needed for the demo app while preserving any
// subjects or students that admins created manually.
@Component
public class DataSeeder implements CommandLineRunner {

    private final SubjectRepository subjects;
    private final TopicRepository topics;
    private final QuestionRepository questions;
    private final ResourceRepository resources;

    public DataSeeder(SubjectRepository subjects, TopicRepository topics,
                       QuestionRepository questions, ResourceRepository resources) {
        this.subjects = subjects;
        this.topics = topics;
        this.questions = questions;
        this.resources = resources;
    }

    @Override
    public void run(String... args) {
        ensureSubject("Java Programming", "Build a durable foundation in object-oriented Java.",
                "https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=900&q=80",
                subjectId -> {
                    Map<String, Long> topicIds = new HashMap<>();
                    topicIds.put("basics", saveTopic(subjectId, "Java Basics", "Syntax, variables and control flow", 1, "Beginner", 40, "None"));
                    topicIds.put("oop", saveTopic(subjectId, "Object-Oriented Programming", "Classes, objects and encapsulation", 2, "Beginner", 55, "Java Basics"));
                    topicIds.put("collections", saveTopic(subjectId, "Collections", "Lists, maps and iteration", 3, "Intermediate", 50, "Object-Oriented Programming"));
                    topicIds.put("exceptions", saveTopic(subjectId, "Exception Handling", "Design resilient, predictable code", 4, "Intermediate", 35, "Collections"));
                    topicIds.put("threads", saveTopic(subjectId, "Multithreading", "Work with concurrent code safely", 5, "Advanced", 60, "Exception Handling"));

                    saveQuestion(subjectId, topicIds.get("basics"), "Which keyword declares a Java class?",
                            List.of("class", "object", "define", "new"), 0,
                            "Every Java class begins with the class keyword.", "Easy");
                    saveQuestion(subjectId, topicIds.get("oop"), "Which principle bundles data and behavior together?",
                            List.of("Encapsulation", "Inheritance", "Compilation", "Iteration"), 0,
                            "Encapsulation keeps related data and methods together.", "Medium");
                    saveQuestion(subjectId, topicIds.get("oop"), "Which principle lets a subclass reuse a parent class's code?",
                            List.of("Inheritance", "Polymorphism", "Abstraction", "Overloading"), 0,
                            "Inheritance lets one class acquire the fields and methods of another.", "Medium");
                    saveQuestion(subjectId, topicIds.get("collections"), "Which collection preserves insertion order?",
                            List.of("ArrayList", "HashSet", "TreeSet", "HashMap"), 0,
                            "ArrayList keeps elements in the order they were added.", "Medium");
                    saveQuestion(subjectId, topicIds.get("exceptions"), "Which block always runs after try/catch, error or not?",
                            List.of("finally", "throw", "static", "package"), 0,
                            "finally is used for cleanup and always runs after try/catch.", "Easy");
                    saveQuestion(subjectId, topicIds.get("threads"), "Which method actually starts a new Java thread?",
                            List.of("start()", "runNow()", "begin()", "execute()"), 0,
                            "start() creates a new thread of execution and then calls run().", "Hard");

                    saveResource(topicIds.get("basics"), "The Java Tutorials", "Official Java learning material covering language fundamentals.",
                            "Documentation", "https://docs.oracle.com/javase/tutorial/", 30);
                    saveResource(topicIds.get("oop"), "Classes and Objects in Java", "A concise introduction to classes, objects and encapsulation.",
                            "Article", "https://dev.java/learn/classes-objects/", 20);
                    saveResource(topicIds.get("collections"), "The Collections Framework", "Overview of Java's built-in list, set and map implementations.",
                            "Documentation", "https://docs.oracle.com/javase/tutorial/collections/", 25);
                    saveResource(topicIds.get("exceptions"), "Exceptions", "How to raise, catch and design around exceptions.",
                            "Documentation", "https://docs.oracle.com/javase/tutorial/essential/exceptions/", 20);
                    saveResource(topicIds.get("threads"), "Concurrency", "An introduction to threads, synchronization and concurrency.",
                            "Documentation", "https://docs.oracle.com/javase/tutorial/essential/concurrency/", 35);
                });

        ensureSubject("JavaScript", "Build front-end logic with modern JavaScript fundamentals.",
                "https://images.unsplash.com/photo-1579468118864-1b9ea3c0db4a?auto=format&fit=crop&w=900&q=80",
                subjectId -> {
                    Map<String, Long> topicIds = new HashMap<>();
                    topicIds.put("syntax", saveTopic(subjectId, "JavaScript Syntax", "Variables, data types and operators", 1, "Beginner", 35, "None"));
                    topicIds.put("functions", saveTopic(subjectId, "Functions", "Reusable logic and scope", 2, "Beginner", 45, "JavaScript Syntax"));
                    topicIds.put("dom", saveTopic(subjectId, "DOM Manipulation", "Updating the page with events and elements", 3, "Intermediate", 50, "Functions"));
                    topicIds.put("async", saveTopic(subjectId, "Async JavaScript", "Promises, async/await and callbacks", 4, "Intermediate", 55, "DOM Manipulation"));

                    saveQuestion(subjectId, topicIds.get("syntax"), "Which keyword declares a block-scoped variable?",
                            List.of("let", "var", "const", "function"), 0,
                            "let creates a block-scoped variable and avoids accidental global leakage.", "Easy");
                    saveQuestion(subjectId, topicIds.get("functions"), "What is a function declaration primarily used for?",
                            List.of("Reusing logic", "Creating CSS selectors", "Handling database rows", "Defining JSON"), 0,
                            "Functions let you reuse blocks of logic across the app.", "Easy");
                    saveQuestion(subjectId, topicIds.get("dom"), "Which method adds an event listener to an element?",
                            List.of("addEventListener()", "attachListener()", "bindEvent()", "listen()"), 0,
                            "addEventListener() registers a callback for a DOM event.", "Medium");
                    saveQuestion(subjectId, topicIds.get("async"), "Which JavaScript feature waits for asynchronous work without blocking execution?",
                            List.of("async/await", "forEach", "switch", "Math.random"), 0,
                            "async/await makes asynchronous code easier to read and reason about.", "Medium");

                    saveResource(topicIds.get("syntax"), "JavaScript Guide", "Core language concepts and syntax basics.",
                            "Documentation", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide", 25);
                    saveResource(topicIds.get("functions"), "Functions", "Working with function declarations, expressions and closures.",
                            "Documentation", "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions", 20);
                    saveResource(topicIds.get("dom"), "DOM Introduction", "How to access and update document elements.",
                            "Documentation", "https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model/Introduction", 30);
                    saveResource(topicIds.get("async"), "Async JavaScript", "Promises and async/await in modern JavaScript.",
                            "Documentation", "https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Asynchronous", 35);
                });
    }

    private void ensureSubject(String name, String description, String image, Consumer<Long> seeder) {
        boolean exists = subjects.findAll().stream()
                .anyMatch(subject -> subject.getName() != null && subject.getName().equalsIgnoreCase(name));
        if (exists) return;

        Subject subject = new Subject();
        subject.setName(name);
        subject.setDescription(description);
        subject.setDifficulty("Beginner");
        subject.setImage(image);
        subject = subjects.save(subject);
        seeder.accept(subject.getId());
    }

    private Long saveTopic(Long subjectId, String name, String description, int order,
                            String difficulty, int estimatedMinutes, String prerequisites) {
        Topic topic = new Topic();
        topic.setSubjectId(subjectId);
        topic.setName(name);
        topic.setDescription(description);
        topic.setOrder(order);
        topic.setDifficulty(difficulty);
        topic.setEstimatedMinutes(estimatedMinutes);
        topic.setPrerequisites(prerequisites);
        return topics.save(topic).getId();
    }

    private void saveQuestion(Long subjectId, Long topicId, String questionText, List<String> options,
                               int correctAnswer, String explanation, String difficulty) {
        Question question = new Question();
        question.setSubjectId(subjectId);
        question.setTopicId(topicId);
        question.setQuestion(questionText);
        question.setOptions(options);
        question.setCorrectAnswer(correctAnswer);
        question.setExplanation(explanation);
        question.setDifficulty(difficulty);
        questions.save(question);
    }

    private void saveResource(Long topicId, String title, String description, String type, String url, int estimatedMinutes) {
        Resource resource = new Resource();
        resource.setTopicId(topicId);
        resource.setTitle(title);
        resource.setDescription(description);
        resource.setType(type);
        resource.setUrl(url);
        resource.setEstimatedMinutes(estimatedMinutes);
        resources.save(resource);
    }
}
