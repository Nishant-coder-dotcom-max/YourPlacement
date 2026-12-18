type Field = {
  key: string
  label: string
  type?: 'text' | 'number' | 'boolean' | 'textarea' | 'json' | 'date' | 'url'
  required?: boolean
  choices?: string[]
  hint?: string
  initial?: string | number | boolean | object
}

export type Resource = {
  title: string
  table: string
  search: string
  columns: string[]
  fields: Field[]
  key?: string[]
}

const company: Field = { key: 'company_id', label: 'Company ID' }
const topic: Field = { key: 'topic_id', label: 'Topic ID' }
const batch: Field = { key: 'batch_id', label: 'Batch ID' }
const title: Field = { key: 'title', label: 'Title', required: true }
const description: Field = { key: 'description', label: 'Description', type: 'textarea' }
const slug: Field = { key: 'slug', label: 'Slug', required: true }
const category: Field = { key: 'category', label: 'Category', required: true }
const published: Field = { key: 'is_published', label: 'Published', type: 'boolean' }

export const questionResource: Resource = {
  title: 'Questions', table: 'questions', search: 'statement',
  columns: ['statement', 'question_type', 'difficulty', 'verification_status', 'is_published'],
  fields: [
    { key: 'statement', label: 'Question', type: 'textarea', required: true },
    { key: 'question_type', label: 'Type', choices: ['mcq', 'multiple_select', 'numerical', 'fill_in_blank', 'coding', 'essay', 'email', 'reading_comprehension'], initial: 'mcq' },
    { key: 'difficulty', label: 'Difficulty', choices: ['easy', 'medium', 'hard'], initial: 'medium' },
    { key: 'verification_status', label: 'Status', choices: ['draft', 'verified', 'archived'], initial: 'draft' },
    published, topic, company, { key: 'recruitment_stage_id', label: 'Recruitment round ID' },
    { key: 'marks', label: 'Marks', type: 'number', required: true, initial: 1 },
    { key: 'instructions', label: 'Instructions', type: 'textarea' },
    { key: 'fill_blank_template', label: 'Fill-in-the-blank template', type: 'textarea' },
    { key: 'explanation', label: 'Explanation', type: 'textarea' },
    { key: 'options', label: 'Options', type: 'json', initial: [], hint: '[{"option_key":"A","option_text":"Example"}]' },
    { key: 'test_cases', label: 'Coding test cases', type: 'json', initial: [], hint: '[{"input":"1","expected_output":"2","is_sample":true}]' },
    { key: 'answer_config', label: 'Answer key', type: 'json', hint: 'MCQ {"option_key":"A"}. Multiple select {"option_keys":["A","B"]}. Numerical {"answer":10,"tolerance":0}. Fill in the blank {"accepted_values":["answer"],"case_sensitive":false}.' },
  ],
}

export const companies: Resource[] = [
  {
    title: 'Companies', table: 'companies', search: 'name', columns: ['name', 'slug', 'is_published'],
    fields: [
      { key: 'name', label: 'Name', required: true }, slug, published,
      { key: 'overview', label: 'Overview and preparation material', type: 'textarea' },
      { key: 'website_url', label: 'Website', type: 'url' },
      { key: 'eligibility', label: 'Eligibility', type: 'textarea' },
      { key: 'placement_pattern', label: 'Placement pattern', type: 'textarea' },
    ],
  },
  {
    title: 'Company roles', table: 'company_roles', search: 'title', columns: ['title', 'hiring_year', 'company_id', 'is_published'],
    fields: [{ ...company, required: true }, title, description, { key: 'hiring_year', label: 'Hiring year', type: 'number', required: true }, { key: 'drive_name', label: 'Drive name' }, published],
  },
  {
    title: 'Recruitment rounds', table: 'recruitment_stages', search: 'title', columns: ['title', 'stage_order', 'company_role_id'],
    fields: [{ key: 'company_role_id', label: 'Company role ID', required: true }, title, description,
      { key: 'stage_order', label: 'Round order', type: 'number', required: true }, { key: 'duration_minutes', label: 'Duration in minutes', type: 'number' }],
  },
]

export const batches: Resource[] = [
  {
    title: 'Batches', table: 'batches', search: 'title', columns: ['title', 'category', 'is_published'],
    fields: [title, slug, category, description, published],
  },
  {
    title: 'Topics', table: 'topics', search: 'title', columns: ['title', 'category', 'is_published'],
    fields: [title, slug, category, description, published],
  },
  {
    title: 'Batch topics', table: 'batch_topics', search: '', key: ['batch_id', 'topic_id'], columns: ['batch_id', 'topic_id', 'topic_order'],
    fields: [{ ...batch, required: true }, { ...topic, required: true }, { key: 'topic_order', label: 'Topic order', type: 'number', required: true }],
  },
  {
    title: 'Lessons', table: 'lessons', search: 'title', columns: ['title', 'topic_id', 'lesson_order', 'is_published'],
    fields: [{ ...topic, required: true }, title, slug, published, { key: 'lesson_order', label: 'Lesson order', type: 'number', required: true },
      { key: 'estimated_minutes', label: 'Estimated minutes', type: 'number' }, { key: 'content', label: 'Lesson content', type: 'textarea' }],
  },
]

export const assessments: Resource = {
  title: 'Mock assessments', table: 'mock_assessments', search: 'title', columns: ['title', 'duration_minutes', 'is_published', 'batch_id'],
  fields: [title, batch, company, published,
    { key: 'duration_minutes', label: 'Duration in minutes', type: 'number', required: true, initial: 30 },
    { key: 'negative_marks', label: 'Penalty for a wrong answer', type: 'number', required: true, initial: 0 },
    { key: 'starts_at', label: 'Opens at (local time)', type: 'date' },
    { key: 'ends_at', label: 'Closes at (local time)', type: 'date' },
    { key: 'sections', label: 'Sections and ordered questions', type: 'json', required: true, initial: [], hint: '[{"title":"Aptitude","question_ids":["verified MCQ ID"]}]' },
  ],
}
