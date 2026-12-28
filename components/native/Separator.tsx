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
 const id=++token.current;fail('');setBusy(true);say(t.decoding);progress(1);let message=t.invalidAudio;
 const began=performance.now();let last='decode';
 function log(step:string){console.info('Separation',Math.round(performance.now()-began),step);last=step}
 try{const audio=await decodeSong(file,600);if(id!==token.current)return;
 const seconds=audio[0].length/sampleRate,peak=waveform(audio[0]);message=t.scriptError;log(`worker ${audio[0].length} frames`);say(t.initializing);
 const worker=engine.current=createSeparator();
 const out=await worker.run(audio,e=>{
 if(id!==token.current)return;
 const {stage:key,fraction:f,segment:n,segments:total}=e;
 message=key==='separate'?t.engineError:key==='initialize'?t.wasmError:t.loadError;
 const label=key==='separate'?t.separatingSegment.replace('{segment}',String(n)).replace('{total}',String(total)):
 key==='download'?`${t.downloadingModel} ${Math.round(f*165612636)} / 165612636 B (${n}/${total})`:
 key==='initialize'?t.initializing:key==='retry'?`${t.retry} ${n}/${total}`:t[key];
 log(label);say(label);progress(Math.floor(key==='separate'?20+77*f:key==='initialize'?19+f:key==='download'?2+15*f:key==='store'?18:key==='verify'?17:2));
 });
 if(id!==token.current)return;worker.dispose();engine.current=null;message=t.exportError;
 async function pack(track:'backing'|'drums'){
 log(track);say(`${t.packaging} · ${t[track]}`);progress(track==='backing'?98:99);
 await new Promise(r=>setTimeout(r,0));
 if(id!==token.current)throw Error('cancelled');
 const blob=encodeWav(out[track]);log(`${track} ${blob.size} bytes`);return blob;
 }
 const backing=await pack('backing'),drums=await pack('drums');
 save({seconds,name:file.name,urls:{original:URL.createObjectURL(file),backing:URL.createObjectURL(backing),drums:URL.createObjectURL(drums)},peaks:{original:peak,backing:waveform(out.backing[0]),drums:waveform(out.drums[0])}})
 }catch(err){if(id===token.current){console.warn(Math.round(performance.now()-began),last,String(err));fail(String(err).includes('audio-duration')?t.durationError:`${message} (${last})`)}}finally{if(id===token.current){engine.current?.dispose();engine.current=null;setBusy(false)}}}
 const state=busy?'working':error?'error':result?'success':'idle';
 return <div data-capability="separate-song" data-operation="separate-song" data-state={state} data-error={error ? "separation-error" : undefined}><ToolFrame id="tool" state={state}>
 <div onDragOver={e=>{e.preventDefault();drag(true)}} onDragLeave={()=>drag(false)} onDrop={e=>{e.preventDefault();drag(false);select(e.dataTransfer.files[0])}}>
 <Dropzone over={over} choose={file?t.replaceSong:t.chooseSong} file={<input type="file" ref={input} accept="audio/*" id="source" data-tool-input="source" aria-label={t.chooseSong} onChange={e=>{select(e.target.files?.[0]);e.target.value=''}}/>}>{file?.name||t.dropSong}</Dropzone></div>
 <p className="ss-hint">{file?t.modelSize:t.songFormats}</p>
 <details open={!!result || undefined}><summary>{t.moreOptions}</summary><div className="ss-cluster"><label htmlFor="tracks">{t.downloadTracks}</label><select id="tracks" data-tool-input="tracks" value={tracks} onChange={e=>setTracks(e.target.value)}><option value="both">{t.bothTracks}</option><option value="backing">{t.backing}</option><option value="drums">{t.drums}</option></select></div></details>
 <PrimaryAction data-tool-primary="" aria-disabled={!file} onClick={start}>{busy?t.stop:file?t.removeDrums:t.needSong}</PrimaryAction>
 {busy&&<div role="status">{stage} {pct}%<progress aria-label={stage} max={100} value={pct}/></div>}
 {error&&<p role="alert">{error}</p>}
 <div data-tool-output="" data-state={state}>{result&&<div className="dr-result" key={result.urls.backing}><strong>{t.separated}: {result.name}</strong><TrackPreview {...result} labels={t}/><div className="dr-downloads">{tracks!=='drums'&&<a className="ss-secondary" download="drumless.wav" href={result.urls.backing}>{t.downloadBacking}</a>}{tracks!=='backing'&&<a className="ss-secondary" download="drums.wav" href={result.urls.drums}>{t.downloadDrums}</a>}</div></div>}</div>
 </ToolFrame></div>
}
