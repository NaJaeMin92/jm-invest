import {defaultRsiLevels, indicatorNames, signalsAt} from "./technical-indicators.js?v=76";

const get = id => document.getElementById(id);
const types = {
  line:["Close line","⌁"], area:["Area","◩"], baseline:["Baseline","⇵"],
  candle:["Candles","▥"], hollow:["Hollow candles","▯"], heikin:["Heikin-Ashi","▤"],
  mono:["OHLC bars","┤"], ohlc:["Colored bars","╫"]
};
const overlays = ["EMA","MA","BOLL","IC","VWAP","VP"];
const lower = ["RSI","VOL","MACD","ROC","DMA","FSTO","none"];
const drawings = {
  trend:["Trendline",2,"↗"], horizontal:["Horizontal line",1,"━"], vertical:["Vertical line",1,"┃"], extended:["Extended line",2,"⤢"],
  parallel:["Parallel channel",3,"∥"], fibonacci:["Fibonacci retracement",2,"≡"], extension:["Fibonacci extension",3,"⋮"],
  polyline:["Polyline",Infinity,"⌁"], measure:["Measure",2,"↔"], freehand:["Freehand",Infinity,"✎"], note:["Note",1,"T"]
};
const toolbox = {
  indicators:"Indicators", draw:"Draw", layers:"Chart layers", signals:"Indicator signals",
  compare:"Compare", dual:"Dual charts", replay:"Replay", settings:"Settings"
};
const toolSymbols = {
  indicators:"∿", draw:"✎", layers:"▱", signals:"⋈",
  compare:"⇄", dual:"◫", replay:"▷", settings:"⚙"
};
const drawGroups = [
  ["Lines", ["trend","horizontal","vertical","extended"]],
  ["Patterns and Fibonacci", ["parallel","polyline","fibonacci","extension"]],
  ["Notes and markup", ["measure","freehand","note"]]
];
const layers = { volume:"Volume bars", grid:"Price grid", price:"Last price line", drawings:"Drawings" };
const initialOptions = () => ({
  type:"candle", lower:"RSI", rsiLevels:defaultRsiLevels, overlays:["EMA"],
  layers:{ volume:true, grid:true, price:true, drawings:true }, log:false, greenUp:false
});
const element = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
function button(label, run, selected) {
  const control = element("button", label);
  control.type = "button";
  control.onclick = run;
  if (selected != null) control.setAttribute("aria-pressed",String(selected));
  return control;
}

