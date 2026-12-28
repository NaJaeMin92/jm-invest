import {editableDrawing} from "./chart-annotations.js?v=64";
import {loadWatchSentiment} from "./market-panels.js?v=104";
import {tradeEvidence} from "./assets/trade-evidence.js?v=2";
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

  return {candles,pivots:filterSwings(extrema,minimumSwing),minimumSwing,insufficientBars:false};
}

function filterSwings(extrema,minimumSwing) {
  const pivots = [];
  for (const point of extrema) {
    const last = pivots.at(-1);
    if (last?.kind === point.kind) {
      if (point.kind === "high" ? point.price > last.price : point.price < last.price) pivots[pivots.length-1] = point;
    } else if (!last || Math.abs(point.price-last.price) >= minimumSwing) {
      pivots.push(point);
    }
  }
  return pivots;
}

// Prefer confirmed turns on this interval. Short legs may need a finer series.
export function elliottDetails(bars,anchors=[],color="#4ee6c4",finer=[]) {
  const {pivots}=extractElliottPivots(bars,true);
  const marks=[];
  function add(points) {
    if (points.length<3) return;
    marks.push({type:"polyline",points,color,style:"dash",detail:true});
    const prices=points.map(p=>p.price*Math.sign(points[1].price-points[0].price));
    const [a,b,c,d]=prices;
    const impulse=impulseShape(points);
    const zigzag=points.length===4 && b>a && c>a && c<b && d>b;
    const labels=impulse?["i","ii","iii","iv","v"]:zigzag?["a","b","c"]:null;
    if (labels) points.slice(1).forEach((point,i)=>marks.push({
      type:"note",points:[point],text:"("+labels[i]+")",color,detail:true
    }));
  }
  if (anchors.length<2) add(pivots);
  for (let i=1;i<anchors.length;i++) {
    const from=anchors[i-1],to=anchors[i],up=to.price>from.price;
    function turns(source) {
      const inner=source.filter(p=>p.time>from.time && p.time<to.time);
      if (inner[0]?.kind===(up?"low":"high")) inner.shift();
      if (inner.at(-1)?.kind===(up?"high":"low")) inner.pop();
      return inner;
    }
    let inner=turns(pivots);
    if (!inner.length && finer.length && finer[0][0]<=from.time && finer.at(-1)[0]>=to.time) {
      inner=turns(extractElliottPivots(finer.filter(b=>b[0]>=from.time && b[0]<=to.time),true).pivots);
    }
    add([from,...inner,to]);
  }
  return marks;
}

export function candidateDetails(bars,marks,finer=[]) {
  const seen=new Set(),details=[];
  for (const mark of marks) {
    if (!mark.elliott || mark.type!=="polyline") continue;
    const anchors=mark.forecast?.anchors??mark.points;
    // Stored price variants have separate copies of the same pivots.
    const color=mark.forecast ? mark.forecast.color??"#d3a1ff" : mark.color;
    const id=JSON.stringify([color,anchors]);
    if (seen.has(id)) continue;
    seen.add(id);
    const parts=elliottDetails(bars,anchors,color,finer);
    for (const part of parts) part.dashOffset=(seen.size-1)*4;
    details.push(...parts);
  }
  return seen.size?details:elliottDetails(bars);
}

function directionOf(points) {
  if (points.length < 2) return null;
  const direction=points[0].kind==="low"?"up":"down";
  return points.every((point,index)=>
    point.kind===((index%2===0)===(direction==="up")?"low":"high")) ? direction : null;
}

// Strict standard impulses only. Do not infer intrabar order at a shared pivot.
function impulseShape(points) {
  if (points.length!==6) return false;
  const sign=Math.sign(points[1].price-points[0].price);
  const [a,b,c,d,e,f]=points.map(p=>sign*p.price);
  return b>a && c>a && c<b && d>b && e>b && e<d && f>d &&
    d-c+1e-10>=Math.min(b-a,f-e);
}

