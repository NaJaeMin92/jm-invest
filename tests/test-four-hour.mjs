import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {aggregate,isIntraday,prepareChart,mergeHourly} from "../instrument-chart.js";
import {executionGroups} from "../chart-executions.js";
import {findElliottWavesByFrame,waveOptions,frameWaveMarks} from "../chart-tools.js";

const stamp=iso=>Date.parse(iso)/1000;
const candle=(time,n)=>[time,n,n+2,n-1,n+1,10];

test("4h candles start at the New York open across DST and exclude extended hours",()=>{
  const winter=stamp("2026-03-06T14:30Z"),summer=stamp("2026-03-09T13:30Z");
  const session=open=>Array.from({length:7},(_,i)=>candle(open+i*3600,100+i));
  const source=[candle(winter-3600,1000),...session(winter),candle(winter+390*60,500),...session(summer)];
  const before=structuredClone(source);
  assert.ok(isIntraday("fourHour"));
  assert.deepEqual(aggregate(source,"fourHour"),[winter,summer].flatMap(t=>[
    [t,100,105,99,104,40],[t+14400,104,108,103,107,30]
  ]));
  assert.deepEqual(source,before);
});

test("short and unfinished sessions do not spill into the next session or create fake candles",()=>{
  const t=stamp("2026-12-24T14:30Z");
  const next=stamp("2026-12-28T14:30Z");
  const chart=prepareChart([candle(t,80),candle(t+10800,83),candle(next,95)],"fourHour");
  assert.deepEqual(chart.bars,[[t,80,85,79,84,20],candle(next,95)]);
  assert.ok(findElliottWavesByFrame({fourHour:chart.bars}).fourHour.insufficientBars);
  assert.deepEqual(waveOptions({fourHour:chart.bars}).fourHour,[]);
});

test("4h execution flags use the afternoon candle up to the regular close",()=>{
  const t=stamp("2026-11-20T14:30Z");
  const groups=executionGroups({bars:[candle(t,1),candle(t+14400,2)],frame:"fourHour",start:0,end:1},
    [0,14399,14400,23399,23400,24000].map(seconds=>({time:t+seconds,side:"buy"})));
  assert.deepEqual(groups.map(g=>[g.index,g.records.length]),[[0,2],[1,2]]);
});

test("SOXL snapshot provides enough intraday history without sign-in or cached hours",()=>{
  const quote=JSON.parse(readFileSync(new URL("../assets/quotes/SOXL.json",import.meta.url)));
  const hourly=mergeHourly(quote.hourly,undefined,[]);
  const fourHour=aggregate(hourly,"fourHour");
  assert.ok(fourHour.length>=20);
  assert.equal(findElliottWavesByFrame({fourHour}).fourHour.insufficientBars,false);
  assert.ok(fourHour.every((b,i)=>!i || b[0]>fourHour[i-1][0]));
  assert.equal(Math.floor(fourHour.at(-1)[0]/86400),Math.floor(quote.daily.at(-1)[0]/86400));
});

test("partial cached hours cannot discard prior sessions or double-count overlapping feeds",()=>{
  const t=stamp("2026-11-18T14:30Z");
  const session=Array.from({length:7},(_,i)=>candle(t+i*3600,100+i));
  const next=session.map(([time,...rest])=>[time+86400,...rest]);
  const stored=next.slice(0,2);
  const latest=candle(t+2*86400,109);
  assert.deepEqual(mergeHourly([...session,...next],stored,[latest,latest]),[...session,...next,latest]);
  const refreshed=next.map(b=>[...b.slice(0,5),500]);
  assert.deepEqual(mergeHourly([...session,...next],refreshed),[...session,...refreshed]);
});

test("each frame keeps unmatched counts and matching labels use visible numbers",()=>{
  const {daily:day,hourly}=JSON.parse(readFileSync(new URL("../assets/quotes/SOXX.json",import.meta.url)));
  const frames={day,fourHour:aggregate(hourly,"fourHour"),week:aggregate(day,"week"),month:aggregate(day,"month")};
  const pools=waveOptions(frames), marks=frameWaveMarks(frames);
  for (const key of Object.keys(frames)) {
    const visible=marks[key].filter(m=>m.forecast && m.waveLabel);
    assert.equal(visible.length,pools[key].length);
    visible.forEach((m,i)=>assert.deepEqual(m.matches,pools[key][i].matches));
  }
  for (const [key,other,label,back] of [["fourHour","day","일봉","4시간"],["day","fourHour","4시간","일봉"]]) {
    pools[key].forEach((c,i)=>c.matches.filter(m=>m.startsWith(label)).forEach(m=>{
      const peer=pools[other][Number(m.split(" ")[1].slice(0,-1))-1];
      assert.ok(peer.matches.includes(back+" "+(i+1)+"번"));
    }));
  }
  const noHours=frameWaveMarks({...frames,fourHour:[]});
  assert.ok(noHours.day.some(m=>m.forecast));
  assert.deepEqual(noHours.fourHour,[]);
  const noDaily=frameWaveMarks({...frames,day:[]});
  assert.ok(noDaily.fourHour.some(m=>m.forecast));
  assert.deepEqual(noDaily.day,[]);
});
