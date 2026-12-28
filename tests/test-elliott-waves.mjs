import test from "node:test";
import assert from "node:assert/strict";
import {
  waveAction, waveActionRange, candidateDetails,
  findElliottScenarios,
  findElliottScenariosByFrame,
  findElliottWaves,
  findElliottWavesByFrame
} from "../chart-tools.js";

function candles(anchors) {
  const closes = [];
  for (let index=0; index<anchors.length-1; index+=1) {
    for (let step=0; step<8; step+=1) {
      const progress=step/8;
      closes.push(anchors[index]+(anchors[index+1]-anchors[index])*progress);
    }
  }
  closes.push(anchors.at(-1));
  return closes.map((close,index)=>[index,close,close+.15,close-.15,close,100]);
}

function addTail(bars,closes) {
  return [...bars,...closes.map((close,index)=>
    [bars.at(-1)[0]+index+1,close,close+.15,close-.15,close,100])];
}

test("finds bullish and bearish impulse-wave candidates with hard-rule checks", () => {
  const up=findElliottWaves(candles([110,100,120,110,145,128,150,144]));
  const down=findElliottWaves(candles([210,220,200,210,175,192,170,176]));
  assert.ok(up.candidates.some(candidate=>candidate.direction==="up"));
  assert.ok(down.candidates.some(candidate=>candidate.direction==="down"));
  assert.ok(up.candidates.every(candidate=>candidate.points.length===6 && candidate.score>=0 && candidate.score<=100));
});

test("returns all qualifying candidates newest-first so the user can choose", () => {
  const result=findElliottWaves(candles([120,105,100,140,120,190,155,220,200,250,225,330,280,360,340]));
  assert.ok(result.candidates.length>=2);
  assert.deepEqual(result.candidates.map(candidate=>candidate.end),
    [...result.candidates].map(candidate=>candidate.end).sort((a,b)=>b-a));
});

test("reports insufficient candles and no valid pattern separately", () => {
  const short=findElliottWaves(candles([100,110,105]));
  const invalid=findElliottWaves(candles([110,100,120,98,145,125,150,144]));
  const shortestThird=findElliottWaves(candles([110,100,120,110,125,121,140,135]));
  assert.equal(short.insufficientBars,true);
  assert.deepEqual(short.candidates,[]);
  assert.equal(invalid.insufficientBars,false);
  assert.deepEqual(invalid.candidates,[]);
  assert.deepEqual(shortestThird.candidates,[]);
  assert.deepEqual(findElliottWaves(null),{candidates:[],pivotCount:0,insufficientBars:true});
});

test("reports separate candidate counts and candle totals for daily, weekly, and monthly bars", () => {
  const history=candles([110,100,120,110,145,128,150,144]);
  const results=findElliottWavesByFrame({
    day:history,
    week:history.slice(0,24),
    month:history.slice(0,16)
  });
  assert.equal(results.day.barCount,history.length);
  assert.ok(results.day.candidates.length>0);
  assert.equal(results.week.barCount,24);
  assert.equal(results.week.candidates.length,findElliottWaves(history.slice(0,24)).candidates.length);
  assert.equal(results.month.barCount,16);
  assert.equal(results.month.insufficientBars,true);
});

test("projects the next wave from the latest candle for active wave two through five", () => {
  const cases=[
    {anchors:[110,100,120],tail:[118,116,114,112,110,108,107,106,105,104,103,102],active:2,next:3},
    {anchors:[110,100,120,110,130],tail:[131,132],active:3,next:4},
    {anchors:[110,100,120,110,150],tail:[149,148,147,146,145],active:4,next:5},
    {anchors:[110,100,120,110,150,130],tail:[132,134,136,138,140],active:5,next:5}
  ];
  for (const {anchors,tail,active,next} of cases) {
    const bars=addTail(candles(anchors),tail);
    const latest=bars.at(-1);
    const result=findElliottScenarios(bars);
    assert.equal(result.scenarios.length,3);
    const [scenario]=result.scenarios;
    for (const route of result.scenarios) {
      assert.deepEqual(route.points.slice(1).map(p=>p.wave),[2,3,4,5].filter(w=>w>=active));
      assert.equal(route.points.at(-1).transition,"5파 종료");
      assert.equal(route.points.at(-1).time,route.target.time);
      assert.ok(route.points.every((p,i)=>!i || p.time>route.points[i-1].time));
    }
    assert.equal(scenario.activeWave,active);
    assert.equal(scenario.nextWave,next);
    assert.equal(scenario.points[0].time,latest[0]);
    assert.equal(scenario.points[0].price,latest[4]);
    assert.ok(scenario.points.at(-1).time>latest[0]);
    assert.ok(scenario.target.low<scenario.target.high);
  }
});

