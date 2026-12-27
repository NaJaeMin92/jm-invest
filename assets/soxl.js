// Both ETFs track the same benchmark. SOXX returns are a proxy for that
// benchmark, not a guarantee of the leveraged fund's actual return.
const day=t=>new Date(t*1000).toISOString().slice(0,10);
const valid=b=>Number.isFinite(b?.[4]) && b[4]>0;
export function pairedClose(base,leveraged,before="9999-12-31") {
  const byDay=new Map(leveraged.filter(valid).map(b=>[day(b[0]),b[4]]));
  const index=base.findLastIndex(b=>valid(b) && day(b[0])<before && byDay.has(day(b[0])));
  if (index<0) return null;
  const date=day(base[index][0]),soxx=base[index][4],soxl=byDay.get(date);
  const closes=base.slice(Math.max(0,index-20),index+1).filter(valid).map(b=>b[4]);
  const logs=closes.slice(1).map((p,i)=>Math.log(p/closes[i]));
  const mean=logs.reduce((a,b)=>a+b,0)/logs.length;
  const volatility=logs.length===20?Math.sqrt(logs.reduce((s,r)=>s+(r-mean)**2,0)/19):0;
  return {date,soxx,soxl,volatility};
}

// Alternate equal and opposite log-return shocks, preserving each segment's
// endpoint. Report two model scenarios, not a statistical confidence interval.
export function leveragedLeg(start,end,value,days,volatility=0) {
  if (![start,end,value].every(n=>Number.isFinite(n)&&n>0) || !Number.isInteger(days) || days<1) return null;
  const growth=(end/start)**(1/days);
  const factor=3*growth-2;
  if (3*growth*Math.exp(days>1?-volatility:0)<=2) return null;
  const pair=(3*growth*Math.exp(volatility)-2)*(3*growth*Math.exp(-volatility)-2);
  const result=value*pair**Math.floor(days/2)*factor**(days%2);
  return Number.isFinite(result) && result>0?result:null;
}

export function conversion(pair,days) {
  function rangeTo(price) {
    const smooth=leveragedLeg(pair.soxx,price,pair.soxl,days);
    const swinging=leveragedLeg(pair.soxx,price,pair.soxl,days,pair.volatility);
    return {smooth,swinging};
  }
  // Follow the wave turns in order. Multiple turns on a single day share the
  // preceding daily close, since the leverage resets only once per session.
  function path(points) {
    const total=points.at(-1).time-points[0].time;
    if (!(total>0) || !Number.isFinite(total)) return points.slice(1).map(()=>null);
    let lastDay=0,lastClose=pair.soxx,lastValue=pair.soxl;
    return points.slice(1).map((point,i)=>{
      const elapsed=days*(point.time-points[0].time)/total;
      const prior=points[i];
      const prev=days*(prior.time-points[0].time)/total;
      while (lastDay+1<=elapsed) {
        lastDay++;
        const close=lastDay===days?point.price:prior.price*(point.price/prior.price)**((lastDay-prev)/(elapsed-prev));
        lastValue=leveragedLeg(lastClose,close,lastValue,1);
        lastClose=close;
      }
      return elapsed===lastDay?lastValue:leveragedLeg(lastClose,point.price,lastValue,1);
    });
  }
  return {...pair,days,rangeTo,path,estimate:price=>leveragedLeg(pair.soxx,price,pair.soxl,days)};
}

export function matchedCloses(bars,interval) {
  const key=["day","week","month","quarter"].includes(interval)?day:t=>t;
  const prices=new Map(bars.filter(valid).map(b=>[key(b[0]),b[4]]));
  return time=>prices.get(key(time));
}
