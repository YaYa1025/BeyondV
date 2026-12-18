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
  filters:{name:string;value:Filter}[];
  rules:{name:string;value:Rule}[];
}
export function preferences(saved:unknown):Settings {
  return {...defaultThresholds,mode:'early',skin:'heat',viewPosition:'labels',unit:'hour',speeds:[1000,5000,10000],showSpeed:true,showViews:true,interactions:true,hoverInfo:true,depth:'visible',source:'',quick:'all',filter:{},
    action:'mark',density:'compact',language:'auto',theme:'auto',days:90,enhance:true,
    tags:true,stripe:true,badge:true,fansOn:true,plain:false,filtered:false,filters:[],rules:[],
    ...saved as Partial<Settings>};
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