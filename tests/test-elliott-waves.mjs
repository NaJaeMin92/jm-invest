import test from "node:test";
import assert from "node:assert/strict";
import {findElliottWave} from "../chart-tools.js";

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

test("finds the latest valid bullish and bearish five-wave impulses", () => {
  const up=findElliottWave(candles([110,100,120,110,145,128,150,144]));
  const down=findElliottWave(candles([210,220,200,210,175,192,170,176]));
  assert.equal(up?.direction,"up");
  assert.equal(down?.direction,"down");
  assert.equal(up?.points.length,6);
  assert.ok(up.points[0].time < up.points[5].time);
});

test("rejects incomplete or Elliott-rule-breaking swings", () => {
  assert.equal(findElliottWave(candles([110,100,120,98,145,125,150,144])),null);
  assert.equal(findElliottWave(candles([100,110,102,120,108,130,115])),null);
  assert.equal(findElliottWave([]),null);
});
