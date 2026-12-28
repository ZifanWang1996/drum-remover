import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {HeroTool,Section,Faq,Points} from '../Layout';
import {Separator} from './Separator';
import {uiStringsFor} from '../../lib/ui-strings';
import type {NativeRouteProps} from './registry';
export default function Home(p:NativeRouteProps){return <><SiteHeader {...p}/><main id="main"><HeroTool title={p.content.h1}><Separator t={uiStringsFor(p.config.language)}/></HeroTool>{p.content.sections.map(s=>s.id==='start'?<div key={s.id}>
 {p.content.faq?.length?<Section title={uiStringsFor(p.config.language).questions}><Faq items={p.content.faq}/></Section>:null}
 <Section id={s.id} title={s.title} lead={s.body}><a className="ss-primary" href="#tool">{uiStringsFor(p.config.language).backToTool}</a></Section></div>:
 <Section key={s.id} id={s.id==='tool'?'instructions':s.id} title={s.title} lead={s.body} band={['formats-and-limits','take-it-with-you'].includes(s.id)}>
 {s.items?.length?<Points items={s.items}/>:null}{s.steps?.length?<Points ordered items={s.steps}/>:null}</Section>)}</main><SiteFooter {...p}/></>}
