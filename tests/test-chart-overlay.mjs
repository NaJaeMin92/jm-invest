import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {renderAnnotations,editableDrawing} from "../chart-annotations.js";
import {aggregate,initialWindow} from "../instrument-chart.js";
import {trendStyles,fibonacciLevels,chartTrends} from "../assets/chart-trends.js";

test("generated marks can never be selected by hit testing, manual lines remain editable",()=>{
  const ctx=new Proxy({},{get:(obj,key)=>obj[key]??(()=>{})});
  const view={width:100,top:0,bottom:100,xAt:x=>x,y:y=>y};
  const manual={type:"polyline",points:[{time:10,price:10},{time:90,price:90}]};
  for(const flags of [{elliott:true},{detail:true},{forecast:{}}]) {
    const mark={...manual,...flags};
    assert.equal(editableDrawing(mark),false);
    assert.equal(renderAnnotations(ctx,[mark],view)(50,50),null);
    assert.equal(renderAnnotations(ctx,[manual,mark],view)(50,50),manual);
  }
});

test("only Fibonacci remains in legacy display settings, without changing strategy calculations",()=>{
  const {daily}=JSON.parse(readFileSync(new URL("../assets/quotes/SOXX.json",import.meta.url)));
  assert.deepEqual(Object.keys(trendStyles),["fibonacci"]);
  assert.deepEqual(fibonacciLevels(daily,"day"),chartTrends(daily,"day").filter(g=>g.key==="fibonacci"));
});

test("4H opens wider and still has earlier real bars available for scrolling",()=>{
  assert.equal(initialWindow("day"),35);
  assert.equal(initialWindow("fourHour"),80);
  for (const symbol of ["SOXX","SOXL","NVDA"]) {
    const {hourly}=JSON.parse(readFileSync(new URL("../assets/quotes/"+symbol+".json",import.meta.url)));
    const bars=aggregate(hourly,"fourHour");
    assert.ok(bars.length>=400);
    assert.ok(bars.every((b,i)=>!i || bars[i-1][0]<b[0]));
  }
});
