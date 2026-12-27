// All indices and slopes use bars of the selected interval.
export const trendStyles = {
  fibonacci: {label:"피보나치", color:"#dcc78f"}
};

export function pivots(bars, field, radius) {
  const result = [];
  for (let i = radius; i < bars.length - radius; i++) {
    const value = bars[i][field];
    if (!Number.isFinite(value) || value <= 0) continue;
    const neighbors = bars.slice(i-radius, i+radius+1);
    const extreme = field === 3 ? Math.min : Math.max;
    if (value === extreme(...neighbors.map(b => b[field])) &&
        !neighbors.slice(radius+1).some(b => b[field] === value)) {
      result.push({index:i, price:value});
    }
  }
  return result;
}

function diagonal(points, bars, rising, key, tolerance, minSpan) {
  const last = points.at(-1);
  if (!last || bars.length-last.index > minSpan) return;
  for (let i = points.length-3; i >= 0; i--) {
    const first = points[i];
    const span = last.index-first.index;
    if (span < minSpan) continue;
    const change = last.price-first.price;
    if ((rising ? change : -change) <= tolerance) continue;
    const slope = change/span;
    const valueAt = index => first.price+slope*(index-first.index);
    const middleTouch = points.slice(i+1,-1).some(p => Math.abs(p.price-valueAt(p.index)) <= tolerance);
    if (!middleTouch) continue;
    const broken = bars.slice(first.index).some((bar,offset) => rising
      ? bar[4] < valueAt(first.index+offset)-tolerance
      : bar[4] > valueAt(first.index+offset)+tolerance);
    if (!broken) return {key, ...first, slope};
  }
}

function zone(points, support, bars, tolerance, minSpan) {
  const close = bars.at(-1)[4];
  const candidates = [];
  for (const point of points) {
    const price = point.price;
    if (support ? price > close : price < close) continue;
    const broken = bars.findLastIndex(b => support ? b[4] < price-tolerance : b[4] > price+tolerance);
    const group = points.filter(p => p.index > broken && Math.abs(p.price-price) <= tolerance);
    if (group.length < 3 || group.at(-1).index-group[0].index < minSpan) continue;
    candidates.push({key:support ? "support" : "resistance", index:group[0].index,
      price, slope:0, halfWidth:tolerance});
  }
  return candidates.sort((a,b)=>Math.abs(a.price-close)-Math.abs(b.price-close))[0];
}

// [lookback in bars, pivot radius, minimum span between first and last touch]
const horizons = {
  day:[[60,2,10],[252,5,40]],
  week:[[26,2,6],[104,4,18]],
  month:[[18,1,4],[60,3,12]]
};

function retracement(bars, radius, minSpan, start) {
  const highs = pivots(bars,2,radius), lows = pivots(bars,3,radius);
  const high = highs.at(-1), low = lows.at(-1);
  if (!high || !low || high.index === low.index) return [];
  const rising = high.index > low.index;
  const [first,last] = rising ? [low,high] : [high,low];
  const span = last.index-first.index;
  const move = last.price-first.price;
  if (span < minSpan || (rising ? move <= 0 : move >= 0)) return [];
  const leg = bars.slice(first.index,last.index+1);
  const ranges = leg.map((b,i) => {
    const prev = bars[first.index+i-1]?.[4] ?? b[1];
    return Math.max(b[2],prev)-Math.min(b[3],prev);
  }).sort((a,b)=>a-b);
  if (Math.abs(move) < 3*ranges[Math.floor(ranges.length/2)]) return [];
  const top = Math.max(first.price,last.price), bottom = Math.min(first.price,last.price);
  if (bars.slice(first.index).some(b=>b[2]>top || b[3]<bottom)) return [];
  const pullback = (last.price-bars.at(-1)[4])/move;
  if (pullback < .236 || pullback >= 1) return [];
  return [.382,.5,.618].map(ratio=>({key:"fibonacci", index:start+last.index+radius,
    price:last.price-move*ratio, slope:0, label:(ratio*100).toFixed(1)+"%"}));
}

export function fibonacciLevels(source,frame,end=source.length) {
  const settings=horizons[frame]??horizons.day;
  const start=Math.max(0,end-settings[1][0]);
  return retracement(source.slice(start,end),settings[0][1],settings[0][2],start);
}

// Strategy and first-touch calculations still use the historical trend rules.
export function chartTrends(source, frame, end = source.length, {includeResistance=true} = {}) {
  const settings = horizons[frame] ?? horizons.day;
  if (end < 3) return [];
  const ranges = source.slice(Math.max(0,end-20),end).map(b=>b[2]-b[3]).sort((a,b)=>a-b);
  const tolerance = Math.max(source[end-1][4]*.001, ranges[Math.floor(ranges.length/2)]*.2);
  const guides = [];
  for (const [h, [lookback,radius,span]] of settings.entries()) {
    const start = Math.max(0,end-lookback);
    const bars = source.slice(start,end);
    const key = h ? "long" : "short";
    for (const support of [true,false]) {
      const points = pivots(bars,support ? 3 : 2,radius);
      const line = diagonal(points,bars,support,key,tolerance,span);
      if (line) guides.push({...line,index:start+line.index});
      if (h === 0 && (support || includeResistance)) {
        const band = zone(points,support,bars,tolerance,span);
        if (band) guides.push({...band,index:start+band.index});
      }
    }
  }
  return guides.concat(fibonacciLevels(source,frame,end));
}

