import { useEffect, useState } from 'react'
import { BookOpen, CheckCircle2 } from 'lucide-react'
import { Link, useSearchParams, useParams } from 'react-router-dom'
import { EmptyState } from '../components/dashboard/EmptyState'
import { ProgressBar } from '../components/dashboard/ProgressBar'
import { useAuth } from '../features/auth/useAuth'
import { supabase } from '../lib/supabase'
import type { Batch, Topic } from '../types/learning'
import { ErrorMessage, Loading, PageShell } from './BatchesPage'
type BatchTopic = {
  curriculum_categories?: { title: string } | null
  topic_order: number
  topics: Topic | Topic[] | null
}
const firstTopic = (item: BatchTopic) => (Array.isArray(item.topics) ? item.topics[0] : item.topics)
export function BatchDetailPage() {
  const [params,setParams]=useSearchParams()
  const category=params.get('category')??''
  const setCategory=(value:string)=>{if(value)params.set('category',value);else params.delete('category');setParams(params,{replace:true})}
  const { batchId } = useParams()
  const { session } = useAuth()
  const [batch, setBatch] = useState<Batch | null>(null)
  const [topics, setTopics] = useState<BatchTopic[]>([])
  const [progress, setProgress] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!supabase || !session || !batchId) return
    const client = supabase
    Promise.all([
      client
        .from('batches')
        .select('id, slug, title, description, category, is_published')
        .eq('id', batchId)
        .eq('is_published', true)
        .maybeSingle(),
      client
        .from('batch_topics')
        .select('topic_order, curriculum_categories(title), topics(id, slug, title, description, category)')
        .eq('batch_id', batchId)
        .order('topic_order'),
      client
        .from('enrollments')
        .select('progress_percent')
        .eq('student_id', session.user.id)
        .eq('batch_id', batchId)
        .maybeSingle(),
    ]).then(([batchResult, topicResult, enrollmentResult]) => {
      setBatch(batchResult.data as Batch | null)
      setTopics((topicResult.data ?? []) as unknown as BatchTopic[])
      setProgress(Number(enrollmentResult.data?.progress_percent ?? 0))
      setError(batchResult.error?.message ?? topicResult.error?.message ?? enrollmentResult.error?.message ?? null)
      setLoading(false)
    })
  }, [batchId, session])
  return (
    <PageShell
      eyebrow="PREPARATION BATCH"
      title={batch?.title || 'Batch details'}
      description={batch?.description || 'Review topics and lessons in this batch.'}
    >
      {error && <ErrorMessage message={error} />}
      {loading ? (
        <Loading />
      ) : !batch ? (
        <EmptyState>This batch is unavailable or has not been published.</EmptyState>
      ) : (
        <>
          <Link
            className="mb-4 inline-block text-sm font-semibold text-brand underline"
            to={`/assessments?batch=${batch.id}`}
          >
            Batch mock assessments
          </Link>
          <div className="rounded-xl border bg-white p-5">
            <div className="flex justify-between gap-4">
              <p className="font-semibold text-ink">Your batch progress</p>
              <p className="text-sm text-muted">{Math.round(progress)}%</p>
            </div>
            <div className="mt-3">
              <ProgressBar value={progress} />
            </div>
          </div>
          {batch.slug === 'coding' && (
            <Link className="block mt-4 font-semibold text-brand" to="/arena">
              Write and run code in Coding Arena →
            </Link>
          )}
          {batch.slug === 'communication' && (
            <Link className="block mt-4 font-semibold text-brand" to="/studio">
              Open Communication Studio →
            </Link>
          )}
          <label className="mt-6 block text-sm font-semibold">
            Topic category{' '}
            <select
              className="block mt-2 max-w-full rounded-xl bg-white border p-3"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All topics</option>
              {[...new Set(topics.map((t) => t.curriculum_categories?.title ?? 'More topics'))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <div className="mt-5 space-y-3">
            {topics.length === 0 ? (
              <EmptyState>Topics will appear when this batch content is published.</EmptyState>
            ) : (
              topics
                .filter((t) => !category || (t.curriculum_categories?.title ?? 'More topics') === category)
                .map((item) => {
                  const topic = firstTopic(item)
                  return (
                    topic && (
                      <Link
                        key={topic.id}
                        to={`/batches/${batch.id}/topics/${topic.id}${category?'?category='+encodeURIComponent(category):''}`} state={{batchName:batch.title}}
                        className="flex items-center gap-4 rounded-xl border bg-white p-5 transition hover:border-blue-200 hover:shadow-sm"
                      >
                        <span className="grid size-9 place-items-center rounded-lg bg-blue-50 text-brand">
                          <BookOpen size={18} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-ink">
                            {item.topic_order}. {topic.title}
                          </p>
                          <p className="mt-1 text-sm text-muted">
                            {item.curriculum_categories?.title || topic.description || 'Topic learning materials'}
                          </p>
                        </div>
                        <CheckCircle2 className="text-slate-300" size={20} />
                      </Link>
                    )
                  )
                })
            )}
          </div>
        </>
      )}
    </PageShell>
  )
}