test("does not keep an invalidated live-wave scenario and reports timeframe scenario counts", () => {
  const invalidated=addTail(candles([110,100,120]),[118,116,114,112,110,108,106,104,102,100,98,96]);
  assert.deepEqual(findElliottScenarios(invalidated).scenarios,[]);
  const daily=addTail(candles([110,100,120]),[118,116,114,112,110,108,107,106,105,104,103,102]);
  const weekly=addTail(candles([110,100,120,110,130]),[131,132]);
  const monthly=addTail(candles([110,100,120,110,150]),[149,148,147,146,145]);
  const results=findElliottScenariosByFrame({day:daily,week:weekly,month:monthly});
  assert.equal(results.day.scenarios.length,3);
  assert.equal(results.week.scenarios[0].nextWave,4);
  assert.equal(results.month.scenarios[0].nextWave,5);
});

test("bearish projections have distinct targets and share the last close",()=>{
  const bars=addTail(candles([190,200,180,190,150]),[151,152,153,154,155]);
  const {scenarios}=findElliottScenarios(bars);
  assert.deepEqual(scenarios.map(s=>s.name),["기준","단축","확장"]);
  assert.equal(new Set(scenarios.map(s=>s.target.center)).size,3);
  for (const s of scenarios) {
    assert.equal(s.direction,"down");
    assert.equal(s.activeWave,4);
    assert.deepEqual(s.points[0],{time:bars.at(-1)[0],price:155});
    assert.ok(s.points[1].price<s.invalidation && s.points[1].price>155);
    assert.ok(s.target.center<150);
    assert.ok(s.points[1].time<s.target.time);
  }
});

import {elliottViewport} from "../instrument-chart.js";

test("selected Elliott wave fits the chart even outside the latest 55 bars",()=>{
  const bars=Array.from({length:400},(_,i)=>[1000+i]);
  for (const [first,last] of [[0,40],[60,90],[100,220],[350,399]]) {
    const view=elliottViewport(bars,{start:bars[first][0],end:bars[last][0]});
    assert.ok(view.start>=0 && view.start<=first);
    assert.ok(view.start+view.windowSize>last && view.start+view.windowSize<=bars.length);
  }
});

test("current panel excludes old impulses and breached pullbacks in both directions",()=>{
  for (const anchors of [[110,100,120,110,145,128,150,144],[210,220,200,210,175,192,170,176]]) {
    const bars=candles(anchors);
    const current=history=>findElliottWavesByFrame({day:history}).day.candidates;
    assert.equal(current(bars)[0].age,8);
    const stale=addTail(bars,Array(322).fill(anchors.at(-1)));
    assert.ok(findElliottWaves(stale).candidates.length);
    assert.deepEqual(current(stale),[]);
    const breached=addTail(bars.slice(0,-3),[anchors[1]]);
    assert.deepEqual(current(breached),[]);
    const view=elliottViewport(bars,current(bars)[0]);
    assert.equal(view.start+view.windowSize,bars.length);
  }
});

import {elliottDetails} from "../chart-tools.js";

