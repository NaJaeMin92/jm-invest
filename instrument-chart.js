import {chartTrends, trendStyles} from "./assets/chart-trends.js?v=116";
import {study} from "./technical-indicators.js?v=76";
import {renderAnnotations} from "./chart-annotations.js?v=63";

// Bars are ordered [timestamp, open, high, low, close, volume].
export function isIntraday(interval) {
  return interval === "minute" || interval === "five" || interval === "hour" || interval === "fourHour";
}

// Regular US session, anchored to the New York open even across DST changes.
const marketClock=new Intl.DateTimeFormat("en-GB",{
  timeZone:"America/New_York",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
});
// Broker and public candles can start at different minutes. Combine whole
// sessions, never two overlapping hourly grids for the same trading day.
export function mergeHourly(...sources) {
  const sessions=new Map();
  for (const bars of sources) {
    if (!Array.isArray(bars)) continue;
    const days=new Map();
    for (const b of bars) {
      if (!Array.isArray(b) || b.length<5 || !b.slice(0,5).every(Number.isFinite)) continue;
      const key=Math.floor(b[0]/86400);
      if (!days.has(key)) days.set(key,new Map());
      days.get(key).set(b[0],b);
    }
    for (const [key,values] of days) {
      const rows=[...values.values()].sort((a,b)=>a[0]-b[0]);
      const regular=rows.filter(b=>{
        const clock=marketClock.format(b[0]*1000);
        return clock>="09:30" && clock<"16:00";
      });
      if (!regular.length) continue;
      const previous=sessions.get(key);
      if (!previous || regular.at(-1)[0]>previous.end ||
          (regular.at(-1)[0]===previous.end && regular.length>=previous.count)) {
        sessions.set(key,{rows,end:regular.at(-1)[0],count:regular.length});
      }
    }
  }
  return [...sessions.values()].flatMap(s=>s.rows).sort((a,b)=>a[0]-b[0]);
}

function fourHourBars(source) {
  const groups=[];
  for (const bar of source) {
    const [hour,minute]=marketClock.format(bar[0]*1000).split(":").map(Number);
    const elapsed=hour*60+minute-570;
    if (elapsed<0 || elapsed>=390) continue;
    const start=bar[0]-(elapsed%240)*60;
    const last=groups.at(-1);
    if (!last || last[0]!==start) {
      groups.push([start,bar[1],bar[2],bar[3],bar[4],bar[5]??0]);
    } else {
      last[2]=Math.max(last[2],bar[2]);
      last[3]=Math.min(last[3],bar[3]);
      last[4]=bar[4];
      last[5]+=bar[5]??0;
    }
  }
  return groups;
}

export function aggregate(bars, interval) {
  if (interval==="fourHour") return fourHourBars(bars);
  if (interval === "minute" || interval === "hour" || interval === "day") return bars;
  const groups = [];
  let lastKey;
  for (const bar of bars) {
    const date = new Date(bar[0] * 1000);
    if (interval === "week") date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    if (interval === "quarter") date.setUTCMonth(3 * Math.floor(date.getUTCMonth() / 3), 1);
    const key = interval === "five" ? Math.floor(bar[0] / 300)
      : date.toISOString().slice(0, interval === "week" ? 10 : 7);
    if (key !== lastKey) {
      groups.push([...bar]);
      lastKey = key;
    } else {
      const group = groups.at(-1);
      group[2] = Math.max(group[2], bar[2]);
      group[3] = Math.min(group[3], bar[3]);
      group[4] = bar[4];
      group[5] += bar[5];
    }
  }
  return groups;
}

function rsi(values) {
  let up = 0, down = 0;
  return values.map((close, i) => {
    if (!i) return null;
    const delta = close - values[i - 1];
    up = (i <= 14 ? up : up * 13 / 14) + Math.max(0, delta) / 14;
    down = (i <= 14 ? down : down * 13 / 14) + Math.max(0, -delta) / 14;
    if (i < 14) return null;
    return down ? 100 - 100 / (1 + up/down) : up ? 100 : 50;
  });
}

export const visibleBars = 35;

