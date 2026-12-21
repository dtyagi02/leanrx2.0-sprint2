import { AlertCircle, CheckCircle2 } from 'lucide-react';

export function QuizAnswerReview({ reviews }) {
  return (
    <div className="answer-review">
      <h3>Answer review</h3>
      {reviews.map(({ question, result }, index) => {
        const options = question.options || [];
        const selectedAnswer = result.selectedAnswer;
        const correctAnswer = result.correctAnswer ?? question.correctAnswer;
        const isCorrect = Boolean(result.correct);
        const explanation = result.explanation || question.explanation;
        return (
          <article className={`review ${isCorrect ? 'correct' : 'incorrect'}`} key={question.id || index}>
            <strong>Question {index + 1}: {question.question}</strong>
            <p className="review-status">
              {isCorrect ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
              {isCorrect ? 'Correct' : 'Incorrect'}
            </p>
            <p><strong>Your answer:</strong> {selectedAnswer == null || selectedAnswer < 0 ? 'Not answered' : `${String.fromCharCode(65 + selectedAnswer)}. ${options[selectedAnswer] ?? 'Unavailable'}`}</p>
            <p><strong>Correct answer:</strong> {correctAnswer == null || correctAnswer < 0 ? 'Unavailable' : `${String.fromCharCode(65 + correctAnswer)}. ${options[correctAnswer] ?? 'Unavailable'}`}</p>
            {explanation && <p className="muted">{explanation}</p>}
          </article>
        );
      })}
    </div>
  );
}