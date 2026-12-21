// IMPORTANT: this array is intentionally empty.
//
// LearnX starts with exactly one seeded admin and zero real students.
// The admin UI must show honest empty states ("No students have joined
// LearnX yet") instead of fake numbers.
//
// devStudents below exists ONLY so the student app has something to render
// while you're building it locally. It is never merged into real app data
// and the admin side never reads from it.

export const students = [];

export const devStudents = [
  { id: 'dev-student', name: 'Dev Preview Student' },
];