test("detail uses real inner turns and keeps parent endpoints",()=>{
  for (const values of [[100,120,110,145,128,150],[150,130,140,105,122,100],[100,120,110,145]]) {
    const bars=candles(values);
    const anchors=[bars[0],bars.at(-1)].map(b=>({time:b[0],price:b[4]}));
    const [line,...notes]=elliottDetails(bars,anchors);
    assert.deepEqual([line.points[0],line.points.at(-1)],anchors);
    assert.equal(notes.length,values.length-1);
    assert.equal(notes[0].text,values.length===6?"(i)":"(a)");
    for (const p of line.points.slice(1,-1)) assert.ok(bars[p.time].slice(2,4).includes(p.price));
  }
  assert.deepEqual(elliottDetails(candles([100,120,140])),[]);
});

test("drawing a wave keeps zoom and only widens to include its first candle",()=>{
  const bars=Array.from({length:100},(_,i)=>[i]);
  const candidate={start:82,end:97};
  assert.deepEqual(elliottViewport(bars,candidate,20),{start:80,windowSize:20});
  assert.deepEqual(elliottViewport(bars,candidate,12),{start:82,windowSize:18});
});

import {allWaveMarks, selectedWaveMarks, waveOptions} from "../chart-tools.js";

test("each timeframe is evaluated independently and in daily-first order",()=>{
  const day=candles([110,100,120,110,115]);
  const month=candles([150,120,135,100]);
  const counts=findElliottScenariosByFrame({day,month});
  assert.deepEqual(Object.keys(counts),["fourHour","day","week","month"]);
  assert.deepEqual(counts.day,findElliottScenariosByFrame({day}).day);
});

test("buy and sell actions depend only on current price and inclusive zone boundaries",()=>{
  for (const buy of [true,false]) {
    const side=buy?"매수":"매도";
    const price=x=>buy?x:220-x;
    const action=(prev,now)=>{
      const bar=(t,x)=>[t,...Array(4).fill(price(x))];
      const route={anchors:[{time:0,price:price(100)}],points:[{time:3,price:price(now)},{price:price(130)}]};
      return waveAction(route,[bar(0,100),bar(1,120),bar(2,prev),bar(3,now)]);
    };
    assert.equal(action(118,116),side+"대기");
    assert.equal(action(118,112.36),side+"구간");
    assert.equal(action(110,110),side+"구간");
    assert.equal(action(108,111),side+"구간");
    assert.equal(action(110,107.64),side+"구간");
    assert.equal(action(110,105),side+"대기");
    assert.equal(action(110,116),side+"대기");
  }
  assert.equal(waveAction(null,[]),"");
});

test("details follow each parent color once even with duplicate forecast variants",()=>{
  const bars=candles([100,120,110,145,128,150]);
  const anchors=[bars[0],bars.at(-1)].map(b=>({time:b[0],price:b[4]}));
  const marks=["red","blue","red"].map(color=>({elliott:true,type:"polyline",forecast:{anchors,color}}));
  const details=candidateDetails(bars,marks);
  assert.deepEqual(details.filter(d=>d.type==="polyline").map(d=>d.color),["red","blue"]);
  assert.equal(details.filter(d=>d.type==="note" && d.color==="red").length,5);
});

test("alternative counts are distinct from price variations",()=>{
  const day=candles([110,100,120,110,115]);
  const frames={day,week:day,month:day};
  const pools=waveOptions(frames);
  assert.ok(pools.day.length>=2);
  const keys=pools.day.map(c=>c.scenarios[0].direction+c.scenarios[0].activeWave);
  assert.equal(new Set(keys).size,keys.length);
});

test("a recent completed impulse can provide a separate ABC interpretation",()=>{
  const day=candles([110,100,120,110,145,128,150,144]);
  const correction=waveOptions({day}).day.find(c=>c.scenarios[0].activeWave==="A");
  assert.deepEqual(correction.scenarios[0].points.slice(1).map(p=>p.wave),["A","B","C"]);
  assert.equal(correction.scenarios[0].direction,"down");
  assert.equal(correction.scenarios[0].anchors.length,6);
});

