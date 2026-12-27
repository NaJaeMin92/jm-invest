import {defaultRsiLevels, indicatorNames, signalsAt, study} from "./technical-indicators.js?v=76";

const get = id => document.getElementById(id);
const types = {
  line:["Close line","⌁"], area:["Area","◩"], baseline:["Baseline","⇵"],
  candle:["Candles","▥"], hollow:["Hollow candles","▯"], heikin:["Heikin-Ashi","▤"],
  mono:["OHLC bars","┤"], ohlc:["Colored bars","╫"]
};
const overlays = ["EMA","MA","BOLL","IC","VWAP","VP"];
const lower = ["RSI","VOL","MACD","ROC","DMA","FSTO","none"];
const drawings = {
  trend:["Trendline",2,"↗"], horizontal:["Horizontal line",1,"━"], vertical:["Vertical line",1,"┃"], extended:["Extended line",2,"⤢"],
  parallel:["Parallel channel",3,"∥"], fibonacci:["Fibonacci retracement",2,"≡"], extension:["Fibonacci extension",3,"⋮"],
  polyline:["Polyline",Infinity,"⌁"], measure:["Measure",2,"↔"], freehand:["Freehand",Infinity,"✎"], note:["Note",1,"T"]
};
const toolbox = {
  indicators:"Indicators", draw:"Draw", layers:"Chart layers", signals:"Indicator signals",
  compare:"Compare", dual:"Dual charts", replay:"Replay", settings:"Settings"
};
const toolSymbols = {
  indicators:"∿", draw:"✎", layers:"▱", signals:"⋈",
  compare:"⇄", dual:"◫", replay:"▷", settings:"⚙"
};
const drawGroups = [
  ["Lines", ["trend","horizontal","vertical","extended"]],
  ["Patterns and Fibonacci", ["parallel","polyline","fibonacci","extension"]],
  ["Notes and markup", ["measure","freehand","note"]]
];
const layers = { volume:"Volume bars", grid:"Price grid", price:"Last price line", drawings:"Drawings" };
const initialOptions = () => ({
  type:"candle", lower:"RSI", rsiLevels:defaultRsiLevels, overlays:["EMA"],
  layers:{ volume:true, grid:true, price:true, drawings:true }, log:false, greenUp:false
});
const element = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
function button(label, run, selected) {
  const control = element("button", label);
  control.type = "button";
  control.onclick = run;
  if (selected != null) control.setAttribute("aria-pressed",String(selected));
  return control;
}

function extractElliottPivots(bars,detail=false,radius=2) {
  if (!Array.isArray(bars)) return {candles:[],pivots:[],minimumSwing:0,insufficientBars:true};
  const candles = bars.map((bar,index) => ({
    index, time:bar?.[0], high:bar?.[2], low:bar?.[3], close:bar?.[4]
  })).filter(bar => Number.isFinite(bar.time) && Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) && Number.isFinite(bar.close) && bar.high >= bar.low);
  if (candles.length < (detail?3:20)) return {candles,pivots:[],minimumSwing:0,insufficientBars:true};

  const sample = candles.slice(-40);
  const averageRange = sample.reduce((total,bar,index) => {
    const previous = sample[index-1]?.close ?? bar.close;
    return total + Math.max(bar.high-bar.low,Math.abs(bar.high-previous),Math.abs(bar.low-previous));
  },0) / sample.length;
  const minimumSwing = Math.max(averageRange*1.15,Math.abs(candles.at(-1).close)*0.0035)*(detail ? 0.4 : 1);
  const span = detail?1:radius, extrema = [];
  for (let index=span; index<candles.length-span; index+=1) {
    const candle = candles[index];
    let high = true, low = true;
    for (let offset=1; offset<=span; offset+=1) {
      if (candle.high <= candles[index-offset].high || candle.high < candles[index+offset].high) high = false;
      if (candle.low >= candles[index-offset].low || candle.low > candles[index+offset].low) low = false;
    }
    if (high !== low) extrema.push({index,time:candle.time,kind:high?"high":"low",price:high?candle.high:candle.low});
  }

  const pivots = [];
  for (const point of extrema) {
    const last = pivots.at(-1);
    if (last?.kind === point.kind) {
      if (point.kind === "high" ? point.price > last.price : point.price < last.price) pivots[pivots.length-1] = point;
    } else if (!last || Math.abs(point.price-last.price) >= minimumSwing) {
      pivots.push(point);
    }
  }
  return {candles,pivots,minimumSwing,insufficientBars:false};
}

// Use smaller confirmed swings on the same timeframe. Never invent intermediate prices.
export function elliottDetails(bars,anchors=[]) {
  const {pivots}=extractElliottPivots(bars,true);
  const color="#4ee6c4";
  const marks=[];
  function add(points) {
    if (points.length<3) return;
    marks.push({type:"polyline",points,color,style:"dash",detail:true});
    const prices=points.map(p=>p.price*Math.sign(points[1].price-points[0].price));
    const [a,b,c,d,e,f]=prices;
    const impulse=points.length===6 && b>a && c>a && c<b && d>b && e>b && e<d &&
      f>d && d-c>=Math.min(b-a,f-e);
    const zigzag=points.length===4 && b>a && c>a && c<b && d>b;
    const labels=impulse?["i","ii","iii","iv","v"]:zigzag?["a","b","c"]:null;
    if (labels) points.slice(1).forEach((point,i)=>marks.push({
      type:"note",points:[point],text:"("+labels[i]+")",color,detail:true
    }));
  }
  if (anchors.length<2) add(pivots);
  for (let i=1;i<anchors.length;i++) {
    const from=anchors[i-1],to=anchors[i],up=to.price>from.price;
    const inner=pivots.filter(p=>p.time>from.time && p.time<to.time);
    if (inner[0]?.kind===(up?"low":"high")) inner.shift();
    if (inner.at(-1)?.kind===(up?"high":"low")) inner.pop();
    add([from,...inner,to]);
  }
  return marks;
}

function directionOf(points) {
  if (points.length < 2) return null;
  const direction=points[0].kind==="low"?"up":"down";
  return points.every((point,index)=>
    point.kind===((index%2===0)===(direction==="up")?"low":"high")) ? direction : null;
}

export function findElliottWaves(bars,{currentOnly=false}={}) {
  const {candles,pivots,insufficientBars}=extractElliottPivots(bars);
  if (insufficientBars) return {candidates:[],pivotCount:0,insufficientBars:true};

  function ratioFit(value, low, ideal, high) {
    if (!Number.isFinite(value) || value <= 0) return 0;
    const span = high-low;
    if (value < low) return Math.max(0,1-(low-value)/span);
    if (value > high) return Math.max(0,1-(value-high)/span);
    return 1-Math.abs(value-ideal)/Math.max(ideal-low,high-ideal);
  }
  function describe(points) {
    const [p0,p1,p2,p3,p4,p5] = points.map(point=>point.price);
    const wave1 = Math.abs(p1-p0), wave2 = Math.abs(p2-p1);
    const wave3 = Math.abs(p3-p2), wave4 = Math.abs(p4-p3);
    const wave5 = Math.abs(p5-p4);
    const direction = points[0].kind === "low" ? "up" : "down";
    const valid = direction === "up"
      ? p2 > p0 && p2 < p1 && p3 > p1 && p4 > p1 && p4 < p3 && p5 > p3
      : p2 < p0 && p2 > p1 && p3 < p1 && p4 < p1 && p4 > p3 && p5 < p3;
    if (!valid || wave3 < Math.min(wave1,wave5)) return null;

    const ratios = {
      wave2:wave2/wave1,
      wave3:wave3/wave1,
      wave4:wave4/wave3,
      wave5:wave5/wave1
    };
    const fits = [
      ratioFit(ratios.wave2,.236,.618,.886),
      ratioFit(ratios.wave3,1,1.618,3),
      ratioFit(ratios.wave4,.1,.382,.618),
      ratioFit(ratios.wave5,.382,1,1.618)
    ];
    const score = Math.round(fits.reduce((sum,value)=>sum+value,0)/fits.length*100);
    return {direction,points:points.map(({index,time,price})=>({index,time,price})),ratios,score,
      start:points[0].time,end:points[5].time,size:wave1+wave3+wave5};
  }

  const candidates = [];
  const first=currentOnly ? Math.max(0,pivots.length-6) : 0;
  for (let start=first; start<=pivots.length-6; start+=1) {
    const points = pivots.slice(start,start+6);
    if (!directionOf(points)) continue;
    const candidate = describe(points);
    if (!candidate) continue;
    if (currentOnly) {
      // Only the first pullback from the latest confirmed fifth wave is relevant.
      const [origin,,,,four,five]=points;
      const age=candles.at(-1).index-five.index;
      if (age>Math.min(10,Math.max(2,five.index-four.index))) continue;
      const up=candidate.direction==="up";
      const tail=candles.filter(bar=>bar.time>five.time);
      if (!tail.length || tail.some(bar=>up
        ? bar.high>five.price || bar.low<=origin.price
        : bar.low<five.price || bar.high>=origin.price)) continue;
      if (up ? tail.at(-1).close>=five.price : tail.at(-1).close<=five.price) continue;
      candidate.age=age;
    }
    candidates.push(candidate);
  }
  candidates.sort((a,b)=>b.end-a.end || b.score-a.score || b.size-a.size);
  return {candidates,pivotCount:pivots.length,insufficientBars:false};
}

