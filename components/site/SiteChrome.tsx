"use client";
import {usePathname} from "next/navigation";
import {Header,Footer} from '../Layout';

import {uiStringsFor} from '../../lib/ui-strings';
import type {NativeRouteProps} from '../native/registry';
export function SiteHeader({config,currentPath}:{config:NativeRouteProps["config"];currentPath?: string}){const pathname=usePathname(); return <><a className="skip" href="#main">{uiStringsFor(config.language).skipMain}</a><Header brand={<a href="/" className="mark"><img src={config.brandLogo || undefined} width="36" height="36" alt=""/>{config.brandName}</a>} links={config.nav.map(l=><a key={l.href} href={l.href} aria-current={(currentPath||pathname)===l.href?'page':undefined}>{l.label}</a>)}/></>}
export function SiteFooter({config}:NativeRouteProps){return <Footer smallprint={config.footerNote}>{config.footerGroups?.map(g=><div key={g.title}><strong>{g.title}</strong>{g.links.map(l=><a key={l.href} href={l.href}>{l.label}</a>)}</div>)}</Footer>}
