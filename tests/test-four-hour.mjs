import test from "node:test";
import assert from "node:assert/strict";
import {aggregate,isIntraday,prepareChart} from "../instrument-chart.js";
import {executionGroups} from "../chart-executions.js";
import {findElliottWavesByFrame,waveOptions} from "../chart-tools.js";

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
