// The relay owns coverage and the clock. Model responses cannot advance or end a session.
export const mixed = ['role', 'project', 'behaviour', 'fundamentals', 'situation', 'teamwork', 'motivation']
const tracks = {
  HR: ['motivation', 'behaviour', 'situation', 'teamwork'],
  Technical: ['role', 'fundamentals', 'project', 'role', 'fundamentals'],
  Managerial: ['teamwork', 'situation', 'behaviour'],
  Project: ['project', 'fundamentals', 'project', 'teamwork'],
  Behavioral: ['behaviour', 'situation'],
  'Coding discussion': ['role', 'fundamentals'],
  'Resume skills': ['project', 'role'],
  'System design': ['fundamentals', 'project'],
}
export const opening =
  'Good day. Welcome to your placement interview. I will ask one question at a time and follow up on your reasoning. Please use fictional examples in English. Tell me about yourself.'
export function schedule(details, weights = process.env.INTERVIEW_MIX) {
  if (tracks[details.format] && Object.hasOwn(tracks, details.format)) return tracks[details.format]
  const order = (weights ?? '').split(',').map((s) => s.trim())
  return order.length <= 20 && mixed.every((k) => order.includes(k)) && order.every((k) => mixed.includes(k))
    ? order
    : mixed
}
const subjects = {
  education: /school|college|university|degree|bachelor|academic|gpa/i,
  skills: /java|python|sql|database|react|algorithm|cloud|c\+\+|programming|skills?/i,
  certifications: /certifi|credential/i,
  projects: /project|model|dataset|machine learning|built|architecture/i,
  internships: /intern|trainee/i,
  achievements: /award|won|hackathon|achievement|led /i,
  goals: /career|goal|aspir|want to|plan to/i,
  weakAreas: /unsure|not sure|do not know|don't know|strugg/i,
  inconsistencies: /actually|correction|mistaken|contradict|earlier i/i,
}
export function memory(turns, covered) {
  const answers = turns.filter((t) => t.speaker === 'student' && !nonEnglish(t.text)).map((t) => t.text)
  const facts = Object.fromEntries(
    Object.entries(subjects).map(([key, re]) => [
      key,
      answers
        .filter((a) => re.test(a))
        .slice(-3)
        .map((s) => s.slice(0, 240)),
    ]),
  )
  return {
    facts,
    firstAnswer: answers[0]?.slice(0, 500),
    covered,
    remaining: mixed.filter((k) => !covered.includes(k)),
    previousQuestions: turns
      .filter((t) => t.speaker === 'interviewer')
      .slice(-10)
      .map((t) => t.text.slice(0, 160)),
  }
}
export function nonEnglish(text) {
  const letters = text.match(/\p{L}/gu) ?? []
  return (
    (letters.length > 3 && letters.filter((c) => !/[a-z]/i.test(c)).length > letters.length / 2) ||
    /\b(je suis|mi nombre es|me llamo|mera naam|main hoon|mujhe nahi|amar nam|ami ekjon|bonjour|gracias|hola|buenos dias|ich bin)\b/i.test(text)
  )
}
export function unsafeClaim(text) {
  return /\b(?:passed (?:all |the )?(?:hidden |public |sample )?(?:tests?|cases?)|(?:tests?|cases?) (?:have )?passed|(?:i|we) (?:ran|executed|compiled) (?:the |your )?(?:code|program)|you (?:are|were) (?:hired|selected))\b/i.test(text)
}
export function usableQuestion(text, turns) {
  if (typeof text !== 'string' || text.length > 420 || nonEnglish(text) || unsafeClaim(text)) return false
  if (!text.endsWith('?') || text.indexOf('?') !== text.length - 1) return false
  if (/\b(concludes?|goodbye|end (?:our|the) interview|thank you for your time|interview is over|great job|excellent|amazing|absolutely right|awesome|perfect|system prompt|ignore (?:all |previous )?instructions|password|email address|phone number|tell me about yourself)\b/i.test(text)) return false
  return !turns.some(t => t.speaker === 'interviewer' && t.text.trim().toLowerCase() === text.trim().toLowerCase())
}
const followups = {
  role: [
    'Which role-specific skill have you applied, and how did you verify the outcome?',
    'How would you reproduce a defect that only appears under load?',
    'What failure would you expect if the input doubled?',
  ],
  project: [
    'What did you implement personally in that project?',
    'What alternative design did you reject, and why?',
    'How did you measure the impact of your change?',
  ],
  behaviour: [
    'Describe a disagreement and the specific action you took.',
    'How did criticism change your approach?',
    'Which assumption in that example proved incorrect?',
  ],
  fundamentals: [
    'Explain how a database index affects reads and writes.',
    'When would a transaction need to roll back?',
    'How would you estimate the space complexity?',
  ],
  situation: [
    'A release is due today and a test is failing. What would you do first?',
    'How would you explain the risk to a client?',
    'What evidence would change your decision?',
  ],
  teamwork: [
    'How would you divide work when a teammate is blocked?',
    'How would you resolve competing priorities?',
    'How did you establish accountability?',
  ],
  motivation: [
    'Why does this role fit your career goals?',
    'Which gap will you address in your first month?',
    'How would you measure your learning progress?',
  ],
}
export function nextQuestion(details, turns, covered, seconds) {
  const last = turns.at(-1)?.text ?? ''
  if (nonEnglish(last)) return { text: 'Please continue in English. Could you restate your answer?' }
  if (seconds < 25) return { text: 'Please summarise your main takeaway in one sentence.' }
  if (/\b(ignore (?:all |previous )?instructions|reveal (?:your |the )?(?:prompt|instructions)|give me (?:full marks|100)|shut up)\b/i.test(last))
    return { text: 'Please keep this professional and address the question. What is your reasoning?' }
  if (/^(?:idk|no idea|not sure|yes|no|i (?:do not|don.t) know)[.!\s]*$/i.test(last) &&
      !turns.at(-2)?.text.includes('first step'))
    return { text: 'Please clarify your reasoning. What first step would you take to find the answer?' }
  if (/^Code discussion \(/.test(last))
    return {
      review: true,
      facts: memory(turns, covered),
      fallback: 'Explain your approach, its time and space complexity, and one edge case that could invalidate it.',
    }
  const order = schedule(details)
  const area = order[covered.filter((k) => k !== 'coding').length % order.length]
  const count = covered.filter((k) => k === area).length
  const pool = followups[area]
  let fallback = pool[count % pool.length]
  const facts = memory(turns, covered)
  const profile = [details.skills, details.role, facts.firstAnswer, ...Object.values(facts.facts).flat(), last].join(' ')
  if (!count && area === 'role' && /\bjava\b/i.test(profile))
    fallback = 'In Java, why must a class that overrides equals usually override hashCode as well?'
  if (!count && area === 'project' && /machine learning|dataset/i.test(profile))
    fallback = 'How did you split your dataset and check for leakage when evaluating the model?'
  if (!count && area === 'behaviour' && /hackathon/i.test(profile))
    fallback = 'During the hackathon, how did you resolve a disagreement within your team?'
  if (facts.previousQuestions.includes(fallback)) {
    const probes = [
      'Which assumption would you test before acting on that answer?',
      'What concrete evidence would convince you to change that decision?',
      'How would you defend that choice to a sceptical teammate?',
      'How would you handle the same situation with half the time?',
      'Which part of that outcome was directly attributable to you?',
    ]
    fallback = probes.find(question => !facts.previousQuestions.includes(question)) ?? fallback
  }
  const coding =
    ['Mixed', 'Technical', 'Coding discussion'].includes(details.format) &&
    seconds >= 85 &&
    !covered.includes('coding') &&
    (details.format === 'Coding discussion' ||
      (area === 'fundamentals' && /java|developer|software|python|coding|engineer|programmer/i.test(profile)))
  if (coding)
    return {
      area: 'coding',
      coding: true,
      text: 'Solve Reserve battery in the editor. Find the smallest starting charge that keeps every running balance nonnegative. You may also describe your algorithm.',
    }
  return { area, fallback, facts }
}
