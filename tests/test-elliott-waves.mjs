import test from "node:test";
import assert from "node:assert/strict";
import {
  waveHierarchy, compareWaveViews,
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

test("parent corrective direction ranks competing child counts and missing parents stay independent",()=>{
  const day=candles([110,100,120,110,115]);
  const parent=addTail(candles([110,100,120,110,150]),[149,148,147,146,145])
    .map(([t,...rest])=>[t-40,...rest]);
  const independent=findElliottScenariosByFrame({day}).day;
  assert.equal(independent.scenarios[0].activeWave,3);
  const nested=findElliottScenariosByFrame({month:parent,day}).day;
  assert.equal(nested.links[0].motion,"down");
  assert.equal(nested.links[0].inside,true);
  assert.equal(nested.links[0].interval,"month");
  assert.equal(nested.fit,2);
  assert.equal(nested.scenarios[0].activeWave,2);
  assert.equal(nested.scenarios[0].direction,"down");
});

test("hierarchy distinguishes current direction, wave position and missing links",()=>{
  const count=(activeWave,direction,interval,inside=true)=>({
    scenarios:[{activeWave,direction}],links:interval?[{interval,inside}]:[]
  });
  const month=count(4,"up"),week=count(2,"down","month"),day=count(3,"up","week");
  const result=waveHierarchy({month,week,day});
  assert.equal(result.direction,"주·일만 같은 방향");
  assert.equal(result.structure,"상위 기간 내 형성");
  assert.deepEqual(result.rows.map(r=>r.stage),["후반","초반","중반"]);
  assert.equal(waveHierarchy({week,day}).direction,"주·일 같은 방향");
  assert.equal(waveHierarchy({month,day}).structure,"연결 미확정");
  assert.equal(waveHierarchy({month,week,day:count(3,"up","week",false)}).structure,"시작 구간 불일치");
  assert.equal(waveHierarchy({month:count(3,"up"),week,day:count(1,"up","week")}).direction,"세 주기 모두 상승");
});

test("view agreement separates the trend from a corrective move and requires nested dates",()=>{
  const count=(activeWave,direction,inside=true)=>({
    scenarios:[{activeWave,direction}],links:[{interval:"month",inside},{interval:"week",inside}]
  });
  const counts={month:count(4,"up"),week:count(2,"down"),day:count(3,"up")};
  assert.equal(compareWaveViews(counts,"day","week").label,"방향만 일치");
  assert.equal(compareWaveViews(counts,"month","day").label,"추세만 일치");
  assert.equal(compareWaveViews(counts,"month","week").kind,"opposite");
  counts.week=count(5,"up");
  assert.equal(compareWaveViews(counts,"week","day").kind,"match");
  assert.equal(compareWaveViews(counts,"day","week").wave,false);
  counts.day=count(3,"up",false);
  assert.notEqual(compareWaveViews(counts,"week","day").kind,"match");
  assert.equal(compareWaveViews({},"day","month").kind,"unknown");
});

import {allWaveMarks, waveOptions, selectedViews, compareCandidate} from "../chart-tools.js";

test("alternative counts are distinct from price variations and can be compared independently",()=>{
  const day=candles([110,100,120,110,115]);
  const frames={day,week:day,month:day};
  const pools=waveOptions(frames);
  assert.ok(pools.day.length>=2);
  const keys=pools.day.map(c=>c.scenarios[0].direction+c.scenarios[0].activeWave);
  assert.equal(new Set(keys).size,keys.length);
  const selected={month:0,week:0,day:1};
  const views=selectedViews(frames,pools,selected);
  assert.equal(views.day.scenarios,pools.day[1].scenarios);
  assert.equal(views.week.scenarios,pools.week[0].scenarios);
  const comparison=compareCandidate(frames,pools,selected,"day",0);
  assert.equal(comparison.matches.length,2);
  assert.deepEqual(selected,{month:0,week:0,day:1});
  assert.equal(compareCandidate({day},waveOptions({day}),{},"day",0).level,"비교 제한");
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
