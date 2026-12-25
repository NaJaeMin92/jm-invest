import test from "node:test";
import assert from "node:assert/strict";
import {findElliottWaves} from "../chart-tools.js";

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
