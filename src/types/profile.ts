export type Profile = {
  id: string
  full_name: string | null
  email: string | null
  college: string | null
  degree: string | null
  branch: string | null
  graduation_year: number | null
  programming_language: string | null
  preferred_companies: string[]
  preparation_level: string | null
  updated_at: string
}

export type ProfileInput = Omit<Profile, 'id' | 'updated_at'>
