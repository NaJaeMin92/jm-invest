import test from "node:test";
import assert from "node:assert/strict";
import {tradeEvidence,eventRisk} from "../assets/trade-evidence.js";
const now=Date.parse("2026-12-27T08:00:00Z");
const day=86400000;
const calendar={checked:now,covered:true,events:[]};
const route=price=>({points:[{price:100},{price}]});
const base={price:100,index:30,rsi:55,routes:[route(110),route(120),route(90)],guides:[],calendar,now,asOf:now/1000};

test("evidence separates bullish, bearish and mixed votes without counting price variants",()=>{
  assert.equal(tradeEvidence(base).tone,"green");
  assert.equal(tradeEvidence({...base,rsi:40,routes:[route(90)]}).tone,"red");
  assert.equal(tradeEvidence({...base,rsi:40}).tone,"orange");
  assert.equal(tradeEvidence({...base,asOf:(now-5*day)/1000}).tone,"orange");
  assert.equal(tradeEvidence({...base,rsi:null}).tone,"orange");
});

test("the closest projected diagonal and nearby horizontal levels have separate votes",()=>{
  const guides=[{label:"저점 빗각",price:90,slope:0.3,index:0},{label:"고점 빗각",price:150,slope:-1,index:0},
    {label:"저항선",slope:0,price:102},{label:"지지선",slope:0,price:95}];
  assert.deepEqual(tradeEvidence({...base,guides}).rows.map(r=>r.vote),[1,1,1,-1,0]);
});

test("Korean date windows, stale schedules and missed calendar coverage override the score",()=>{
  const event={title:"CPI",when:{first:"2026-12-29",last:"2026-12-29",time:"22:30"}};
  for (const change of [{events:[event]},{checked:now-8*day},{covered:false}]) {
    const result=tradeEvidence({...base,calendar:{...calendar,...change}});
    assert.equal(result.tone,"orange");
    assert.equal(result.score,2);
  }
  assert.equal(eventRisk({...calendar,events:[event]},now-day).hold,false);
  const past={...event,when:{first:"2026-12-27",last:"2026-12-27",exact:true,sort:now-1}};
  assert.equal(eventRisk({...calendar,events:[past]},now).hold,false);
});