const elliottFrames = [
  ["day","일봉"],
  ["week","주봉"],
  ["month","월봉"]
];

export function findElliottWavesByFrame(frames) {
  return Object.fromEntries(elliottFrames.map(([interval]) => {
    const bars = frames?.[interval];
    return [interval,{
      barCount:Array.isArray(bars) ? bars.length : 0,
      ...findElliottWaves(bars,{currentOnly:true})
    }];
  }));
}

export function findElliottScenarios(bars,parents=[],radius=2) {
  const {candles,pivots,minimumSwing,insufficientBars}=extractElliottPivots(bars,false,radius);
  if (insufficientBars || pivots.length<2) return {scenarios:[],pivotCount:pivots.length,insufficientBars};
  const current=candles.at(-1);
  const lastPivot=pivots.at(-1);
  const previousPivot=pivots.at(-2);
  const recent=candles.slice(-21);
  const intervals=recent.slice(1).map((bar,index)=>bar.time-recent[index].time)
    .filter(interval=>interval>0).sort((a,b)=>a-b);
  const barSeconds=intervals[Math.floor(intervals.length/2)] ?? 86400;
  const projectedTime=(barsAhead)=>current.time+Math.max(1,Math.round(barsAhead))*barSeconds;
  const maxPatternAge=Math.min(16,Math.max(2,(lastPivot.index-previousPivot.index)*3));
  if (current.index-lastPivot.index>maxPatternAge) {
    return {scenarios:[],pivotCount:pivots.length,insufficientBars:false};
  }
  // Rank by distance from the central Fibonacci projection, not probability.
  function project(points,activeWave) {
    const direction=directionOf(points), sign=signFor(direction);
    const [origin,one,two,three,four]=points;
    const length=Math.abs(one.price-origin.price);
    const duration=Math.max(2,one.index-origin.index);
    const invalidation=[null,null,origin,two,one,four][activeWave].price;
    const now=current.close;
    const scenarios=[];
    for (const [name,ratio,color] of [
      ["기준",1,"#61d6ff"],["단축",.618,"#ffbf69"],["확장",1.618,"#ff8796"]
    ]) {
      let turn, end;
      if (activeWave===3) {
        const floor=Math.max(sign*now,sign*one.price);
        turn=sign*(floor+Math.max(length*.236,sign*two.price+length*1.618-floor)*ratio);
        end=turn-sign*Math.min(Math.abs(turn-two.price)*.382,Math.abs(turn-one.price)*.75);
      } else if (activeWave===5) {
        const floor=Math.max(sign*now,sign*three.price);
        end=sign*(floor+Math.max(length*.236,sign*four.price+length-floor)*ratio);
        if (Math.abs(three.price-two.price)<Math.min(length,Math.abs(end-four.price))) continue;
      } else {
        const peak=activeWave===2?one:three;
        const retrace=activeWave===2?length*.5:Math.abs(three.price-two.price)*.382;
        const room=sign*(now-invalidation);
        const depth=Math.max(room*.15,retrace-sign*(peak.price-now));
        turn=now-sign*Math.min(room*.9,depth/ratio);
        end=sign*Math.max(sign*peak.price+length*.15*ratio,
          sign*turn+length*(activeWave===2?1.618:1)*ratio);
        if (activeWave===4 && Math.abs(three.price-two.price)<Math.min(length,Math.abs(end-turn))) continue;
      }
      const path=[{time:current.time,price:now}];
      if (turn!=null) path.push({time:projectedTime(duration*.5),price:turn});
      let time=projectedTime(duration*(turn==null?1:1.5));
      path.push({time,price:end});
      // Complete the projected impulse without allowing wave 4 to overlap wave 1.
      if (activeWave<=3) {
        const third=activeWave===2?end:turn;
        const thirdLength=Math.abs(third-(activeWave===2?turn:two.price));
        if (activeWave===2) {
          end=third-sign*Math.min(thirdLength*.382,Math.abs(third-one.price)*.75);
          path.push({time:projectedTime(duration*2),price:end});
        }
        let fifthLength=Math.max(length*ratio,Math.abs(third-end)+length*.05);
        if (thirdLength<length) fifthLength=Math.min(fifthLength,thirdLength);
        end+=sign*fifthLength;
        time=projectedTime(duration*(activeWave===2?3:2.5));
        path.push({time,price:end});
      }
      path.slice(1).forEach((point,i)=>{
        point.wave=activeWave+i;
        point.transition=point.wave===5?"5파 종료":point.wave+"파 종료 / "+(point.wave+1)+"파 시작";
      });
      const margin=Math.min(length*.06,Math.abs(end-path.at(-2).price)*.25,end*.1);
      if (!(margin>0) || path.some(p=>p.price<=0)) continue;
      scenarios.push({anchors:points.map(({time,price})=>({time,price})),name,color,direction,activeWave,nextWave:Math.min(5,activeWave+1),
        points:path,invalidation,target:{low:end-margin,high:end+margin,center:end,time}});
    }
    return {scenarios,pivotCount:pivots.length,insufficientBars:false};
  }
  const signFor=direction=>direction==="up"?1:-1;
  const validWave2=(points,direction)=>{
    const [p0,p1,p2]=points,sign=signFor(direction);
    return sign*(p1.price-p0.price)>0 && sign*(p2.price-p0.price)>0 &&
      sign*(p1.price-p2.price)>0;
  };
  const currentMoves=(direction,from,to,minimum=minimumSwing*.25)=>
    signFor(direction)*(to-from)>=minimum;

  const counts=[];
  if (pivots.length>=5) {
    const points=pivots.slice(-5),direction=directionOf(points);
    if (direction) {
      const [p0,p1,p2,p3,p4]=points,sign=signFor(direction);
      const wave1=Math.abs(p1.price-p0.price);
      const valid=validWave2(points,direction) && sign*(p3.price-p1.price)>0 &&
        sign*(p4.price-p1.price)>0 && sign*(p3.price-p4.price)>0;
      const targetB=p4.price+sign*wave1*1.618;
      const progressing=valid && current.index>p4.index && currentMoves(direction,p4.price,current.close) &&
        (direction==="up"?current.close<targetB:current.close>targetB);
      if (progressing) {
        counts.push(project(points,5));
      }
    }
  }
  if (pivots.length>=4) {
    const points=pivots.slice(-4),direction=directionOf(points);
    if (direction) {
      const [p0,p1,p2,p3]=points,sign=signFor(direction);
      const valid=validWave2(points,direction) && sign*(p3.price-p1.price)>0;
      const correcting=sign*(p3.price-current.close)>=minimumSwing*.25 &&
        sign*(current.close-p1.price)>0;
      if (valid && current.index>p3.index && correcting) {
        counts.push(project(points,4));
      }
    }
  }
  if (pivots.length>=3) {
    const points=pivots.slice(-3),direction=directionOf(points);
    if (direction) {
      const [p0,p1,p2]=points,sign=signFor(direction);
      if (validWave2(points,direction) && current.index>p2.index && currentMoves(direction,p2.price,current.close)) {
        const wave1=Math.abs(p1.price-p0.price);
        const wave3High=p2.price+sign*wave1*1.618;
        if (direction==="up"?current.close<wave3High:current.close>wave3High) {
          counts.push(project(points,3));
        }
      }
    }
  }
  if (pivots.length>=2) {
    const points=pivots.slice(-2),direction=directionOf(points);
    if (direction) {
      const [p0,p1]=points,sign=signFor(direction);
      const correcting=currentMoves(direction,current.close,p1.price) && sign*(current.close-p0.price)>0;
      if (current.index>p1.index && correcting) {
        counts.push(project(points,2));
      }
    }
  }
  const ranked=counts.filter(c=>c.scenarios.length).map(c=>linkCount(c,parents))
    .sort((a,b)=>b.fit-a.fit);
  return ranked.length ? {...ranked[0],alternatives:ranked} :
    {scenarios:[],pivotCount:pivots.length,insufficientBars:false};
}

