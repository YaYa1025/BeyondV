export interface DetailRect {
  top:number;
  bottom:number;
  left:number;
  right:number;
}
export interface DetailLayoutInput {
  anchor:DetailRect;
  action:DetailRect|null;
  height:number;
  width:number;
  viewportWidth:number;
  viewportHeight:number;
  margin?:number;
  gap?:number;
}
export interface DetailLayout {
  top:number;
  left:number;
  width:number;
  maxHeight:number;
  placement:'top'|'bottom';
  anchor:'chip'|'actions';
  scrollable:boolean;
  readable:boolean;
}

const PROTECT=6;
export const MIN_READABLE_HEIGHT=32;

export function layoutDetail(input:DetailLayoutInput):DetailLayout {
  const margin=input.margin??12;
  const gap=input.gap??8;
  const width=Math.min(Math.max(0,input.width),Math.max(0,input.viewportWidth-margin*2));
  const left=Math.min(Math.max(input.anchor.left,margin),Math.max(margin,input.viewportWidth-margin-width));
  const actionOverlaps=!!input.action
    && input.action.right>left+1
    && input.action.left<left+width-1;
  const actionBelow=actionOverlaps && input.action!.top>=input.anchor.bottom-1;
  const actionAbove=actionOverlaps && input.action!.bottom<=input.anchor.top+1;

  type Candidate={
    placement:'top'|'bottom';
    anchor:'chip'|'actions';
    start?:number;
    end?:number;
    available:number;
  };
  const viewportBottom=input.viewportHeight-margin;
  const viewportLimit=Math.max(0,input.viewportHeight-margin*2);
  function candidatesFor(space:number):Candidate[] {
    const list:Candidate[]=[];
    const chipBottomLimit=Math.min(viewportBottom,actionBelow?input.action!.top-PROTECT:Infinity);
    const chipStart=input.anchor.bottom+space;
    list.push({
      placement:'bottom',anchor:'chip',start:chipStart,
      available:Math.max(0,chipBottomLimit-chipStart),
    });
    const chipTopLimit=Math.max(margin,actionAbove?input.action!.bottom+PROTECT:margin);
    const chipEnd=input.anchor.top-space;
    list.push({
      placement:'top',anchor:'chip',end:chipEnd,
      available:Math.max(0,chipEnd-chipTopLimit),
    });
    if(actionBelow){
      const actionStart=input.action!.bottom+space;
      list.push({
        placement:'bottom',anchor:'actions',start:actionStart,
        available:Math.max(0,viewportBottom-actionStart),
      });
    }
    if(actionAbove){
      const actionEnd=input.action!.top-PROTECT;
      list.push({
        placement:'top',anchor:'actions',end:actionEnd,
        available:Math.max(0,actionEnd-margin),
      });
    }
    return list;
  }
  const fits=(list:Candidate[])=>list.find(candidate=>candidate.available+0.5>=input.height);
  const largest=(list:Candidate[])=>list.reduce(
    (best,current)=>current.available>best.available+0.5?current:best,
    list[0]!,
  );
  const spacious=candidatesFor(gap);
  let chosen=fits(spacious);
  if(!chosen){
    const tightGap=Math.min(gap,2);
    const tight=tightGap<gap?candidatesFor(tightGap):spacious;
    chosen=fits(tight);
    if(!chosen){
      chosen=largest(tight);
      const roomy=largest(spacious);
      if(roomy.available>chosen.available+0.5) chosen=roomy;
    }
  }
  const maxHeight=Math.min(input.height,Math.max(0,chosen.available),viewportLimit);
  let top=chosen.placement==='bottom'?chosen.start!:chosen.end!-maxHeight;
  top=Math.min(Math.max(top,margin),Math.max(margin,input.viewportHeight-margin-maxHeight));
  const scrollable=maxHeight+0.5<input.height;
  const renderedHeight=scrollable?Math.floor(maxHeight):Math.ceil(maxHeight);
  return {
    top,
    left,
    width,
    maxHeight,
    placement:chosen.placement,
    anchor:chosen.anchor,
    scrollable,
    readable:renderedHeight>=MIN_READABLE_HEIGHT,
  };
}