// Historical diagonals are ranked by repeated reactions, never by distance to today's price.
export function historicalDiagonals(source,frame,end=source.length-1) {
  const [lookback,radius,minSpan]=({day:[756,5,63],week:[260,3,26],month:[180,2,12]})[frame] ?? [360,4,48];
  const offset=Math.max(0,end-lookback), bars=source.slice(offset,end);
  const result=[];
  for (const field of [3,2]) {
    const points=pivots(bars,field,radius).map(p=>{
      const ranges=bars.slice(p.index-radius,p.index+radius+1).map(b=>b[2]-b[3]).sort((a,b)=>a-b);
      return {...p,tolerance:Math.max(p.price*.004,ranges[radius]*.45)};
    });
    let best;
    for (let i=0;i<points.length-2;i++) {
      const a=points[i];
      for (let j=i+2;j<points.length;j++) {
        const b=points[j],span=b.index-a.index;
        if (span<minSpan || Math.abs(b.price-a.price)<3*Math.max(a.tolerance,b.tolerance)) continue;
        const slope=(b.price-a.price)/span;
        const at=index=>a.price+slope*(index-a.index);
        if (at(bars.length)<=0) continue;
        const touches=[a];
        let breaks=0;
        for (let k=i+1;k<j;k++) {
          const p=points[k],gap=(p.price-at(p.index))*(field===3?1:-1);
          if (gap < -p.tolerance) breaks++;
          if (Math.abs(gap)<=p.tolerance && p.index-touches.at(-1).index>=radius*2 &&
              b.index-p.index>=radius*2) touches.push(p);
        }
        touches.push(b);
        if (touches.length<3 || breaks>Math.floor(touches.length/4)) continue;
        const score=touches.length-1.5*breaks+span/lookback;
        if (!best || score>best.score) best={score,index:a.index+offset,price:a.price,slope,
          label:field===3?"저점 빗각":"고점 빗각",color:field===3?"#44e4d0":"#ff97c6",
          touches:touches.map(p=>p.index+offset),last:b.index+offset};
      }
    }
    if (best) result.push(best);
  }
  return result;
}

// Repeated swing prices form horizontal levels. A level can change role after a breakout.
export function horizontalLevels(source,frame,end=source.length-1) {
  const [lookback,radius,minSpan]=({day:[504,3,20],week:[156,2,10],month:[96,2,6]})[frame]??[240,3,18];
  const offset=Math.max(0,end-lookback), bars=source.slice(offset,end);
  if (bars.length<minSpan) return [];
  const ranges=bars.slice(-40).map(b=>b[2]-b[3]).sort((a,b)=>a-b);
  const close=bars.at(-1)[4];
  const tolerance=Math.max(close*.002,Math.min(close*.012,ranges[Math.floor(ranges.length/2)]*.25));
  const turns=[...pivots(bars,2,radius),...pivots(bars,3,radius)].sort((a,b)=>a.index-b.index);
  const groups=[];
  for (const t of turns) {
    const hits=[];
    for (const p of turns) {
      if (Math.abs(p.price-t.price)<=tolerance && (!hits.length || p.index-hits.at(-1).index>=radius*2)) hits.push(p);
    }
    const last=hits.at(-1);
    if (hits.length<3 || last.index-hits[0].index<minSpan) continue;
    const prices=hits.map(p=>p.price).sort((a,b)=>a-b);
    const price=prices[Math.floor(prices.length/2)];
    const support=price<=close;
    groups.push({index:offset+hits[0].index,last:offset+last.index,price,slope:0,
      touches:hits.map(p=>offset+p.index),label:support?"지지선":"저항선",color:support?"#79cdff":"#ffbd75",
      score:hits.length+last.index/bars.length});
  }
  const levels=[];
  // Keep the most established and the most recently tested distinct level per side.
  const strongest=["지지선","저항선"].map(label=>groups.filter(g=>g.label===label)
    .sort((a,b)=>b.score-a.score)[0]).filter(Boolean);
  for (const g of [...strongest,...groups.sort((a,b)=>b.last-a.last || b.score-a.score)]) {
    if (levels.filter(l=>l.label===g.label).length>=2 || levels.some(l=>Math.abs(l.price-g.price)<=2*tolerance)) continue;
    levels.push(g);
  }
  return levels;
}