test("all counts retain independent histories and share the longest future axis",()=>{
  const day=candles([110,100,120,110,115]);
  const pool=waveOptions({day}).day;
  const marks=allWaveMarks(pool);
  const routes=pool.flatMap(c=>c.scenarios);
  assert.deepEqual(marks.map(m=>m.points),routes.map(r=>r.points));
  assert.equal(new Set(marks.map(m=>m.forecast)).size,pool.length);
  assert.equal(new Set(marks.filter(m=>m.waveLabel).map(m=>m.color)).size,pool.length);
  assert.ok(marks.every(m=>m.forecast.endTime===Math.max(...routes.map(r=>r.points.at(-1).time))));
  assert.equal(marks.filter(m=>m.showTransitions).length,1);
  assert.deepEqual(allWaveMarks([]),[]);
});

test("short parent legs use real lower interval pivots only when the interval is covered",()=>{
  const fine=candles([100,120,110,145]);
  const bars=[fine[0],fine.at(-1)];
  const anchors=bars.map(b=>({time:b[0],price:b[4]}));
  const marks=[{type:"polyline",elliott:true,color:"blue",points:anchors}];
  assert.deepEqual(candidateDetails(bars,marks,fine.slice(1)),[]);
  const [line]=candidateDetails(bars,marks,fine);
  assert.equal(line.color,"blue");
  assert.equal(line.points.length,4);
});

test("all routes are visible by default and a single route can be selected",()=>{
  const day=candles([110,100,120,110,115]);
  const pool=waveOptions({day}).day;
  const marks=allWaveMarks(pool);
  const first=selectedWaveMarks(marks);
  assert.deepEqual(first.map(m=>m.points),pool[0].scenarios.map(r=>r.points));
  assert.equal(first.filter(m=>m.showTransitions).length,1);
  const short=selectedWaveMarks(marks,new Set([0]),"단축");
  assert.deepEqual(short.map(m=>m.points),[pool[0].scenarios.find(r=>r.name==="단축").points]);
  const second=selectedWaveMarks(marks,new Set([1]));
  assert.deepEqual(second.map(m=>m.points),pool[1].scenarios.map(r=>r.points));
  assert.equal(second[0].showTransitions,true);
  assert.equal(second[0].forecast.endTime,Math.max(...second.map(m=>m.points.at(-1).time)));
  assert.equal(new Set(second.map(m=>m.forecast)).size,1);
  assert.equal(selectedWaveMarks(marks,new Set([0,1])).length,first.length+second.length);
  assert.deepEqual(selectedWaveMarks(marks,new Set()),[]);
});

function nestedSwings(mirror=false) {
  const values=[100,105,110,115,120,123,125,120,124,130,128,119,117,112,114,111,114,115,116,117,
    110,114,115,117,113,112,109,114,118,126,131,124,130,126,125,119,120,121,123,122];
  const start=1704067200;
  const fourHour=values.map((n,i)=>[start+86400*Math.floor(i/2)+14400*(i%2),n,n+1,n-1,n,1]);
  const day=[[start-172800,106,116,103,106,1],[start-86400,106,116,103,106,1]];
  for (let i=0;i<fourHour.length;i+=2) {
    const a=fourHour[i],b=fourHour[i+1];
    day.push([a[0],a[1],Math.max(a[2],b[2]),Math.min(a[3],b[3]),b[4],2]);
  }
  if (mirror) {
    for (const b of [...fourHour,...day]) [b[1],b[2],b[3],b[4]]=[250-b[1],250-b[3],250-b[2],250-b[4]];
  }
  return {fourHour,day};
}

test("daily-confirmed edge and nested 4h counts coexist in either direction",()=>{
  for (const mirror of [false,true]) {
    const frames=nestedSwings(mirror);
    const counts=waveOptions(frames).fourHour;
    const thirds=counts.map(c=>c.scenarios[0]).filter(r=>r.direction===(mirror?"down":"up") && r.activeWave===3);
    const starts=thirds.map(r=>r.anchors[0].time);
    assert.equal(starts.length,new Set(starts).size);
    for (const i of [0,26]) assert.ok(starts.includes(frames.fourHour[i][0]));
    const large=thirds.find(r=>r.anchors[0].time===frames.fourHour[0][0]);
    assert.deepEqual(large.anchors.map(p=>p.price),mirror?[151,119,142]:[99,131,108]);
    assert.equal(large.points[0].price,frames.fourHour.at(-1)[4]);
  }
});

