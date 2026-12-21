import { env } from '../config/env.js';
import { questionRepository } from '../modules/questions/question.repository.js';
import { resourceRepository } from '../modules/resources/resource.repository.js';
import { subjectRepository } from '../modules/subjects/subject.repository.js';
import { topicRepository } from '../modules/topics/topic.repository.js';
import { allocateTransitionalMongoId } from '../utils/pgRepositoryUtils.js';
import { withPgTransaction } from '../utils/postgresTransaction.js';

const STARTER_CURRICULUM = [
  {
    name: 'Java Programming',
    description: 'Build a durable foundation in object-oriented Java.',
    difficulty: 'Beginner',
    image: 'https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=900&q=80',
    topics: [
      {
        key: 'basics',
        name: 'Java Basics',
        description: 'Syntax, variables and control flow',
        order: 1,
        difficulty: 'Beginner',
        estimatedMinutes: 40,
        prerequisites: 'None',
        questions: [
          {
            question: 'Which keyword declares a Java class?',
            options: ['class', 'object', 'define', 'new'],
            correctAnswer: 0,
            explanation: 'Every Java class begins with the class keyword.',
            difficulty: 'Easy',
          },
        ],
        resources: [
          {
            title: 'The Java Tutorials',
            description: 'Official Java learning material covering language fundamentals.',
            type: 'Documentation',
            url: 'https://docs.oracle.com/javase/tutorial/',
            estimatedMinutes: 30,
          },
        ],
      },
      {
        key: 'oop',
        name: 'Object-Oriented Programming',
        description: 'Classes, objects and encapsulation',
        order: 2,
        difficulty: 'Beginner',
        estimatedMinutes: 55,
        prerequisites: 'Java Basics',
        questions: [
          {
            question: 'Which principle bundles data and behavior together?',
            options: ['Encapsulation', 'Inheritance', 'Compilation', 'Iteration'],
            correctAnswer: 0,
            explanation: 'Encapsulation keeps related data and methods together.',
            difficulty: 'Medium',
          },
          {
            question: "Which principle lets a subclass reuse a parent class's code?",
            options: ['Inheritance', 'Polymorphism', 'Abstraction', 'Overloading'],
            correctAnswer: 0,
            explanation: 'Inheritance lets one class acquire the fields and methods of another.',
            difficulty: 'Medium',
          },
        ],
        resources: [
          {
            title: 'Classes and Objects in Java',
            description: 'A concise introduction to classes, objects and encapsulation.',
            type: 'Article',
            url: 'https://dev.java/learn/classes-objects/',
            estimatedMinutes: 20,
          },
        ],
      },
      {
        key: 'collections',
        name: 'Collections',
        description: 'Lists, maps and iteration',
        order: 3,
        difficulty: 'Intermediate',
        estimatedMinutes: 50,
        prerequisites: 'Object-Oriented Programming',
        questions: [
          {
            question: 'Which collection preserves insertion order?',
            options: ['ArrayList', 'HashSet', 'TreeSet', 'HashMap'],
            correctAnswer: 0,
            explanation: 'ArrayList keeps elements in the order they were added.',
            difficulty: 'Medium',
          },
        ],
        resources: [
          {
            title: 'The Collections Framework',
            description: "Overview of Java's built-in list, set and map implementations.",
            type: 'Documentation',
            url: 'https://docs.oracle.com/javase/tutorial/collections/',
            estimatedMinutes: 25,
          },
        ],
      },
      {
        key: 'exceptions',
        name: 'Exception Handling',
        description: 'Design resilient, predictable code',
        order: 4,
        difficulty: 'Intermediate',
        estimatedMinutes: 35,
        prerequisites: 'Collections',
        questions: [
          {
            question: 'Which block always runs after try/catch, error or not?',
            options: ['finally', 'throw', 'static', 'package'],
            correctAnswer: 0,
            explanation: 'finally is used for cleanup and always runs after try/catch.',
            difficulty: 'Easy',
          },
        ],
        resources: [
          {
            title: 'Exceptions',
            description: 'How to raise, catch and design around exceptions.',
            type: 'Documentation',
            url: 'https://docs.oracle.com/javase/tutorial/essential/exceptions/',
            estimatedMinutes: 20,
          },
        ],
      },
      {
        key: 'threads',
        name: 'Multithreading',
        description: 'Work with concurrent code safely',
        order: 5,
        difficulty: 'Advanced',
        estimatedMinutes: 60,
        prerequisites: 'Exception Handling',
        questions: [
          {
            question: 'Which method actually starts a new Java thread?',
            options: ['start()', 'runNow()', 'begin()', 'execute()'],
            correctAnswer: 0,
            explanation: 'start() creates a new thread of execution and then calls run().',
            difficulty: 'Hard',
          },
        ],
        resources: [
          {
            title: 'Concurrency',
            description: 'An introduction to threads, synchronization and concurrency.',
            type: 'Documentation',
            url: 'https://docs.oracle.com/javase/tutorial/essential/concurrency/',
            estimatedMinutes: 35,
          },
        ],
      },
    ],
  },
  {
    name: 'JavaScript',
    description: 'Build front-end logic with modern JavaScript fundamentals.',
    difficulty: 'Beginner',
    image: 'https://images.unsplash.com/photo-1579468118864-1b9ea3c0db4a?auto=format&fit=crop&w=900&q=80',
    topics: [
      {
        name: 'JavaScript Syntax',
        description: 'Variables, data types and operators',
        order: 1,
        difficulty: 'Beginner',
        estimatedMinutes: 35,
        prerequisites: 'None',
        questions: [
          {
            question: 'Which keyword declares a block-scoped variable?',
            options: ['let', 'var', 'const', 'function'],
            correctAnswer: 0,
            explanation: 'let creates a block-scoped variable and avoids accidental global leakage.',
            difficulty: 'Easy',
          },
        ],
        resources: [
          {
            title: 'JavaScript Guide',
            description: 'Core language concepts and syntax basics.',
            type: 'Documentation',
            url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide',
            estimatedMinutes: 25,
          },
        ],
      },
      {
        name: 'Functions',
        description: 'Reusable logic and scope',
        order: 2,
        difficulty: 'Beginner',
        estimatedMinutes: 45,
        prerequisites: 'JavaScript Syntax',
        questions: [
          {
            question: 'What is a function declaration primarily used for?',
            options: ['Reusing logic', 'Creating CSS selectors', 'Handling database rows', 'Defining JSON'],
            correctAnswer: 0,
            explanation: 'Functions let you reuse blocks of logic across the app.',
            difficulty: 'Easy',
          },
        ],
        resources: [
          {
            title: 'Functions',
            description: 'Working with function declarations, expressions and closures.',
            type: 'Documentation',
            url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions',
            estimatedMinutes: 20,
          },
        ],
      },
      {
        name: 'DOM Manipulation',
        description: 'Updating the page with events and elements',
        order: 3,
        difficulty: 'Intermediate',
        estimatedMinutes: 50,
        prerequisites: 'Functions',
        questions: [
          {
            question: 'Which method adds an event listener to an element?',
            options: ['addEventListener()', 'attachListener()', 'bindEvent()', 'listen()'],
            correctAnswer: 0,
            explanation: 'addEventListener() registers a callback for a DOM event.',
            difficulty: 'Medium',
          },
        ],
        resources: [
          {
            title: 'DOM Introduction',
            description: 'How to access and update document elements.',
            type: 'Documentation',
            url: 'https://developer.mozilla.org/en-US/docs/Web/API/Document_Object_Model/Introduction',
            estimatedMinutes: 30,
          },
        ],
      },
      {
        name: 'Async JavaScript',
        description: 'Promises, async/await and callbacks',
        order: 4,
        difficulty: 'Intermediate',
        estimatedMinutes: 55,
        prerequisites: 'DOM Manipulation',
        questions: [
          {
            question: 'Which JavaScript feature waits for asynchronous work without blocking execution?',
            options: ['async/await', 'forEach', 'switch', 'Math.random'],
            correctAnswer: 0,
            explanation: 'async/await makes asynchronous code easier to read and reason about.',
            difficulty: 'Medium',
          },
        ],
        resources: [
          {
            title: 'Async JavaScript',
            description: 'Promises and async/await in modern JavaScript.',
            type: 'Documentation',
            url: 'https://developer.mozilla.org/en-US/docs/Learn/JavaScript/Asynchronous',
            estimatedMinutes: 35,
          },
        ],
      },
    ],
  },
];

