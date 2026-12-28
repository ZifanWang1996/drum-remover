import {SiteHeader,SiteFooter} from '../site/SiteChrome';
import {Section,Points,Faq} from '../Layout';
import type {NativeRouteProps} from './registry';
import type {ReactNode} from 'react';
export function Reading({p,children,highlight}: {p:NativeRouteProps; children?:ReactNode; highlight:string}){
 const {content:c}=p;
 return <><SiteHeader {...p}/><main id="main"><Section title={c.h1} level={1} lead={c.heroText}>{children}</Section>
 {c.sections.map(s=><Section id={s.id} key={s.id} title={s.title} lead={s.body} band={s.id===highlight}>
 {s.items?.length?<Points items={s.items}/>:null}
 {s.steps?.length?<Points ordered items={s.steps}/>:null}
 {s.table&&<div className="ss-scroll"><table><caption>{s.table.caption}</caption><thead><tr>{s.table.columns.map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{s.table.rows.map((r,i)=><tr key={i}>{r.cells.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody></table></div>}
 {s.id==='faq'&&c.faq&&<Faq items={c.faq}/>}
 </Section>)}<Section><a href="/">{p.config.brandName}</a></Section></main><SiteFooter {...p}/></>
}
