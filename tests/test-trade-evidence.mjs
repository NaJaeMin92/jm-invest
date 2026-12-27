import test from "node:test";
import assert from "node:assert/strict";
import {tradeEvidence} from "../assets/trade-evidence.js";
const now=Date.parse("2026-12-27T08:00:00Z");
const day=86400000;
const route=price=>({points:[{price:100},{price}]});
const base={price:100,index:30,rsi:55,routes:[route(110),route(120),route(90)],guides:[],now,asOf:now/1000};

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
  assert.deepEqual(tradeEvidence({...base,guides}).rows.map(r=>r.vote),[1,1,1,-1]);
});

test("the four technical indicators are independent of calendar and market sentiment",()=>{
  const result=tradeEvidence({...base,calendar:{covered:false},rating:"Extreme Fear"});
  assert.equal(result.tone,"green");
  assert.deepEqual(result.rows.map(r=>r.label),["엘리어트","RSI (14)","빗각","지지·저항"]);
});
