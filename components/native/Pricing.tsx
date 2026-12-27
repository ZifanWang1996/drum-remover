import {Reading} from './Reading';
import type {NativeRouteProps} from './registry';
export default function Pricing(p:NativeRouteProps){return <Reading p={p} highlight="plans"><a className="ss-primary" href="/">{p.content.ctas?.[0]?.label}</a></Reading>}