function intactLegs(candles,points) {
  for (let i=1;i<points.length;i++) {
    const a=points[i-1],b=points[i];
    const low=Math.min(a.price,b.price),high=Math.max(a.price,b.price);
    for (let j=a.index+1;j<b.index;j++) {
      if (candles[j].low<low || candles[j].high>high) return false;
    }
  }
  return true;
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
    if (!impulseShape(points) || !intactLegs(candles,points)) return null;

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
  ["fourHour","4시간"],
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

// A daily extremum can confirm a 4h turn even at the left edge of intraday history.
// Never substitute a daily candle for a missing intraday price or timestamp.
function dailyTurns(candles,daily) {
  if (!daily?.length || !candles.length) return [];
  const day=t=>Math.floor(t/86400);
  const byDate=new Map();
  for (const candle of candles) {
    const key=day(candle.time);
    if (!byDate.has(key)) byDate.set(key,[]);
    byDate.get(key).push(candle);
  }
  const result=[];
  for (let i=daily.length-3;i>=2;i--) {
    const bar=daily[i],date=day(bar[0]);
    if (date<day(candles[0].time)) break;
    if (day(daily[i+2][0])>day(candles.at(-1).time) || !byDate.has(date)) continue;
    const neighbors=[daily[i-2],daily[i-1],daily[i+1],daily[i+2]];
    for (const [kind,field,sign] of [["low",3,-1],["high",2,1]]) {
      if (!neighbors.every(b=>sign*(bar[field]-b[field])>0)) continue;
      const match=byDate.get(date).find(c=>Math.abs(c[kind]-bar[field])<.005);
      if (match) result.push({index:match.index,time:match.time,kind,price:match[kind]});
    }
  }
  return result;
}

export function findElliottScenarios(bars,radius=2,scale=1,daily) {
  const extracted=extractElliottPivots(bars,false,radius);
  const {candles,minimumSwing,insufficientBars}=extracted;
  let pivots=extracted.pivots;
  const broad=scale>1;
  if (broad && !insufficientBars) {
    const turns=[...pivots,...dailyTurns(candles,daily)].sort((a,b)=>a.index-b.index);
    // The order of a high and low inside one bar is unknown.
    const unique=turns.filter((p,i)=>![turns[i-1],turns[i+1]].some(q=>q?.index===p.index && q.kind!==p.kind));
    pivots=filterSwings(unique,minimumSwing*scale);
  }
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
  // Coarser counts may skip small turns, but never a breach of a wave boundary.
  function intact(points,activeWave) {
    const last=points.at(-1);
    if (!intactLegs(candles,points)) return false;
    if (broad && points.some((p,i)=>i && p.index-points[i-1].index<3)) return false;
    const tail=candles.filter(c=>c.index>last.index);
    if (tail.some(c=>last.kind==="low"?c.low<last.price:c.high>last.price)) return false;
    if (activeWave===2 || activeWave===4) {
      const boundary=points[activeWave===2?0:1];
      if (tail.some(c=>points[0].kind==="low"?c.low<=boundary.price:c.high>=boundary.price)) return false;
    }
    return true;
  }
  function project(points,activeWave) {
    if (!intact(points,activeWave)) return {scenarios:[]};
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
      if (!impulseShape([...points,...path.slice(1)])) continue;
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
  function considerThird(points) {
    const direction=directionOf(points);
    if (!direction) return;
    const [p0,p1,p2]=points,sign=signFor(direction);
    if (!validWave2(points,direction) || current.index<=p2.index ||
        !currentMoves(direction,p2.price,current.close)) return;
    const length=Math.abs(p1.price-p0.price);
    const limit=sign*p2.price+length*1.618;
    if (sign*current.close>=limit) return;
    if (broad) {
      const age=current.index-p2.index;
      if (age>Math.min(48,Math.max(6,(p2.index-p0.index)*2))) return;
      const tail=candles.filter(c=>c.index>p2.index);
      const peak=Math.max(...tail.map(c=>sign>0?c.high:-c.low));
      // A lower-degree pullback can occur inside wave 3. Reject a spent projection
      // or a deep reversal rather than reviving an old count on a small bounce.
      if (peak>=limit || peak-sign*current.close>(peak-sign*p2.price)*.618) return;
    }
    counts.push(project(points,3));
  }
  if (pivots.length>=3) considerThird(pivots.slice(-3));
  if (broad && pivots.length>=4) considerThird(pivots.slice(-4,-1));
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
  const ranked=counts.filter(c=>c.scenarios.length);
  return ranked.length ? {...ranked[0],alternatives:ranked} :
    {scenarios:[],pivotCount:pivots.length,insufficientBars:false};
}

function legUp(route) {
  return (route.direction==="up")===(route.activeWave==="A" || route.activeWave%2===1);
}

export function waveAction(route,bars,zone=waveActionRange(route,bars)) {
  const current=route?.points?.[0]?.price;
  const target=route?.points?.[1]?.price;
  if (![current,target].every(Number.isFinite) || current===target) return "";
  const side=target>current?"매수":"매도";
  return side+(zone && current>=zone.low && current<=zone.high?"구간":"대기");
}

export function waveActionRange(route,bars) {
  const pivot=route?.anchors?.at(-1);
  const current=route?.points?.[0];
  const target=route?.points?.[1]?.price;
  if (!bars?.length || !pivot || ![pivot.price,current?.price,target].every(Number.isFinite)
      || pivot.price<=0 || target===current.price) return null;
  const start=bars.findIndex(bar=>bar[0]===pivot.time);
  if (start<0 || bars.at(-1)[0]!==current.time) return null;
  const buy=target>current.price;
  let extreme=pivot.price;
  for (let i=start+1;i<bars.length;i++) {
    const [,,h,l]=bars[i];
    if (!(Number.isFinite(h) && h>=l && l>0) || (buy?l<pivot.price:h>pivot.price)) return null;
    extreme=buy?Math.max(extreme,h):Math.min(extreme,l);
  }
  const span=Math.abs(extreme-pivot.price);
  if (!span) return null;
  const lower=Math.min(extreme,pivot.price)+span*.382;
  const digits=lower<1?4:2;
  const low=Number(lower.toFixed(digits));
  const high=Number((Math.max(extreme,pivot.price)-span*.382).toFixed(digits));
  return {low,high};
}

export function findElliottScenariosByFrame(frames) {
  return Object.fromEntries(elliottFrames.map(([key])=>{
    const bars=frames?.[key];
    return [key,{barCount:bars?.length??0,...findElliottScenarios(bars)}];
  }));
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

const viewKeys=elliottFrames.map(([key])=>key);
export function matchingWaves(a,b,days) {
  const near=(x,y,limit)=>Math.abs(x-y)<=Math.max(x,y)*limit;
  return a.direction===b.direction && a.activeWave===b.activeWave &&
    a.anchors.length===b.anchors.length && a.anchors.length>=2 &&
    a.anchors.every((p,i)=>Math.abs(p.time-b.anchors[i].time)<=days*86400 &&
      near(p.price,b.anchors[i].price,.005)) &&
    Math.sign(a.points[1].price-a.points[0].price)===Math.sign(b.points[1].price-b.points[0].price) &&
    near(a.points[1].price,b.points[1].price,.01);
}

// Relative volume is supporting evidence only. Compare like sessions for short US afternoons.
const sessionHour=new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"});
export function originVolume(bars,index,fourHour=false) {
  const volume=bars[index]?.[5];
  if (!Number.isFinite(volume) || volume<=0) return null;
  const slot=i=>sessionHour.format(bars[i][0]*1000);
  const originSlot=fourHour?slot(index):null;
  const samples=[];
  for (let i=index-1;i>=0 && samples.length<20;i--) {
    if (fourHour && slot(i)!==originSlot) continue;
    const value=bars[i][5];
    if (Number.isFinite(value) && value>0) samples.push(value);
  }
  if (samples.length<5) return null;
  samples.sort((a,b)=>a-b);
  const mid=Math.floor(samples.length/2);
  return volume/((samples[mid]+samples[Math.floor((samples.length-1)/2)])/2);
}

// Rank only observed legs. Unknown components are neutral, never projected evidence.
function waveRank(candidate,bars,key,detail,peers) {
  const anchors=candidate.scenarios[0].anchors;
  const volume=originVolume(bars,bars.findIndex(b=>b[0]===anchors[0].time),key==="fourHour");
  const lengths=anchors.slice(1).map((p,i)=>Math.abs(p.price-anchors[i].price));
  const ratios=[null,[.382,.5,.618,.786],[1,1.618,2.618],[.236,.382,.5],[.618,1,1.618]];
  let fib=0,structure=0;
  for (let i=0;i<lengths.length;i++) {
    if (i) {
      const ratio=lengths[i]/lengths[i===3?2:0];
      const distance=Math.min(...ratios[i].map(r=>Math.abs(Math.log(ratio/r))));
      fib+=Math.max(-1,1-distance*4);
    }
    const start=anchors[i],end=anchors[i+1];
    const inner=detail.filter(p=>p.time>start.time && p.time<end.time);
    const up=end.price>start.price;
    if (inner[0]?.kind===(up?"low":"high")) inner.shift();
    if (inner.at(-1)?.kind===(up?"high":"low")) inner.pop();
    if (!inner.length) continue;
    const leg=[start,...inner,end];
    const [a,b,c,d]=leg.map(p=>Math.sign(end.price-start.price)*p.price);
    const fits=i%2===0?impulseShape(leg):leg.length===4 && b>a && c>a && c<b && d>b;
    if (fits) structure++;
  }
  const contrast=lengths.length>=4?
    Math.min(1,Math.abs(lengths[1]/lengths[0]-lengths[3]/lengths[2])/.3):0;
  return 3*structure/lengths.length + 2*fib/Math.max(1,lengths.length-1) +
    contrast + peers + Math.max(-1,Math.min(1,Math.log2(volume??1)));
}

export function waveOptions(frames) {
  const pools={};
  for (const key of viewKeys) {
    const bars=frames[key];
    const choices=new Map();
    const daily=key==="fourHour"?frames.day:undefined;
    for (const [radius,scale] of [[2,1],[3,1],[5,1],[1,1],[3,2.25],[5,3.5],[8,5]]) {
      const found=findElliottScenarios(bars,radius,scale,daily);
      for (const count of found.alternatives??[]) {
        const route=count.scenarios[0];
        const id=[route.direction,route.activeWave,route.anchors[0].time].join("/");
        if (!choices.has(id)) choices.set(id,{...count,broad:scale>1});
      }
    }
    const completed=findElliottWaves(bars,{currentOnly:true}).candidates[0];
    if (completed) {
      const correction=correctionCount(bars,completed);
      if (correction.scenarios.length) choices.set("A",correction);
    }
    pools[key]=[...choices.values()];
  }
  const days={fourHour:1,day:1,week:7,month:31};
  for (const key of viewKeys) {
    if (!pools[key].length) continue;
    const detail=extractElliottPivots(frames[key],true).pivots;
    for (const candidate of pools[key]) {
      const peers=viewKeys.filter(other=>other!==key && pools[other].some(peer=>
        matchingWaves(candidate.scenarios[0],peer.scenarios[0],Math.max(days[key],days[other]))));
      candidate.rank=waveRank(candidate,frames[key],key,detail,peers.length);
    }
    pools[key].sort((a,b)=>b.rank-a.rank);
  }
  for (const key of viewKeys) for (const candidate of pools[key]) {
    candidate.matches=[];
    for (const [other,label] of elliottFrames) {
      if (key===other) continue;
      pools[other].forEach((peer,i)=>{
        if (matchingWaves(candidate.scenarios[0],peer.scenarios[0],Math.max(days[key],days[other])))
          candidate.matches.push(label+" "+(i+1)+"번");
      });
    }
  }
  return pools;
}

// One shared future time axis per interval. Each count keeps its own historical pivots.
export function allWaveMarks(pool,completed) {
  const colors=["#53d8ff","#ffb65e","#6ce1aa","#ff8d9c","#beabff","#f4db67","#68a2ff","#fb88dc","#bcdf87","#e59360"];
  const endTime=Math.max(...pool.flatMap(c=>c.scenarios.map(r=>r.points.at(-1).time)));
  const marks=pool.flatMap(({scenarios,matches},index)=>{
    const base=scenarios[0],color=colors[index%colors.length];
    const forecast={anchors:[...base.anchors,base.points[0]],startTime:base.points[0].time,endTime,color};
    return scenarios.map(({points,name},i)=>({
      type:"polyline",points,name,elliott:true,detail:true,forecast,candidate:index,matches,
      waveLabel:i?null:(index+1)+"번 "+base.activeWave+"파"+(legUp(base)?"↑":"↓"),
      color:i?color+"88":color,style:i?"dot":"dash",showTransitions:!index && !i
    }));
  });
  if (completed && !pool.some(c=>c.scenarios[0].activeWave==="A")) {
    marks.push({type:"polyline",points:completed.points,elliott:true,detail:true,
      color:"#f4db67",candidate:pool.length,waveLabel:(pool.length+1)+"번 5파 완료"});
  }
  return marks;
}

// Show all projected paths by default, with one set of transition labels.
export function selectedWaveMarks(marks,candidate=0,routeName="전체") {
  const candidates=marks.filter(mark=>mark.candidate===candidate);
  const routes=new Set(candidates.filter(m=>m.name===routeName).map(m=>m.candidate));
  const visible=routeName==="전체"?candidates:candidates.filter(m=>!m.forecast || (routes.has(m.candidate)?m.name===routeName:m.waveLabel));
  const forecasts=visible.filter(m=>m.forecast);
  if (!forecasts.length) return visible;
  const endTime=Math.max(...forecasts.map(m=>m.points.at(-1).time));
  const paths=new Map();
  return visible.map(mark=>{
    if (!mark.forecast) return mark;
    if (!paths.has(mark.forecast)) paths.set(mark.forecast,{...mark.forecast,endTime});
    return {...mark,forecast:paths.get(mark.forecast),showTransitions:mark===forecasts[0]};
  });
}

export function frameWaveMarks(frames) {
  const pools=waveOptions(frames);
  const completed=findElliottWavesByFrame(frames);
  return Object.fromEntries(viewKeys.map(key=>[key,allWaveMarks(pools[key],completed[key].candidates[0])]));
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

export function setupChartTools({getConversion,redraw,moveTo,getView,alternatives,loadComparison,getEvidenceChart,priceGuides,getElliottFrames,getFinerBars,fitWaveStart,selectElliottFrame}) {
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
    selectedDrawing = editableDrawing(drawing) && saved.includes(drawing) ? drawing : null;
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
    if (!editableDrawing(selectedDrawing)) return;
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
      : next === "elliott" ? "엘리어트분석" : next==="evidence"?"매매근거":"Chart Toolbox");
    body.replaceChildren();
    if (!["types","root","elliott","evidence"].includes(next)) body.append(button("‹ Toolbox",()=>render("root")));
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

  const evidenceButton=get("chart-evidence");
  let evidence,quoteSigma;
  function renderEvidenceSigma() {
    const line=body.querySelector(".evidence-sigma");
    if (!line) return;
    const {value,text}=quoteSigma??{};
    line.querySelector("span").textContent=text??"자료 부족";
    line.dataset.tone=value>=1?"green":value<=-1?"red":"orange";
    line.lastChild.setAttribute("aria-label",value>=1?"상단":value<=-1?"하단":text?"범위 내":"자료 부족");
  }
  function showEvidence() {
    body.replaceChildren();
    if (!evidence) {
      body.append(element("p","분석할 시세가 부족합니다."));
      return;
    }
    const {label,tone,rows,caption}=evidence;
    const header=element("div","");
    header.className="evidence-header";
    header.dataset.tone=tone;
    header.append(element("strong",label),element("span",caption));
    body.append(header);
    function appendRow(name,text,description) {
      const line=element("div","");
      line.className="evidence-row";
      const dot=element("i","");
      dot.className="evidence-dot";
      dot.setAttribute("role","img");
      dot.setAttribute("aria-label",description);
      line.append(element("strong",name),element("span",text),dot);
      body.append(line);
      return line;
    }
    for (const row of rows) {
      const line=appendRow(row.label,row.text,row.vote>0?"상승":row.vote<0?"하락":"중립 또는 자료 부족");
      line.dataset.tone=row.vote>0?"green":row.vote<0?"red":"orange";
    }
    appendRow("시그마","","").classList.add("evidence-sigma");
    renderEvidenceSigma();
    const sentiment=appendRow("Fear & Greed","불러오는 중","시장 심리");
    sentiment.lastChild.hidden=true;
    loadWatchSentiment(({rating,saved})=>{
      sentiment.querySelector("span").textContent=rating ? rating+(saved?" · 저장값":"") : "자료 없음";
      sentiment.dataset.rating=rating.toLowerCase();
      sentiment.lastChild.hidden=!rating;
      sentiment.lastChild.setAttribute("aria-label",rating||"자료 없음");
    }).catch(()=>{if (!sentiment.dataset.rating) sentiment.querySelector("span").textContent="자료 없음";});
    const rules=element("details","");
    rules.append(element("summary","색상 기준"),
      element("p","초록은 상승, 빨강은 하락, 주황은 중립 또는 자료 부족입니다. 엘리어트 후보의 첫 예상 방향, RSI 30~70 구간에서 50 대비 위치, 가장 가까운 빗각의 기울기, 현재가 2% 이내 지지·저항을 봅니다. 숨긴 선도 포함합니다."),
      element("p","상승과 하락의 개수 차이가 두 개 이상이면 우세한 방향을 표시합니다. 시세가 4일을 넘거나 파동·RSI가 부족하면 주황입니다."),
      element("p","시그마는 가격 옆과 같은 값입니다. +1σ 이상은 초록, −1σ 이하는 빨강, 그 사이는 주황입니다. 주간 옵션 기준을 우선하며 없으면 최근 20일 종가를 사용합니다."),
      element("p","시그마와 워치리스트의 Fear & Greed는 참고용이며 종목별 종합 판단에는 포함하지 않습니다."));
    body.append(rules,element("p","규칙에 따른 참고 정보입니다. 수익 확률이나 주문 신호를 뜻하지 않습니다."));
  }
  function updateEvidence() {
    evidence=null;
    delete evidenceButton.dataset.tone;
    evidenceButton.removeAttribute("aria-label");
    if (!series) return;
    const interval=viewKeys.includes(frame)?frame:"day";
    const {chart,asOf,daily}=getEvidenceChart(interval);
    if (!chart?.bars.length || !asOf) {
      evidenceButton.dataset.tone="orange";
      evidenceButton.setAttribute("aria-label","매매근거 · 시세 부족");
      return;
    }
    const index=chart.bars.length-1;
    const routes=waveOptions({day:daily,[interval]:chart.bars})[interval].map(c=>c.scenarios[0]);
    const inputs={price:chart.bars[index][4],index,rsi:chart.strength[index],routes,
      guides:priceGuides(chart,interval),asOf};
    const caption=symbol+" · "+elliottFrames.find(([key])=>key===interval)[1]+" · "+(interval==="fourHour"?waveTime(asOf)+" ET 시작":new Date(asOf*1000).toISOString().slice(0,10));
    evidence={...tradeEvidence(inputs),caption};
    evidenceButton.dataset.tone=evidence.tone;
    evidenceButton.setAttribute("aria-label","매매근거 · "+evidence.label);
    if (dialog.open && section==="evidence") showEvidence();
  }
  sections.evidence=showEvidence;
  evidenceButton.onclick=()=>{updateEvidence();open("evidence");};
  const allButton=get("chart-elliott-all");
  const picker=get("wave-picker");
  const selections=new Map();
  let allWaves=null, routeName="전체";
  function activeMarks(key) {
    return allWaves?.[key] && selectedWaveMarks(allWaves[key],selections.get(key),routeName);
  }
  function highlightMatch(control,matches,caption=false) {
    if (!matches?.length) return;
    const text=matches.join(" · ");
    control.classList.add("wave-match");
    control.title=[control.title,"일치 "+matches.join(" · ")].filter(Boolean).join(" · ");
    control.setAttribute("aria-description",control.title);
    if (caption) {
      const note=element("small",text);
      note.className="wave-peer";
      control.append(note);
    }
  }
  function renderPicker() {
    picker.replaceChildren();
    const choices=allWaves?.[frame]?.filter(m=>m.waveLabel)??[];
    picker.hidden=!series || !choices.length;
    if (picker.hidden) return;
    const previous=selections.get(frame);
    const selected=choices.find(mark=>mark.candidate===previous)?.candidate??choices[0].candidate;
    selections.set(frame,selected);
    const variants=[...new Set(allWaves[frame].filter(m=>m.forecast).map(m=>m.name))];
    if (variants.length>1) {
      const select=element("select","");
      select.setAttribute("aria-label","예상 경로");
      for (const name of ["전체",...variants]) select.append(element("option",name));
      select.value=variants.includes(routeName)?routeName:"전체";
      select.onchange=()=>{routeName=select.value;update();};
      picker.append(select);
    }
    picker.append(element("span","후보"));
    const controls=[];
    for (const mark of choices) {
      const id=mark.candidate;
      const control=button(mark.waveLabel,()=>{
        selections.set(frame,id);
        for (const item of controls) item.setAttribute("aria-pressed",String(item===control));
        options.layers.drawings=true;
        fitWaveStart((mark.forecast?.anchors??mark.points)[0].time);
        message="";
        update();
      },selected===id);
      controls.push(control);
      control.title="시작 $"+(mark.forecast?.anchors??mark.points)[0].price.toFixed(2);
      control.append(element("small",control.title));
      highlightMatch(control,mark.matches,true);
      control.style.setProperty("--wave",mark.color);
      picker.append(control);
    }
  }
  function setAllWaves(marks) {
    if (!marks) {selections.clear();routeName="전체";}
    allWaves=marks;
    renderPicker();
    allButton.setAttribute("aria-pressed",String(Boolean(allWaves)));
  }
  allButton.onclick=async()=>{
    if (allWaves) {
      setAllWaves(null);
      setDetails(false);
      message="";
      update();
      return;
    }
    const frames=getElliottFrames?.();
    const pools=frames && frameWaveMarks(frames);
    const target=pools && [frame,"day",...viewKeys].find(key=>pools[key]?.length);
    if (!target) {
      message="4시간·일·주·월봉에 현재 표시할 파동 후보가 없습니다.";
      update();
      return;
    }
    allButton.disabled=true;
    try {
      const owner=symbol;
      const start=(pools[target][0].forecast?.anchors??pools[target][0].points)[0].time;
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
    const {start,windowSize}=getView();
    if (allWaves && !marks.some(m=>m.elliott)) return [];
    const bars=series.bars.slice(start,start+windowSize);
    return candidateDetails(bars,marks,getFinerBars(frame));
  }
  detailButton.onclick=async()=>{
    if (!series || allButton.disabled) return;
    if (!detailsOn && !allWaves && !saved.some(m=>m.elliott) && viewKeys.includes(frame)) {
      await allButton.onclick();
      if (!allWaves || !series) return;
    }
    setDetails(!detailsOn);
    if (detailsOn) options.layers.drawings=true;
    message=detailsOn && !detailMarks(activeMarks(frame)??saved).length ? "확인된 세부 변곡점이 부족합니다." : "";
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
    const marks=routes.map(({points,color,name},i)=>({
      type:"polyline",points,color,style:i?"dot":"dash",elliott:true,forecast,name,showTransitions:i===0
    }));
    saved=[...saved.filter(d=>!d.elliott),...marks].slice(-250);
    forecastBands=true;
    options.layers.drawings=true;
    selectedDrawing=null;
    moving=false;
    replay=null;
    const targets=scenario.points.slice(1).map(p=>p.wave+"파 $"+p.price.toFixed(2));
    message=`${routes.length>1?"기준":scenario.name} 예상 · ${targets.join(" → ")}`;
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
    let [scenario]=routes;
    let shown=routes;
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
    function renderRoute() {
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
      ${[...shown].reverse().map(r=>`<polyline fill="none" stroke="${r.color}" stroke-width="${r===scenario?2.2:1.5}" stroke-dasharray="${r===scenario?"5 4":"2 4"}" points="${r.points.map(p=>[x(p.time),y(p.price)]).join(" ")}"/>`).join("")}
      ${scenario.points.slice(1).map((p,i)=>`<circle cx="${x(p.time)}" cy="${y(p.price)}" r="3" stroke="#0d1929" fill="${scenario.color}"/><text x="${Math.min(341,x(p.time))}" y="${y(p.price)+(p.price>scenario.points[i].price?-8:14)}" text-anchor="middle" font-size="11" font-weight="600" fill="${scenario.color}" stroke="#0d1929" stroke-width="3" paint-order="stroke">${transitionText(p)}</text>`).join("")}
      <circle cx="180" cy="${nowY}" r="6" fill="#62dabb" opacity=".22"/>
      <circle cx="180" cy="${nowY}" r="3.5" fill="#62dabb" stroke="#0d1929"/>
      <text x="180" y="146" text-anchor="middle" fill="#a4b9c9" font-size="10">현재</text></svg>`;
    }
    renderRoute();
    const extra=element("details","");
    extra.append(element("summary","파동별 가격과 분석 기준"),basis,
      element("small",anchors.map((p,i)=>(i?i+"파":"시작")+" $"+p.price.toFixed(2)).join(" → ")),
      element("small","회청색 음영은 볼린저밴드 · 실제 종가 20봉 기준 ±2σ. 예상 경로 계산에는 사용하지 않습니다."));
    const choices=element("div","");
    choices.className="wave-routes";
    const details=element("div","");
    function showPrices() {
      details.replaceChildren();
      for (const p of scenario.points.slice(1)) {
        const label=element("small",`${scenario.name} · $${p.price.toFixed(2)} · ${p.transition} 예상`);
        label.style.color=scenario.color;
        details.append(label);
      }
    }
    showPrices();
    extra.append(details);
    for (const route of [null,...routes]) {
      const control=button(route?.name??"전체",()=>{
        shown=route?[route]:routes;
        scenario=shown[0];
        for (const item of choices.children) item.setAttribute("aria-pressed",String(item===control));
        renderRoute();
        showPrices();
      },route===null);
      control.style.setProperty("--route",route?.color??"#a3e9cf");
      choices.append(control);
    }
    card.append(title,choices,preview);
    const targets=element("div","");
    targets.className="wave-targets";
    targets.style.gridTemplateColumns="auto repeat("+(scenario.points.length-1)+",minmax(0,1fr))";
    targets.append(element("small","예상가"));
    for (const p of scenario.points.slice(1)) targets.append(element("small",p.wave+"파 끝"));
    const conversion=getConversion();
    for (const route of routes) {
      const prices=conversion?.path(route.points);
      [route.name,...route.points.slice(1).map(p=>"$"+p.price.toFixed(2))].forEach((text,i)=>{
        const cell=element("small",text);
        cell.style.color=route.color;
        if (prices) cell.append(soxlNote(i===0?"SOXL":soxlPrice(prices[i-1])));
        targets.append(cell);
      });
    }
    if (conversion) extra.append(element("small","SOXL 추정 · 마지막 파동까지 "+conversion.days+"거래일 가정. 파동별 소요 시간에 따라 환산하므로 실제 가격과 다를 수 있습니다."));
    card.append(targets);
    const draw=button("예상경로 그리기",async()=>{
      draw.disabled=true;
      try {
        await selectElliottFrame(interval,{start:scenario.anchors[0].time,end:scenario.points[0].time});
        if (!series) throw new Error(`${label} 차트 데이터를 불러오지 못했습니다.`);
        drawElliottScenario(shown);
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
  const soxlPrice=value=>Number.isFinite(value)?"$"+value.toFixed(2):"—";
  function soxlNote(text) {
    const note=element("small",text);
    note.className="soxl-wave-note";
    return note;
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
    const selection=state?.selection??Object.fromEntries(viewKeys.map(key=>[key,0]));
    for (const key of viewKeys) if (!pools[key][selection[key]]) selection[key]=0;
    const conversion=getConversion();
    function rangeLabel(zone,compact=false) {
      const digits=zone?.low<1?4:2;
      const price=zone?"$"+zone.low.toFixed(digits)+"–"+zone.high.toFixed(digits):"";
      const label=element("small",price);
      label.className="wave-zone";
      if (!compact && zone && conversion) label.append(soxlNote("SOXL "+soxlPrice(conversion.estimate(zone.low))+"–"+soxlPrice(conversion.estimate(zone.high))));
      return label;
    }
    function actionLabel(route,bars,zone) {
      const text=waveAction(route,bars,zone);
      const badge=element("b",text);
      badge.className="wave-action";
      badge.dataset.action=text;
      badge.setAttribute("aria-label","규칙상 "+text);
      return badge;
    }
    const choices=element("div","");
    choices.className="wave-choices";
    choices.setAttribute("role","group");
    choices.setAttribute("aria-label","주기별 현재 파동과 첫 예상 전환 가격");
    const items=[];
    const detail=element("div","");
    detail.className="wave-scroll";
    function select(key) {
      for (const item of items) {
        item.panel.hidden=item.key!==key;
        item.control.setAttribute("aria-pressed",String(item.key===key));
      }
      detail.scrollTop=0;
    }
    results.append(choices,detail);
    for (const [interval,label] of elliottFrames) {
      const result=analyzed[interval];
      const currentScenario=pools[interval][selection[interval]]??{scenarios:[]};
      const panel=element("section","");
      panel.className="elliott-timeframe";
      panel.id="wave-panel-"+interval;
      const route=currentScenario.scenarios[0];
      const control=button("",()=>select(interval));
      control.className="wave-choice";
      highlightMatch(control,currentScenario.matches);
      control.setAttribute("aria-controls",panel.id);
      control.append(element("span",label+(pools[interval].length>1?" · "+(selection[interval]+1)+"번":"")));
      if (route) {
        const up=legUp(route);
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
        const zone=waveActionRange(route,frames[interval]);
        control.append(phase,actionLabel(route,frames[interval],zone),rangeLabel(zone,true),trace,element("small",route.activeWave+"파 끝 예상"),element("b","$"+route.points[1].price.toFixed(2)));
        if (conversion) control.append(soxlNote("SOXL "+soxlPrice(conversion.path(route.points)[0])));
      } else {
        control.append(element("strong",result.insufficientBars?"시세 부족":result.candidates.length?"5파 완료":"후보 없음"),element("small",result.insufficientBars?result.barCount+" / 20개":result.candidates.length?"조정 검토":"조건 미충족"));
      }
      choices.append(control);
      items.push({key:interval,control,panel,available:Boolean(route||result.candidates.length)});
      panel.setAttribute("aria-label",label+" 상세");
      const heading=element("div","");
      heading.className="wave-heading";
      const latest=frames[interval]?.at(-1);
      const stamp=!latest?"시세 없음":interval==="fourHour"?waveTime(latest[0])+" ET 시작":
        new Date((frames.day?.at(-1)??latest)[0]*1000).toISOString().slice(0,10)+" 기준";
      heading.append(element("strong",label+" "+(frames[interval]?.length??0)+"개 · 후보 "+pools[interval].length+"개"),element("span",stamp));
      panel.append(heading);
      if (route) {
        const list=element("div","");
        list.className="wave-options";
        list.setAttribute("role","group");
        list.setAttribute("aria-label",label+" 파동 해석 선택");
        pools[interval].forEach((candidate,index)=>{
          const r=candidate.scenarios[0];
          const choice=button("",()=>{
            if (selection[interval]===index) return;
            selection[interval]=index;
            body.replaceChildren();
            showElliottCandidates({frames,analyzed,pools,selection,key:interval});
            body.querySelector(".elliott-timeframe:not([hidden]) .wave-options [aria-pressed=true]")?.focus({preventScroll:true});
          },selection[interval]===index);
          const name=element("strong",`${index+1} · ${r.direction==="up"?"상승":"하락"}${r.activeWave==="A"?" 조정":" 추세"} · ${r.activeWave}파 ${legUp(r)?"↑":"↓"}`);
          const origin=element("small",(candidate.broad?"큰 파동 · ":"")+"시작 $"+r.anchors[0].price.toFixed(2));
          origin.className="wave-origin";
          const zone=waveActionRange(r,frames[interval]);
          choice.append(name,actionLabel(r,frames[interval],zone),origin,rangeLabel(zone));
          highlightMatch(choice,candidate.matches,true);
          list.append(choice);
        });
        panel.append(list);
      }
      if (!currentScenario.scenarios.length && !result.insufficientBars) {
        panel.append(element("p","이 주기에서 현재 진행 중인 파동 후보를 찾지 못했습니다."));
      }
      if (currentScenario.scenarios.length) appendElliottScenario(panel,currentScenario.scenarios,interval,label,frames[interval]);
      if (result.insufficientBars) panel.append(element("p","분석에 최소 20개 봉이 필요합니다. 현재 "+result.barCount+"개"));
      for (const [index,candidate] of result.candidates.entries()) {
        appendElliottCandidate(panel,candidate,index,interval,label);
      }
      detail.append(panel);
    }
    const available=items.filter(item=>item.available);
    select(state?.key??(viewKeys.includes(frame)?frame:available.find(item=>item.key==="day")?.key??available[0]?.key??"day"));
    const help=element("details","");
    help.className="wave-help";
    help.append(element("summary","차트 읽는 법과 후보 선정 기준"),
      element("p","4시간봉은 미국 동부 시간 09:30과 13:30에 시작합니다. 마지막 구간은 정규장 마감까지만 포함하며 진행 중인 봉도 반영합니다."),
      element("p","상승 추세의 1파는 상승, 하락 추세의 1파는 하락입니다. 화살표는 현재 파동 방향, 민트색 점은 현재가, 점선은 예상 경로입니다. 각 미니 차트는 독립적인 가격축을 사용합니다."),
      element("p","각 주기의 후보 목록에서 하나를 선택하면 해당 후보의 경로만 그립니다. 연결 아이콘 옆에는 일치하는 시간대와 후보 번호가 표시됩니다. 추세·진행 파동·예상 방향이 같고 각 전환점의 시간 차이가 큰 봉 한 개 이내, 가격 차이가 0.5% 이내이며 첫 예상가 차이가 1% 이내일 때 일치로 판단합니다. 일치 여부는 예측 확률을 뜻하지 않습니다."),
      element("p","일반 충격파의 가격 규칙을 통과한 후보를 세부파동 형태, 피보나치 비율, 2·4파 조정 깊이 차이, 시간대 일치 수와 시작 봉 거래량으로 정렬합니다. 거래량은 이전 최대 20개 봉의 중앙값과 비교하며 4시간봉은 같은 시간대만 사용합니다. 자료 부족 시 가감점이 없습니다. 순위는 적중 확률이 아닙니다."),
      element("p","첫 예상가가 현재가보다 높으면 매수, 낮으면 매도 관점입니다. 현재가가 참고 가격 범위 안에 있으면 매수구간·매도구간, 밖에 있으면 매수대기·매도대기로 표시합니다."),
      element("p","매수·매도 참고 구간은 마지막 전환점 이후 고점(매수) 또는 저점(매도)까지 움직인 폭의 38.2~61.8% 되돌림입니다. 전환점이 깨지거나 시세가 부족하면 가격 범위를 비워 두고 대기로 표시합니다."),
      element("p","저장 시세나 진행 중인 봉도 반영합니다. 단순 규칙에 따른 참고 표시로, 수익률을 검증한 매매 전략이 아닙니다."),
      element("p","작은 움직임을 걸러 큰 파동도 탐색합니다. 4시간봉은 일봉의 고점·저점과 실제 가격이 일치하면 시작점으로 검토합니다. 같은 파동도 시작점이 다르면 별도 후보입니다. 기준·단축·확장은 같은 후보의 예상 길이를 달리한 경로입니다. 전체를 선택하면 세 경로가 함께 보이고 기준 경로에 파동 번호가 표시됩니다."));
    detail.append(help);
    body.append(results);
  }
  sections.elliott=showElliottCandidates;
  function refreshElliott() {
    if (dialog.open && section==="elliott") {
      const key=body.querySelector(".elliott-timeframe:not([hidden])")?.id.replace("wave-panel-","");
      const scroll=body.querySelector(".wave-scroll")?.scrollTop??0;
      const selection=Object.fromEntries(viewKeys.map(k=>{
        const choices=body.querySelectorAll("#wave-panel-"+k+" .wave-options button");
        return [k,Math.max(0,[...choices].findIndex(b=>b.getAttribute("aria-pressed")==="true"))];
      }));
      body.replaceChildren();
      showElliottCandidates({key,selection});
      const panel=body.querySelector(".wave-scroll");
      if (panel) panel.scrollTop=scroll;
    }
  }
  return {
    refreshElliott,
    setQuoteSigma(reading) {
      quoteSigma=reading;
      if (dialog.open && section==="evidence") renderEvidenceSigma();
    },
    waveWindow(key,bars,size,refresh) {
      if (!allWaves) return size;
      if (refresh) {
        const frames=getElliottFrames();
        setAllWaves(frames && frameWaveMarks(frames));
        return size;
      }
      const marks=activeMarks(key);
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
      refreshElliott();
      updateEvidence();
    },
    updateSeries(next, nextSymbol, nextFrame) {
      comparison = null;
      compareRequest += 1;
      series = next;
      if (symbol!==nextSymbol) setAllWaves(null);
      symbol = nextSymbol;
      frame = nextFrame;
      renderPicker();
      updateEvidence();
      if (!allWaves) setDetails(false);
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
      const batch=activeMarks(frame);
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
    pointsToMove() { return moving && editableDrawing(selectedDrawing) ? selectedDrawing.points : null; },
    moveDrawing(points) {
      if (!moving || !editableDrawing(selectedDrawing)) return;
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