function linkCount(count,parents) {
  const route=count.scenarios[0];
  const links=parents.map(parent=>({...parent,inside:route.anchors[0].time>=parent.start,
    aligned:route.direction===parent.motion}));
  const fit=links.reduce((n,l)=>n+(l.inside?(l.aligned?2:1):0),0);
  return {...count,links,fit};
}

function legUp(route) {
  return (route.direction==="up")===(route.activeWave==="A" || route.activeWave%2===1);
}

// Compare active legs separately from the impulse-direction score used to rank counts.
export function waveHierarchy(counts) {
  const rows=["month","week","day"].map((key,i)=>{
    const r=counts[key]?.scenarios?.[0];
    if (!r) return null;
    const n=r.activeWave;
    return {wave:n,up:legUp(r),stage:n==="A"?"초반":n<=2?"초반":n===3?"중반":"후반",
      kind:n%2?"추진":"조정",link:counts[key].links?.find(l=>l.interval===(i===1?"month":"week"))};
  });
  const [m,w,d]=rows;
  let direction="방향 비교 보류";
  if (m && w && d) {
    direction=m.up===w.up && w.up===d.up ? "세 주기 모두 "+(m.up?"상승":"하락")
      : (w.up===d.up?"주·일":m.up===w.up?"월·주":"월·일")+"만 같은 방향";
  } else if (rows.filter(Boolean).length===2) {
    const [a,b]=rows.map((r,i)=>r&&i).filter(i=>i!==null);
    direction=["월","주","일"][a]+"·"+["월","주","일"][b]+(rows[a].up===rows[b].up?" 같은 방향":" 반대 방향");
  }
  const links=[w?.link,d?.link];
  const structure=links.some(l=>l&&!l.inside)?"시작 구간 불일치":
    links.every(l=>l?.inside)?"상위 기간 내 형성":"연결 미확정";
  return {rows,direction,structure};
}

// Compare the selected counts, not the size variants of a single projection.
export function compareWaveViews(counts,a,b) {
  const keys=["month","week","day"];
  const [parent,child]=keys.indexOf(a)<keys.indexOf(b)?[a,b]:[b,a];
  const upper=counts[parent]?.scenarios?.[0],lower=counts[child]?.scenarios?.[0];
  if (!upper || !lower) return {kind:"unknown",label:"비교 불가"};
  const inside=counts[child].links?.find(link=>link.interval===parent)?.inside;
  const trend=upper.direction===lower.direction;
  const motion=legUp(upper)===legUp(lower);
  const wave=upper.activeWave===lower.activeWave;
  const kind=trend && motion && inside ? "match" : trend || motion ? "partial" : "opposite";
  const label=kind==="match"?"관점 일치":trend && motion?"기간 미확인":
    motion?"방향만 일치":trend?"추세만 일치":"방향 상반";
  return {kind,label,trend,motion,wave,inside};
}

function legContext(route,interval,frames) {
  const pivot=route.anchors.at(-1);
  const up=legUp(route);
  const next=frames[interval].find(b=>b[0]>pivot.time)?.[0] ?? Infinity;
  // Aggregated bars are stamped at their open. Use the actual extremum day when available.
  const day=frames.day?.findLast(b=>b[0]>=pivot.time && b[0]<next && b[up?3:2]===pivot.price);
  return {interval,start:day?.[0]??pivot.time,motion:up?"up":"down",wave:route.activeWave};
}

export function findElliottScenariosByFrame(frames) {
  const result={},parents=[];
  for (const interval of ["month","week","day"]) {
    const bars=frames?.[interval];
    const count=findElliottScenarios(bars,parents);
    result[interval]={barCount:bars?.length??0,...count};
    const route=count.scenarios[0];
    if (route) parents.push(legContext(route,interval,frames));
  }
  return result;
}

// A correction requires a recent complete impulse, not just an opposite-direction tick.
function correctionCount(bars,completed) {
  const anchors=completed.points.map(({time,price})=>({time,price}));
  const end=anchors.at(-1),now=bars.at(-1),sign=completed.direction==="up"?-1:1;
  const size=Math.abs(end.price-anchors[0].price);
  const step=Math.max(1,Math.round((now[0]-end.time)/completed.age));
  const duration=Math.max(2,completed.points[5].index-completed.points[4].index);
  const scenarios=[];
  for (const [name,ratio,color] of [["기준",.382,"#61d6ff"],["단축",.236,"#ffbf69"],["확장",.5,"#ff8796"]]) {
    const a=end.price+sign*size*ratio;
    if ((a-now[4])*sign<=0) continue;
    const b=a-sign*size*ratio*.5,c=b+sign*size*ratio;
    if (Math.min(a,b,c)<=0) continue;
    const points=[{time:now[0],price:now[4]}];
    for (const [i,price] of [a,b,c].entries()) {
      const wave="ABC"[i];
      points.push({time:now[0]+step*duration*(i+1),price,wave,
        transition:wave==="C"?"C파 종료":wave+"파 종료 / "+"ABC"[i+1]+"파 시작"});
    }
    scenarios.push({name,color,anchors,direction:sign>0?"up":"down",activeWave:"A",nextWave:"B",
      points,invalidation:end.price,target:{center:c,time:points.at(-1).time}});
  }
  return {scenarios};
}

const viewKeys=["month","week","day"];
export function waveOptions(frames) {
  const pools={};
  for (const key of viewKeys) {
    const bars=frames[key];
    const choices=new Map();
    for (const radius of [2,3,5,1]) {
      const found=findElliottScenarios(bars,[],radius);
      for (const count of found.alternatives??[]) {
        const route=count.scenarios[0];
        const id=route.direction+route.activeWave;
        if (!choices.has(id)) choices.set(id,count);
      }
    }
    const completed=findElliottWaves(bars,{currentOnly:true}).candidates[0];
    if (completed) {
      const correction=correctionCount(bars,completed);
      if (correction.scenarios.length) choices.set("A",correction);
    }
    pools[key]=[...choices.values()];
  }
  return pools;
}

// One shared future time axis per interval. Each count keeps its own historical pivots.
export function allWaveMarks(pool,completed) {
  const colors=["#53d8ff","#ffb65e","#6ce1aa","#ff8d9c","#beabff","#f4db67"];
  const endTime=Math.max(...pool.flatMap(c=>c.scenarios.map(r=>r.points.at(-1).time)));
  const marks=pool.flatMap(({scenarios},index)=>{
    const base=scenarios[0],color=colors[index%colors.length];
    const forecast={anchors:[...base.anchors,base.points[0]],startTime:base.points[0].time,endTime,color};
    return scenarios.map(({points,name},i)=>({
      type:"polyline",points,name,elliott:true,detail:true,forecast,
      waveLabel:i?null:(index+1)+"번 "+base.activeWave+"파"+(legUp(base)?"↑":"↓"),
      color:i?color+"88":color,style:i?"dot":"dash",showTransitions:!index && !i
    }));
  });
  if (completed && !pool.some(c=>c.scenarios[0].activeWave==="A")) {
    marks.push({type:"polyline",points:completed.points,elliott:true,detail:true,
      color:"#f4db67",waveLabel:"5파 완료"});
  }
  return marks;
}

function frameWaveMarks(frames) {
  const pools=waveOptions(frames);
  const completed=findElliottWavesByFrame(frames);
  return Object.fromEntries(viewKeys.map(key=>[key,allWaveMarks(pools[key],completed[key].candidates[0])]));
}

export function selectedViews(frames,pools,selection) {
  const result={},parents=[];
  for (const key of viewKeys) {
    const count=pools[key][selection[key]??0];
    result[key]=count?linkCount(count,parents):{scenarios:[]};
    if (count) parents.push(legContext(count.scenarios[0],key,frames));
  }
  return result;
}