export function findElliottWaves(bars) {
  if (!Array.isArray(bars)) return {candidates:[],pivotCount:0,insufficientBars:true};
  const candles = bars.map((bar,index) => ({
    index, time:bar?.[0], high:bar?.[2], low:bar?.[3], close:bar?.[4]
  })).filter(bar => Number.isFinite(bar.time) && Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) && Number.isFinite(bar.close) && bar.high >= bar.low);
  if (candles.length < 20) return {candidates:[],pivotCount:0,insufficientBars:true};

  const sample = candles.slice(-40);
  const averageRange = sample.reduce((total,bar,index) => {
    const previous = sample[index-1]?.close ?? bar.close;
    return total + Math.max(bar.high-bar.low,Math.abs(bar.high-previous),Math.abs(bar.low-previous));
  },0) / sample.length;
  const minimumSwing = Math.max(averageRange*1.15,Math.abs(candles.at(-1).close)*0.0035);
  const span = 2, extrema = [];
  for (let index=span; index<candles.length-span; index+=1) {
    const candle = candles[index];
    let high = true, low = true;
    for (let offset=1; offset<=span; offset+=1) {
      if (candle.high <= candles[index-offset].high || candle.high < candles[index+offset].high) high = false;
      if (candle.low >= candles[index-offset].low || candle.low > candles[index+offset].low) low = false;
    }
    if (high !== low) extrema.push({index,time:candle.time,kind:high?"high":"low",price:high?candle.high:candle.low});
  }

  const pivots = [];
  for (const point of extrema) {
    const last = pivots.at(-1);
    if (last?.kind === point.kind) {
      if (point.kind === "high" ? point.price > last.price : point.price < last.price) pivots[pivots.length-1] = point;
    } else if (!last || Math.abs(point.price-last.price) >= minimumSwing) {
      pivots.push(point);
    }
  }

  function ratioFit(value, low, ideal, high) {
    if (!Number.isFinite(value) || value <= 0) return 0;
    const span = high-low;
    if (value < low) return Math.max(0,1-(low-value)/span);
    if (value > high) return Math.max(0,1-(value-high)/span);
    return 1-Math.abs(value-ideal)/Math.max(ideal-low,high-ideal);
  }
  function describe(points) {
    const [p0,p1,p2,p3,p4,p5] = points.map(point=>point.price);
    const wave1 = Math.abs(p1-p0), wave2 = Math.abs(p2-p1);
    const wave3 = Math.abs(p3-p2), wave4 = Math.abs(p4-p3);
    const wave5 = Math.abs(p5-p4);
    const direction = points[0].kind === "low" ? "up" : "down";
    const valid = direction === "up"
      ? p2 > p0 && p2 < p1 && p3 > p1 && p4 > p1 && p4 < p3 && p5 > p3
      : p2 < p0 && p2 > p1 && p3 < p1 && p4 < p1 && p4 > p3 && p5 < p3;
    if (!valid || wave3 < Math.min(wave1,wave5)) return null;

    const ratios = {
      wave2:wave2/wave1,
      wave3:wave3/wave1,
      wave4:wave4/wave3,
      wave5:wave5/wave1
    };
    const fits = [
      ratioFit(ratios.wave2,.236,.618,.886),
      ratioFit(ratios.wave3,1,1.618,3),
      ratioFit(ratios.wave4,.1,.382,.618),
      ratioFit(ratios.wave5,.382,1,1.618)
    ];
    const score = Math.round(fits.reduce((sum,value)=>sum+value,0)/fits.length*100);
    return {direction,points:points.map(({index,time,price})=>({index,time,price})),ratios,score,
      start:points[0].time,end:points[5].time,size:wave1+wave3+wave5};
  }

  const candidates = [];
  for (let start=0; start<=pivots.length-6; start+=1) {
    const points = pivots.slice(start,start+6);
    const direction = points[0].kind === "low" ? "up" : "down";
    if (points.some((point,index) => point.kind !== ((index % 2 === 0) === (direction === "up") ? "low" : "high"))) continue;
    const candidate = describe(points);
    if (candidate) candidates.push(candidate);
  }
  candidates.sort((a,b)=>b.end-a.end || b.score-a.score || b.size-a.size);
  return {candidates,pivotCount:pivots.length,insufficientBars:false};
}

function tile(label, symbol, run, selected) {
  const control = button(label, run, selected);
  if (symbol) {
    const icon = element("span", symbol);
    icon.className = "chart-tile-icon";
    icon.setAttribute("aria-hidden","true");
    control.prepend(icon);
  }
  return control;
}

function grid() {
  const list = element("div", "");
  list.className = "chart-tool-grid";
  return list;
}

const drawingKey = "tradeinsight:drawings:v2:";
const rsiKey = "tradeinsight:rsi-levels:v1";
function validRsiLevels(pair) {
  return Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
    && pair[0] >= 0 && pair[0] < pair[1] && pair[1] <= 100;
}
function removeTestDrawings() {
  try {
    for (let i=localStorage.length-1; i>=0; i-=1) {
      const key=localStorage.key(i);
      if (key?.startsWith("tradeinsight:draw:")) localStorage.removeItem(key);
    }
  } catch { /* Browser storage may be unavailable. */ }
}

