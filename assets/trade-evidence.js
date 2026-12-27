const dayMs=86400000;
const kst=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Seoul",year:"numeric",month:"2-digit",day:"2-digit"});
const money=value=>"$"+value.toFixed(2);

export function eventRisk(calendar,now=Date.now()) {
  if (!calendar) return {hold:true,label:"일정 확인 중",text:"일정 확인 중"};
  const today=kst.format(now),until=kst.format(now+2*dayMs);
  const upcoming=calendar.events.filter(e=>e.when.first<=until && e.when.last>=today &&
    (!e.when.exact || e.when.sort>=now)).sort((a,b)=>a.when.first.localeCompare(b.when.first));
  const stale=!calendar.checked || now-calendar.checked>7*dayMs || !calendar.covered;
  const lines=upcoming.map(e=>e.when.first.slice(5)+" "+e.when.time+" "+e.title+(e.estimated?" (잠정)":""));
  if (stale) lines.push(calendar.checked?"일정 확인 필요 · 자료 기준 "+kst.format(calendar.checked):"일정 자료 부족");
  return {hold:stale || upcoming.length>0,label:upcoming.length?"주요 일정 임박":"일정 확인 필요",text:lines.join(" · ")||"오늘부터 3일간 등록된 일정 없음"};
}

// Votes describe chart conditions, not a calibrated probability or an order.
export function tradeEvidence({price,index,rsi,routes,guides,calendar,now=Date.now(),asOf}) {
  const rows=[];
  const add=(label,vote,text)=>rows.push({label,vote,text});
  const moves=routes.map(r=>Math.sign(r.points[1].price-r.points[0].price));
  const up=moves.filter(v=>v>0).length,down=moves.filter(v=>v<0).length;
  add("엘리어트",Math.sign(up-down),moves.length?"첫 예상 구간 · 상승 "+up+" / 하락 "+down:"진행 후보 없음");
  const momentum=Number.isFinite(rsi) && rsi>30 && rsi<70 ? Math.sign(rsi-50) : 0;
  add("RSI (14)",momentum,Number.isFinite(rsi)?rsi.toFixed(1)+(rsi>=70?" · 과열 구간":rsi<=30?" · 과매도 구간":""):"자료 부족");
  const lines=guides.filter(g=>g.slope!==0)
    .map(g=>({...g,at:g.price+g.slope*(index-g.index)})).filter(g=>g.at>0)
    .sort((a,b)=>Math.abs(a.at-price)-Math.abs(b.at-price));
  const nearest=lines[0];
  add("빗각",nearest?Math.sign(nearest.slope):0,nearest?nearest.label+" "+money(nearest.at)+(nearest.slope>0?" · 우상향":" · 우하향"):"확인된 빗각 없음");
  const levels=guides.filter(g=>g.slope===0);
  const support=Math.max(...levels.filter(g=>g.label==="지지선" && g.price<=price).map(g=>g.price));
  const resistance=Math.min(...levels.filter(g=>g.label==="저항선" && g.price>=price).map(g=>g.price));
  const nearSupport=price-support<=price*.02,nearResistance=resistance-price<=price*.02;
  add("지지·저항",Number(nearSupport)-Number(nearResistance),
    "지지 "+(Number.isFinite(support)?money(support):"—")+" · 저항 "+(Number.isFinite(resistance)?money(resistance):"—"));
  const score=rows.reduce((n,r)=>n+r.vote,0);
  const risk=eventRisk(calendar,now);
  add("주요 일정",0,risk.text);
  const old=!asOf || now-asOf*1000>4*dayMs;
  const hold=old || risk.hold || !moves.length || !Number.isFinite(rsi) || Math.abs(score)<2;
  const tone=hold?"orange":score>0?"green":"red";
  const label=old?"시세 확인 필요":risk.hold?risk.label:!moves.length || !Number.isFinite(rsi)?"자료 부족":
    hold?"방향 혼재":score>0?"상승 우세":"하락 우세";
  return {tone,label,rows,score};
}
