import {savedTime} from "./device-cache.js?v=162";
const dayMs = 86_400_000;
const easternDay = new Intl.DateTimeFormat("en-CA", {timeZone:"America/New_York", year:"numeric", month:"2-digit", day:"2-digit"});
const easternTime = new Intl.DateTimeFormat("ko-KR", {timeZone:"America/New_York", hour:"2-digit", minute:"2-digit", hourCycle:"h23"});
const dollars = new Intl.NumberFormat("en-US", {style:"currency", currency:"USD", maximumFractionDigits:4});
const won = new Intl.NumberFormat("ko-KR", {style:"currency", currency:"KRW", signDisplay:"exceptZero"});
const profitDollars = new Intl.NumberFormat("en-US", {style:"currency", currency:"USD", signDisplay:"exceptZero"});
const percent = new Intl.NumberFormat("ko-KR", {style:"percent", signDisplay:"exceptZero", maximumFractionDigits:2});
const shares = new Intl.NumberFormat("ko-KR", {maximumFractionDigits:8});
const isoDay = value => new Date(value).toISOString().slice(0,10);

function realizedRow(day, realized) {
  const row = document.createElement("li");
  const title = document.createElement("span"), totals = document.createElement("span");
  const label = document.createElement("strong"), date = document.createElement("small");
  const rate = document.createElement("strong"), amounts = document.createElement("small");
  row.className = "stock-realized";
  label.textContent = "매도 실현손익 · 일별";
  date.textContent = day;
  rate.textContent = Number.isFinite(realized.return_pct) ? percent.format(realized.return_pct/100) + " USD" : "—";
  rate.title = "달러 기준 수익률";
  rate.dataset.direction = realized.return_pct > 0 ? "up" : realized.return_pct < 0 ? "down" : "flat";
  amounts.textContent = [
    Number.isFinite(realized.usd) ? profitDollars.format(realized.usd) : "USD —",
    Number.isFinite(realized.krw) ? won.format(realized.krw) : "KRW —"
  ].join(" / ");
  title.append(label,date);
  totals.append(rate,amounts);
  row.append(title,totals);
  return row;
}

export function setupStockTrades({loadExecutions,canLoadChart,readSnapshot,writeSnapshot,onSignIn,onShowChart,onShowTrades}) {
  const get = id => document.getElementById(id);
  const panel=get("stock-trades"), list=get("stock-trades-list"), status=get("stock-trades-status");
  const chart=get("chart-panel"), chartButton=get("stock-chart-view"), tradesButton=get("stock-trades-view");
  const more=get("stock-trades-more");
  const source=get("stock-trades-source");
  let symbol, cursor, request, loaded;
  function latest() {
    cursor=Date.parse(easternDay.format(new Date()))+dayMs;
    loaded=false;
    list.replaceChildren();
    source.textContent="미국 동부시간";
  }

  function show(trades) {
    chart.hidden=trades;
    panel.hidden=!trades;
    chartButton.setAttribute("aria-pressed",String(!trades));
    tradesButton.setAttribute("aria-pressed",String(trades));
  }

  async function load() {
    if(request || !symbol) return;
    if(!canLoadChart()){
      status.textContent="계좌에 로그인하면 체결 내역을 볼 수 있습니다.";
      more.textContent="계좌 로그인";
      more.hidden=false;
      return;
    }
    const controller=new AbortController();
    request=controller;
    let end=cursor;
    let start=end-29*dayMs;
    status.textContent="체결 내역 불러오는 중…";
    more.hidden=true;
    try {
      const cachedPages=(await readSnapshot(symbol,"trades")) ?? [];
      if(request!==controller) return;
      let payload, savedAt, failure;
      try {
        payload=await loadExecutions(symbol,isoDay(start),isoDay(end),controller.signal,false,true);
        if(request!==controller) return;
        if(Array.isArray(payload?.executions)){
          const samePage=cachedPages.find(p=>p.end===end);
          const storedPayload=payload.realized == null && samePage?.payload.realized
            ? {...payload,realized:samePage.payload.realized} : payload;
          const page={start,end,payload:storedPayload,at:Date.now()};
          const older=cachedPages.filter(p=>p.end!==end);
          void writeSnapshot(symbol,"trades",[page,...older].sort((a,b)=>b.end-a.end).slice(0,12));
        }
      } catch(error) {
        failure=error;
        const cached=loaded ? cachedPages.find(p=>p.start<=end && p.end>=end) : cachedPages[0];
        if (!cached) throw error;
        ({start,end,payload,at:savedAt}=cached);
      }
      const {executions:records, realized}=payload;
      const cutoff=isoDay(cursor);
      if(request!==controller) return;
      if(!Array.isArray(records)) throw Error("조회 결과를 읽을 수 없습니다.");
      if (!loaded) source.textContent=failure?"저장 내역 · "+(savedTime(savedAt)||"시각 미상"):
        "키움 조회 · "+savedTime(Date.now());
      const byDay = new Map();
      for (const record of records.slice().sort((a,b)=>(b.time??0)-(a.time??0))) {
        if (record.day>cutoff) continue;
        if (!byDay.has(record.day)) byDay.set(record.day, []);
        byDay.get(record.day).push(record);
      }
      const days = [...new Set([...byDay.keys(), ...Object.keys(realized ?? {}).filter(day=>day<=cutoff)])].sort().reverse();
      for (const day of days) {
        if (realized?.[day]) list.append(realizedRow(day,realized[day]));
        for (const record of byDay.get(day) ?? []) {
          const row=document.createElement("li");
          const trade=document.createElement("span"), amount=document.createElement("span");
          const side=document.createElement("strong"), date=document.createElement("small");
          const price=document.createElement("strong"), quantity=document.createElement("small");
          side.dataset.side=record.side;
          side.textContent=record.side==="buy"?"매수":"매도";
          date.textContent=record.day+(Number.isFinite(record.time)?" · "+easternTime.format(record.time*1000)+" ET":"");
          price.textContent=dollars.format(record.price);
          quantity.textContent=shares.format(record.quantity)+"주";
          trade.append(side,date);
          amount.append(price,quantity);
          row.append(trade,amount);
          list.append(row);
        }
      }
      cursor=start-dayMs;
      loaded=true;
      status.textContent=failure ? "최신 조회 실패 · 저장 내역 표시"
        : realized == null && records.some(row=>row.side==="sell")
        ? "키움 실현손익을 불러오지 못했습니다."
        : days.length?"":isoDay(start)+" ~ "+isoDay(end)+" 체결 내역 없음";
      more.textContent="이전 30일 보기";
    } catch (error) {
      if(request!==controller) return;
      if (!loaded) source.textContent=error.message==="계좌 로그인 확인 필요"?error.message:"최신 조회 실패";
      status.textContent="체결 내역을 불러오지 못했습니다.";
      more.textContent="다시 시도";
    } finally {
      if(request===controller){
        request=undefined;
        more.hidden=false;
      }
    }
  }

  chartButton.onclick=()=>{
    show(false);
    onShowChart();
  };
  tradesButton.onclick=()=>{
    if(!panel.hidden) return;
    onShowTrades();
    show(true);
    if(!request) {latest();load();}
  };
  more.onclick=()=>canLoadChart()?load():onSignIn();

  return {
    warm(){if(!loaded)load();},
    reset(next) {
      request?.abort();
      request=undefined;
      symbol=next;
      latest();
      status.textContent="";
      more.hidden=true;
      get("stock-trades-title").textContent=next?next+" 체결":"";
      show(false);
    }
  };
}
