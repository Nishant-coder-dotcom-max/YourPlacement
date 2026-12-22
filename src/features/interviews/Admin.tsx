import { useEffect,useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Button } from '../../components/ui/Button'

type Settings={enabled:boolean;voice:boolean;minutes:number;daily:number;capacity:number;project_daily:number;guidance:string}
export function InterviewAdmin(){
  const [config,set]=useState<Settings>()
  const [metrics,stats]=useState<Record<string,number>>({})
  const [message,say]=useState('Loading limits…')
  useEffect(()=>{
    if(!supabase)return
    void Promise.all([supabase.from('interview_limits').select('*').single(),supabase.rpc('interview_statistics')]).then(([a,b])=>{
      if(a.error||b.error)return say('Check the interview migration and administrator permissions.')
      set(a.data);stats(b.data);say('')
    })
  },[])
  return <section className="max-w-3xl space-y-5">
    <h1 className="text-3xl font-bold">AI interviews</h1>
    <p>Adult pilot only · Gemini 4 Live and 3.1 Flash-Lite · Free project required. Eligibility and secrets stay on the server. Changes apply to new sessions.</p>
    <div className="flex flex-wrap gap-4">{Object.entries(metrics).map(([k,n])=><p className="rounded-xl border bg-white p-4" key={k}>{k} today (UTC) <strong>{n}</strong></p>)}</div>
    {config && <form className="grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2" onSubmit={async e=>{
      e.preventDefault()
      const data=new FormData(e.currentTarget)
      const {error}=await supabase!.from('interview_limits').update({enabled:data.has('enabled'),voice:data.has('voice'),minutes:Number(data.get('minutes')),daily:Number(data.get('daily')),capacity:Number(data.get('capacity')),project_daily:Number(data.get('project_daily')),guidance:data.get('guidance')}).eq('id',1).select('id').single()
      say(error?'Could not save limits.':'Saved interview settings.')
    }}>
      <label><input type="checkbox" name="enabled" defaultChecked={config.enabled}/> Enable interviews</label>
      <label><input type="checkbox" name="voice" defaultChecked={config.voice}/> Allow native audio</label>
      <label>Maximum minutes (voice up to 10)<select name="minutes" defaultValue={config.minutes} className="block w-full rounded border p-2">{[5,10,15,20,30,45,60].map(v=><option key={v}>{v}</option>)}</select></label>
      {(['daily','capacity','project_daily'] as const).map((key,i)=><label key={key}>{['Daily starts per student','Concurrent interviews','Daily starts for project'][i]}<input required name={key} className="block w-full rounded border p-2" type="number" min={1} max={[5,4,50][i]} defaultValue={config[key]}/></label>)}
      <label className="sm:col-span-2">Interview priorities (shared with Gemini, omit private information)<textarea name="guidance" maxLength={600} className="block w-full rounded border p-2" defaultValue={config.guidance}/></label>
      <Button>Save limits</Button>
    </form>}
    <p role="status">{message}</p>
  </section>
}
