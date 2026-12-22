export async function microphone(device:string, send:(audio:ArrayBuffer)=>void, activity:(value:number,output:boolean)=>void, lost:()=>void){
  const ctx=new AudioContext({sampleRate:16000})
  let stream:MediaStream|undefined
  const sources=new Set<AudioBufferSourceNode>()
  let next=0, muted=false
  function clear(){
    for(const source of sources) source.stop()
    sources.clear()
    next=0
    activity(0,false)
  }
  function close(){
    stream?.getTracks().forEach(track=>track.stop())
    clear()
    void ctx.close()
  }
  try {
    await ctx.resume()
    await ctx.audioWorklet.addModule('/interview-pcm.js')
    stream=await navigator.mediaDevices.getUserMedia({audio:{deviceId:device?{exact:device}:undefined,echoCancellation:true,noiseSuppression:true,channelCount:1}})
    for (const track of stream.getAudioTracks()) track.addEventListener('ended', () => {
      muted = true
      activity(0, false)
      lost()
    }, { once: true })
    const input=ctx.createMediaStreamSource(stream)
    const recorder=new AudioWorkletNode(ctx,'interview-pcm')
    const gain=ctx.createGain()
    gain.connect(ctx.destination)
    input.connect(recorder)
    recorder.connect(ctx.destination)
    const level=(data:Int16Array)=>Math.min(1,Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length)/5000)
    recorder.port.onmessage=({data})=>{
      if(!muted && ctx.state==='running'){
        send(data)
        if(!sources.size) activity(level(new Int16Array(data)),false)
      }
    }
    return {
      close,clear,
      volume(value:number){gain.gain.value=value},
      mute(value:boolean){
        muted=value
        stream?.getAudioTracks().forEach(track=>{track.enabled=!value})
        if(value && !sources.size) activity(0,false)
      },
      play(data:ArrayBuffer){
        const samples=new Int16Array(data)
        const buffer=ctx.createBuffer(1,samples.length,24000)
        buffer.copyToChannel(Float32Array.from(samples,x=>x/32768),0)
        const source=ctx.createBufferSource()
        source.buffer=buffer
        source.connect(gain)
        sources.add(source)
        activity(level(samples),true)
        source.onended=()=>{sources.delete(source);if(!sources.size) activity(0,false)}
        next=Math.max(ctx.currentTime,next)
        source.start(next)
        next+=buffer.duration
      }
    }
  } catch(error){close();throw error}
}
export type Mic=Awaited<ReturnType<typeof microphone>>

type Recognition={
  lang:string; start():void; abort():void
  onresult:(e:{results:{transcript:string}[][]})=>void
  onerror:()=>void; onend:()=>void
}
type SpeechWindow=Window & {SpeechRecognition?:new()=>Recognition; webkitSpeechRecognition?:new()=>Recognition}
export const Dictation=(window as SpeechWindow).SpeechRecognition??(window as SpeechWindow).webkitSpeechRecognition
