type Field = {
  key: string
  label: string
  type?: 'text' | 'number' | 'boolean' | 'textarea' | 'json' | 'date' | 'url'
  required?: boolean
  choices?: string[]
  hint?: string
  initial?: string | number | boolean | object
  lookup?: string
}

export type Resource = {
  title: string
  table: string
  search: string
  columns: string[]
  fields: Field[]
  key?: string[]
}

const company: Field = { key: 'company_id', label: 'Company', lookup: 'companies' }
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
    published, topic, company, { key: 'recruitment_stage_id', label: 'Recruitment round', lookup: 'recruitment_stages' },
    { key: 'marks', label: 'Marks', type: 'number', required: true, initial: 1 },
    { key: 'instructions', label: 'Instructions', type: 'textarea', hint: 'Text or studio: followed by JSON with code, passage, bars, pie, line, table or figures.' },
    { key: 'fill_blank_template', label: 'Fill-in-the-blank template', type: 'textarea' },
    { key: 'explanation', label: 'Explanation', type: 'textarea' },
    { key: 'options', label: 'Options', type: 'json', initial: [], hint: '[{"option_key":"A","option_text":"Example"}]' },
    { key: 'test_cases', label: 'Coding test cases', type: 'json', initial: [], hint: '[{"input":"1","expected_output":"2","is_sample":true}]' },
    { key: 'answer_config', label: 'Answer key', type: 'json', hint: 'MCQ {"option_key":"A"}. Multiple select {"option_keys":["A","B"]}. Numerical {"answer":10,"tolerance":0}. Fill in the blank {"accepted_values":["answer"],"case_sensitive":false}.' },
  ],
}

export const companies: Resource[] = [
  {
    title: 'Companies', table: 'companies', search: 'name', columns: ['name', 'slug', 'is_published', 'archived_at'],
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
    fields: [{ ...company, required: true }, title, description,
      {key:'source_url',label:'Employer or campus evidence (HTTPS)',type:'url'},
      {key:'verified_on',label:'Last checked',type:'date'},
      {key:'evidence',label:'Evidence status',choices:['Practice only','Verified 2027 campus','Historical','Role dependent','Awaiting confirmation'],initial:'Practice only'},
      {key:'evidence_note',label:'Scope, program, campus and verified facts',type:'textarea'}, { key: 'required_skills', label: 'Required skills', type: 'textarea' },
      { key: 'eligibility', label: 'Eligibility', type: 'textarea' },
      { key: 'hiring_year', label: 'Reference year', type: 'number', required: true }, { key: 'drive_name', label: 'Preparation track' }, published],
  },
  {
    title: 'Recruitment rounds', table: 'recruitment_stages', search: 'title', columns: ['title', 'stage_order', 'company_role_id'],
    fields: [{ key: 'company_role_id', label: 'Company and role', lookup: 'company_roles', required: true }, title, description,
      {key:'module',label:'Activity',choices:['auto','topic','arena','studio','mock','interview','soon'],initial:'auto'},
      {key:'priority',label:'Preparation priority',initial:'Core'},
      {key:'question_count',label:'Confirmed question count',type:'number'},
      { key: 'round_type', label: 'Round category', choices: ['aptitude','reasoning','communication','coding','technical','hr','managerial','other'], initial: 'other' },
      { key: 'stage_order', label: 'Round order', type: 'number', required: true }, { key: 'duration_minutes', label: 'Duration in minutes', type: 'number' },
      { ...published, initial: true }],
  },
  {
    title: 'Round preparation topics', table: 'recruitment_stage_topics', search: '', columns: ['recruitment_stage_id', 'batch_id', 'topic_id'],
    fields: [
      { key: 'recruitment_stage_id', label: 'Recruitment round', lookup: 'recruitment_stages', required: true },
      { ...batch, label: 'Preparation batch', lookup: 'batches', required: true },
      { ...topic, label: 'Preparation topic', lookup: 'topics', required: true },
    ],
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
    title: 'Topic categories', table: 'curriculum_categories', search: 'title', columns: ['title'], fields: [title],
  },
  {
    title: 'Batch topics', table: 'batch_topics', search: '', key: ['batch_id', 'topic_id'], columns: ['batch_id', 'topic_id', 'topic_order'],
    fields: [{ ...batch, lookup: 'batches', required: true }, { ...topic, lookup: 'topics', required: true }, { key:'category_id', label:'Topic category', lookup:'curriculum_categories' }, { key: 'topic_order', label: 'Topic order', type: 'number', required: true }],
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