export function setupChartTools({redraw,moveTo,getView,alternatives,loadComparison}) {
  const dialog = get("chart-tool-dialog"), body = get("chart-tool-body"), task = get("chart-task");
  const noteStatus = get("chart-tool-status"), canvas = get("market-chart"), secondCanvas = get("secondary-market-chart");
  removeTestDrawings();
  const options = initialOptions();
  try {
    const levels = JSON.parse(localStorage.getItem(rsiKey));
    if (validRsiLevels(levels)) options.rsiLevels = levels;
  } catch { /* Use the default levels if no saved preference is available. */ }
  function setRsiLevels(levels) {
    options.rsiLevels = levels;
    try { localStorage.setItem(rsiKey, JSON.stringify(levels)); }
    catch { /* Keep the preference for this session. */ }
  }
  let selectedDrawing, moving = false;
  let series, symbol, frame, saved = [], pending, replay, timer, comparison, compareRequest = 0, section, message = "";
  function store() {
    try {
      localStorage.setItem(drawingKey + symbol + ":" + frame, JSON.stringify(saved));
    } catch {
      noteStatus.textContent = "Drawings are saved for this session.";
    }
  }
  function readDrawings() {
    try {
      const data = JSON.parse(localStorage.getItem(drawingKey + symbol + ":" + frame) || "[]");
      return data.filter(drawing => drawings[drawing.type] && drawing.points?.length &&
        drawing.points.every(p => Number.isFinite(p.price) && Number.isFinite(p.time)));
    } catch {
      return [];
    }
  }
  function stopTimer() {
    clearInterval(timer);
    timer = null;
    get("chart-play").textContent = "Play";
  }
  function showDrawingOptions(menu = "") {
    get("drawing-colors").hidden = menu !== "color";
    get("drawing-styles").hidden = menu !== "style";
    for (const name of ["color","style"]) get("drawing-"+name).setAttribute("aria-expanded",String(menu===name));
  }
  function selectDrawing(drawing) {
    selectedDrawing = saved.includes(drawing) ? drawing : null;
    moving = false;
    showDrawingOptions();
    redraw();
  }
  for (const [name,panel] of [["color","drawing-colors"],["style","drawing-styles"]]) {
    get("drawing-"+name).onclick = () => showDrawingOptions(get(panel).hidden ? name : "");
  }
  for (const control of document.querySelectorAll("#drawing-actions [data-color],#drawing-actions [data-style]")) {
    if (control.dataset.color) control.style.setProperty("--swatch",control.dataset.color);
    control.onclick = () => {
      if (!selectedDrawing) return;
      const attribute = control.dataset.color ? "color" : "style";
      selectedDrawing[attribute] = control.dataset[attribute];
      store();showDrawingOptions();redraw();
    };
  }
  get("drawing-move").onclick = () => {
    if (!selectedDrawing) return;
    moving = !moving;
    showDrawingOptions();
    redraw();
  };
  get("drawing-delete").onclick = () => {
    saved = saved.filter(drawing=>drawing!==selectedDrawing);
    store();selectDrawing(null);
  };
  function drawingOptions() {
    const visible = selectedDrawing && options.layers.drawings && !replay && !pending;
    get("drawing-actions").hidden = !visible;
    get("drawing-move").setAttribute("aria-pressed",String(moving));
    get("drawing-move-hint").hidden = !moving;
    if (visible) {
      get("drawing-color").style.color = selectedDrawing.color || "#e6ba6e";
      for (const button of get("drawing-styles").querySelectorAll("button")) {
        button.setAttribute("aria-pressed",String(button.dataset.style === (selectedDrawing.style || "solid")));
      }
    }
    return Boolean(visible && moving);
  }
  function status() {
    task.hidden = !pending && !replay && !message;
    canvas.classList.toggle("annotating",Boolean(pending));
    get("chart-finish").hidden = pending?.type !== "polyline";
    get("chart-step").hidden = !replay;
    get("chart-play").hidden = !replay;
    get("chart-step").disabled = replay?.end >= series?.bars.length;
    get("chart-play").disabled = get("chart-step").disabled;
    if (pending) {
      const [name,count] = drawings[pending.type];
      noteStatus.textContent = pending.type === "freehand" ? "Drag to draw"
        : name + " · " + (count === Infinity ? pending.points.length + " points · tap Finish" : pending.points.length + "/" + count + " · tap the chart");
    }
    if (replay) noteStatus.textContent = "Replay · " + replay.end + " / " + series.bars.length + " candles";
    if (message) noteStatus.textContent = message;
  }
  function update() {
    status();
    redraw();
  }
  function finishDrawing() {
    if (pending.points.length >= (pending.type === "note" ? 1 : drawings[pending.type][1] === 1 ? 1 : 2)) {
      saved = [...saved.slice(-249), pending];
      store();
    }
    pending = null;
    update();
  }
  function stopMode() {
    pending = null;
    selectedDrawing = null;
    moving = false;
    showDrawingOptions();
    replay = null;
    message = "";
    stopTimer();
    update();
  }
  function step() {
    if (!replay || replay.end >= series.bars.length) return;
    replay.end += 1;
    const {start,windowSize} = getView();
    if (replay.end > start + windowSize) moveTo(replay.end - windowSize);
    if (replay.end >= series.bars.length) stopTimer();
    update();
  }
  function replayFromView() {
    pending = null;
    message = "";
    const {start} = getView();
    replay = {end:Math.min(start+12,series.bars.length-1)};
    dialog.close();
    update();
  }

  get("chart-finish").onclick = finishDrawing;
  get("chart-stop").onclick = stopMode;
  get("chart-step").onclick = step;
  get("chart-play").onclick = () => {
    if (timer) return stopTimer();
    if (!replay || replay.end >= series.bars.length) return;
    timer = setInterval(step, 600);
    get("chart-play").textContent = "Pause";
  };
  const sections = {
    root() {
      const list = grid();
      for (const [id,label] of Object.entries(toolbox)) list.append(tile(label,toolSymbols[id],()=>render(id)));
      body.append(list);
    },
    types() {
      const list = grid();
      for (const [id,[label,symbol]] of Object.entries(types)) {
        list.append(tile(label,symbol,()=>{
          options.type = id;
          dialog.close();
          update();
        },options.type === id));
      }
      body.append(list);
    },
    indicators() {
      const onPrice = grid(), below = grid();
      const form = get("rsi-settings-template").content.firstElementChild.cloneNode(true);
      const low = form.elements.low, high = form.elements.high;
      [low.value, high.value] = options.rsiLevels;
      form.hidden = options.lower !== "RSI";
      form.oninput = () => high.setCustomValidity("");
      form.onsubmit = event => {
        event.preventDefault();
        const levels = [low.valueAsNumber, high.valueAsNumber];
        if (!validRsiLevels(levels)) {
          high.setCustomValidity("Upper must be greater than lower.");
          high.reportValidity();
          return;
        }
        setRsiLevels(levels);
        dialog.close();
        update();
      };
      for (const name of overlays) onPrice.append(button(indicatorNames[name], event => {
        const selected = !options.overlays.includes(name);
        options.overlays = selected ? [...options.overlays,name] : options.overlays.filter(value=>value!==name);
        event.currentTarget.setAttribute("aria-pressed",String(selected));
        update();
      },options.overlays.includes(name)));
      for (const name of lower) below.append(button(indicatorNames[name] || "None",()=>{
        options.lower = options.lower === name ? "none" : name;
        form.hidden = options.lower !== "RSI";
        [...below.children].forEach((control,index) => control.setAttribute("aria-pressed",String(lower[index]===options.lower)));
        update();
      },options.lower===name));
      body.append(form,element("h4","On the price chart"),onPrice,element("h4","Below the chart"),below);
    },
    draw() {
      const note = document.createElement("input");
      note.placeholder = "Note text";
      note.setAttribute("aria-label","Note text");
      note.maxLength = 50;
      for (const [heading,ids] of drawGroups) {
        const list = grid();
        for (const id of ids) {
          const [label,,symbol] = drawings[id];
          list.append(tile(label,symbol,()=>{
            const text = note.value.trim();
            if (id === "note" && !text) {
              note.focus();
              return;
            }
            dialog.close();
            message = "";
            replay = null; stopTimer();
            options.layers.drawings = true;
            pending = {type:id, points:[], text};
            update();
          }));
        }
        body.append(element("h4",heading),list);
      }
      function removeDrawing(clear) {
        if (clear) saved = [];
        else saved.pop();
        selectedDrawing = null;
        store();update();
        render("draw");
      }
      const actions = grid();
      const undo = button("Undo last drawing",()=>removeDrawing(false));
      const clear = button("Clear drawings",()=>removeDrawing(true));
      undo.disabled = clear.disabled = !saved.length;
      actions.append(undo,clear);
      body.append(note,actions);
    },
    layers() {
      for (const [id,label] of Object.entries(layers)) body.append(button(label,()=>{
        options.layers[id] = !options.layers[id];
        render("layers"); update();
      },options.layers[id]));
    },
    signals() {
      const {start,windowSize} = getView();
      const index = Math.min(start + windowSize, replay?.end ?? series.bars.length) - 1;
      const date = new Date(series.bars[index][0]*1000);
      body.append(element("p", date.toLocaleString("en-US",{timeZone:"America/New_York"})+" ET"));
      for (const [label,value] of signalsAt(series,index,options.rsiLevels)) {
        const row = element("p","");
        row.className = "chart-signal";
        row.append(element("strong",label),element("span",value));
        body.append(row);
      }
    },
    compare() { pickComparison("compare"); },
    dual() { pickComparison("dual"); },
    replay() {
      if (series.bars.length > 1) body.append(button("Start at visible window",replayFromView));
      else body.append(element("p","Replay requires at least two candles."));
      if (replay) body.append(button("Exit replay",()=>{dialog.close();stopMode();}));
    },
    settings() {
      body.append(button("Log price scale",()=>{options.log=!options.log;render("settings");update();},options.log));
      body.append(button("Green up candles",()=>{options.greenUp=!options.greenUp;render("settings");update();},options.greenUp));
      body.append(button("Reset chart appearance",()=>{
        Object.assign(options,initialOptions());setRsiLevels(defaultRsiLevels);render("settings");update();
      }));
    }
  };
  function pickComparison(mode) {
    const info = element("p",mode === "compare" ? "Overlay relative performance from the first shared candle." : "Show a second symbol over the same dates.");
    const select = document.createElement("select");
    select.setAttribute("aria-label","Comparison symbol");
    for (const name of alternatives.filter(name=>name!==symbol)) {
      const item = element("option",name); item.value=name; select.append(item);
    }
    body.append(info,select,button("Apply",async()=>{
      const request = ++compareRequest;
      const name = select.value;
      info.textContent = "Loading " + name + "…";
      try {
        const chart = await loadComparison(name,frame);
        if (request !== compareRequest || !dialog.open || section !== mode) return;
        if (!chart) throw new Error("No comparable history");
        comparison = {mode, chart, symbol:name};
        dialog.close(); update();
      } catch {
        if (request === compareRequest) info.textContent = "Price history is unavailable for " + name + ".";
      }
    }),button("Remove comparison",()=>{
      comparison = null;
      dialog.close(); update();
    }));
  }
  function render(next) {
    section = next;
    dialog.dataset.section = next;
    get("chart-tool-title").textContent = toolbox[next] || (next === "types" ? "Line Type"
      : next === "elliott" ? "엘리어트 파동 테스트" : "Chart Toolbox");
    body.replaceChildren();
    if (!["types","root","elliott"].includes(next)) body.append(button("‹ Toolbox",()=>render("root")));
    sections[next]();
    body.querySelector("button")?.focus();
  }
  function open(next) {
    if (!series) return;
    stopTimer();
    render(next);
    dialog.showModal();
  }
  get("chart-type").onclick = () => open("types");
  get("chart-tools").onclick = () => open("root");
  get("chart-elliott-candidates").onclick = () => open("elliott");
  get("chart-tool-close").onclick = () => dialog.close();
  dialog.addEventListener("cancel",event=>event.stopPropagation());
  dialog.addEventListener("close",()=>{compareRequest+=1;});

  function drawElliottCandidate(candidate,index) {
    const colors=["#c45bff","#58d7ff","#ff8cbb","#ffc857","#70dfaa","#ff9070"];
    const color=colors[index%colors.length];
    const wave={type:"polyline",points:candidate.points.map(({time,price})=>({time,price})),
      color,style:"dot",elliott:true};
    const labels=candidate.points.slice(1).map((point,labelIndex)=>({
      type:"note",points:[{time:point.time,price:point.price}],text:String(labelIndex+1),color,elliott:true
    }));
    saved=[...saved.filter(drawing=>!drawing.elliott),wave,...labels].slice(-250);
    options.layers.drawings=true;
    selectedDrawing=null;
    moving=false;
    replay=null;
    message=(candidate.direction==="up"?"상승":"하락")+" 5파 후보를 표시했습니다. 점수는 규칙·비율 적합도이며 예측 확률이 아닙니다.";
    store();
    dialog.close();
    update();
  }
  function waveTime(stamp) {
    return new Intl.DateTimeFormat("ko-KR",{timeZone:"America/New_York",month:"2-digit",day:"2-digit",
      hour:"2-digit",minute:"2-digit"}).format(stamp*1000);
  }
  function showElliottCandidates() {
    body.querySelector(".elliott-results")?.remove();
    const results=element("div","");
    results.className="elliott-results";
    pending=null;
    selectedDrawing=null;
    moving=false;
    replay=null;
    message="";
    stopTimer();
    showDrawingOptions();
    update();
    const {start,windowSize}=getView();
    const bars=series?.bars.slice(start,start+windowSize) ?? [];
    const result=findElliottWaves(bars);
    results.setAttribute("role","status");
    if (result.insufficientBars) {
      results.append(element("p","보이는 캔들이 20개 미만이라 분석할 수 없습니다."));
      body.append(results);
      return;
    }
    if (!result.candidates.length) {
      const reason=result.pivotCount<6
        ? `확인된 스윙 고점·저점이 ${result.pivotCount}개뿐입니다. 5파 확인에는 번갈아 나오는 피벗 6개가 필요합니다.`
        : `${result.pivotCount}개 스윙 고점·저점을 찾았지만 5파 규칙을 모두 통과한 조합은 없습니다.`;
      results.append(element("p",reason));
      body.append(results);
      return;
    }
    const heading=element("p",`현재 보이는 캔들에서 후보 ${result.candidates.length}개를 찾았습니다. 표시할 후보를 선택하세요.`);
    heading.className="elliott-summary";
    results.append(heading);
    const list=element("div","");
    list.className="elliott-candidates";
    result.candidates.slice(0,12).forEach((candidate,index)=>{
      const card=element("article","");
      card.className="elliott-candidate";
      const title=element("strong",`${candidate.direction==="up"?"상승":"하락"} 후보 ${index+1} · 적합도 ${candidate.score}/100`);
      const dates=element("span",`${waveTime(candidate.start)} – ${waveTime(candidate.end)} ET`);
      const prices=element("small",candidate.points.map((point,pointIndex)=>
        `${pointIndex===0?"시작":pointIndex+"파"} ${point.price.toFixed(2)}`).join(" · "));
      const ratios=element("small",
        `2파 ${candidate.ratios.wave2.toFixed(2)} · 3파 ${candidate.ratios.wave3.toFixed(2)} · 4파 ${candidate.ratios.wave4.toFixed(2)} · 5파 ${candidate.ratios.wave5.toFixed(2)}`);
      const choose=button("이 후보 그리기",()=>drawElliottCandidate(candidate,index));
      card.append(title,dates,prices,ratios,choose);
      list.append(card);
    });
    if (result.candidates.length>12) results.append(element("p",`최신 후보 12개를 표시했습니다. 전체 ${result.candidates.length}개.`));
    results.append(list);
    body.append(results);
  }
  sections.elliott=()=>{
    body.append(
      element("p","테스트 기능입니다. 현재 차트에 보이는 캔들만 분석하고, 선택한 5파 후보를 점선과 1–5 라벨로 그립니다."),
      element("p","고저점은 양쪽 2개 캔들로 확인하고 평균 실제 변동폭 기반 문턱값으로 작은 흔들림을 거릅니다. 후보는 번갈아 나오는 피벗 6개로 구성합니다."),
      element("p","필수 규칙: 2파는 시작점을 넘지 않고, 3파는 1파 끝을 돌파하며 가장 짧지 않고, 4파는 1파 영역과 겹치지 않습니다. 피보나치 비율은 후보 순위에만 반영합니다."),
      element("p","후보가 없으면 캔들/피벗 부족 또는 규칙 불일치 이유를 보여줍니다. 적합도는 확률이나 매매 신호가 아닙니다."),
      button("현재 차트 후보 찾기",showElliottCandidates)
    );
  };
  return {
    extendSeries(next) {
      if (replay) {
        const stamp = series.bars[replay.end - 1]?.[0];
        const index = next.bars.findIndex(bar => bar[0] >= stamp);
        if (index >= 0) replay.end = index + 1;
      }
      series = next;
    },
    updateSeries(next, nextSymbol, nextFrame) {
      comparison = null;
      compareRequest += 1;
      series = next;
      symbol = nextSymbol;
      frame = nextFrame;
      saved = next ? readDrawings() : [];
      get("chart-type").hidden = !series;
      get("chart-tools").hidden = !series;
      get("chart-elliott-candidates").hidden = !series;
      if (dialog.open) dialog.close();
      stopMode();
    },
    pause:stopTimer,
    chartOptions() {
      const marks = replay
        ? saved.filter(mark => mark.points.every(point => point.time <= series.bars[replay.end-1][0]))
        : saved;
      return {...options, selectedDrawing, drawings:pending?.points.length ? [...marks,pending] : marks,
        compare:comparison?.mode === "compare" ? {...comparison.chart,symbol:comparison.symbol} : null,
        end:replay?.end};
    },
    secondary() { return comparison?.mode === "dual" ? comparison : null; },
    drawingOptions,
    selectDrawing,
    pointsToMove() { return moving ? selectedDrawing?.points : null; },
    moveDrawing(points) {
      if (!moving || !selectedDrawing) return;
      selectedDrawing.points = points;
      redraw();
    },
    finishMove() { if (moving) { moving = false; store(); redraw(); } },
    activeDrawing() { return pending?.type; },
    addPoint(point) {
      if (!point || !pending) return;
      if (pending.points.length < 500) pending.points.push(point);
      if (pending.points.length >= drawings[pending.type][1]) finishDrawing();
      else update();
    },
    finishFreehand() { if (pending?.type === "freehand") finishDrawing(); },
    replayEnd() { return replay?.end; },
    secondaryCanvas:secondCanvas
  };
}
