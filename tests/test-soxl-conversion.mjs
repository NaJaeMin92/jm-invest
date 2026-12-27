import test from "node:test";
import assert from "node:assert/strict";
import {pairedClose,leveragedLeg,conversion,matchedCloses} from "../assets/soxl.js";

const close=(n,p)=>[n*86400,0,0,0,p];
const pair={soxx:100,soxl:50,volatility:.02};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);

test("conversion uses the latest common session and can exclude today's incomplete candle",()=>{
  const a=[close(1,100),close(2,110),close(3,130)], b=[close(1,40),close(2,52)];
  assert.equal(pairedClose(a,b).soxx,110);
  assert.equal(pairedClose(a,b,"1970-01-03").soxl,40);
  assert.equal(pairedClose(a,[close(4,60)]),null);
});

test("3x daily reset and matched endpoint volatility scenarios",()=>{
  near(leveragedLeg(100,110,50,1),65);
  near(leveragedLeg(100,121,50,2),84.5);
  assert.equal(leveragedLeg(100,60,50,1),null);
  const {smooth,swinging}=conversion(pair,20).rangeTo(100);
  near(smooth,50);
  assert.ok(swinging<smooth);
});

test("Elliott turns compound across sessions but intraday turns do not reset leverage",()=>{
  const path=[{time:0,price:100},{time:10,price:110},{time:20,price:100}];
  const [first,last]=conversion(pair,2).path(path);
  near(first,65);
  near(last,65*(1-3/11));
  near(conversion(pair,1).path(path)[1],50);
});

test("historical closes require a matching day or exact intraday timestamp",()=>{
  assert.equal(matchedCloses([close(3,18)],"day")(3*86400+10),18);
  assert.equal(matchedCloses([close(3,18)],"fourHour")(3*86400+10),undefined);
  assert.equal(matchedCloses([close(3,18)],"hour")(3*86400),18);
});
