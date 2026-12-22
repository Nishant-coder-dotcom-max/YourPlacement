import type { Resource } from './resources'
const publish = { key: 'is_published', label: 'Published', type: 'boolean' } as const
const title = { key: 'title', label: 'Title', required: true }
const pack = { key: 'package_id', label: 'Package', lookup: 'packages', required: true }
const expires = { key: 'expires', label: 'Expires', type: 'date', required: true } as const
export const studioResources: Resource[] = [
  {
    title: 'Communication questions',
    table: 'studio_questions',
    columns: ['prompt', 'kind', 'difficulty', 'is_published'],
    search: 'prompt',
    fields: [
      {
        key: 'kind',
        label: 'Section',
        choices: [
          'read',
          'repeat',
          'short',
          'jumble',
          'story',
          'open',
          'grammar',
          'reading',
          'listening',
          'situation',
          'email',
        ],
      },
      { key: 'difficulty', label: 'Level', choices: ['easy', 'medium', 'hard'] },
      { key: 'asset_id', label: 'Private PNG or WAV', lookup: 'studio_assets' },
      { key: 'material_id', label: 'Shared material', lookup: 'studio_material' },
      { key: 'prompt', label: 'Prompt', type: 'textarea', required: true },
      { key: 'audio', label: 'Spoken prompt', type: 'textarea' },
      {
        key: 'choices',
        label: 'Choices',
        type: 'json',
        initial: [],
        hint: 'List of strings for objective questions.',
      },
      {
        key: 'answers',
        label: 'Accepted answers or keywords',
        type: 'json',
        initial: [],
        hint: 'One exact choice for objective questions.',
      },
      { key: 'explanation', label: 'Explanation', type: 'textarea', required: true },
      { key: 'prep', label: 'Preparation seconds', type: 'number', initial: 5 },
      { key: 'seconds', label: 'Response seconds', type: 'number', initial: 30 },
      publish,
    ],
  },
  {
    title: 'Passages and audio',
    table: 'studio_material',
    columns: ['title', 'passage', 'audio'],
    search: 'title',
    fields: [
      title,
      { key: 'passage', label: 'Passage', type: 'textarea' },
      { key: 'audio', label: 'Narration text', type: 'textarea' },
    ],
  },
  {
    title: 'Assessment presets',
    table: 'studio_presets',
    columns: ['title', 'plays', 'is_published'],
    search: 'title',
    fields: [
      title,
      { key: 'company_id', label: 'Company', lookup: 'companies' },
      {
        key: 'sections',
        label: 'Ordered section types',
        type: 'json',
        initial: ['read', 'repeat', 'email'],
        hint: 'Use section names or group: followed by a shared material ID for reading or listening.',
      },
      { key: 'plays', label: 'Audio plays', type: 'number', initial: 1 },
      {
        key: 'evidence_url',
        label: 'Reviewed recruitment source (HTTPS, blank for simulations)',
        type: 'url',
      },
      publish,
    ],
  },
]
export const commerce: Resource[] = [
  {
    title: 'Access mode',
    table: 'platform_config',
    columns: ['mode', 'retention_days'],
    search: '',
    fields: [
      { key: 'mode', label: 'Mode', choices: ['free_launch', 'freemium', 'maintenance'] },
      { key: 'retention_days', label: 'Studio retention days', type: 'number' },
    ],
  },
  {
    title: 'Features and limits',
    table: 'feature_limits',
    columns: ['feature', 'free_limit', 'maintenance'],
    search: 'feature',
    fields: [
      {
        key: 'free_limit',
        label: 'Limited sample count, Studio starts per day or AI starts per week',
        type: 'number',
      },
      {
        key: 'trial_minutes',
        label: 'AI trial minutes (interview only)',
        choices: ['5', '10', '15', '20', '30', '45', '60'],
      },
      { key: 'maintenance', label: 'Pause this feature', type: 'boolean' },
    ],
  },
  {
    title: 'Selected samples',
    table: 'access_samples',
    columns: ['feature', 'resource'],
    search: 'feature',
    fields: [
      {
        key: 'feature',
        label: 'Feature',
        choices: ['aptitude', 'programming', 'technical', 'communication', 'company', 'mock', 'arena'],
      },
      { key: 'resource', label: 'Published record ID', required: true },
    ],
  },
  {
    title: 'Packages',
    table: 'packages',
    columns: ['title', 'days', 'paise', 'is_published'],
    search: 'title',
    fields: [
      title,
      { key: 'code', label: 'Unique code', required: true },
      { key: 'description', label: 'Description', type: 'textarea' },
      { key: 'display_order', label: 'Display order', type: 'number', initial: 50 },
      { key: 'recommended', label: 'Recommended', type: 'boolean' },
      { key: 'enrollment_open', label: 'Open enrollment', type: 'boolean', initial: true },
      { key: 'upgrades', label: 'Allow upgrades into this plan', type: 'boolean', initial: true },
      { key: 'renewable', label: 'Allow manual renewal after expiry', type: 'boolean', initial: true },
      {
        key: 'launch_paise',
        label: 'Launch price in paise (nonzero blocks checkout)',
        type: 'number',
        initial: 0,
      },
      {
        key: 'launch_days',
        label: 'Launch validity in days (Starter is permanent)',
        type: 'number',
        initial: 30,
      },
      { key: 'days', label: 'Validity in days', type: 'number', initial: 30 },
      { key: 'paise', label: 'Future INR price in paise', type: 'number', required: true },
      publish,
    ],
  },
  {
    title: 'Student memberships & complimentary grants',
    table: 'memberships',
    columns: ['source', 'student_id', 'package_id', 'expires', 'revoked'],
    search: 'source',
    fields: [pack, { key: 'student_id', label: 'Student ID', required: true }],
  },
  {
    title: 'Coupons',
    table: 'coupons',
    columns: ['code', 'uses', 'expires'],
    search: 'code',
    fields: [
      pack,
      { key: 'code', label: 'Code (at least 8 characters)', required: true },
      { key: 'uses', label: 'Remaining redemptions', type: 'number', initial: 1 },
      expires,
    ],
  },
]
