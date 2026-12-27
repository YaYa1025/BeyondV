import { classify, defaultThresholds, type Mode, type Row, type Thresholds } from './metrics.ts';
import type { Depth } from './records';

export interface Filter {
  badge?:string;
  fans?:number;
  views?:number;
  hours?:number;
  ratio?:number;
  rate?:number;
}
export interface Rule extends Thresholds {
  mode:Mode;
  weights?:Record<string,number>;
}
export interface Settings extends Rule {
  skin:string;
  viewPosition:string;
  unit:string;
  speeds:number[];
  showSpeed:boolean;
  showViews:boolean;
  interactions:boolean;
  hoverInfo:boolean;
  depth:Depth;
  source:string;
  quick:string;
  filter:Filter;
  action:string;
  density:string;
  language:string;
  theme:string;
  days:number;
  enhance:boolean;
  tags:boolean;
  stripe:boolean;
  badge:boolean;
  fansOn:boolean;
  plain:boolean;
  filtered:boolean;
  draftAutoCheck:boolean;
  draftManualCheck:boolean;
  draftPublishWarning:boolean;
  filters:{name:string;value:Filter}[];
  rules:{name:string;value:Rule}[];
}
export function preferences(saved:unknown):Settings {
  const result:Settings={...defaultThresholds,mode:'early',skin:'heat',viewPosition:'labels',unit:'hour',speeds:[1000,5000,10000],showSpeed:true,showViews:true,interactions:true,hoverInfo:true,depth:'visible',source:'',quick:'all',filter:{},
    action:'mark',density:'compact',language:'auto',theme:'auto',days:90,enhance:true,
    tags:true,stripe:true,badge:true,fansOn:true,plain:false,filtered:false,
    draftAutoCheck:true,draftManualCheck:true,draftPublishWarning:true,filters:[],rules:[],
  };
  if(!object(saved)) return result;
  for(const key of Object.keys(result) as (keyof Settings)[]){
    if(typeof result[key]==='boolean' && typeof saved[key]==='boolean') Object.assign(result,{[key]:saved[key]});
  }
  const choices={
    skin:'signal badges sticker terminal heat neon',viewPosition:'labels actions',unit:'hour minute',
    depth:'loaded visible deep',source:'for-you following home search profile detail other',
    quick:'all blue none hot burst custom',action:'mark hide summary',density:'mini compact full',
    language:'auto zh en',theme:'auto light dark'
  };
  for(const [key,options] of Object.entries(choices)){
    const value=saved[key];
    if(typeof value==='string'&&options.split(' ').includes(value)) Object.assign(result,{[key]:value});
  }
  const speeds=saved.speeds;
  if(Array.isArray(speeds)&&speeds.length===3&&speeds.every(Number.isSafeInteger)
    &&speeds[0]>0&&speeds[0]<speeds[1]&&speeds[1]<speeds[2]) result.speeds=speeds;
  result.days=retention(saved);
  result.filter=filter(saved.filter);
  result.filters=presets(saved.filters,filter);
  result.rules=presets(saved.rules,rule);
  return Object.assign(result,rule(saved));
}
function object(value:unknown):value is Record<string,unknown>{
  return !!value && typeof value==='object' && !Array.isArray(value);
}
export function retention(settings:unknown){
  const days=object(settings)?settings.days:null;
  return typeof days==='number'&&Number.isInteger(days)&&days>=1&&days<=365?days:90;
}
function valid(value:unknown):value is number{
  return typeof value==='number'&&Number.isFinite(value)&&value>=0;
}
function filter(value:unknown){
  const f:Filter={};
  if(!object(value)) return f;
  if(typeof value.badge==='string'&&['blue','none','business','government','unknown'].includes(value.badge)) f.badge=value.badge;
  for(const key of ['fans','views','hours','ratio','rate'] as const) if(valid(value[key])) f[key]=value[key];
  return f;
}
function rule(value:unknown):Rule{
  const r:Rule={...defaultThresholds,mode:'early'};
  if(!object(value)) return r;
  if(value.mode==='validated'||value.mode==='lowFan') r.mode=value.mode;
  for(const key of Object.keys(defaultThresholds) as (keyof Thresholds)[]) if(valid(value[key])) r[key]=value[key];
  const w=value.weights;
  const keys=['speed','multiplier','freshness','engagement'];
  if(object(w)&&keys.every(k=>valid(w[k])&&w[k]<=100)&&keys.some(k=>Number(w[k])>0)
     &&(r.mode!=='lowFan'||w.multiplier)) r.weights=Object.fromEntries(keys.map(k=>[k,Number(w[k])]));
  return r;
}
function presets<T>(items:unknown,parse:(value:unknown)=>T){
  if(!Array.isArray(items)) return [];
  return items.slice(-100).flatMap(p=>object(p)&&typeof p.name==='string'&&p.name.length>0&&p.name.length<=24&&object(p.value)
    ?[{name:p.name,value:parse(p.value)}]:[]);
}
export function english(s:Settings) {
  return s.language==='en'||(s.language==='auto'&&navigator.language.startsWith('en'));
}
export function matches(r:Row,s:Settings) {
  const {post:p,s:m}=r;
  if(s.quick==='all') return true;
  if(s.quick==='hot'||s.quick==='burst') return classify(r,s).includes(s.quick==='hot'?'低粉爆款':'正在爆发');
  if(s.quick!=='custom') return p.verifiedType===s.quick;
  const f=s.filter;
  return (!f.badge||p.verifiedType===f.badge)
    && (f.fans===undefined||p.followers!==null&&p.followers<f.fans)
    && (f.views===undefined||p.views>=f.views)
    && (f.hours===undefined||m.ageHours!==null&&m.ageHours<=f.hours)
    && (f.ratio===undefined||m.multiplier!==null&&m.multiplier>f.ratio)
    && (f.rate===undefined||m.engagementRate!==null&&m.engagementRate>=f.rate);
}
export function problems(r:Row,en:boolean) {
  return [r.post.followers===null?(en?'Hover author for followers':'粉丝未知，请悬停作者头像'):r.post.followers===0?(en?'Zero followers':'零粉不算倍数'):'',
    r.s.ageHours===null?(en?'Invalid date':'发布时间异常'):'',
    r.s.engagementRate===null?(en?'Missing interactions or zero views':'互动缺失或零浏览'):'',
    r.score===null?(en?'Incomplete score inputs':'评分所需数据不全'):''].filter(Boolean).join(' · ');
}
