const dayMs=86400000;
const money=value=>"$"+value.toFixed(2);

// Votes describe chart conditions, not a calibrated probability or an order.
export function tradeEvidence({price,index,rsi,routes,guides,now=Date.now(),asOf}) {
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
  const old=!asOf || now-asOf*1000>4*dayMs;
  const hold=old || !moves.length || !Number.isFinite(rsi) || Math.abs(score)<2;
  const tone=hold?"orange":score>0?"green":"red";
  const label=old?"시세 확인 필요":!moves.length || !Number.isFinite(rsi)?"자료 부족":
    hold?"방향 혼재":score>0?"상승 우세":"하락 우세";
  return {tone,label,rows,score};
}
