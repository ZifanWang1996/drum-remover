'use client';
import {Reading} from './Reading';
import type {NativeRouteProps} from './registry';
import {useState} from 'react';
import {uiStringsFor} from '../../lib/ui-strings';
export default function Contact(p:NativeRouteProps){const u=uiStringsFor('en');const [status,set]=useState<string>('');return <Reading p={p} highlight="audio"><form data-shipsite-contact onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;set(u.sending);try{const r=await fetch('/api/_site/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))});if(!r.ok)throw Error();set(u.saved);form.reset()}catch{set(u.unsent)}}}><label>{u.replyEmail}<input type="email" name="email" required/></label><label>{u.message}<textarea rows={5} name="message" required maxLength={4000}/></label><button className="ss-primary" disabled={status===u.sending}>{u.send}</button><p data-shipsite-status role="status" aria-live="polite">{status}</p></form></Reading>}