/**
 * Idempotently seeds starter curriculum subjects if missing by name, without
 * modifying any existing admin-authored curriculum data.
 */
export async function seedCurriculum(options = {}) {
  const enabled = options.enabled ?? env.shouldSeedDemoAccounts;
  if (!enabled) {
    return { skipped: true, createdSubjects: [] };
  }

  const createdSubjects = [];

  for (const subjectData of STARTER_CURRICULUM) {
    const existing = await subjectRepository.findByNameCaseInsensitive(subjectData.name);
    if (existing) continue;

    await withPgTransaction(async (client) => {
      const subject = await subjectRepository.createSubject(
        {
          name: subjectData.name,
          description: subjectData.description,
          difficulty: subjectData.difficulty,
          image: subjectData.image,
          legacyMongoId: allocateTransitionalMongoId(),
        },
        { executor: client }
      );
      createdSubjects.push(subject.name);

      for (const topicData of subjectData.topics) {
        const topic = await topicRepository.createTopic(
          {
            subjectId: subject.id,
            name: topicData.name,
            description: topicData.description,
            order: topicData.order,
            difficulty: topicData.difficulty,
            estimatedMinutes: topicData.estimatedMinutes,
            prerequisites: topicData.prerequisites,
            legacyMongoId: allocateTransitionalMongoId(),
          },
          { executor: client }
        );

        for (const q of topicData.questions) {
          await questionRepository.createQuestion(
            {
              subjectId: subject.id,
              topicId: topic.id,
              ...q,
              legacyMongoId: allocateTransitionalMongoId(),
            },
            { executor: client }
          );
        }

        for (const r of topicData.resources) {
          await resourceRepository.createResource(
            {
              topicId: topic.id,
              ...r,
              legacyMongoId: allocateTransitionalMongoId(),
            },
            { executor: client }
          );
        }
      }
    });
  }

  return { skipped: false, createdSubjects };
}