test("first 4h candle requires matching preceding and following daily evidence",()=>{
  const {fourHour,day}=nestedSwings();
  const hasEdge=d=>waveOptions({fourHour,day:d}).fourHour.some(c=>c.scenarios[0].anchors[0].time===fourHour[0][0]);
  assert.equal(hasEdge(undefined),false);
  assert.equal(hasEdge(day.slice(2)),false);
  assert.equal(hasEdge(day.slice(0,4)),false);
  day[2][3]-=1;
  assert.equal(hasEdge(day),false);
});

test("a broken second-wave low rules out the broader third even if the close recovers",()=>{
  const frames=nestedSwings();
  frames.fourHour.at(-1)[3]=107;
  frames.day.at(-1)[3]=107;
  assert.ok(!waveOptions(frames).fourHour.some(c=>c.scenarios[0].activeWave===3 && c.scenarios[0].anchors[0].price===99));
});

test("action ranges use observed extremes and reject broken pivots",()=>{
  const bars=[[1,100,200,100,110],[2,110,120,105,115],[3,115,116,109,110]];
  const route={anchors:[{time:1,price:100}],points:[{time:3,price:110},{price:150}]};
  assert.equal(waveAction(route,bars),"매수구간");
  assert.deepEqual(waveActionRange(route,bars),{low:107.64,high:112.36});
  route.points[1].price=80;
  route.anchors[0].price=125;
  assert.deepEqual(waveActionRange(route,bars),{low:112.64,high:117.36});
  assert.equal(waveActionRange(route,bars.slice(1)),null);
  assert.equal(waveAction(route,bars.slice(1)),"매도대기");
  route.anchors[0].price=119;
  assert.equal(waveActionRange(route,bars),null);
});

test("cross-frame matches require common pivots, timing, phase and target",async()=>{
  const {matchingWaves}=await import("../chart-tools.js");
  const base={direction:"up",activeWave:2,anchors:[{time:1,price:100},{time:86401,price:150}],points:[{price:140},{price:130}]};
  const other={...base,anchors:[{time:3601,price:100.1},base.anchors[1]]};
  assert.ok(matchingWaves(base,other,1));
  for (const changes of [{direction:"down"},{activeWave:4},{anchors:[{time:200000,price:100},base.anchors[1]]},
    {anchors:[{time:1,price:105},base.anchors[1]]},{points:[{price:140},{price:125}]}])
    assert.equal(matchingWaves(base,{...other,...changes},1),false);
});

test("origin volume uses only prior positive observations in the same session slot",async()=>{
  const {originVolume}=await import("../chart-tools.js");
  const bars=[];
  for (let i=0;i<7;i++) {
    const t=Date.UTC(2026,11,1+i,14,30)/1000;
    bars.push([t,1,2,1,2,i===5?200:100],[t+14400,1,2,1,2,900]);
  }
  assert.equal(originVolume(bars,10,true),2);
  assert.equal(originVolume(bars,8,true),null);
  bars[10][5]=0;
  assert.equal(originVolume(bars,10,true),null);
});

test("a wick through the last pivot invalidates even the narrow third wave",()=>{
  const bars=addTail(candles([110,100,120,110,130]),[131,132]);
  const third=()=>findElliottScenarios(bars).alternatives?.some(c=>c.scenarios[0].activeWave===3);
  assert.ok(third());
  bars.at(-1)[3]=109;
  assert.ok(!third());
});

test("origin volume boosts rank without creating or eliminating a count",()=>{
  const day=candles([110,100,120,110,115]);
  const rank=()=>waveOptions({day}).day.find(c=>c.scenarios[0].anchors[0].time===8).rank;
  const base=rank();
  day[8][5]=250;
  assert.ok(rank()>base);
  day[8][5]=0;
  assert.equal(rank(),base);
});
