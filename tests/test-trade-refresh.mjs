import test from "node:test";
import assert from "node:assert/strict";
import {setupStockTrades} from "../assets/stock-trades.js";

test("opening trades refetches after warmup and distinguishes cached history",async t=>{
  const node=()=>({dataset:{},children:[],setAttribute(){},
    replaceChildren(){this.children=[];},append(...items){this.children.push(...items);}});
  const nodes={};
  const get=id=>nodes[id]??=node();
  globalThis.document={getElementById:get,createElement:node};
  t.after(()=>delete globalThis.document);
  let calls=0,cache;
  const trades=setupStockTrades({
    canLoadChart:()=>true,onShowChart(){},onShowTrades(){},
    readSnapshot:async()=>cache,writeSnapshot:async(s,k,v)=>{cache=v;},
    loadExecutions:async(symbol,from,to)=>{
      calls++;
      if(calls===3) throw Error("offline");
      return {executions:(calls===1?["buy"]:["buy","sell"]).map(side=>({day:to,side,quantity:1,price:125})),realized:{}};
    }
  });
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  trades.reset("SOXX");
  trades.warm();
  await tick();
  get("stock-trades-view").onclick();
  await tick();
  assert.match(get("stock-trades-source").textContent,/키움 조회/);
  const sides=()=>get("stock-trades-list").children.map(row=>row.children[0].children[0].dataset.side);
  assert.deepEqual(sides(),["buy","sell"]);
  get("stock-chart-view").onclick();
  get("stock-trades-view").onclick();
  await tick();
  assert.match(get("stock-trades-source").textContent,/저장 내역/);
  assert.deepEqual(sides(),["buy","sell"]);
});
