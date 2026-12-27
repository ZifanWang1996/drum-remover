'use client';
import {useState,useEffect,useRef} from 'react';
import {ToolFrame,Dropzone,PrimaryAction} from '../Layout';
import {decodeSong,createSeparator,encodeWav,sampleRate} from '../../lib/separation/audio';
import {TrackPreview,type ListenTrack} from './TrackPreview';
import type {UiStrings} from '../../lib/ui-strings';
function waveform(a:Float32Array){return Array.from({length:160},(_,i)=>{let p=0;for(let j=Math.floor(i*a.length/160);j<(i+1)*a.length/160;j+=4)p=Math.max(p,Math.abs(a[j]));return p})}
type Result={seconds:number;urls:Record<ListenTrack,string>;peaks:Record<ListenTrack,number[]>;name:string};
export function Separator({t}:{t:UiStrings}){
 const [file,pick]=useState<File>(),[result,save]=useState<Result>(),[tracks,setTracks]=useState('both'),[over,drag]=useState(false),[error,fail]=useState(''),[busy,setBusy]=useState(false),[stage,say]=useState(''),[pct,progress]=useState(0);
 const token=useRef(0),input=useRef<HTMLInputElement>(null),engine=useRef<ReturnType<typeof createSeparator>|null>(null);
 function stop(){token.current++;engine.current?.dispose();engine.current=null;setBusy(false)}
 useEffect(()=>()=>{token.current++;engine.current?.dispose()},[]);
 useEffect(()=>()=>{if(result)Object.values(result.urls).forEach(u=>URL.revokeObjectURL(u))},[result]);
 function select(f?:File){if(!f)return;stop();pick(f);fail('')}
 async function start(){if(busy){stop();return}if(!file){fail(t.needSong);input.current?.focus();return}
 const id=++token.current;fail('');setBusy(true);say(t.decoding);progress(1);let decoded=false,loaded=false;
 try{const audio=await decodeSong(file,600);if(id!==token.current)return;decoded=true;
 const seconds=audio[0].length/sampleRate,peak=waveform(audio[0]);say(t.downloadingModel);
 const worker=engine.current=createSeparator();const out=await worker.run(audio,e=>{if(id!==token.current)return;loaded=e.stage==='separate';progress(Math.round(loaded?20+78*e.fraction:e.stage==='download'?2+15*e.fraction:18+2*e.fraction));say(loaded?t.separatingSegment.replace('{segment}',String(e.segment)).replace('{total}',String(e.segments)):e.stage==='download'?t.downloadingModel:t.initializing)});
 if(id!==token.current)return;say(t.packaging);progress(99);await new Promise(r=>setTimeout(r,40));if(id!==token.current)return;
 const backing=encodeWav(out.backing),drums=encodeWav(out.drums);save({seconds,name:file.name,urls:{original:URL.createObjectURL(file),backing:URL.createObjectURL(backing),drums:URL.createObjectURL(drums)},peaks:{original:peak,backing:waveform(out.backing[0]),drums:waveform(out.drums[0])}})
 }catch(err){if(id===token.current)fail(!decoded?String(err).includes('audio-duration')?t.durationError:t.invalidAudio:loaded?t.engineError:t.loadError)}finally{if(id===token.current){engine.current?.dispose();engine.current=null;setBusy(false)}}}
 const state=busy?'working':error?'error':result?'success':'idle';
 return <div data-capability="separate-song" data-operation="separate-song" data-state={state} data-error={error ? "separation-error" : undefined}><ToolFrame id="tool" state={state}>
 <div onDragOver={e=>{e.preventDefault();drag(true)}} onDragLeave={()=>drag(false)} onDrop={e=>{e.preventDefault();drag(false);select(e.dataTransfer.files[0])}}>
 <Dropzone over={over} choose={file?t.replaceSong:t.chooseSong} file={<input type="file" ref={input} accept="audio/*" id="source" data-tool-input="source" aria-label={t.chooseSong} onChange={e=>{select(e.target.files?.[0]);e.target.value=''}}/>}>{file?.name||t.dropSong}</Dropzone></div>
 <p className="ss-hint">{file?t.modelSize:t.songFormats}</p>
 <details open={!!result || undefined}><summary>{t.moreOptions}</summary><label>{t.downloadTracks}<select id="tracks" data-tool-input="tracks" value={tracks} onChange={e=>setTracks(e.target.value)}><option value="both">{t.bothTracks}</option><option value="backing">{t.backing}</option><option value="drums">{t.drums}</option></select></label></details>
 <PrimaryAction data-tool-primary="" aria-disabled={!file} onClick={start}>{busy?t.stop:file?t.removeDrums:t.needSong}</PrimaryAction>
 {busy&&<div role="status">{stage} {pct}%<progress aria-label={stage} max={100} value={pct}/></div>}
 {error&&<p role="alert">{error}</p>}
 <div data-tool-output="" data-state={state}>{result&&<div className="dr-result" key={result.urls.backing}><strong>{t.separated}: {result.name}</strong><TrackPreview {...result} labels={t}/><div className="dr-downloads">{tracks!=='drums'&&<a className="ss-secondary" download="drumless.wav" href={result.urls.backing}>{t.downloadBacking}</a>}{tracks!=='backing'&&<a className="ss-secondary" download="drums.wav" href={result.urls.drums}>{t.downloadDrums}</a>}</div></div>}</div>
 </ToolFrame></div>
}
