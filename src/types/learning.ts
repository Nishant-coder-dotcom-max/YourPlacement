export type Batch = { id: string; slug: string; title: string; description: string | null; category: string; is_published: boolean }
export type Topic = { id: string; slug: string; title: string; description: string | null; category: string }
export type Lesson = { id: string; slug: string; title: string; content: string | null; lesson_order: number; estimated_minutes: number | null }
export type PracticeQuestionOption = { key: string; text: string; order: number }
export type PracticeSampleTestCase = { input: string; expected_output: string; order: number }
export type PracticeQuestionType = 'mcq' | 'multiple_select' | 'numerical' | 'fill_in_blank' | 'coding' | 'essay' | 'email' | 'reading_comprehension'
export type PracticeQuestion = {
  id: string
  question_type: PracticeQuestionType
  difficulty: string
  statement: string
  instructions: string | null
  fill_blank_template: string | null
  estimated_minutes: number | null
  options: PracticeQuestionOption[]
  sample_test_cases: PracticeSampleTestCase[]
}
export type PracticeSubmission = { attempt_id: string; status: string; is_correct: boolean | null; score: number | null; submitted_at: string }
export type PracticeAttempt = PracticeSubmission & { question_id: string }
export type PracticeReview = { attempt_id: string; status: string; is_correct: boolean | null; score: number | null; feedback: string | null; review_feedback: string | null; explanation: string | null; solutions: unknown[] }
export type Company = { id: string; slug: string; name: string; overview: string | null; website_url: string | null }
export type CompanyRole = { id: string; title: string; hiring_year: number; drive_name: string | null; description: string | null }
export type RecruitmentStage = { id: string; title: string; description: string | null; stage_order: number; duration_minutes: number | null }
