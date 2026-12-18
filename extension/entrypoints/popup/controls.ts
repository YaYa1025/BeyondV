import {translate} from './locale';
import {weightsFor, type Row} from '../../lib/metrics';
import {english,matches,type Settings,type Filter} from '../../lib/preferences';
export function esc(s:string) {
  return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
}
function select(key:string,title:string,value:string,options:Record<string,string>) {
  return `<label>${title}<select data-option="${key}">${Object.entries(options).map(([k,n])=>
    `<option value="${k}" ${k===value?'selected':''}>${n}</option>`).join('')}</select></label>`;
}
const depths={loaded:'已加载',visible:'已浏览',deep:'深度浏览 ≥ 2 秒'};
const sources={'':'全部来源','for-you':'推荐',following:'关注',home:'首页',search:'搜索',profile:'主页',detail:'详情',other:'其他'};
const quick={all:'全部',blue:'仅蓝 V',none:'仅无标记',hot:'低粉爆款',burst:'正在爆发',custom:'自定义'};
export function scopeView(s:Settings,all:Row[]) {
  const hits=all.filter(r=>matches(r,s));
  return `<details class="scope" id="sampleOptions"><summary>今日 · ${depths[s.depth]} · ${s.filtered?hits.length:all.length} 帖　调整范围</summary>
    ${select('depth','今日',s.depth,depths)}${select('source','来源',s.source,sources)}
    <div class="cover">原始 ${all.length} 帖 · 匹配 ${hits.length} 帖 · ${quick[s.quick as keyof typeof quick]}</div>
    <div class="segment"><button data-scope="all" class="${!s.filtered?'on':''}">原始样本</button>
    <button data-scope="hits" class="${s.filtered?'on':''}">筛选结果</button>
    <button data-scope="clear">清除筛选</button></div></details>`;
}
function presets(s:Settings,key:'rules'|'filters'){
  return `<div class="presets">${s[key].map((p,i)=>`<button type="button" data-load="${key}" data-index="${i}">${esc(p.name)}</button>`).join('')}</div>
    <label>方案名<input name="title" maxlength="24" placeholder="可选"></label>
    <button type="submit" class="apply">应用并保存</button>`;
}
const fields={fans:'粉丝少于',views:'浏览至少',hours:'发布小时内',ratio:'倍数大于',rate:'互动率至少 %'};
const factors={speed:'速度',multiplier:'倍数',freshness:'新鲜度',engagement:'互动率'};
export function filtersView(s:Settings) {
  return `<section class="sheet fields">
    ${select('quick','快捷筛选',s.quick,quick)}
    ${select('action','处理方式',s.action,{mark:'只标记',hide:'隐藏不匹配',summary:'单独汇总'})}
    <form id="filters">
    ${select('badgeFilter','认证标记',s.filter.badge??'',{'':'不限',blue:'蓝 V',none:'无标记',business:'金 V',government:'灰 V',unknown:'未知'})}
    ${Object.entries(fields).map(([k,n])=>`<label>${n}<input name="${k}" type="number" step="any" min="0" placeholder="不限" value="${s.filter[k as keyof Filter]??''}"></label>`).join('')}
    ${presets(s,'filters')}</form></section>`;
}
export function rulesView(s:Settings) {
  const w=s.weights??weightsFor(s.mode);
  return `<form id="rules" class="fields"><h3>评分权重</h3>
    ${Object.entries(factors).map(([k,n])=>`<label>${n}<input name="${k}" type="number" min="0" max="100" step="any" required value="${s.weights?w[k]:Number((100*w[k]!).toFixed(2))}"></label>`).join('')}
    ${presets(s,'rules')}</form>`;
}
export function displayView(s:Settings) {
  const toggle=(key:keyof Settings,name:string,hint='')=>`<label class="auto"><span>${name}${hint?`<small>${hint}</small>`:''}</span><input type="checkbox" data-toggle="${key}" ${s[key]?'checked':''}></label>`;
  const skins={signal:'信号灯',badges:'徽章',sticker:'贴纸',terminal:'终端',heat:'热度条',neon:'霓虹'};
  const preview=(key:string)=>`<span class="bv-tags ${key}"><i class="views">2万 浏览</i><i class="fans">12.3万 粉丝</i><i class="speed level2">沸腾 8.3k/h</i></span>`;
  return `<section class="sheet fields"><h3>外观</h3>
    ${select('language','语言',s.language,{auto:'浏览器',zh:'中文',en:'English'})}
    ${select('theme','外观',s.theme,{auto:'系统',light:'浅色',dark:'深色'})}
    ${select('density','原页密度',s.density,{mini:'极简',compact:'紧凑',full:'增强'})}
    <details id="alerts"><summary>显示与提醒</summary>
    <div class="pref">${toggle('enhance','原页增强','在帖子作者下方显示数据')}
    <details id="skins"><summary>标签主题 · ${skins[s.skin as keyof typeof skins]}</summary>
    ${Object.entries(skins).map(([k,title])=>`<button class="skin" data-skin="${k}" aria-pressed="${s.skin===k}">${title}${preview(k)}</button>`).join('')}</details>
    ${preview(s.skin)}</div>
    <div class="pref">${toggle('showViews','推文曝光量','已有浏览量的操作栏不会重复添加')}
    ${select('viewPosition','展示位置',s.viewPosition,{labels:'标签行',actions:'原操作栏'})}</div>
    <div class="pref">${toggle('showSpeed','推文流速','按发布以来的平均浏览量分档')}
    ${select('unit','显示单位',s.unit,{hour:'每小时',minute:'每分钟'})}
    <form id="levels"><small>分档门槛 · 浏览/小时</small><div>${s.speeds.map((v,i)=>`<input type="number" aria-label="${['涌浪','沸腾','喷发'][i]}" min="1" required value="${v}">`).join('')}<button>保存</button></div></form></div>
    <div class="pref">${toggle('interactions','回我 / 我回','仅统计本机已看到的原帖和一级回复，按帖去重')}
    ${toggle('fansOn','作者粉丝数')}${toggle('hoverInfo','悬停详情卡')}${toggle('plain','无标记提示')}${toggle('tags','爆款标签')}${toggle('stripe','左侧细线')}${toggle('badge','图标数字')}</div>
    </details><details id="retention"><summary>记录保留天数</summary><label>记录保留天数<input type="number" min="1" max="365" required id="days" value="${s.days}"></label>
    <small>缩短期限将清除所有账号的过期帖子和粉丝记录。</small></details></section>`;
}
export function command(e:Event,s:Settings) {
  const label=(t:string)=>english(s)?translate(t):t;
  const el=e.target as HTMLInputElement;
  const {option,toggle,scope,load,index}=el.dataset;
  if(e.type==='submit') {
    e.preventDefault();
    if(el.id==='levels'){
      const levels=[...el.querySelectorAll('input')].map(input=>input.valueAsNumber);
      if(levels.some((n,i)=>!Number.isSafeInteger(n)||n<1||i>0&&n<=levels[i-1]!)){alert('三个门槛须依次增大');return false;}
      s.speeds=levels;
      return true;
    }
    const data=new FormData(e.target as HTMLFormElement);
    const name=String(data.get('title')).trim();
    if(el.id==='filters') {
      const filter:Filter={badge:el.querySelector('select')!.value};
      for(const k of Object.keys(fields) as (keyof typeof fields)[]) if(data.get(k)!=='') filter[k]=Number(data.get(k));
      s.quick='custom';s.filter=filter;
      if(name) s.filters=[...s.filters.filter(p=>p.name!==name),{name,value:filter}];
    } else {
      const weights=Object.fromEntries(Object.keys(factors).map(k=>[k,Number(data.get(k))]));
      if(!Object.values(weights).some(v=>v>0)||s.mode==='lowFan'&&!weights.multiplier) {
        window.alert(label('至少一项权重大于零，低粉模式需要倍数权重。'));return false;
      }
      const invalid=document.querySelector<HTMLInputElement>('[data-key]:invalid');
      if(invalid) {invalid.reportValidity();return false;}
      s.weights=weights;
      const {mode,lowFanMax,multiplierMin,hotViewsMin,burstHours,hotHours,earlyViews,earlySpeed,megaViews}=s;
      if(name) s.rules=[...s.rules.filter(p=>p.name!==name),{name,value:{mode,lowFanMax,multiplierMin,hotViewsMin,burstHours,hotHours,earlyViews,earlySpeed,megaViews,weights}}];
    }
  } else if(e.type==='change'){
    if(toggle) Object.assign(s,{[toggle]:el.checked});
    else if(option && option!=='badgeFilter'){
      Object.assign(s,{[option]:el.value});
      if(option==='action') s.filtered=el.value==='summary';
      if(option==='quick'&&s.action==='summary') s.filtered=true;
    } else if(el.id==='days'){
      if(!el.reportValidity()) return false;
      if(el.valueAsNumber<s.days&&!confirm(label('永久清除所有账号超过新期限的帖子与粉丝记录？'))) {el.value=String(s.days);return false;}
      s.days=el.valueAsNumber;
    } else return false;
  } else if(el.closest<HTMLElement>('[data-skin]')){
    s.skin=el.closest<HTMLElement>('[data-skin]')!.dataset.skin!;
  } else if(scope) {
    s.filtered=scope==='hits';
    if(scope==='clear') s.quick='all';
  } else if(load==='filters'){
    s.filter=s.filters[Number(index)]!.value;s.quick='custom';
  } else if(load==='rules') Object.assign(s,s.rules[Number(index)]!.value);
  else return false;
  return true;
}