export function elliottViewport(bars, candidate, currentSize=visibleBars) {
  const first=bars.findIndex(bar=>bar[0]===candidate.start);
  const last=bars.findIndex(bar=>bar[0]===candidate.end);
  if (first<0 || last<first) throw new Error("시세가 변경되었습니다. 후보를 다시 선택하세요.");
  const span=bars.length-first;
  const windowSize=Math.min(bars.length,Math.max(currentSize,span));
  const start=bars.length-windowSize;
  return {start,windowSize};
}

export function prepareChart(source, frame) {
  const bars = aggregate(source, frame);
  const closes = bars.map(bar => bar[4]);
  return { bars, closes, strength: rsi(closes), studies: new Map() };
}

const tickHour = new Intl.DateTimeFormat("en-US", { timeZone:"America/New_York", hour:"2-digit", minute:"2-digit", hourCycle:"h23" });
const sessionDate = new Intl.DateTimeFormat("en-CA", { timeZone:"America/New_York" });

function matchingCloses(shown, comparison, frame) {
  if (!comparison) return [];
  const key = timestamp => isIntraday(frame) ? timestamp : sessionDate.format(timestamp * 1000);
  const closes = new Map(comparison.bars.map(bar => [key(bar[0]), bar[4]]));
  return shown.map(bar => closes.get(key(bar[0])));
}

function heikinAshi(bars) {
  let priorOpen, priorClose;
  return bars.map(([time,open,high,low,close,volume]) => {
    const average = (open + high + low + close) / 4;
    const center = priorOpen == null ? (open + close) / 2 : (priorOpen + priorClose) / 2;
    priorOpen = center;
    priorClose = average;
    return [time, center, Math.max(high, center, average), Math.min(low, center, average), average, volume];
  });
}

