export type Enrollment = { id: string; batch_id: string; progress_percent: number; enrolled_at: string; batches: { id: string; title: string; category: string } | null }
export type CodingSubmission = { id: string; status: string; submitted_at: string }
export type AssessmentAttempt = { id: string; assessment_title: string; score: number | null; max_score: number; completed_at: string }
export type TopicProgress = { id: string; topic_name: string; mastery_percent: number; updated_at: string }
export type UpcomingAssessment = { id: string; title: string; starts_at: string; duration_minutes: number | null }
export type StudentActivity = { id: string; activity_type: string; detail: string; occurred_at: string }
