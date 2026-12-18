export type InterviewRound = 'technical' | 'hr' | 'managerial' | 'mixed'

/** An opaque reference issued by a future private resume service. */
export type InterviewResume = { id: string }

export type InterviewRequest = {
  round: InterviewRound
  role: string
  companyId?: string
  resume?: InterviewResume
}

export type InterviewSession = {
  id: string
  request: InterviewRequest
  status: 'scheduled' | 'active' | 'completed' | 'failed'
  createdAt: string
}

export type InterviewTurn = {
  id: string
  speaker: 'interviewer' | 'student'
  text: string
  offsetMs: number
}

export type InterviewFeedback = {
  summary: string
  dimensions: { name: string; score: number; maxScore: number; notes: string }[]
  nextSteps: string[]
}

export type InterviewResult = {
  session: InterviewSession
  transcript: InterviewTurn[]
  feedback?: InterviewFeedback
}

/** Implementations receive the authenticated student from the session, never from a browser-supplied owner ID. */
export interface InterviewService {
  create(request: InterviewRequest, signal?: AbortSignal): Promise<InterviewSession>
  result(sessionId: string, signal?: AbortSignal): Promise<InterviewResult>
  list(cursor?: string, signal?: AbortSignal): Promise<{ sessions: InterviewSession[]; nextCursor?: string }>
}

export interface InterviewConversation {
  turns: AsyncIterable<InterviewTurn>
  sendAudio(frame: Uint8Array): Promise<void>
  finish(): Promise<void>
  close(): void
}