export function compareCandidate(frames,pools,selection,key,index) {
  const views=selectedViews(frames,pools,{...selection,[key]:index});
  const matches=viewKeys.filter(k=>k!==key).map(k=>({key:k,...compareWaveViews(views,key,k)}));
  const available=matches.filter(m=>m.kind!=="unknown");
  const score=available.reduce((sum,m)=>sum+(m.kind==="match"?2:m.kind==="partial"?1:0),0);
  const level=available.length<2?"비교 제한":score>=3?"높음":score>=2?"보통":"낮음";
  return {matches,score,level};
}

function transitionText(point) {
  return point.wave===5 || point.wave==="C" ? point.wave+"파" :
    point.wave+"→"+(typeof point.wave==="number"?point.wave+1:point.wave==="A"?"B":"C");
}

function tile(label, symbol, run, selected) {
  const control = button(label, run, selected);
  if (symbol) {
    const icon = element("span", symbol);
    icon.className = "chart-tile-icon";
    icon.setAttribute("aria-hidden","true");
    control.prepend(icon);
  }
  return control;
}

function grid() {
  const list = element("div", "");
  list.className = "chart-tool-grid";
  return list;
}

const drawingKey = "tradeinsight:drawings:v2:";
const rsiKey = "tradeinsight:rsi-levels:v1";
function validRsiLevels(pair) {
  return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
    && pair[0] >= 0 && pair[0] < pair[1] && pair[1] <= 100;
}
function removeTestDrawings() {
  try {
    for (let i=localStorage.length-1; i>=0; i-=1) {
      const key=localStorage.key(i);
      if (key?.startsWith("tradeinsight:draw:")) localStorage.removeItem(key);
    }
  } catch { /* Browser storage may be unavailable. */ }
}

