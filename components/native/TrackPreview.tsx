"use client";

import { useEffect, useRef, useState } from 'react';

export type ListenTrack = 'original' | 'backing' | 'drums';
const tracks: ListenTrack[] = ['backing', 'drums', 'original'];
export const timeLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function TrackPreview({ urls, peaks, seconds, labels }: {
  urls: Record<ListenTrack, string>;
  peaks: Record<ListenTrack, number[]>;
  seconds: number;
  labels: Record<ListenTrack | 'play' | 'pause' | 'seek' | 'compare' | 'playError', string>;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const resume = useRef<{ time: number; playing: boolean } | null>(null);
  const [track, setTrack] = useState<ListenTrack>('backing');
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const activeTrack = useRef<ListenTrack>('backing');
  useEffect(() => {
    const audio = player.current;
    return () => audio?.pause();
  }, []);

  function changeTrack(next: ListenTrack) {
    const audio = player.current;
    if (!audio || next === activeTrack.current) return;
    resume.current ??= { time: audio.currentTime, playing: !audio.paused };
    activeTrack.current = next;
    setError(false);
    setTrack(next);
  }

  function play(audio: HTMLAudioElement) {
    setError(false);
    void audio.play().catch((reason: unknown) => {
      if (!(reason instanceof DOMException && reason.name === 'AbortError')) setError(true);
    });
  }

  function toggle() {
    const audio = player.current;
    if (!audio) return;
    if (resume.current) {
      resume.current.playing = !resume.current.playing;
      setPlaying(resume.current.playing);
    } else if (audio.paused) play(audio);
    else audio.pause();
  }

  return (
    <div className="dr-preview">
      <div className="dr-listen" role="radiogroup" aria-label={labels.compare}>
        {tracks.map(value => (
          <label key={value} className="ss-secondary">
            <input type="radio" name="listen" data-listen={value} value={value}
              checked={track === value} onChange={() => changeTrack(value)} />
            {labels[value]}
          </label>
        ))}
      </div>
      <svg className="dr-wave" viewBox="0 0 600 72" preserveAspectRatio="none" aria-hidden="true">
        {peaks[track].map((peak, index, array) => {
          const step = 600 / array.length;
          const height = Math.max(1, peak * 70);
          return <rect className={index / array.length < position / seconds ? 'dr-wave-played' : undefined} key={index} x={index * step} y={(72 - height) / 2} width={step * .63} height={height} rx={1} />;
        })}
      </svg>
      <div className="dr-transport">
        <button type="button" className="ss-secondary" data-playing={playing || undefined} onClick={toggle}>{playing ? labels.pause : labels.play}</button>
        <input type="range" min={0} max={seconds} step="any" value={Math.min(seconds, position)} aria-label={labels.seek} onChange={event => {
          const next = Number(event.currentTarget.value);
          if (resume.current) resume.current.time = next;
          else if (player.current) player.current.currentTime = next;
          setPosition(next);
        }} />
        <output>{timeLabel(position)} / {timeLabel(seconds)}</output>
      </div>
      {error && <p role="alert">{labels.playError}</p>}
      <audio ref={player} src={urls[track]} preload="metadata" onLoadedMetadata={event => {
        if (!resume.current) return;
        const audio = event.currentTarget;
        const previous = resume.current;
        resume.current = null;
        audio.currentTime = Math.min(previous.time, audio.duration);
        setPosition(audio.currentTime);
        if (previous.playing && audio.currentTime < audio.duration) play(audio);
        else setPlaying(false);
      }} onTimeUpdate={event => { if (!resume.current) setPosition(event.currentTarget.currentTime); }} onPlay={() => setPlaying(true)} onPause={() => { if (!resume.current) setPlaying(false); }} onEnded={() => setPlaying(false)} onError={() => { resume.current = null; setPlaying(false); setError(true); }} />
    </div>
  );
}