export function drawChart(canvas, chart, frame, start, options) {
  const {bars} = chart;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const end = Math.min(start + (options.windowSize ?? visibleBars), options.end ?? bars.length);
  if (!w || !h || start >= end) return null;
  const pixel = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * pixel);
  canvas.height = Math.round(h * pixel);
  const ctx = canvas.getContext("2d");
  ctx.scale(pixel, pixel);

  const shown = bars.slice(start, end);
  const forecast = options.layers.drawings && options.forecast?.startTime === shown.at(-1)?.[0] &&
    options.forecast.endTime > shown.at(-1)[0] ? options.forecast : null;
  const guideBars = options.diagonals?.length && end===bars.length ? 5 : 0;
  const forecastBars = forecast ? Math.max(8,Math.ceil(shown.length*.42)) : guideBars;
  const priceBars = options.type === "heikin"
    ? (chart.heikin ??= heikinAshi(bars)).slice(start, end) : shown;
  const lower = options.lower === "none" ? null : study(chart, options.lower);
  const overlayLines = options.overlays.flatMap(name => study(chart, name).lines || [])
    .map(line => ({...line, values:line.values.slice(start, end)}));
  if (options.overlays.includes("VWAP")) {
    let total = 0, volume = 0;
    const values = shown.map(bar => {
      total += (bar[2] + bar[3] + bar[4]) * bar[5] / 3;
      volume += bar[5];
      return volume > 0 ? total / volume : null;
    });
    overlayLines.push({ label:"VWAP", color:"#80d6bd", values });
  }

  const priceText = value => value.toFixed(Math.abs(value)<1 ? 4 : 2);
  ctx.font="11px system-ui";
  const maximumPrice=shown.reduce((v,b)=>Math.max(v,b[2]),0);
  const convert=options.conversion;
  const normalAxis=Math.max(45,Math.ceil(ctx.measureText(priceText(maximumPrice)).width)+12);
  const axisWidth=normalAxis+(convert?50:0);
  const pad = 8, width = w-axisWidth;
  const guideLegend = Object.entries(trendStyles).filter(([key])=>options.trends?.[key])
    .map(([key,style])=>({key,...style,label:key==="support"?"지지선":style.label}));
  if (options.layers.drawings) {
    for (const mark of options.drawings??[]) {
      if (mark.waveLabel) guideLegend.push({key:"wave",color:mark.color,label:mark.waveLabel});
    }
  }
  const guideRows = [];
  let guideX = pad;
  for (const guide of guideLegend) {
    const size = 22 + ctx.measureText(guide.label).width;
    if (guideX + size > (convert?width:w) - 5) {
      guideRows.push([]);
      guideX = pad;
    }
    if (!guideRows.length) guideRows.push([]);
    guideRows.at(-1).push({...guide,x:guideX});
    guideX += size + 11;
  }
  const top = 35 + guideRows.length * 13;
  const isRsi = options.lower === "RSI";
  const indicatorAxis = isRsi ? h - Math.max(96, Math.min(150, h * .245)) : lower ? h * .73 : h - 19;
  const axis = indicatorAxis - 14;
  const bottom = options.layers.volume ? axis - 29 : axis - 4;
  const comparison = matchingCloses(shown, options.compare, frame);
  const firstMatch = comparison.findIndex(Number.isFinite);
  const normalized = firstMatch >= 0 && comparison[firstMatch] !== 0
    ? comparison.map(close => close == null ? null : shown[firstMatch][4] * close / comparison[firstMatch])
    : [];
  let rawLow = Infinity, rawHigh = -Infinity;
  function include(value) {
    if (!Number.isFinite(value)) return;
    rawLow = Math.min(rawLow, value);
    rawHigh = Math.max(rawHigh, value);
  }
  for (const bar of priceBars) { include(bar[2]); include(bar[3]); }
  normalized.forEach(include);
  const logarithmic = options.log && rawLow > 0;
  const units = logarithmic ? Math.log : value => value;
  const margin=rawHigh===rawLow ? (logarithmic ? .005 : Math.max(rawLow*.005,.0001)) : (units(rawHigh)-units(rawLow))*.045;
  const low=units(rawLow)-margin, high=units(rawHigh)+margin, spread=high-low;
  const step = (width-pad) / Math.max(shown.length+forecastBars, 8);
  const x = i => pad + (i + .5) * step;
  const y = price => bottom - (units(price) - low) / spread * (bottom - top);
  const point = (clientX, clientY) => {
    const bounds = canvas.getBoundingClientRect();
    const px = clientX - bounds.left, py = clientY - bounds.top;
    if (px < 0 || px >= width || py < top || py > bottom) return null;
    const index = Math.max(0, Math.min(shown.length - 1, Math.floor((px - pad) / step)));
    const price = low + spread * (bottom - py) / (bottom - top);
    return { time:shown[index][0], price:logarithmic ? Math.exp(price) : price };
  };

  function line(points, color, thickness = 1) {
    if (!points.length) return;
    ctx.strokeStyle = color; ctx.lineWidth = thickness; ctx.beginPath();
    for (const [px,py] of points) ctx.lineTo(px,py);
    ctx.stroke();
  }
  function label(text, px, py, color) {
    ctx.font = "11px system-ui";
    ctx.fillStyle = color;
    ctx.fillText(text, px, py);
    return ctx.measureText(text).width;
  }
  const pointsFor = (values, vertical) => values.flatMap((value, i) => value == null ? [] : [[x(i),vertical(value)]]);
  const last=shown.at(-1)[4];
  const priceBadgeY=Math.max(top+8,Math.min(bottom-8,y(last)));
  const tickCount=Math.max(2,Math.min(8,Math.floor((bottom-top)/30)));
  const approx=spread/tickCount;
  const magnitude=10**Math.floor(Math.log10(approx));
  const interval=([1,2,2.5,5,10].find(n=>n*magnitude>=approx) ?? 10)*magnitude;
  function convertedLabel(price,py) {
    if (!convert) return;
    const estimated=convert.estimate(price);
    label(estimated?estimated.toFixed(2):"—",width+normalAxis+3,py,"#69e6c0");
  }
  if (convert) {
    label("SOXX",width+3,top-5,"#b6b7c3");
    label("≈SOXL",width+normalAxis+3,top-5,"#69e6c0");
  }
  for(let tick=Math.ceil(low/interval);tick<=Math.floor(high/interval);tick++){
    const price=logarithmic ? Math.exp(tick*interval) : tick*interval;
    const py=y(price);
    if(options.layers.grid)line([[pad,py],[width,py]],"#30323c");
    if(!options.layers.price || Math.abs(py-priceBadgeY)>14) {
      label(priceText(price),width+4,py+4,"#b6b7c3");
      convertedLabel(price,py+4);
    }
  }
  line([[width,top],[width,bottom]],"#363844");

  if (options.trends && Object.values(options.trends).some(Boolean)) {
    // The last visible candle may still be forming, including during replay.
    const through = end-1;
    if (chart.trendCache?.through !== through) {
      chart.trendCache = {through, lines:chartTrends(bars,frame,through,{includeResistance:false})};
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad,top,width-pad,bottom-top);
    ctx.clip();
    for (const guide of chart.trendCache.lines) {
      if (!options.trends[guide.key]) continue;
      const first = Math.max(0,guide.index-start);
      if (first >= shown.length) continue;
      const color = trendStyles[guide.key].color;
      if (guide.halfWidth) {
        const upper = y(guide.price+guide.halfWidth);
        const lower = y(Math.max(Number.MIN_VALUE,guide.price-guide.halfWidth));
        ctx.fillStyle = color+"24";
        ctx.fillRect(x(first),upper,x(shown.length-1)-x(first),lower-upper);
      }
      ctx.setLineDash(guide.key === "short" ? [5,3] : guide.halfWidth ? [2,3] : []);
      const points = [];
      for (let i=first; i<shown.length; i++) {
        const value = guide.price + guide.slope*(start+i-guide.index);
        if (value>0) points.push([x(i),y(value)]);
      }
      line(points,color,guide.key === "long" ? 1.8 : 1.25);
      if (guide.label) {
        const textWidth = ctx.measureText(guide.label).width;
        label(guide.label, Math.max(x(first),width-textWidth-5), y(guide.price)-3, color);
      }
    }
    ctx.restore();
  }

  for (const g of options.diagonals ?? []) {
    const first=Math.max(start,g.index), last=end-1+guideBars;
    if (first>=last) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad,top,width-pad,bottom-top);
    ctx.clip();
    const xy=i=>[x(i-start),y(g.price+g.slope*(i-g.index))];
    for (const [a,b,dash] of [[first,Math.min(last,g.last),[]],[Math.max(first,g.last),last,[6,4]]]) {
      if (a>=b) continue;
      ctx.setLineDash(g.slope===0?[4,4]:dash);
      line(Array.from({length:b-a+1},(_,i)=>xy(a+i)),g.color,2);
    }
    ctx.fillStyle=g.color;
    for (const i of g.touches) if (i>=first && i<=last) {
      ctx.beginPath();ctx.arc(...xy(i),3,0,Math.PI*2);ctx.fill();
    }
    ctx.restore();
  }
  let legendX = pad;
  let legendY = 13;
  ctx.font = "11px system-ui";
  for (const overlay of overlayLines) {
    const value = overlay.values.at(-1);
    if (value == null) continue;
    const text = overlay.label + " " + value.toFixed(2);
    if (legendX + ctx.measureText(text).width > w - 5) {
      legendX = pad;
      legendY += 12;
    }
    if (legendY < 33) legendX += label(text, legendX, legendY, overlay.color) + 8;
  }
  for (const [row, guides] of guideRows.entries()) {
    const baseline = (overlayLines.length ? Math.min(25, legendY) : 0) + 13 + row * 13;
    for (const guide of guides) {
      const y = baseline - 4;
      ctx.save();
      ctx.setLineDash(guide.key==="short" ? [5,3] : guide.key==="support" ? [2,3] : []);
      line([[guide.x,y],[guide.x+15,y]],guide.color,guide.key==="long"?1.8:1.25);
      ctx.restore();
      label(guide.label,guide.x+20,baseline,guide.color);
    }
  }
  const bodyWidth = Math.min(10,Math.max(1,step * .55));
  const volumeMax = shown.reduce((max, bar) => Math.max(max,bar[5]),1);
  const [gain, loss] = options.greenUp ? ["#57c49e","#eb4e79"] : ["#eb4e79","#57c49e"];
  const continuous = ["line","area","baseline"].includes(options.type);
  for (let i=0;i<priceBars.length;i+=1) {
    const [,open,high,low,close,volume] = priceBars[i];
    const color = close >= open ? gain : loss;
    const mid = x(i);
    if (options.type === "ohlc" || options.type === "mono") {
      const barColor = options.type === "mono" ? "#c0d1e7" : color;
      line([[mid-bodyWidth/2,y(open)],[mid,y(open)]],barColor);
      line([[mid,y(high)],[mid,y(low)]],barColor);
      line([[mid,y(close)],[mid+bodyWidth/2,y(close)]],barColor);
    } else if (!continuous) {
      line([[mid,y(high)],[mid,y(low)]],color);
      const height = Math.max(1,Math.abs(y(open)-y(close)));
      const upper = Math.min(y(open),y(close));
      ctx.fillStyle=color; ctx.strokeStyle=color;
      if (options.type==="hollow" && close>=open) ctx.strokeRect(mid-bodyWidth/2,upper,bodyWidth,height);
      else ctx.fillRect(mid-bodyWidth/2,upper,bodyWidth,height);
    }
    if (options.layers.volume) {
      ctx.fillStyle=color;
      const height=volume/volumeMax * 23;
      ctx.fillRect(mid-bodyWidth/2,axis-height,bodyWidth,height);
    }
  }
  if (continuous) {
    const points = pointsFor(shown.map(bar => bar[4]), y);
    if (options.type === "area") {
      const gradient = ctx.createLinearGradient(0, top, 0, bottom);
      gradient.addColorStop(0, "#4099ed66");
      gradient.addColorStop(1, "#4099ed05");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      for (const [px,py] of points) ctx.lineTo(px,py);
      ctx.lineTo(points.at(-1)[0],bottom);
      ctx.lineTo(points[0][0],bottom);
      ctx.fill();
    }
    if (options.type === "baseline") {
      const baseline = y(shown[0][4]);
      for (const [startY,endY,color,fill] of [
        [top,baseline,"#5bdcc2","#5bdcc22e"],
        [baseline,bottom,"#f291a8","#f291a82e"]
      ]) {
        if (endY <= startY) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0,startY,width,endY-startY);
        ctx.clip();
        ctx.fillStyle = fill;
        ctx.beginPath();
        for (const [px,py] of points) ctx.lineTo(px,py);
        ctx.lineTo(points.at(-1)[0],baseline);
        ctx.lineTo(points[0][0],baseline);
        ctx.fill();
        line(points,color,1.6);
        ctx.restore();
      }
      ctx.setLineDash([3,3]);
      line([[pad,baseline],[width,baseline]],"#8696b1");
      ctx.setLineDash([]);
      label("Base " + shown[0][4].toFixed(2),pad,baseline-4,"#aab8d0");
    } else line(points,"#68b7ff",1.6);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad,top,width-pad,bottom-top);
  ctx.clip();
  for (const overlay of overlayLines) line(pointsFor(overlay.values,y),overlay.color);
  ctx.restore();
  if (options.overlays.includes("VP")) {
    const bins = Array(15).fill(0);
    for (const bar of shown) {
      const index = Math.min(14, Math.max(0, Math.floor(15*(units(bar[4])-low)/spread)));
      bins[index] += bar[5];
    }
    const maximum = Math.max(1,...bins);
    ctx.fillStyle = "#65a9ed55";
    bins.forEach((volume,i) => {
      const length = volume/maximum * Math.min(65,w*.19);
      ctx.fillRect(width-length,bottom-(i+1)*(bottom-top)/15,length,(bottom-top)/15-1);
    });
  }

  if (normalized.length) {
    line(pointsFor(normalized,y),"#f5d47d",1.8);
    label(options.compare.symbol + " · indexed at first shared bar",pad,bottom - 5,"#f5d47d");
  }
  if (options.layers.price) {
    ctx.setLineDash([4,3]);
    line([[pad,y(last)],[width,y(last)]],"#83889688");
    ctx.setLineDash([]);
    ctx.fillStyle=last>=shown.at(-1)[1] ? gain : loss;
    ctx.beginPath();ctx.roundRect(width+1,priceBadgeY-8,normalAxis-2,16,4);ctx.fill();
    label(priceText(last),width+4,priceBadgeY+4,"#10151d");
    convertedLabel(last,priceBadgeY+4);
  }
  const intraday = isIntraday(frame);
  const tickBounds = [];
  ctx.font = "11px system-ui";
  // Reserve space for the visible range endpoints before adding a middle tick.
  for (const i of new Set([0, shown.length - 1, Math.floor(shown.length / 2)])) {
    const stamp = shown[i][0] * 1000;
    const date = intraday ? sessionDate.format(stamp) : new Date(stamp).toISOString().slice(0, 10);
    const month = date.slice(5, 7);
    const monthDay = month + "/" + date.slice(8, 10);
    let text = monthDay;
    if (intraday) text += " " + tickHour.format(stamp);
    if (frame === "month" || frame === "quarter") text = month + "월";
    const year = date.slice(0, 4);
    const textWidth = ctx.measureText(text).width;
    const yearWidth = ctx.measureText(year).width;
    const size = Math.max(textWidth, yearWidth);
    const left = Math.max(pad, Math.min(x(i) - size / 2, width - size));
    const right = left + size;
    if (tickBounds.some(box => left < box.right + 6 && right > box.left - 6)) continue;
    label(text, left + (size - textWidth) / 2, axis + 14, "#a2abc1");
    label(year, left + (size - yearWidth) / 2, axis + 28, "#949fb5");
    tickBounds.push({left, right});
  }
  if (isRsi) {
    const values = chart.strength.slice(start,end);
    const current = values.at(-1);
    const [floor,ceiling] = options.rsiLevels ?? lower.levels;
    const actual = values.filter(Number.isFinite);
    const low = Math.max(0,Math.floor((Math.min(floor,...actual)-8)/10)*10);
    const high = Math.min(100,Math.ceil((Math.max(ceiling,...actual)+8)/10)*10);
    const panelTop=indicatorAxis+21, plotTop=panelTop+22, plotBottom=h-9;
    const py=v=>plotBottom-(v-low)/(high-low)*(plotBottom-plotTop);
    ctx.save();
    ctx.fillStyle="#0b0c10"; ctx.fillRect(0,panelTop,w,h-panelTop);
    line([[0,panelTop],[w,panelTop]],"#414147");
    const legendWidth=label("RSI (14)",pad,panelTop+15,"#c6c6cd");
    label(current?.toFixed(1) ?? "—",pad+legendWidth+7,panelTop+15,"#b59bff");
    ctx.fillStyle="#211c2b";
    ctx.fillRect(pad,py(ceiling),width-pad,py(floor)-py(ceiling));
    for (let i=0;i<5;i++){
      const px=pad+(width-pad)*i/4;
      line([[px,plotTop],[px,plotBottom]],"#26252c");
    }
    for(const v of [high,low]) line([[pad,py(v)],[width,py(v)]],"#28272d");
    line([[pad,py((floor+ceiling)/2)],[width,py((floor+ceiling)/2)]],"#39323f");
    ctx.setLineDash([4,3]);
    for(const v of [floor,ceiling])line([[pad,py(v)],[width,py(v)]],"#a29ba9",.85);
    ctx.setLineDash([]);
    ctx.lineJoin="round";ctx.lineCap="round";
    line(pointsFor(values,py),"#ab83f5",1.45);
    const badgeY=Number.isFinite(current) ? Math.max(plotTop+6,Math.min(plotBottom-5,py(current))) : null;
    const occupied=badgeY===null ? [] : [badgeY];
    for(const v of new Set([ceiling,floor,high,low])){
      const y=py(v);
      if(occupied.every(other=>Math.abs(y-other)>=12)){
        label(String(v),width+6,Math.min(h-2,y+4),"#b8b7bf");occupied.push(y);
      }
    }
    if(badgeY!==null){
      ctx.fillStyle="#8152cd";
      ctx.beginPath();ctx.roundRect(width+2,badgeY-7,35,14,3);ctx.fill();
      label(current.toFixed(1),width+6,badgeY+4,"#fff");
    }
    ctx.restore();
  } else if (lower) {
    const lines = (lower.lines || []).map(series => ({...series,values:series.values.slice(start,end)}));
    const histogram = lower.histogram?.slice(start,end) || [];
    const levels = lower.levels || [];
    const values = [...lines.flatMap(series=>series.values), ...histogram, ...levels].filter(Number.isFinite);
    const [min,max] = lower.domain || [Math.min(...values),Math.max(...values)];
    const ly = value => h - 7 - (h - indicatorAxis - 36) * (value - min)/(max-min || 1);
    for (const level of levels) line([[pad,ly(level)],[width,ly(level)]],"#465168");
    histogram.forEach((value,i) => {
      if (value == null) return;
      ctx.fillStyle = value >= 0 ? "#5ebaac" : "#db6f94";
      ctx.fillRect(x(i)-bodyWidth/2,Math.min(ly(value),ly(0)),bodyWidth,Math.abs(ly(value)-ly(0)));
    });
    let cursor = pad;
    for (const series of lines) {
      line(pointsFor(series.values,ly),series.color,1.3);
      const value = series.values.at(-1);
      cursor += label(series.label + " " + (value?.toFixed(2) ?? "—"),cursor,indicatorAxis+28,series.color) + 8;
    }
    if (!lines.length) label("Volume",pad,indicatorAxis+28,"#a2abc1");
  }
  let drawingAt;
  if (options.layers.drawings && options.drawings.length) {
    const xAt = (time,interpolate=false) => {
      const lastVisible=shown.at(-1)[0];
      if (forecast && time>lastVisible) {
        const progress=Math.max(0,Math.min(1,(time-lastVisible)/(forecast.endTime-lastVisible)));
        return x(shown.length-1+progress*forecastBars);
      }
      let low = 0, high = bars.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (bars[middle][0] < time) low = middle + 1;
        else high = middle;
      }
      if (interpolate && low>0 && bars[low][0]>time) {
        const fraction=(time-bars[low-1][0])/(bars[low][0]-bars[low-1][0]);
        return x(low-1+fraction-start);
      }
      return x(low-start);
    };
    const visible=options.drawings.filter(mark=>!mark.forecast || forecast);
    const paths=new Set(options.drawings.map(d=>d.forecast).filter(f=>f?.color));
    for (const path of paths) {
      visible.unshift({type:"polyline",points:path.anchors,color:path.color,detail:true});
    }
    const history=options.forecast?.anchors;
    if (history?.length>1) {
      const color=options.forecast.color??"#d3a1ff";
      if (!paths.size) visible.unshift({type:"polyline",points:history,color,detail:true});
      history.slice(0,-1).forEach((point,i)=>visible.push({
        type:"note",points:[point],text:i?i+"파":"시작",color,detail:true
      }));
    }
    drawingAt = renderAnnotations(ctx, visible, { width,top,bottom,xAt,y }, options.selectedDrawing);
  }
  let barIndex;
  return {
    point, step, width, pad,
    inspect(clientX,clientY) {
      const bounds=canvas.getBoundingClientRect();
      const px=clientX-bounds.left, py=clientY-bounds.top;
      if(px<pad || px>width || py<top || py>bottom)return null;
      const i=Math.floor((px-pad)/step);
      if(i>=shown.length)return null;
      const unitPrice=low+spread*(bottom-py)/(bottom-top);
      return {bar:shown[i],x:x(i),y:py,top,bottom,width,pad,price:priceText(logarithmic ? Math.exp(unitPrice):unitPrice)};
    },
    executionPoint(index, price) {
      const py = y(price);
      return {x:x(index - start), y:py, top, bottom, width};
    },
    hitDrawing(clientX,clientY) {
      const bounds=canvas.getBoundingClientRect();
      return drawingAt?.(clientX-bounds.left, clientY-bounds.top);
    },
    translate(points,origin,target) {
      barIndex ??= new Map(bars.map((bar,index) => [bar[0],index]));
      const dx = barIndex.get(target.time)-barIndex.get(origin.time);
      const scale = target.price/origin.price;
      const indices = points.map(point => barIndex.get(point.time));
      const shift = Math.max(-Math.min(...indices),Math.min(bars.length-1-Math.max(...indices),dx));
      return points.map((point,index) => ({
        time:bars[indices[index]+shift]?.[0] ?? point.time,
        price:logarithmic ? point.price*scale : point.price+target.price-origin.price
      }));
    }
  };
}