export function setupChartTools({redraw,moveTo,getView,alternatives,loadComparison,getElliottFrames,selectElliottFrame}) {
  const dialog = get("chart-tool-dialog"), body = get("chart-tool-body"), task = get("chart-task");
  const noteStatus = get("chart-tool-status"), canvas = get("market-chart"), secondCanvas = get("secondary-market-chart");
  removeTestDrawings();
  const options = initialOptions();
  try {
    const levels = JSON.parse(localStorage.getItem(rsiKey));
    if (validRsiLevels(levels)) options.rsiLevels = levels;
  } catch { /* Use the default levels if no saved preference is available. */ }
  function setRsiLevels(levels) {
    options.rsiLevels = levels;
    try { localStorage.setItem(rsiKey, JSON.stringify(levels)); }
    catch { /* Keep the preference for this session. */ }
  }
  let selectedDrawing, moving = false;
  let series, symbol, frame, saved = [], pending, replay, timer, comparison, compareRequest = 0, section, message = "";
  function store() {
    try {
      localStorage.setItem(drawingKey + symbol + ":" + frame, JSON.stringify(saved));
    } catch {
      noteStatus.textContent = "Drawings are saved for this session.";
    }
  }
  function readDrawings() {
    try {
      const data = JSON.parse(localStorage.getItem(drawingKey + symbol + ":" + frame) || "[]");
      return data.filter(drawing => drawings[drawing.type] && drawing.points?.length &&
        drawing.points.every(p => Number.isFinite(p.price) && Number.isFinite(p.time)));
    } catch {
      return [];
    }
  }
  function stopTimer() {
    clearInterval(timer);
    timer = null;
    get("chart-play").textContent = "Play";
  }
  function showDrawingOptions(menu = "") {
    get("drawing-colors").hidden = menu !== "color";
    get("drawing-styles").hidden = menu !== "style";
    for (const name of ["color","style"]) get("drawing-"+name).setAttribute("aria-expanded",String(menu===name));
  }
  function selectDrawing(drawing) {
    selectedDrawing = saved.includes(drawing) ? drawing : null;
    moving = false;
    showDrawingOptions();
    redraw();
  }
  for (const [name,panel] of [["color","drawing-colors"],["style","drawing-styles"]]) {
    get("drawing-"+name).onclick = () => showDrawingOptions(get(panel).hidden ? name : "");
  }
  for (const control of document.querySelectorAll("#drawing-actions [data-color],#drawing-actions [data-style]")) {
    if (control.dataset.color) control.style.setProperty("--swatch",control.dataset.color);
    control.onclick = () => {
      if (!selectedDrawing) return;
      const attribute = control.dataset.color ? "color" : "style";
      selectedDrawing[attribute] = control.dataset[attribute];
      store();showDrawingOptions();redraw();
    };
  }
  get("drawing-move").onclick = () => {
    if (!selectedDrawing) return;
    moving = !moving;
    showDrawingOptions();
    redraw();
  };
  get("drawing-delete").onclick = () => {
    saved = saved.filter(drawing=>drawing!==selectedDrawing);
    store();selectDrawing(null);
  };
  function drawingOptions() {
    const visible = selectedDrawing && options.layers.drawings && !replay && !pending;
    get("drawing-actions").hidden = !visible;
    get("drawing-move").setAttribute("aria-pressed",String(moving));
    get("drawing-move-hint").hidden = !moving;
    if (visible) {
      get("drawing-color").style.color = selectedDrawing.color || "#e6ba6e";
      for (const button of get("drawing-styles").querySelectorAll("button")) {
        button.setAttribute("aria-pressed",String(button.dataset.style === (selectedDrawing.style || "solid")));
      }
    }
    return Boolean(visible && moving);
  }
  function status() {
    task.hidden = !pending && !replay && !message;
    canvas.classList.toggle("annotating",Boolean(pending));
    get("chart-finish").hidden = pending?.type !== "polyline";
    get("chart-step").hidden = !replay;
    get("chart-play").hidden = !replay;
    get("chart-step").disabled = replay?.end >= series?.bars.length;
    get("chart-play").disabled = get("chart-step").disabled;
    if (pending) {
      const [name,count] = drawings[pending.type];
      noteStatus.textContent = pending.type === "freehand" ? "Drag to draw"
        : name + " · " + (count === Infinity ? pending.points.length + " points · tap Finish" : pending.points.length + "/" + count + " · tap the chart");
    }
    if (replay) noteStatus.textContent = "Replay · " + replay.end + " / " + series.bars.length + " candles";
    if (message) noteStatus.textContent = message;
  }
  function update() {
    status();
    redraw();
  }
  function finishDrawing() {
    if (pending.points.length >= (pending.type === "note" ? 1 : drawings[pending.type][1] === 1 ? 1 : 2)) {
      saved = [...saved.slice(-249), pending];
      store();
    }
    pending = null;
    update();
  }
  function stopMode() {
    pending = null;
    selectedDrawing = null;
    moving = false;
    showDrawingOptions();
    replay = null;
    message = "";
    stopTimer();
    update();
  }
  function step() {
    if (!replay || replay.end >= series.bars.length) return;
    replay.end += 1;
    const {start,windowSize} = getView();
    if (replay.end > start + windowSize) moveTo(replay.end - windowSize);
    if (replay.end >= series.bars.length) stopTimer();
    update();
  }
  function replayFromView() {
    pending = null;
    message = "";
    const {start} = getView();
    replay = {end:Math.min(start+12,series.bars.length-1)};
    dialog.close();
    update();
  }

  get("chart-finish").onclick = finishDrawing;
  get("chart-stop").onclick = stopMode;
  get("chart-step").onclick = step;
  get("chart-play").onclick = () => {
    if (timer) return stopTimer();
    if (!replay || replay.end >= series.bars.length) return;
    timer = setInterval(step, 600);
    get("chart-play").textContent = "Pause";
  };
  const sections = {
    root() {
      const list = grid();
      for (const [id,label] of Object.entries(toolbox)) list.append(tile(label,toolSymbols[id],()=>render(id)));
      body.append(list);
    },
    types() {
      const list = grid();
      for (const [id,[label,symbol]] of Object.entries(types)) {
        list.append(tile(label,symbol,()=>{
          options.type = id;
          dialog.close();
          update();
        },options.type === id));
      }
      body.append(list);
    },
    indicators() {
      const onPrice = grid(), below = grid();
      const form = get("rsi-settings-template").content.firstElementChild.cloneNode(true);
      const low = form.elements.low, high = form.elements.high;
      [low.value, high.value] = options.rsiLevels;
      form.hidden = options.lower !== "RSI";
      form.oninput = () => high.setCustomValidity("");
      form.onsubmit = event => {
        event.preventDefault();
        const levels = [low.valueAsNumber, high.valueAsNumber];
        if (!validRsiLevels(levels)) {
          high.setCustomValidity("Upper must be greater than lower.");
          high.reportValidity();
          return;
        }
        setRsiLevels(levels);
        dialog.close();
        update();
      };
      for (const name of overlays) onPrice.append(button(indicatorNames[name], event => {
        const selected = !activeOverlays(saved.some(m=>m.forecast)).includes(name);
        if (name==="BOLL") forecastBands=false;
        options.overlays = selected ? [...options.overlays,name] : options.overlays.filter(value=>value!==name);
        event.currentTarget.setAttribute("aria-pressed",String(selected));
        update();
      },activeOverlays(saved.some(m=>m.forecast)).includes(name)));
      for (const name of lower) below.append(button(indicatorNames[name] || "None",()=>{
        options.lower = options.lower === name ? "none" : name;
        form.hidden = options.lower !== "RSI";
        [...below.children].forEach((control,index) => control.setAttribute("aria-pressed",String(lower[index]===options.lower)));
        update();
      },options.lower===name));
      body.append(form,element("h4","On the price chart"),onPrice,element("h4","Below the chart"),below);
    },
    draw() {
      const note = document.createElement("input");
      note.placeholder = "Note text";
      note.setAttribute("aria-label","Note text");
      note.maxLength = 50;
      for (const [heading,ids] of drawGroups) {
        const list = grid();
        for (const id of ids) {
          const [label,,symbol] = drawings[id];
          list.append(tile(label,symbol,()=>{
            const text = note.value.trim();
            if (id === "note" && !text) {
              note.focus();
              return;
            }
            dialog.close();
            message = "";
            replay = null; stopTimer();
            options.layers.drawings = true;
            pending = {type:id, points:[], text};
            update();
          }));
        }
        body.append(element("h4",heading),list);
      }
      function removeDrawing(clear) {
        if (clear) { saved = []; setAllWaves(null); }
        else saved.pop();
        selectedDrawing = null;
        store();update();
        render("draw");
      }
      const actions = grid();
      const undo = button("Undo last drawing",()=>removeDrawing(false));
      const clear = button("Clear drawings",()=>removeDrawing(true));
      undo.disabled = clear.disabled = !saved.length;
      actions.append(undo,clear);
      body.append(note,actions);
    },
    layers() {
      for (const [id,label] of Object.entries(layers)) body.append(button(label,()=>{
        options.layers[id] = !options.layers[id];
        render("layers"); update();
      },options.layers[id]));
    },
    signals() {
      const {start,windowSize} = getView();
      const index = Math.min(start + windowSize, replay?.end ?? series.bars.length) - 1;
      const date = new Date(series.bars[index][0]*1000);
      body.append(element("p", date.toLocaleString("en-US",{timeZone:"America/New_York"})+" ET"));
      for (const [label,value] of signalsAt(series,index,options.rsiLevels)) {
        const row = element("p","");
        row.className = "chart-signal";
        row.append(element("strong",label),element("span",value));
        body.append(row);
      }
    },
    compare() { pickComparison("compare"); },
    dual() { pickComparison("dual"); },
    replay() {
      if (series.bars.length > 1) body.append(button("Start at visible window",replayFromView));
      else body.append(element("p","Replay requires at least two candles."));
      if (replay) body.append(button("Exit replay",()=>{dialog.close();stopMode();}));
    },
    settings() {
      body.append(button("Log price scale",()=>{options.log=!options.log;render("settings");update();},options.log));
      body.append(button("Green up candles",()=>{options.greenUp=!options.greenUp;render("settings");update();},options.greenUp));
      body.append(button("Reset chart appearance",()=>{
        Object.assign(options,initialOptions());setRsiLevels(defaultRsiLevels);render("settings");update();
      }));
    }
  };
  function pickComparison(mode) {
    const info = element("p",mode === "compare" ? "Overlay relative performance from the first shared candle." : "Show a second symbol over the same dates.");
    const select = document.createElement("select");
    select.setAttribute("aria-label","Comparison symbol");
    for (const name of alternatives.filter(name=>name!==symbol)) {
      const item = element("option",name); item.value=name; select.append(item);
    }
    body.append(info,select,button("Apply",async()=>{
      const request = ++compareRequest;
      const name = select.value;
      info.textContent = "Loading " + name + "…";
      try {
        const chart = await loadComparison(name,frame);
        if (request !== compareRequest || !dialog.open || section !== mode) return;
        if (!chart) throw new Error("No comparable history");
        comparison = {mode, chart, symbol:name};
        dialog.close(); update();
      } catch {
        if (request === compareRequest) info.textContent = "Price history is unavailable for " + name + ".";
      }
    }),button("Remove comparison",()=>{
      comparison = null;
      dialog.close(); update();
    }));
  }
  function render(next) {
    section = next;
    dialog.dataset.section = next;
    get("chart-tool-title").textContent = toolbox[next] || (next === "types" ? "Line Type"
      : next === "elliott" ? "엘리어트분석" : "Chart Toolbox");
    body.replaceChildren();
    if (!["types","root","elliott"].includes(next)) body.append(button("‹ Toolbox",()=>render("root")));
    sections[next]();
    body.querySelector("button")?.focus();
  }
  function open(next) {
    if (!series && next !== "elliott") return;
    stopTimer();
    render(next);
    dialog.showModal();
    if (next==="elliott") {
      body.querySelector(".wave-choice[aria-pressed=true]")?.focus({preventScroll:true});
      dialog.scrollTop=0;
    }
  }
  get("chart-type").onclick = () => open("types");
  get("chart-tools").onclick = () => open("root");
  get("chart-elliott-candidates").onclick = () => open("elliott");
  get("chart-tool-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel",event=>event.stopPropagation());
  dialog.addEventListener("close",()=>{compareRequest+=1;});

  const allButton=get("chart-elliott-all");
  let allWaves=null;
  function setAllWaves(marks) {
    allWaves=marks;
    allButton.setAttribute("aria-pressed",String(Boolean(allWaves)));
  }
  allButton.onclick=async()=>{
    if (allWaves) {
      setAllWaves(null);
      message="";
      update();
      return;
    }
    const frames=getElliottFrames?.();
    const pools=frames && frameWaveMarks(frames);
    const target=pools && [frame,"day","week","month"].find(key=>pools[key]?.length);
    if (!target) {
      message="일·주·월봉에 현재 표시할 파동 후보가 없습니다.";
      update();
      return;
    }
    allButton.disabled=true;
    try {
      const owner=symbol;
      const start=Math.min(...pools[target].map(m=>(m.forecast?.anchors??m.points)[0].time));
      await selectElliottFrame(target,{start,end:frames[target].at(-1)[0]});
      if (symbol!==owner || frame!==target || !series) return;
      options.layers.drawings=true;
      forecastBands=true;
      setAllWaves(pools);
      stopMode();
    } catch (error) {
      message=error.message;
      update();
    } finally {
      allButton.disabled=false;
    }
  };
  const detailButton=get("chart-elliott-detail");
  let detailsOn=false,forecastBands=true;
  function activeOverlays(forecast) {
    return forecast && forecastBands && !options.overlays.includes("BOLL")
      ? [...options.overlays,"BOLL"] : options.overlays;
  }
  function setDetails(on) {
    detailsOn=on;
    detailButton.setAttribute("aria-pressed",String(on));
    detailButton.title=on?"세부 파동 숨기기":"세부 파동 보기";
  }
  function detailMarks(marks) {
    const main=marks.find(m=>m.elliott && m.type==="polyline");
    const anchors=main?.forecast ? main.forecast.anchors : main?.points;
    const {start,windowSize}=getView();
    const bars=series.bars.slice(start,start+windowSize);
    return elliottDetails(bars,anchors);
  }
  detailButton.onclick=()=>{
    if (!series) return;
    setDetails(!detailsOn);
    if (detailsOn) options.layers.drawings=true;
    message=!detailsOn?"":detailMarks(allWaves?.[frame]??saved).length
      ? "민트색 점선 · 실제 봉의 세부 변곡점 (조건을 충족한 구간만 번호 표시)"
      : "이 구간에는 확인된 세부 변곡점이 부족합니다.";
    update();
  };
  function currentMarks(marks,bars) {
    if (!marks.some(m=>m.elliott)) return marks;
    const latest=bars.at(-1);
    const current=findElliottWaves(bars,{currentOnly:true}).candidates[0];
    return marks.filter(m=>!m.elliott || (m.forecast
      ? m.forecast.startTime===latest?.[0] && m.points[0].price===latest?.[4]
      : current && current.end===m.waveEnd && current.start===m.waveStart));
  }
  function drawElliottCandidate(candidate,index) {
    setAllWaves(null);
    const colors=["#c45bff","#58d7ff","#ff8cbb","#ffc857","#70dfaa","#ff9070"];
    const color=colors[index%colors.length];
    const identity={waveStart:candidate.start,waveEnd:candidate.end};
    const wave={...identity,type:"polyline",points:candidate.points.map(({time,price})=>({time,price})),
      color,style:"solid",elliott:true};
    const labels=candidate.points.slice(1).map((point,labelIndex)=>({
      ...identity,type:"note",points:[{time:point.time,price:point.price}],text:String(labelIndex+1),color,elliott:true
    }));
    saved=[...saved.filter(drawing=>!drawing.elliott),wave,...labels].slice(-250);
    options.layers.drawings=true;
    selectedDrawing=null;
    moving=false;
    replay=null;
    message=(candidate.direction==="up"?"상승":"하락")+" 5파 후보를 표시했습니다. 점수는 규칙·비율 적합도이며 예측 확률이 아닙니다.";
    store();
    dialog.close();
    update();
  }
  function drawElliottScenario(routes) {
    setAllWaves(null);
    const [scenario]=routes;
    const forecast={anchors:[...scenario.anchors,scenario.points[0]],startTime:scenario.points[0].time,endTime:scenario.target.time};
    const marks=routes.map(({points,color,name})=>({
      type:"polyline",points,color,style:"dash",elliott:true,forecast,name,showTransitions:points===scenario.points
    }));
    saved=[...saved.filter(d=>!d.elliott),...marks].slice(-250);
    forecastBands=true;
    options.layers.drawings=true;
    selectedDrawing=null;
    moving=false;
    replay=null;
    const targets=scenario.points.slice(1).map(p=>p.wave+"파 $"+p.price.toFixed(2));
    message=`${scenario.name} 예상 · ${targets.join(" → ")}`;
    store();
    dialog.close();
    update();
  }
  function waveTime(stamp) {
    return new Intl.DateTimeFormat("ko-KR",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",
      hour:"2-digit",minute:"2-digit"}).format(stamp*1000);
  }
  function appendElliottCandidate(panel,candidate,index,interval,label) {
    const card=element("article","");
    card.className="elliott-candidate";
    const title=element("strong",`${candidate.direction==="up"?"상승":"하락"} 후보 ${index+1} · 5파 종료 후 ${candidate.age}봉 · 적합도 ${candidate.score}/100`);
    const dates=element("span",`${waveTime(candidate.start)} – ${waveTime(candidate.end)} ET`);
    const prices=element("small",candidate.points.map((point,pointIndex)=>
      `${pointIndex===0?"시작":pointIndex+"파"} ${point.price.toFixed(2)}`).join(" · "));
    const ratios=element("small",
      `2파 ${candidate.ratios.wave2.toFixed(2)} · 3파 ${candidate.ratios.wave3.toFixed(2)} · 4파 ${candidate.ratios.wave4.toFixed(2)} · 5파 ${candidate.ratios.wave5.toFixed(2)}`);
    const choose=button(`${label}으로 전환해 그리기`,async()=>{
      choose.disabled=true;
      try {
        await selectElliottFrame(interval,candidate);
        if (!series) throw new Error(`${label} 차트 데이터를 불러오지 못했습니다.`);
        const current=findElliottWaves(series.bars,{currentOnly:true}).candidates[0];
        if (!current || current.start!==candidate.start || current.end!==candidate.end) {
          throw new Error("현재 유효한 후보가 아닙니다. 다시 분석하세요.");
        }
        drawElliottCandidate(current,index);
      } catch (error) {
        choose.disabled=false;
        const status=panel.querySelector(".elliott-draw-status") || element("p","");
        status.className="elliott-draw-status";
        status.setAttribute("role","status");
        status.textContent=error instanceof Error ? error.message : `${label} 주기 전환에 실패했습니다.`;
        panel.append(status);
      }
    });
    card.append(title,dates,prices,ratios,choose);
    panel.append(card);
  }
  function appendElliottScenario(panel,routes,interval,label,bars) {
    const [scenario]=routes;
    const card=element("article","");
    card.className="elliott-scenario";
    const direction=scenario.direction==="up"?"상승":"하락";
    const title=element("strong",scenario.activeWave==="A"?`${direction} A파 조정 중 · C파 종료까지 예상`:`${direction} 추세 · ${scenario.activeWave}파 ${scenario.activeWave%2?"진행":"조정"} 중 · 5파 종료까지 예상`);
    const basis=element("span",`${waveTime(scenario.points[0].time)} ET · 종가 $${scenario.points[0].price.toFixed(2)} · 무효화 $${scenario.invalidation.toFixed(2)}`);
    const first=bars.findIndex(b=>b[0]===scenario.anchors[0].time);
    const past=bars.slice(Math.max(0,Math.min(first-3,bars.length-15)));
    const history=past.map(b=>b[4]);
    const anchors=scenario.anchors.map(p=>({...p,x:12+168*past.findIndex(b=>b[0]===p.time)/(past.length-1)}));
    const bands=study({bars,closes:bars.map(b=>b[4]),studies:new Map()},"BOLL").lines
      .map(line=>line.values.slice(-history.length));
    const values=[...history,...anchors.map(p=>p.price),...bands.flat().filter(Number.isFinite),...routes.flatMap(r=>r.points.map(p=>p.price))];
    const min=Math.min(...values),max=Math.max(...values);
    const y=price=>126-105*(price-min)/(max-min||1);
    const preview=element("div","");
    const start=scenario.points[0].time;
    const x=time=>180+166*(time-start)/(scenario.target.time-start);
    const pastLine=values=>values.flatMap((v,i)=>Number.isFinite(v)?[[12+168*i/(history.length-1),y(v)]]:[]);
    const band=[...pastLine(bands[0]),...pastLine(bands[2]).reverse()];
    const nowY=y(scenario.points[0].price);
    preview.innerHTML=`<svg viewBox="0 0 360 151" width="100%" role="img" aria-label="회색 종가와 볼린저밴드, 민트색 파동과 점선 예상 경로" stroke-linecap="round" stroke-linejoin="round" font-family="system-ui">
      <rect width="360" height="151" rx="10" fill="#0d1929"/>
      <path d="M10 32H350 M10 74H350 M10 116H350" stroke="#1d2c3e" stroke-width=".8"/>
      <polygon fill="#7398b6" fill-opacity=".12" points="${band.join(" ")}"/>
      <polyline fill="none" stroke="#64859d" stroke-opacity=".55" stroke-width=".9" stroke-dasharray="2 4" points="${pastLine(bands[1]).join(" ")}"/>
      <polyline fill="none" stroke="#8ba1b7" stroke-width="1.25" points="${pastLine(history).join(" ")}"/>
      <path d="M180 9V131" stroke="#50677a" stroke-dasharray="2 4"/>
      <polyline fill="none" stroke="#62dabb" stroke-width="2.25" points="${anchors.map(p=>[p.x,y(p.price)]).join(" ")} 180,${nowY}"/>
      ${anchors.map((p,i)=>`<circle cx="${p.x}" cy="${y(p.price)}" r="2.7" stroke="#62dabb" stroke-width="1.6" fill="#0d1929"/>
        <text x="${p.x}" y="${y(p.price)+(p.price>(anchors[i-1]??anchors[1]).price?-8:14)}" text-anchor="middle" fill="#84e5ca" font-size="11" font-weight="600" stroke="#0d1929" stroke-width="3" paint-order="stroke">${i}</text>`).join("")}
      ${[...routes].reverse().map(r=>`<polyline fill="none" stroke="${r.color}" opacity="${r===scenario?1:.82}" stroke-width="${r===scenario?2.2:1.5}" stroke-dasharray="${r===scenario?"5 4":"3 4"}" points="${r.points.map(p=>[x(p.time),y(p.price)]).join(" ")}"/>`).join("")}
      ${scenario.points.slice(1).map((p,i)=>`<circle cx="${x(p.time)}" cy="${y(p.price)}" r="3" stroke="#0d1929" fill="${scenario.color}"/><text x="${Math.min(341,x(p.time))}" y="${y(p.price)+(p.price>scenario.points[i].price?-8:14)}" text-anchor="middle" font-size="11" font-weight="600" fill="${scenario.color}" stroke="#0d1929" stroke-width="3" paint-order="stroke">${transitionText(p)}</text>`).join("")}
      <circle cx="180" cy="${nowY}" r="6" fill="#62dabb" opacity=".22"/>
      <circle cx="180" cy="${nowY}" r="3.5" fill="#62dabb" stroke="#0d1929"/>
      <text x="180" y="146" text-anchor="middle" fill="#a4b9c9" font-size="10">현재</text></svg>`;
    const extra=element("details","");
    extra.append(element("summary","파동별 가격과 분석 기준"),basis,
      element("small",anchors.map((p,i)=>(i?i+"파":"시작")+" $"+p.price.toFixed(2)).join(" → ")),
      element("small","회청색 음영은 볼린저밴드 · 실제 종가 20봉 기준 ±2σ. 예상 경로 계산에는 사용하지 않습니다."));
    card.append(title,preview);
    for (const p of scenario.points.slice(1)) {
      const label=element("small",`${scenario.name} · $${p.price.toFixed(2)} · ${p.transition} 예상`);
      label.style.color=scenario.color;
      extra.append(label);
    }
    const targets=element("div","");
    targets.className="wave-targets";
    targets.style.gridTemplateColumns="auto repeat("+(scenario.points.length-1)+",minmax(0,1fr))";
    targets.append(element("small","예상가"));
    for (const p of scenario.points.slice(1)) targets.append(element("small",p.wave+"파 끝"));
    for (const route of routes) {
      for (const text of [route.name,...route.points.slice(1).map(p=>"$"+p.price.toFixed(2))]) {
        const cell=element("small",text);
        cell.style.color=route.color;
        targets.append(cell);
      }
    }
    card.append(targets);
    const draw=button(`${label} 차트에 예상 경로 ${routes.length}개 그리기`,async()=>{
      draw.disabled=true;
      try {
        await selectElliottFrame(interval,{start:scenario.anchors[0].time,end:scenario.points[0].time});
        if (!series) throw new Error(`${label} 차트 데이터를 불러오지 못했습니다.`);
        drawElliottScenario(routes);
      } catch (error) {
        draw.disabled=false;
        const status=card.querySelector(".elliott-draw-status") || element("p","");
        status.className="elliott-draw-status";
        status.setAttribute("role","status");
        status.textContent=error instanceof Error ? error.message : `${label} 주기 전환에 실패했습니다.`;
        card.append(status);
      }
    });
    card.append(draw,extra);
    panel.append(card);
  }
  function showElliottCandidates(state) {
    const results=element("div","");
    results.className="elliott-timeframes";
    results.setAttribute("aria-live","polite");
    const frames=state?.frames??getElliottFrames?.();
    if (!frames) {
      results.append(element("p","분석할 시세 이력이 없습니다. 차트 시세를 불러온 뒤 다시 확인하세요."));
      body.append(results);
      return;
    }
    const analyzed=state?.analyzed??findElliottWavesByFrame(frames);
    const pools=state?.pools??waveOptions(frames);
    const selection=state?.selection??{};
    if (!state) {
      const initial=findElliottScenariosByFrame(frames);
      for (const key of viewKeys) {
        const r=initial[key].scenarios[0];
        selection[key]=Math.max(0,pools[key].findIndex(c=>c.scenarios[0].activeWave===r?.activeWave &&
          c.scenarios[0].direction===r.direction));
      }
    }
    const scenarios=selectedViews(frames,pools,selection);
    const order=[...elliottFrames].reverse();
    const hierarchy=waveHierarchy(scenarios);
    const choices=element("div","");
    choices.className="wave-choices";
    choices.setAttribute("role","group");
    choices.setAttribute("aria-label","주기별 현재 파동과 첫 예상 전환 가격");
    const items=[];
    const detail=element("div","");
    detail.className="wave-scroll";
    const relation=element("div","");
    relation.className="wave-relation";
    relation.setAttribute("aria-live","polite");
    function select(key) {
      relation.replaceChildren();
      for (const item of items) {
        item.panel.hidden=item.key!==key;
        item.control.setAttribute("aria-pressed",String(item.key===key));
        const comparison=item.key===key?{kind:"selected",label:"비교 기준"}:compareWaveViews(scenarios,key,item.key);
        const tag=element("span",comparison.label);
        tag.dataset.match=comparison.kind;
        relation.append(tag);
        item.control.setAttribute("aria-label",item.caption+" · "+comparison.label);
      }
      detail.scrollTop=0;
    }
    results.append(choices,relation,detail);
    for (const [interval,label] of order) {
      const result=analyzed[interval];
      const currentScenario=scenarios[interval];
      const panel=element("section","");
      panel.className="elliott-timeframe";
      panel.id="wave-panel-"+interval;
      const route=currentScenario.scenarios[0];
      const control=button("",()=>select(interval));
      control.className="wave-choice";
      control.setAttribute("aria-controls",panel.id);
      control.append(element("span",label+(pools[interval].length>1?" · 후보 "+(selection[interval]+1):"")));
      if (route) {
        const up=legUp(route);
        const row=hierarchy.rows[items.length];
        const phase=element("strong",route.activeWave+"파 "+(up?"↑":"↓"));
        phase.style.color=up?"#69e6c0":"#ffa2a9";
        const trace=element("span","");
        const prices=[...route.anchors,...route.points].map(p=>p.price);
        const lo=Math.min(...prices),range=Math.max(...prices)-lo||1;
        const coords=prices.map((v,i)=>[4+92*i/(prices.length-1),36-31*(v-lo)/range]);
        const split=route.anchors.length;
        trace.innerHTML=`<svg viewBox="0 0 100 41" aria-hidden="true">
          <path d="M${coords[split][0]} 1v39" stroke="#64738b" stroke-dasharray="2 3"/>
          <polyline points="${coords.slice(0,split+1).join(" ")}" fill="none" stroke="#62dabb" stroke-width="2"/>
          <polyline points="${coords.slice(split).join(" ")}" fill="none" stroke="${route.color}" stroke-width="2" stroke-dasharray="4 2"/>
          <circle cx="${coords[split][0]}" cy="${coords[split][1]}" r="3" fill="#62dabb"/></svg>`;
        control.append(phase,element("small",row.stage+" · "+row.kind),trace,element("small",route.activeWave+"파 끝 예상"),element("b","$"+route.points[1].price.toFixed(2)));
      } else {
        control.append(element("strong","미확정"),element("small",result.insufficientBars?"시세 부족":result.candidates.length?"5파 조정 후보":"진행 후보 없음"));
      }
      choices.append(control);
      items.push({key:interval,control,panel,caption:control.textContent,available:Boolean(route||result.candidates.length)});
      panel.setAttribute("aria-label",label+" 상세");
      const heading=element("div","");
      heading.className="wave-heading";
      heading.append(element("strong",label+" 상세"),element("span",frames[interval]?.length ? new Date(frames[interval].at(-1)[0]*1000).toISOString().slice(0,10)+" 기준" : "시세 없음"));
      panel.append(heading);
      const notes=element("div","");
      if (route) {
        const path=element("div","");
        path.className="wave-path";
        path.append(element("span","파동 위치 추정"));
        for (let i=0;i<items.length;i++) {
          const row=hierarchy.rows[i];
          if (i) path.append(element("span",row?.link?.inside?"›":"∥"));
          path.append(element("b",order[i][1]+(row?(" ①②③④⑤"[row.wave]??row.wave):" ?")));
        }
        panel.append(path);
      }
      if (route) {
        const list=element("div","");
        list.className="wave-options";
        list.setAttribute("role","group");
        list.setAttribute("aria-label",label+" 파동 해석 선택");
        const ranked=pools[interval].map((candidate,index)=>({
          candidate,index,...compareCandidate(frames,pools,selection,interval,index)
        })).sort((a,b)=>b.score-a.score);
        ranked.forEach(({candidate,index,matches,level})=>{
          const r=candidate.scenarios[0];
          const choice=button("",()=>{
            if (selection[interval]===index) return;
            selection[interval]=index;
            body.replaceChildren();
            showElliottCandidates({frames,analyzed,pools,selection,key:interval});
            body.querySelector(".elliott-timeframe:not([hidden]) .wave-options [aria-pressed=true]")?.focus({preventScroll:true});
          },selection[interval]===index);
          const name=element("strong",`${index+1} · ${r.direction==="up"?"상승":"하락"}${r.activeWave==="A"?" 조정":" 추세"} · ${r.activeWave}파 ${legUp(r)?"↑":"↓"}`);
          const grade=element("b","정합성 "+level);
          grade.dataset.level=level;
          choice.append(name,grade);
          for (const match of matches) {
            const text=order.find(([key])=>key===match.key)[1]+" "+match.label;
            const badge=element("span",text);
            badge.dataset.match=match.kind;
            choice.append(badge);
          }
          list.append(choice);
        });
        panel.append(list);
        const compare=element("details","");
        compare.className="wave-comparison";
        compare.append(element("summary",label+" 기준 · 다른 주기와 비교"));
        for (const [key,name] of order) {
          if (key===interval) continue;
          const match=compareWaveViews(scenarios,interval,key);
          const msg=match.kind==="unknown"?"진행 후보 없음":[
            match.trend?"추세 일치":"추세 반대",match.motion?"진행 방향 일치":"진행 방향 반대",
            match.wave?"같은 파동 번호":"다른 파동 번호",match.inside?"상위 기간 내":"기간 미확인"
          ].join(" · ");
          compare.append(element("p",name+" — "+msg));
        }
        panel.append(compare);
      }
      if (currentScenario.links?.length) {
        const reasons=currentScenario.links.map(l=>{
          const name=l.interval==="month"?"월봉":"주봉";
          return name+" "+l.wave+"파"+(!l.inside?"보다 먼저 시작":l.aligned?"와 추세 일치":"와 추세 반대");
        });
        notes.append(element("p",`상위 기간 점수 ${currentScenario.fit}/${2*reasons.length} · ${reasons.join(" / ")}`));
      } else if (interval!=="month" && currentScenario.scenarios.length) {
        notes.append(element("p","상위 파동 미확정 · 독립 분석"));
      }
      if (!currentScenario.scenarios.length) {
        panel.append(element("p","현재 데이터 시점에서 미완성 파동 조건을 확인하지 못했습니다."));
      }
      if (currentScenario.scenarios.length) appendElliottScenario(panel,currentScenario.scenarios,interval,label,frames[interval]);
      if (result.insufficientBars) panel.append(element("p","분석에 최소 20개 봉이 필요합니다."));
      for (const [index,candidate] of result.candidates.entries()) {
        appendElliottCandidate(panel,candidate,index,interval,label);
      }
      if (notes.childElementCount) (panel.querySelector(".elliott-scenario details")??panel).append(notes);
      detail.append(panel);
    }
    const available=items.filter(item=>item.available);
    select(state?.key??available.find(item=>item.key===frame)?.key ?? available.at(-1)?.key ?? "day");
    const help=element("details","");
    help.className="wave-help";
    help.append(element("summary","차트 읽는 법과 후보 선정 기준"),
      element("p","화살표는 현재 파동 방향, 민트색 점은 현재가, 점선은 예상 경로입니다. 각 미니 차트는 독립적인 가격축을 사용합니다."),
      element("p","후보는 변곡점 탐색 폭을 달리한 파동 해석입니다. 번호는 고정되며 정합성이 높은 순으로 표시합니다. 같은 추세와 파동 번호는 하나로 묶습니다. 기준·단축·확장은 선택한 해석 안의 가격 변형입니다."),
      element("p","다른 두 주기에서 선택한 후보와 비교합니다. 관점 일치 2점, 부분 일치 1점, 상반 0점으로 합계 3~4점은 높음, 2점은 보통, 0~1점은 낮음입니다. 비교 대상이 부족하면 등급을 보류합니다."),
      element("p","관점 일치는 하위 후보가 상위 파동 기간에 시작하고 추세와 현재 진행 방향이 모두 같다는 뜻입니다. 파동 번호는 달라도 됩니다. 같은 시세에서 나온 비교이며 예측 확률이 아닙니다."),
      element("p","초반(1·2파), 중반(3파), 후반(4·5파)은 5파 중 순서입니다. 남은 시간을 의미하지 않습니다."),
      element("p","›는 하위 후보가 상위 파동 기간 안에서 시작했다는 뜻입니다. 세부파동 번호까지 검증한 것은 아닙니다. ∥는 연결되지 않은 독립 추정입니다."),
      element("p","방향 비교는 현재 진행 중인 파동 기준입니다. 상위 기간 점수는 상위 파동 시작 이후 형성되면 1점, 하위 추세가 상위 진행 방향과 같으면 1점을 더합니다. 조정 중에는 추세와 진행 방향이 반대입니다."),
      element("p","완성된 5파는 마지막 변곡점 이후 5파 소요 기간 이내(최소 2봉, 최대 10봉)의 조정만 표시합니다. 예상 경로는 비율에 따른 가정이며 매매 신호가 아닙니다."));
    detail.append(help);
    body.append(results);
  }
  sections.elliott=showElliottCandidates;
  return {
    waveWindow(key,bars,size,refresh) {
      if (!allWaves) return size;
      if (refresh) {
        const frames=getElliottFrames();
        setAllWaves(frames && frameWaveMarks(frames));
        return size;
      }
      const marks=allWaves[key];
      if (!marks?.length) return size;
      const first=Math.min(...marks.map(m=>(m.forecast?.anchors??m.points)[0].time));
      const index=bars.findIndex(bar=>bar[0]===first);
      return index<0?size:Math.max(size,bars.length-index);
    },
    extendSeries(next) {
      if (replay) {
        const stamp = series.bars[replay.end - 1]?.[0];
        const index = next.bars.findIndex(bar => bar[0] >= stamp);
        if (index >= 0) replay.end = index + 1;
      }
      series = next;
      saved=currentMarks(saved,next.bars);
    },
    updateSeries(next, nextSymbol, nextFrame) {
      comparison = null;
      compareRequest += 1;
      series = next;
      if (symbol!==nextSymbol) setAllWaves(null);
      symbol = nextSymbol;
      frame = nextFrame;
      setDetails(false);
      detailButton.hidden=!next;
      saved = next ? currentMarks(readDrawings(),next.bars) : [];
      forecastBands=true;
      get("chart-type").hidden = !series;
      get("chart-tools").hidden = !series;
      if (dialog.open) dialog.close();
      stopMode();
    },
    pause:stopTimer,
    chartOptions() {
      const batch=allWaves?.[frame];
      const marks = replay
        ? saved.filter(mark => mark.points.every(point => point.time <= series.bars[replay.end-1][0]))
        : batch ? [...saved.filter(m=>!m.elliott),...batch]
        : saved.filter(mark=>!mark.forecast || mark.forecast.startTime===series?.bars.at(-1)?.[0]);
      const forecast=marks.find(mark=>mark.forecast)?.forecast;
      const details=detailsOn && !replay && series ? detailMarks(marks) : [];
      const drawings=[...marks,...details];
      if (pending?.points.length) drawings.push(pending);
      return {...options, overlays:activeOverlays(forecast), selectedDrawing, drawings,
        compare:comparison?.mode === "compare" ? {...comparison.chart,symbol:comparison.symbol} : null,
        forecast,
        end:replay?.end};
    },
    secondary() { return comparison?.mode === "dual" ? comparison : null; },
    drawingOptions,
    selectDrawing,
    pointsToMove() { return moving ? selectedDrawing?.points : null; },
    moveDrawing(points) {
      if (!moving || !selectedDrawing) return;
      selectedDrawing.points = points;
      redraw();
    },
    finishMove() { if (moving) { moving = false; store(); redraw(); } },
    activeDrawing() { return pending?.type; },
    addPoint(point) {
      if (!point || !pending) return;
      if (pending.points.length < 500) pending.points.push(point);
      if (pending.points.length >= drawings[pending.type][1]) finishDrawing();
      else update();
    },
    finishFreehand() { if (pending?.type === "freehand") finishDrawing(); },
    replayEnd() { return replay?.end; },
    secondaryCanvas:secondCanvas
  };
}
