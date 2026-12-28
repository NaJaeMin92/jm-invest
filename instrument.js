import {pairedClose,conversion,matchedCloses} from "./assets/soxl.js?v=1";
import {savedTime} from "./assets/device-cache.js?v=162";
import {trendStyles,historicalDiagonals,horizontalLevels} from "./assets/chart-trends.js?v=117";
import {aggregate, mergeHourly, prepareChart, drawChart, isIntraday, visibleBars, initialWindow, elliottViewport} from "./instrument-chart.js?v=165";
import {setupStockTrades} from "./assets/stock-trades.js?v=163";
import {setupExecutionFlags} from "./chart-executions.js?v=145";
import {calculateSigma, loadWeeklyBand} from "./market-panels.js?v=104";

import {setupChartTools} from "./chart-tools.js?v=116";
import {orderKinds, needsPrice, populateKinds} from "./orders.js?v=83";

const get = id => document.getElementById(id);
const savedQuotes = new Set("ANT SKHY SPCX MRVL BZMAIN CLMAIN AAL UAL DAL NVDA AMZN SOXX SOXL".split(" "));
const cache = new Map();
export function publicQuote(symbol) {
  if (!savedQuotes.has(symbol)) return Promise.resolve(null);
  if (!cache.has(symbol)) {
    cache.set(symbol,fetch("./assets/quotes/"+symbol+".json?v=47").then(response=>{
      if (!response.ok) throw new Error("Quote unavailable");
      return response.json();
    }).catch(()=>{cache.delete(symbol);return null;}));
  }
  return cache.get(symbol);
}
let sparkId=0;
export function sparkline(points, container) {
  const ns = "http://www.w3.org/2000/svg";
  let path = container.querySelector("polyline");
  if (!path) {
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox","0 0 100 44");
    svg.setAttribute("preserveAspectRatio","none");
    path = document.createElementNS(ns,"polyline");
    path.setAttribute("fill","none");
    path.setAttribute("stroke","currentColor");
    path.setAttribute("stroke-width","1.6");
    const gradient=document.createElementNS(ns,"linearGradient");
    gradient.id="spark-fill-"+(++sparkId);
    gradient.setAttribute("x2","0"); gradient.setAttribute("y2","1");
    for(const [offset,opacity] of [["0%","0.30"],["100%","0"]]){
      const stop=document.createElementNS(ns,"stop");
      stop.setAttribute("offset",offset); stop.setAttribute("stop-color","currentColor"); stop.setAttribute("stop-opacity",opacity);
      gradient.append(stop);
    }
    const fill=document.createElementNS(ns,"polygon"), dot=document.createElementNS(ns,"circle");
    fill.setAttribute("fill","url(#"+gradient.id+")");
    dot.setAttribute("r","2");dot.setAttribute("fill","currentColor");
    path.setAttribute("stroke-linejoin","round");
    svg.append(gradient,fill,path,dot);
    container.append(svg);
  }
  const prices = points.map(point => point[1]);
  const min = Math.min(...prices), max = Math.max(...prices), start = points[0][0];
  const span = points.at(-1)[0] - start;
  const coords=points.map(([stamp, value]) => {
    const x = 1 + 98 * (stamp - start) / span;
    const y = min === max ? 22 : 40 - 36 * (value - min) / (max - min);
    return x.toFixed(2) + "," + y.toFixed(2);
  });
  path.setAttribute("points",coords.join(" "));
  path.previousElementSibling.setAttribute("points","1,44 "+coords.join(" ")+" 99,44");
  const [cx,cy]=coords.at(-1).split(",");
  path.nextElementSibling.setAttribute("cx",cx);path.nextElementSibling.setAttribute("cy",cy);
}
const signed = n => (n>=0?"+":"")+n.toFixed(2);
const displaySymbol = s => ({BZMAIN:"BZmain",CLMAIN:"CLmain"}[s] || s);
const validSymbol = /^[A-Z][A-Z0-9.\-]{0,11}$/;
function mergeDaily(oldBars, newBars) {
  const days = new Map();
  for (const bars of [oldBars, newBars]) {
    for (const bar of bars ?? []) days.set(Math.floor(bar[0] / 86400), bar);
  }
  return [...days.values()].sort((a,b) => a[0] - b[0]);
}

export function setupInstrument({isSignedIn,search,nameFor,readList,saveList,orders,readPositionSnapshot,subscribeOrderBook,canLoadChart,loadChart,loadExecutions,readSnapshot,writeSnapshot,signIn}) {
  const dialog=get("stock-detail"), canvas=get("market-chart");
  const executions = setupExecutionFlags(async (symbol,from,to,signal,grouped)=>{
    const key="flags/"+[from,to,grouped].join("/");
    let failure;
    if (canLoadChart()) {
      try {
        const records=await loadExecutions(symbol,from,to,signal,grouped);
        if (!Array.isArray(records)) throw Error("체결 응답 형식 오류");
        if (!signal.aborted) void writeSnapshot(symbol,key,records);
        return records;
      } catch(error) {
        if (signal.aborted) throw error;
        failure=error;
      }
    }
    const cached=await readSnapshot(symbol,key);
    if (Array.isArray(cached)) return cached;
    const pages=(await readSnapshot(symbol,"trades")) ?? [];
    if (!pages.length && failure) throw failure;
    const records=[];
    const seen=new Set();
    for (const {payload} of pages) {
      for (const record of payload.executions) {
        if (!seen.has(record.day) && record.day>=from && record.day<=to) records.push(record);
      }
      for (const record of payload.executions) seen.add(record.day);
    }
    return records;
  });
  let current="", quote=null, frame="day", afterClose=null, quoteRequest=0;
  const stockTrades = setupStockTrades({
    loadExecutions, canLoadChart, readSnapshot, writeSnapshot,
    onSignIn:()=>{const symbol=current;back(()=>signIn(symbol));},
    onShowChart:()=>{executions.reset();draw();},
    onShowTrades:()=>{if(dialog.classList.contains("expanded"))setExpanded(false);dialog.scrollTop=0;}
  });
  const fullHistory = new Map();
  let historyAbort, weeklyBand;
  const trade = get("trade-preview");
  const tradeForm = get("trade-preview-form"), tradeReview = get("trade-preview-review");
  const tradeStatus = get("trade-preview-status"), tradeNext = get("trade-preview-next");
  const tradeConfirm = get("trade-preview-confirm"), tradeEdit = get("trade-preview-edit");
  const bookLevels = get("trade-book-levels"), bookRefresh = get("trade-book-refresh");
  const bookStatus = get("trade-book-status");
  const bookAsks = get("trade-book-asks"), bookBids = get("trade-book-bids");
  new ResizeObserver(([entry]) => {
    if (!entry.contentRect.height) return;
    const visibleRows = Math.max(1, Math.min(10, Math.floor(entry.contentRect.height / 44)));
    bookLevels.style.setProperty("--visible-rows", visibleRows);
  }).observe(bookBids);
  const bookMode = get("trade-book-mode"), kind = get("trade-kind");
  populateKinds(kind);
  const ticketSides = [...tradeForm.querySelectorAll("[data-ticket-side]")];
  const quantity = tradeForm.querySelector('[name="quantity"]');
  const price = tradeForm.querySelector('[name="price"]');
  const priceHint = get("trade-price-hint");
  const positionPanel = get("trade-position"), positionMessage = get("trade-position-message");
  const heldShares = get("trade-position-shares"), averagePrice = get("trade-position-average");
  const positionReturn = get("trade-position-return"), retryPosition = get("trade-position-retry");
  const sharesFormat = new Intl.NumberFormat("ko-KR", {maximumFractionDigits:8});
  const returnFormat = new Intl.NumberFormat("en-US", {style:"percent", minimumFractionDigits:2, signDisplay:"exceptZero"});
  const positionDate = new Intl.DateTimeFormat("ko-KR", {dateStyle:"short", timeStyle:"short", timeZone:"Asia/Seoul"});
  const dollars = new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 4
  });
  const won = new Intl.NumberFormat("ko-KR", {style: "currency", currency: "KRW"});
  const sideName = {buy: "매수", sell: "매도"};
  const onPhonePages = location.hostname === "najaemin92.github.io" && /iPhone/i.test(navigator.userAgent);

  let tradeSide, orderContext, reviewId, tradeBusy = false, tradeVersion = 0;
  let unsubscribeBook, pendingBook, bookPaint, bookRevision = 0, liveTradePrice, displayedBook;
  let position, positionRequest;

  function updatePositionReturn() {
    const mark = liveTradePrice ?? orderContext?.price ?? position?.markPrice;
    const text = position?.averagePrice > 0 && mark > 0 ? returnFormat.format(mark / position.averagePrice - 1) : "—";
    positionReturn.textContent = text;
    positionReturn.dataset.direction = text.startsWith("+") ? "up" : text.startsWith("-") ? "down" : "";
  }

  function resetPosition() {
    positionRequest?.abort();
    positionRequest = position = null;
    positionPanel.querySelector("dl").hidden = false;
    positionPanel.removeAttribute("aria-busy");
    positionMessage.hidden = true;
    get("trade-position-quantity-label").textContent = "보유수량";
    heldShares.textContent = averagePrice.textContent = "—";
    updatePositionReturn();
  }

  function showPosition(result) {
    position = result;
    get("trade-position-quantity-label").textContent = result.observed != null ? "결제기준 수량" : "보유수량";
    heldShares.textContent = sharesFormat.format(result.quantity) + "주";
    averagePrice.textContent = result.averagePrice > 0 ? dollars.format(result.averagePrice) : "—";
    updatePositionReturn();
  }

  async function loadPosition() {
    resetPosition();
    const controller = new AbortController();
    positionRequest = controller;
    positionPanel.setAttribute("aria-busy", "true");
    try {
      const result = await orders.stockPosition(current, controller.signal);
      if (controller.signal.aborted) return;
      if (result) {
        showPosition(result);
        return;
      }
      positionMessage.firstElementChild.textContent = "로그인 후 보유 잔고를 볼 수 있습니다.";
      retryPosition.hidden = true;
    } catch {
      if (controller.signal.aborted) return;
      const saved = await readPositionSnapshot(current);
      if (controller.signal.aborted) return;
      if (saved) showPosition(saved);
      positionMessage.firstElementChild.textContent = saved
        ? "최근 동기화 · " + positionDate.format(saved.observed) + " KST" : "보유 잔고를 불러오지 못했습니다.";
      retryPosition.hidden = false;
    } finally {
      if (!controller.signal.aborted) positionPanel.removeAttribute("aria-busy");
    }
    positionPanel.querySelector("dl").hidden = !position;
    positionMessage.hidden = false;
  }
  retryPosition.onclick = loadPosition;

  function selectTradeSide(side) {
    tradeSide = side;
    positionPanel.hidden = side !== "sell";
    trade.dataset.side = side;
    tradeNext.textContent = sideName[side] + " 주문 확인";
    for (const button of ticketSides) {
      button.setAttribute("aria-pressed", String(button.dataset.ticketSide === side));
    }
  }

  function updateOrderKind() {
    const algo = ["26","27","36","37"].includes(kind.value);
    quantity.min = algo ? "5" : "1";
    get("trade-quantity-label").textContent = algo ? "수량 (최소 5주)" : "수량 (주)";
    price.disabled = !needsPrice(kind.value);
    get("trade-kind-help").textContent = ({
      "00":"지정한 가격 또는 더 유리한 가격에 체결", "03":"체결 시점에 주문 금액 결정",
      "26":"거래량에 맞춰 지정가 범위에서 분할 체결", "27":"시간을 나눠 지정가 범위에서 분할 체결",
      "30":"종가가 지정가 조건을 충족하면 체결", "36":"거래량에 맞춰 시장가로 분할 체결",
      "37":"시간을 나눠 시장가로 분할 체결"
    })[kind.value] || "";
    get("trade-limit-field").hidden = price.disabled;
    for (const button of bookLevels.querySelectorAll("button")) button.disabled = price.disabled;
    updateTradeTotal();
  }
  kind.onchange = updateOrderKind;

  function updateTradeTotal() {
    const amount = quantity.valueAsNumber * price.valueAsNumber;
    const valid = quantity.validity.valid && price.validity.valid && Number.isFinite(amount);
    get("trade-preview-total").textContent = price.disabled ? "체결 시 결정" : valid ? dollars.format(amount) : "—";
    const converted = get("trade-preview-krw");
    get("trade-limit-krw").textContent = !price.disabled && price.valueAsNumber > 0 && orderContext?.fx > 0
      ? "1주 약 " + won.format(price.valueAsNumber * orderContext.fx) : "";
    converted.hidden = price.disabled || !valid || !Number.isFinite(orderContext?.fx);
    converted.textContent = converted.hidden ? "" : "약 " + won.format(amount * orderContext.fx);
    for (const button of bookLevels.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(!price.disabled && Number(button.dataset.price) === price.valueAsNumber));
    }
  }

  function setTradePrice(value) {
    if (!Number.isFinite(value)) return;
    const scale = value >= 1 ? 100 : 10_000;
    const scaled = Number((value * scale).toFixed(6));
    const rounded = (tradeSide === "buy" ? Math.floor(scaled) : Math.ceil(scaled)) / scale;
    price.value = rounded.toFixed(rounded >= 1 ? 2 : 4);
    price.setCustomValidity("");
    priceHint.textContent = Math.abs(rounded - value) > 1e-8
      ? dollars.format(value) + " → 주문가 " + dollars.format(rounded) : "";
    updateTradeTotal();
  }

  function renderBookSide(container, levels, depth) {
    const largest = Math.max(1, ...levels.map(level => level.quantity ?? 0));
    while (container.children.length > depth) container.lastElementChild.remove();
    for (let index = 0; index < depth; index++) {
      const level = levels[index];
      let row = container.children[index];
      const tag = level ? "button" : "span";
      if (row?.localName !== tag) {
        const next = document.createElement(tag);
        if (row) row.replaceWith(next);
        else container.append(next);
        row = next;
        if (level) {
          row.type = "button";
          const prices = document.createElement("span");
          prices.append(document.createElement("b"), document.createElement("small"));
          row.append(prices, document.createElement("span"));
          row.onclick = () => setTradePrice(Number(row.dataset.price));
        } else {
          row.className = "book-empty-level";
          row.setAttribute("aria-hidden", "true");
          row.textContent = "—";
        }
      }
      if (!level) continue;
      row.dataset.price = level.price;
      row.style.setProperty("--depth", (100 * (level.quantity ?? 0) / largest) + "%");
      row.disabled = price.disabled;
      const prices = row.firstElementChild, change = row.lastElementChild;
      prices.firstElementChild.textContent = dollars.format(level.price);
      prices.lastElementChild.textContent = orderContext?.fx > 0 ? won.format(level.price * orderContext.fx) : "₩—";
      const percent = orderContext?.previousClose > 0 ? (level.price / orderContext.previousClose - 1) * 100 : null;
      change.textContent = percent == null ? "—" : (percent > 0 ? "+" : "") + percent.toFixed(2) + "%";
      change.dataset.direction = percent > 0 ? "up" : percent < 0 ? "down" : "";
    }
  }

  function setTicketQuote(value, label) {
    get("trade-preview-quote").hidden = !Number.isFinite(value);
    get("trade-quote-value").textContent = Number.isFinite(value) ? dollars.format(value) : "";
    get("trade-quote-label").textContent = label;
  }

  function showTradeQuote(value) {
    if (!Number.isFinite(value)) return;
    setTicketQuote(value, "현재가");
    if (position) updatePositionReturn();
    get("trade-use-quote").hidden = false;
    get("trade-book-price").textContent = dollars.format(value);
    get("trade-book-krw").textContent = orderContext?.fx > 0 ? won.format(value * orderContext.fx) : "";
  }

  function showOrderBook(book) {
    displayedBook = book;
    const firstBook = bookLevels.hidden;
    const asks = book.asks ?? [], bids = book.bids ?? [];
    const depth = Math.max(asks.length, bids.length);
    bookLevels.hidden = !depth;
    bookStatus.hidden = !bookLevels.hidden;
    bookStatus.textContent = "표시할 호가가 없습니다.";
    bookMode.textContent = book.live ? "실시간" : bookLevels.hidden ? "" : "최근 호가";
    bookMode.dataset.live = String(Boolean(book.live));
    const timestamp = get("trade-book-time");
    const day = book.date?.replace(/^\d{4}(\d{2})(\d{2})$/, "$1/$2");
    const clock = book.time?.replace(/^(\d{2})(\d{2})(\d{2})$/, "$1:$2:$3");
    timestamp.textContent = [day, clock].filter(Boolean).join(" ");
    timestamp.title = [book.date, book.time].filter(Boolean).join(" ");
    renderBookSide(bookAsks, asks, depth);
    renderBookSide(bookBids, bids, depth);
    if (firstBook && depth) {
      bookAsks.scrollTop = bookBids.scrollTop = 0;
    }
    updateTradeTotal();
  }

  function onBookUpdate(update) {
    if (!trade.open || tradeForm.hidden) return;
    if (update.bookStatus === "reconnecting") {
      bookMode.textContent = "재연결 중";
      bookMode.dataset.live = "false";
      return;
    }
    if (update.book) {
      bookRevision += 1;
      pendingBook = {...update.book, live: !update.book.snapshot,
        time: update.book.time.replace(/^(\d\d)(\d\d)(\d\d)$/, "$1:$2:$3")};
    } else if (Number.isFinite(update.price)) {
      liveTradePrice = update.price;
    }
    bookPaint ??= requestAnimationFrame(() => {
      bookPaint = undefined;
      if (Number.isFinite(liveTradePrice)) showTradeQuote(liveTradePrice);
      if (pendingBook) showOrderBook(pendingBook);
      pendingBook = undefined;
    });
  }

  async function loadTradeContext() {
    const version = tradeVersion;
    const revision = bookRevision;
    bookRefresh.disabled = true;
    try {
      const context = await orders.stockContext(current);
      if (version !== tradeVersion || !trade.open) return;
      orderContext = context;
      tradeStatus.textContent = "";
      showTradeQuote(liveTradePrice ?? context?.price);
      if (context && revision === bookRevision) showOrderBook(context);
      else if (displayedBook) showOrderBook(displayedBook);
      if (!context && bookLevels.hidden) bookStatus.textContent = "로그인 후 호가를 볼 수 있습니다.";
      updateTradeTotal();
    } catch (error) {
      if (version === tradeVersion && trade.open) {
        tradeStatus.textContent = error.message;
        if (bookLevels.hidden) bookStatus.textContent = "호가를 불러오지 못했습니다.";
      }
    } finally {
      if (version === tradeVersion) {
        bookRefresh.disabled = false;
        tradeNext.disabled = false;
      }
    }
  }

  function openTrade(side) {
    if (tradeBusy || trade.open) return;
    if (unsubscribeBook) releaseTicket();
    tradeVersion += 1;
    selectTradeSide(side);
    orderContext = null;
    reviewId = null;
    displayedBook = undefined;
    bookMode.textContent = "";
    bookMode.dataset.live = "false";
    bookRevision = 0;
    liveTradePrice = undefined;
    tradeForm.reset();
    kind.value = "00";
    updateOrderKind();
    price.setCustomValidity("");
    priceHint.textContent = "";
    tradeForm.hidden = false;
    tradeReview.hidden = true;
    tradeNext.disabled = true;
    tradeConfirm.disabled = true;
    tradeConfirm.hidden = false;
    get("trade-book-price").textContent = "—";
    get("trade-book-krw").textContent = "";
    tradeEdit.disabled = false;
    tradeEdit.hidden = false;
    get("trade-review-pending").hidden = true;
    bookLevels.hidden = true;
    bookStatus.hidden = false;
    bookStatus.textContent = "호가 조회 중…";
    get("trade-book-time").textContent = "";
    get("trade-use-quote").hidden = true;
    get("trade-preview-symbol").textContent = displaySymbol(current);
    get("trade-company").textContent = quote?.name || nameFor(current) || "";
    tradeStatus.textContent = "";
    setTicketQuote(quote?.cachedAt ? null : quote?.price, quote?.fromKiwoom ? "최근 조회가" : "저장된 종가");
    updateTradeTotal();
    trade.showModal();
    unsubscribeBook = subscribeOrderBook(current, onBookUpdate);
    loadTradeContext();
    if (side === "sell") loadPosition();
  }

  get("trade-preview-close").onclick = () => { if (!tradeBusy) trade.close(); };
  trade.addEventListener("cancel", event => {
    if (tradeBusy) event.preventDefault();
    event.stopPropagation();
  });
  function releaseTicket() {
    tradeVersion += 1;
    resetPosition();
    reviewId = null;
    unsubscribeBook?.();
    unsubscribeBook = undefined;
    if (bookPaint != null) cancelAnimationFrame(bookPaint);
    bookPaint = pendingBook = undefined;
  }
  trade.addEventListener("close", () => { if (!trade.open) releaseTicket(); });
  bookRefresh.onclick = loadTradeContext;
  for (const button of ticketSides) {
    button.onclick = () => {
      const side = button.dataset.ticketSide;
      if (tradeBusy || tradeForm.hidden || tradeSide === side) return;
      selectTradeSide(side);
      if (side === "sell") loadPosition();
      else resetPosition();
    };
  }
  get("trade-use-quote").onclick = () => setTradePrice(liveTradePrice ?? orderContext?.price);
  get("trade-pending").onclick = get("trade-review-pending").onclick = () => {
    if (!tradeBusy) orders.openPending();
  };
  for (const button of tradeForm.querySelectorAll("[data-trade-step]")) {
    button.onclick = () => {
      if (button.dataset.tradeStep === "price") {
        if (!Number.isFinite(price.valueAsNumber)) {
          setTradePrice(liveTradePrice ?? orderContext?.price);
          return;
        }
        const direction = Number(button.value);
        const currentPrice = price.valueAsNumber;
        const tick = currentPrice < 1 || currentPrice === 1 && direction < 0 ? 0.0001 : 0.01;
        const value = Number((currentPrice + direction * tick).toFixed(4));
        setTradePrice(Math.min(Number(price.max), Math.max(Number(price.min), value)));
      } else if (button.value === "1") quantity.stepUp();
      else quantity.stepDown();
      updateTradeTotal();
    };
  }
  tradeForm.addEventListener("input", () => {
    const decimals = price.value.split(".")[1]?.replace(/0+$/, "").length ?? 0;
    const invalid = decimals > (price.valueAsNumber >= 1 ? 2 : 4);
    price.setCustomValidity(invalid ? "$1 이상은 소수점 2자리, $1 미만은 4자리까지 입력할 수 있습니다." : "");
    priceHint.textContent = "";
    updateTradeTotal();
  });
  tradeForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (tradeBusy || tradeNext.disabled || !tradeForm.reportValidity()) return;
    const version = tradeVersion;
    let order = {side: tradeSide, kind:kind.value, quantity: quantity.value, price: price.disabled ? "" : price.value,
                 amount: price.disabled ? null : quantity.valueAsNumber * price.valueAsNumber};
    if (orderContext?.enabled) {
      tradeBusy = true;
      tradeNext.disabled = true;
      tradeStatus.textContent = "";
      tradeNext.textContent = "확인 중…";
      try {
        order = await orders.preview({...order, symbol: orderContext.symbol, exchange: orderContext.exchange});
      } catch (error) {
        if (version === tradeVersion) tradeStatus.textContent = error.message;
        return;
      } finally {
        tradeBusy = false;
        if (version === tradeVersion) {
          tradeNext.disabled = false;
          tradeNext.textContent = sideName[tradeSide] + " 주문 확인";
        }
      }
    }
    if (version !== tradeVersion || !trade.open) return;
    reviewId = order.id ?? null;
    get("trade-review-title").textContent = current + " " + sideName[order.side] + " 확인";
    tradeConfirm.textContent = onPhonePages ? "JM Invest에서 계속" : sideName[order.side] + " 주문하기";
    get("trade-review-side").textContent = {buy:"Buy", sell:"Sell"}[order.side];
    get("trade-review-kind").textContent = orderKinds.get(order.kind);
    get("trade-review-quantity").textContent = Number(order.quantity).toLocaleString("ko-KR") + "주";
    get("trade-review-price").textContent = order.price ? dollars.format(order.price) : "시장가";
    get("trade-review-total").textContent = order.amount == null ? "체결 시 결정" : dollars.format(order.amount);
    tradeForm.hidden = true;
    tradeReview.hidden = false;
    tradeConfirm.disabled = !reviewId && !onPhonePages;
    tradeStatus.textContent = "";
    get("trade-review-title").focus();
  });

  tradeEdit.onclick = () => {
    if (tradeBusy) return;
    reviewId = null;
    tradeConfirm.disabled = true;
    tradeReview.hidden = true;
    tradeForm.hidden = false;
    tradeStatus.textContent = "";
    quantity.focus();
  };

  tradeConfirm.onclick = async () => {
    if (tradeBusy) return;
    if (onPhonePages) {
      location.href = "jminvest://stock/" + encodeURIComponent(current) + "?side=" + tradeSide;
      return;
    }
    if (!reviewId) return;
    const id = reviewId;
    reviewId = null;
    tradeBusy = true;
    tradeConfirm.disabled = true;
    tradeEdit.disabled = true;
    tradeConfirm.textContent = "접수 중…";
    tradeStatus.textContent = "";
    try {
      const order = await orders.submit(id);
      get("trade-review-title").textContent = sideName[tradeSide] + " 주문 접수";
      tradeStatus.textContent = "키움 주문 접수 · 주문번호 " + order.number;
    } catch (error) {
      tradeStatus.textContent = error instanceof TypeError || error instanceof SyntaxError
        ? "전송 결과를 확인하지 못했습니다. 새 주문 전에 키움 주문 내역을 확인하세요."
        : error.message;
    } finally {
      tradeBusy = false;
      tradeEdit.hidden = true;
      tradeConfirm.hidden = true;
      get("trade-review-pending").hidden = false;
    }
  };

  function setFavorite() {
    const saved=readList().includes(current);
    get("stock-star").setAttribute("aria-pressed",String(saved));
    get("stock-star").setAttribute("aria-label",saved?"Remove from watchlist":"Add to watchlist");
  }
  const area = get("chart-area");
  const dateFormat = new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York"
  });
  const chartStatus = get("chart-status");
  const sessionDate = get("chart-session-date");
  sessionDate.onchange = () => setFrame(frame);
  const minuteCache = new Map();
  let chart = null, start = 0, lastStart = 0, windowSize = visibleBars, drag = null, requestId = 0;
  const touchPoints = new Map();
  let pinch;
  let geometry;
  const soxlToggle=get("soxl-toggle"),soxlInfo=get("soxl-info"),soxlDays=get("soxl-days");
  const soxlInput=get("soxl-target"),soxlLevels=get("soxl-levels");
  const conversionEnabled=()=>soxlToggle.getAttribute("aria-pressed")==="true";
  let soxlQuote,converter,actualClose,conversionVersion=0;
  const soxlMoney=value=>Number.isFinite(value)?"$"+value.toFixed(2):"—";
  function showTarget() {
    const output=get("soxl-result");
    if (!converter || !(soxlInput.valueAsNumber>0)) {output.textContent="";return;}
    const {smooth,swinging}=converter.rangeTo(soxlInput.valueAsNumber);
    const range=swinging && soxlMoney(swinging)!==soxlMoney(smooth)?soxlMoney(swinging)+" – ":"";
    output.textContent=smooth?"SOXL ≈ "+range+soxlMoney(smooth):"환산 범위 밖";
  }
  function resetConversion() {
    conversionVersion++;
    converter=soxlQuote=actualClose=null;
    soxlToggle.setAttribute("aria-pressed","false");
    soxlInput.value="";
    delete soxlInput.dataset.edited;
    soxlDays.value="1";
    soxlInfo.open=false;
    soxlLevels.replaceChildren();
    soxlLevels.hidden=true;
  }
  function syncConversion() {
    if (!conversionEnabled() || current!=="SOXX") return;
    const hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"America/New_York",hour:"2-digit",hourCycle:"h23"}).format(Date.now()));
    const pair=pairedClose(quote?.daily??[],soxlQuote?.daily??[],hour<16?tradingDate.format(Date.now()):undefined);
    converter=pair?conversion(pair,Number(soxlDays.value)):null;
    get("soxl-base").textContent=pair
      ? pair.date.slice(5).replace("-","/")+" 종가 · "+soxlMoney(pair.soxx)+" → SOXL "+soxlMoney(pair.soxl)
      : "같은 거래일의 종가가 없습니다.";
    if (pair && !soxlInput.dataset.edited) soxlInput.value=pair.soxx.toFixed(2);
    const source=isIntraday(frame)?(frame==="hour" || frame==="fourHour"?soxlQuote?.hourly:[]):soxlQuote?.daily;
    actualClose=matchedCloses(aggregate(source??[],frame),frame);
    showTarget();
  }
  soxlInput.oninput=()=>{soxlInput.dataset.edited="true";showTarget();};
  soxlDays.onchange=()=>{syncConversion();draw();};
  dialog.addEventListener("click",event=>{
    if (!soxlInfo.contains(event.target)) soxlInfo.open=false;
  });
  dialog.addEventListener("cancel",event=>{
    if (soxlInfo.open) {event.preventDefault();soxlInfo.open=false;soxlToggle.focus();}
  });
  soxlInfo.querySelector("summary").onclick=()=>{
    if (!conversionEnabled()) soxlToggle.click();
  };
  soxlToggle.onclick=async()=>{
    if (conversionEnabled()) {resetConversion();draw();return;}
    const version=++conversionVersion;
    soxlToggle.setAttribute("aria-pressed","true");
    get("soxl-base").textContent="SOXL 시세 확인 중…";
    const saved=await publicQuote("SOXL");
    if (version!==conversionVersion) return;
    soxlQuote=saved;
    syncConversion();tools.refreshElliott();draw();
    if (!canLoadChart()) return;
    const [daily,hour]=await Promise.allSettled(["day","hour"].map(key=>loadChart("SOXL",key,null,historyAbort?.signal)));
    if (version!==conversionVersion || current!=="SOXX") return;
    soxlQuote={daily:mergeDaily(saved?.daily,daily.value?.daily),hourly:mergeHourly(saved?.hourly,hour.value?.bars)};
    syncConversion();tools.refreshElliott();draw();
  };
  function showConvertedLevels(lines,end) {
    const text=converter?lines.map(g=>{
      const price=g.price+g.slope*(end-g.index);
      return g.label+" "+soxlMoney(price)+" → "+soxlMoney(converter.estimate(price));
    }).join("   ·   "):"";
    if (soxlLevels.textContent!==text) soxlLevels.textContent=text;
    soxlLevels.hidden=!text;
  }
  const tools = setupChartTools({
    getConversion:()=>converter,
    redraw:draw, moveTo, getView:()=>({start,windowSize}), alternatives:[...savedQuotes],
    getEvidenceChart(interval) {
      if (interval==="fourHour") return {chart,asOf:chart?.bars.at(-1)?.[0],daily:quote?.daily};
      if (!quote?.daily?.length) return {};
      return {chart:frame===interval?chart:prepareChart(quote.daily,interval),asOf:quote.daily.at(-1)[0]};
    },
    priceGuides,
    getFinerBars(interval) {
      if (interval==="day" || interval==="fourHour") return quote?.hourly??[];
      if (interval==="week") return quote?.daily??[];
      if (interval==="month") return prepareChart(quote?.daily??[],"week").bars;
      return [];
    },
    getElliottFrames() {
      if (!quote?.daily?.length) return null;
      return {
        fourHour:aggregate(quote.hourly??[],"fourHour"),day:quote.daily,
        week:aggregate(quote.daily,"week"),month:aggregate(quote.daily,"month")
      };
    },
    fitWaveStart(time) {
      if (!chart) return;
      const first=chart.bars.findIndex(bar=>bar[0]===time);
      if (first<0) return;
      windowSize=Math.max(windowSize,chart.bars.length-first);
      lastStart=Math.max(0,chart.bars.length-windowSize);
      start=lastStart;
      area.classList.toggle("pannable",lastStart>0);
    },
    async selectElliottFrame(interval,candidate) {
      // Keep the user's zoom. Only widen the window to fit an actual historical wave.
      const size=frame===interval && chart ? windowSize : initialWindow(interval);
      await setFrame(interval);
      if (!chart) return;
      windowSize=candidate ? elliottViewport(chart.bars,candidate,size).windowSize : size;
      lastStart=Math.max(0,chart.bars.length-windowSize);
      start=lastStart;
      area.classList.toggle("pannable",lastStart>0);
    },
    async loadComparison(symbol, interval) {
      const data = await publicQuote(symbol);
      if (!data) return null;
      const bars = interval === "hour" || interval==="fourHour" ? data.hourly : isIntraday(interval) ? await minuteBars(symbol) : data.daily;
      return bars.length ? prepareChart(bars, interval) : null;
    }
  });
  const trends = {fibonacci:false};
  const trendKey = "jm-invest:chart-trends:v1";
  try {
    const saved = JSON.parse(localStorage.getItem(trendKey));
    for (const key of Object.keys(trends)) if (typeof saved?.[key] === "boolean") trends[key] = saved[key];
  } catch {}
  for (const [key, style] of Object.entries(trendStyles)) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    const sample=document.createElement("span"), name=document.createElement("span"), knob=document.createElement("span");
    sample.className="guide-sample"; knob.className="guide-switch";
    sample.setAttribute("aria-hidden","true"); knob.setAttribute("aria-hidden","true");
    name.textContent=style.label; toggle.append(sample,name,knob);
    toggle.setAttribute("role","switch");
    toggle.dataset.trend = key;
    toggle.style.setProperty("--guide",style.color);
    toggle.setAttribute("aria-checked",String(trends[key]));
    toggle.onclick = () => {
      trends[key] = !trends[key];
      toggle.setAttribute("aria-checked",String(trends[key]));
      try { localStorage.setItem(trendKey,JSON.stringify(trends)); } catch {}
      draw();
    };
    get("trend-controls").append(toggle);
  }

  const executionKey = "jm-invest:chart-executions:v1";
  let showExecutions = true;
  try { showExecutions = localStorage.getItem(executionKey) !== "false"; } catch {}
  const executionToggle = document.createElement("button");
  executionToggle.type = "button";
  executionToggle.setAttribute("role","switch");
  executionToggle.setAttribute("aria-checked",String(showExecutions));
  executionToggle.innerHTML = '<span aria-hidden="true" class="execution-menu-icon">B/S</span><span>매수·매도 체결 표시</span><span aria-hidden="true" class="guide-switch"></span>';
  executionToggle.onclick = () => {
    showExecutions = !showExecutions;
    executionToggle.setAttribute("aria-checked",String(showExecutions));
    try { localStorage.setItem(executionKey,String(showExecutions)); } catch {}
    if (!showExecutions) executions.reset();
    draw();
  };
  get("trend-controls").append(executionToggle);

  const diagonalButton=get("chart-diagonals"), overview=get("diagonal-overview");
  let historyChart,historyEnd,diagonals=[];
  const mutedLines=new Set();
  const enabledLines=()=>diagonals.filter(g=>!mutedLines.has(g.id));
  diagonalButton.onclick=()=>{
    const on=diagonalButton.getAttribute("aria-pressed")!=="true";
    diagonalButton.setAttribute("aria-pressed",String(on));
    overview.hidden=!on;
    draw();
  };
  function priceGuides(chart,frame,end=chart.bars.length) {
    const diagonals=historicalDiagonals(chart.bars,frame,end-1);
    // Also retain a medium-horizon angle when the longest history is far outside the view.
    const horizon=({day:378,week:130,month:90})[frame]??180;
    const offset=Math.max(0,end-1-horizon);
    if (offset) {
      const recent=historicalDiagonals(chart.bars.slice(offset,end),frame);
      for (const g of recent) {
        const line={...g,index:g.index+offset,last:g.last+offset,touches:g.touches.map(i=>i+offset)};
        if (!diagonals.some(d=>d.index===line.index && d.last===line.last)) diagonals.push(line);
      }
    }
    diagonals.push(...horizontalLevels(chart.bars,frame,end-1));
    return diagonals;
  }
  function updateDiagonals(end) {
    if (overview.hidden) return [];
    if (chart===historyChart && end===historyEnd) return enabledLines();
    historyChart=chart;
    historyEnd=end;
    diagonals=priceGuides(chart,frame,end);
    overview.replaceChildren();
    const groups=new Map();
    for (const g of diagonals) {
      if (!groups.has(g.label)) {
        const group=document.createElement("div");
        group.setAttribute("role","group");
        group.setAttribute("aria-label",g.label);
        group.style.setProperty("--guide",g.color);
        const label=document.createElement("span");
        label.textContent=g.label;
        group.append(label);
        groups.set(g.label,group);
      }
      const group=groups.get(g.label);
      const n=group.childElementCount;
      g.id=[current,frame,g.label,n].join(":");
      const toggle=document.createElement("button");
      toggle.type="button";
      toggle.textContent=String(n);
      toggle.setAttribute("aria-label",g.label+" "+n);
      toggle.setAttribute("aria-pressed",String(!mutedLines.has(g.id)));
      toggle.onclick=()=>{
        if (mutedLines.has(g.id)) mutedLines.delete(g.id);
        else mutedLines.add(g.id);
        toggle.setAttribute("aria-pressed",String(!mutedLines.has(g.id)));
        draw();
      };
      group.append(toggle);
    }
    for (const name of ["저점 빗각","고점 빗각","지지선","저항선"]) {
      if (groups.has(name)) overview.append(groups.get(name));
    }
    if (!diagonals.length) overview.textContent="반복 접점이 부족합니다.";
    return enabledLines();
  }
  function draw() {
    area.classList.toggle("moving-drawing",tools.drawingOptions());
    if (!chart || !chart.bars.length || !dialog.open || get("chart-panel").hidden) return;
    const options = {...tools.chartOptions(), windowSize, trends};
    options.diagonals=updateDiagonals(options.end ?? chart.bars.length);
    options.conversion=options.end?null:converter;
    showConvertedLevels(options.end?[]:options.diagonals,chart.bars.length-1);
    canvas.hidden = false;
    canvas.classList.toggle("with-rsi", options.lower === "RSI");
    clearInspector();
    geometry = drawChart(canvas, chart, frame, start, options);
    const end = Math.min(options.end ?? chart.bars.length, start + windowSize) - 1;
    if (geometry && showExecutions && canLoadChart() && !["BZMAIN","CLMAIN","VIX"].includes(current)) {
      executions.show(current,{bars:chart.bars,frame,start,end,geometry});
    }
    drawSecondary(start,end,options);
  }
  function drawSecondary(start,end,options) {
    const secondary = tools.secondary();
    const plot = get("dual-market-chart");
    plot.hidden = !secondary;
    if (!secondary) return;
    const {symbol,chart:other} = secondary;
    const earliest = chart.bars[start][0], latest = chart.bars[end][0];
    const first = other.bars.findIndex(bar => bar[0] >= earliest);
    const next = other.bars.findIndex(bar => bar[0] > latest);
    const last = next === -1 ? other.bars.length : next;
    const show = first !== -1 && first < last;
    tools.secondaryCanvas.hidden = !show;
    get("dual-market-caption").textContent = show ? symbol : symbol + " · No candles in this date range";
    if (show) drawChart(tools.secondaryCanvas, other, frame, first, {
      ...options, conversion:null, end:last, windowSize:last-first, drawings:[], diagonals:[], forecast:null, overlays:[], lower:"none", compare:null
    });
  }
  function moveTo(index) {
    const limit = tools.replayEnd() == null ? lastStart : Math.min(lastStart, tools.replayEnd() - 1);
    const next = Math.min(limit, Math.max(0, Math.round(index)));
    if (next===0 && index<start) requestOlderHours();
    if (next !== start) {
      start = next;
      draw();
    }
  }
  const inspector=get("candle-inspector"), readout=inspector.querySelector(".candle-readout");
  const measureRange=inspector.querySelector(".measure-range");
  const measureValue=inspector.querySelector(".measure-value");
  const measureCurrency=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",signDisplay:"exceptZero",maximumFractionDigits:4});
  const measurePercent=new Intl.NumberFormat("en-US",{style:"percent",signDisplay:"exceptZero",maximumFractionDigits:2});
  const intradayStamp=new Intl.DateTimeFormat("ko-KR",{timeZone:"America/New_York",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  let holdTimer;
  function clearInspector(){
    clearTimeout(holdTimer);
    inspector.hidden=true;
  }
  function inspectAt(clientX,clientY,anchor){
    const hit=geometry?.inspect(clientX,clientY);
    if(!hit || canvas.hidden){if(!anchor)inspector.hidden=true;return null;}
    const [time,o,h,l,c,v]=hit.bar;
    const fmt=n=>n.toFixed(n<1 ? 4 : 2);
    inspector.style.cssText="--cx:"+hit.x+"px;--cy:"+hit.y+"px;--ct:"+hit.top+"px;--cb:"+hit.bottom+"px;--cw:"+hit.width+"px;--cp:"+hit.pad+"px";
    inspector.querySelector(".cross-price").textContent=hit.price;
    readout.style.top=(hit.y<(hit.top+hit.bottom)/2 ? Math.max(hit.top,hit.bottom-62) : hit.top+2)+"px";
    readout.firstElementChild.textContent=(isIntraday(frame)?intradayStamp:dateFormat).format(time*1000)+(isIntraday(frame)?" ET":"");
    readout.querySelector("span").textContent="시 "+fmt(o)+"   고 "+fmt(h)+"   저 "+fmt(l)+"   종 "+fmt(c)+"   거래량 "+v.toLocaleString("ko-KR");
    if (converter && actualClose) {
      const matched=actualClose(time);
      readout.querySelector("span").textContent+=" · SOXL 종가 "+(matched?fmt(matched):"자료 없음");
    }
    const measuring=Boolean(anchor && anchor.bar[0]!==time && anchor.bar[4]>0);
    measureRange.hidden=measureValue.hidden=!measuring;
    if(measuring){
      const change=c-anchor.bar[4];
      measureRange.style.left=Math.min(anchor.x,hit.x)+"px";
      measureRange.style.width=Math.abs(hit.x-anchor.x)+"px";
      measureValue.textContent=measureCurrency.format(change)+" · "+measurePercent.format(change/anchor.bar[4])+" (종가 기준)";
      measureValue.dataset.direction=change>0?"up":change<0?"down":"flat";
      readout.style.top=(hit.y<(hit.top+hit.bottom)/2 ? Math.max(hit.top,hit.bottom-84) : hit.top+2)+"px";
    }
    inspector.hidden=false;
    return hit;
  }
  area.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse")clearInspector();});
  area.addEventListener("contextmenu",e=>{if(!inspector.hidden)e.preventDefault();});
  function endDrag(keepMeasurement = false) {
    const id=drag?.id;
    drag = null;
    if (!keepMeasurement) clearInspector();
    if (id!=null && area.hasPointerCapture(id)) area.releasePointerCapture(id);
    area.classList.remove("dragging");
  }
  function zoomChart(size,index,anchor) {
    const count=tools.replayEnd() ?? chart.bars.length;
    const nextSize=Math.min(count,Math.max(8,Math.round(size)));
    const nextStart=Math.max(0,Math.min(count-nextSize,Math.round(index-anchor*nextSize)));
    if (nextStart===0 && size>windowSize) requestOlderHours();
    if (nextSize===windowSize && nextStart===start) return;
    windowSize=nextSize;
    start=nextStart;
    lastStart=Math.max(0,chart.bars.length-windowSize);
    area.classList.toggle("pannable",lastStart>0);
    draw();
  }
  function desktopAnchor(event) {
    const size=Math.min(windowSize,(tools.replayEnd() ?? chart.bars.length)-start);
    const x=event.clientX-canvas.getBoundingClientRect().left-geometry.pad;
    const anchor=Math.max(0,Math.min(1,x/(geometry.step*size)));
    return {size,anchor,index:start+anchor*size};
  }
  let gesture=null, wheelRemainder=0, lastWheel=-Infinity;
  // Chrome and Firefox send trackpad pinches as Ctrl+wheel. Safari sends GestureEvents.
  canvas.addEventListener("wheel",event=>{
    if (!chart || !geometry || drag || pinch || !event.deltaY ||
        Math.abs(event.deltaX)>Math.abs(event.deltaY)) return;
    event.preventDefault();
    if (gesture) return;
    const {size,index,anchor}=desktopAnchor(event);
    const unit=event.deltaMode===1?16:event.deltaMode===2?canvas.clientHeight:1;
    const delta=event.deltaY*unit*(event.ctrlKey ? 0.01 : 0.0025);
    if (event.timeStamp-lastWheel>180 || wheelRemainder*delta<0) wheelRemainder=0;
    lastWheel=event.timeStamp;
    const target=(size+wheelRemainder)*Math.exp(Math.max(-.45,Math.min(.45,delta)));
    zoomChart(target,index,anchor);
    wheelRemainder=Math.abs(target-windowSize)<.5?target-windowSize:0;
  },{passive:false});
  canvas.addEventListener("gesturestart",event=>{
    if (!chart || !geometry || drag || pinch || touchPoints.size) return;
    event.preventDefault();
    gesture=desktopAnchor(event);
  },{passive:false});
  canvas.addEventListener("gesturechange",event=>{
    if (!gesture || !chart || !(event.scale>0)) return;
    event.preventDefault();
    zoomChart(gesture.size/event.scale,gesture.index,gesture.anchor);
  },{passive:false});
  canvas.addEventListener("gestureend",event=>{
    if (gesture) event.preventDefault();
    gesture=null;
  },{passive:false});
  function pinchGeometry() {
    const [first, second] = [...touchPoints.values()];
    const bounds = area.getBoundingClientRect();
    return {
      distance: Math.hypot(first.x - second.x, first.y - second.y),
      anchor: Math.max(0, Math.min(1, ((first.x + second.x) / 2 - bounds.left - (geometry?.pad ?? 8)) / Math.max(1, (geometry?.width ?? bounds.width-45) - (geometry?.pad ?? 8))))
    };
  }

  area.addEventListener("pointerdown", event => {
    clearInspector();
    if (!chart || event.button !== 0 || event.target.closest("#drawing-actions,#chart-test-actions")) return;
    const flag = event.target.closest(".execution-flag");
    if (flag && event.pointerType !== "touch") return;
    if (event.pointerType === "touch" && !tools.activeDrawing() && !tools.drawingOptions()) {
      if (touchPoints.size >= 2) return;
      touchPoints.set(event.pointerId, {x:event.clientX, y:event.clientY});
      area.setPointerCapture(event.pointerId);
      if (touchPoints.size === 2) {
        const {distance, anchor} = pinchGeometry();
        pinch = {distance:Math.max(1, distance), windowSize, index:start + anchor * Math.min(windowSize, chart.bars.length - start)};
        drag = null;
        area.classList.remove("dragging");
        return;
      }
    }
    if (!event.isPrimary) return;
    const points = tools.pointsToMove();
    if (points) {
      const origin = geometry?.point(event.clientX,event.clientY);
      if (!origin) return;
      drag = {id:event.pointerId,points,origin};
      area.setPointerCapture(event.pointerId);
      return;
    }
    if (tools.activeDrawing()) {
      tools.addPoint(geometry?.point(event.clientX,event.clientY));
      if (tools.activeDrawing() === "freehand") {
        drag = {id:event.pointerId,freehand:true};
        area.setPointerCapture(event.pointerId);
      }
      return;
    }
    drag = {id: event.pointerId, x: event.clientX, y:event.clientY, start, moved:false, flag,
      step: geometry?.step ?? 1};
    area.setPointerCapture(event.pointerId);
    if(event.pointerType==="touch" && !flag){
      const id=event.pointerId;
      holdTimer=setTimeout(()=>{
        if(drag?.id===id && !drag.moved && !pinch)drag.inspect=inspectAt(drag.x,drag.y);
      },400);
    }
    area.classList.add("dragging");
  });
  area.addEventListener("pointermove", event => {
    if(event.pointerType==="mouse" && !drag && !tools.activeDrawing() && !tools.drawingOptions()){
      if(event.target===canvas)inspectAt(event.clientX,event.clientY);else clearInspector();
      return;
    }
    if(drag?.inspect && drag.id===event.pointerId){inspectAt(event.clientX,event.clientY,drag.inspect);return;}
    if (touchPoints.has(event.pointerId)) {
      touchPoints.set(event.pointerId, {x:event.clientX, y:event.clientY});
      if (pinch && chart && touchPoints.size === 2) {
        const {distance, anchor} = pinchGeometry();
        zoomChart(pinch.windowSize*pinch.distance/Math.max(1,distance),pinch.index,anchor);
        return;
      }
    }
    if (drag?.id !== event.pointerId) return;
    if (drag.freehand) {
      tools.addPoint(geometry?.point(event.clientX,event.clientY));
    } else if (drag.points) {
      const target = geometry?.point(event.clientX,event.clientY);
      if (target) tools.moveDrawing(geometry.translate(drag.points,drag.origin,target));
    } else {
      drag.moved ||= Math.hypot(drag.x-event.clientX,drag.y-event.clientY)>7;
      if(drag.moved)clearInspector();
      if (drag.moved && (lastStart || frame==="fourHour")) moveTo(drag.start + (drag.x - event.clientX) / drag.step);
    }
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    area.addEventListener(type, event => {
      if (touchPoints.delete(event.pointerId)) pinch = null;
      if (drag?.id !== event.pointerId) return;
      if(drag.inspect){endDrag(type==="pointerup" && !measureValue.hidden);return;}
      if (drag.freehand) tools.finishFreehand();
      else if (drag.points) tools.finishMove();
      else if (type === "pointerup" && !drag.moved && drag.flag?.isConnected) drag.flag.click();
      else if (type === "pointerup" && !drag.moved && tools.replayEnd() == null) {
        tools.selectDrawing(geometry?.hitDrawing(event.clientX,event.clientY));
      }
      endDrag();
    });
  }
  new ResizeObserver(draw).observe(area);
  function finishFrame(source, preserve = false) {
    clearInspector();
    const anchor = preserve && chart?.bars[start]?.[0];
    const atLatest = start === lastStart;
    chart = source?.length ? prepareChart(source, frame) : null;
    if (soxlQuote) syncConversion();
    if (!chart?.bars.length) {
      chart=null;
      overview.hidden=true;
      diagonalButton.setAttribute("aria-pressed","false");
    }
    get("trend-menu").hidden = !chart;
    if (!preserve) windowSize = initialWindow(frame);
    if (chart) windowSize=tools.waveWindow(frame,chart.bars,windowSize,preserve);
    gesture=null;
    wheelRemainder=0;
    touchPoints.clear();
    pinch = null;
    lastStart = Math.max(0, (chart?.bars.length || 0) - windowSize);
    start = lastStart;
    if (anchor && chart && !atLatest) {
      const index = chart.bars.findIndex(bar => bar[0] >= anchor);
      if (index >= 0) start = Math.min(index,lastStart);
    }
    area.classList.toggle("pannable", lastStart > 0);
    area.classList.toggle("zoomable", Boolean(chart));
    if (anchor && chart) tools.extendSeries(chart);
    else tools.updateSeries(chart,current,frame);
    if (chart) draw();
    else {
      canvas.hidden = true;
      executions.reset();
      get("dual-market-chart").hidden = true;
    }
  }
  function minuteBars(symbol) {
    if (!minuteCache.has(symbol)) {
      const loading = fetch("./assets/intraday/" + encodeURIComponent(symbol) + ".json?v=47")
        .then(response => {
          if (!response.ok) throw new Error("Missing minute series");
          return response.json();
        }).catch(error => {
          minuteCache.delete(symbol);
          throw error;
        });
      minuteCache.set(symbol, loading);
    }
    return minuteCache.get(symbol);
  }
  function showFourHours(preserve) {
    finishFrame(quote?.hourly,preserve);
    chartStatus.hidden=Boolean(chart);
    if (!chart) chartStatus.textContent="4시간봉을 구성할 정규장 시간봉이 없습니다.";
    get("stock-time").textContent=chart
      ? (quote.cachedAt?"저장 시세 · ":"")+intradayStamp.format(chart.bars.at(-1)[0]*1000)+" ET 시작" : "";
  }
  // A dated broker query returns one session. Extend history on demand without
  // shifting the candle under the user's finger or requesting the same page twice.
  let hoursRequest=null;
  async function earlierHours(symbol,hourly,sessions,signal) {
    const first=aggregate(hourly,"fourHour")[0];
    if (!first) return [];
    const firstDay=tradingDate.format(first[0]*1000);
    const prior=quote.daily.map(b=>new Date(b[0]*1000).toISOString().slice(0,10))
      .filter(day=>day<firstDay).slice(-sessions).reverse();
    const extra=[];
    for (const day of prior) {
      if (signal.aborted || current!==symbol) break;
      try {
        const part=await loadChart(symbol,"hour",null,signal,day);
        const bars=part?.bars?.filter(b=>tradingDate.format(b[0]*1000)===day && b[0]<hourly[0][0]);
        if (bars?.length) extra.unshift(...bars);
      } catch { break; }
    }
    return extra;
  }
  async function requestOlderHours() {
    if (frame!=="fourHour" || !quote?.fromKiwoom || !canLoadChart() || tools.replayEnd()!=null) return;
    const signal=historyAbort?.signal;
    if (!signal || signal.aborted || hoursRequest===signal) return;
    hoursRequest=signal;
    const symbol=current,hourly=quote.hourly;
    try {
      const extra=await earlierHours(symbol,hourly,5,signal);
      if (!extra.length || signal.aborted || current!==symbol || quote?.hourly!==hourly) return;
      quote.hourly=[...extra,...hourly];
      void writeSnapshot(symbol,"intraday:hour",{at:Date.now(),day:"",bars:quote.hourly});
      if (frame==="fourHour" && chart) showFourHours(true);
    } finally {
      if (hoursRequest===signal) hoursRequest=null;
    }
  }
  async function refreshHours(symbol,id,signal) {
    try {
      const response=await loadChart(symbol,"hour",null,signal);
      if (id!==quoteRequest || current!==symbol || !response?.bars?.length || !quote) return;
      const recent=aggregate(response.bars,"fourHour");
      if (!recent.length) return;
      quote.hourly=mergeHourly(quote.hourly,response.bars);
      const hourly=quote.hourly;
      const count=aggregate(hourly,"fourHour").length;
      if (count<initialWindow("fourHour")) {
        const sessions=Math.max(5,Math.ceil((22-count)/2));
        const extra=await earlierHours(symbol,hourly,sessions,signal);
        if (id!==quoteRequest || current!==symbol || signal.aborted || quote?.hourly!==hourly) return;
        quote.hourly=[...extra,...hourly];
      }
      void writeSnapshot(symbol,"intraday:hour",{at:Date.now(),day:"",bars:quote.hourly});
      void writeSnapshot(symbol,"chart",{at:Date.now(),data:quote});
      if (frame==="fourHour") showFourHours(Boolean(chart));
      else if (chart && !isIntraday(frame)) finishFrame(quote.daily,true);
    } catch { /* Retain the last available hourly series. */ }
  }
  async function setFrame(value) {
    const id = ++requestId;
    endDrag();
    frame = value;
    get("chart-session-picker").hidden = value==="fourHour" || !isIntraday(value) || !quote?.fromKiwoom;
    chartStatus.hidden = true;
    const intraday = get("stock-intraday");
    const option=intraday.querySelector('[data-frame="'+value+'"]');
    if (option) get("stock-intraday-label").textContent=option.textContent;
    for (const item of intraday.querySelectorAll("button")) item.setAttribute("aria-pressed",String(item.dataset.frame===value));
    intraday.open=false;
    for (const button of get("stock-frames").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.dataset.frame === frame));
    }
    if (value==="fourHour") {
      showFourHours(false);
      return;
    }
    if (!quote || !isIntraday(value) || value === "hour" && !quote.fromKiwoom) {
      if (quote) get("stock-time").textContent = quote.cachedAt ? "저장 시세 · "+savedTime(quote.cachedAt) : "";
      finishFrame(quote && (value === "hour" ? quote.hourly : quote.daily));
      return;
    }
    const symbol=current;
    const day=sessionDate.value;
    const key="intraday:"+value+(day ? "/"+day : "");
    const brokerQuote=quote.fromKiwoom;
    const cached=brokerQuote && await readSnapshot(symbol,key);
    if (id!==requestId) return;
    const saved=Boolean(cached?.bars?.length && (!day || cached.day===day));
    if (saved) {
      get("stock-time").textContent="저장된 분봉 · "+savedTime(cached.at);
      finishFrame(cached.bars);
    } else {
      finishFrame(null);
      chartStatus.textContent = "Loading intraday history…";
      chartStatus.hidden = false;
    }
    try {
      const source=brokerQuote ? (await loadChart(symbol,value,null,historyAbort?.signal,day))?.bars : await minuteBars(symbol);
      if (id!==requestId) return;
      if (!source?.length) {
        if (!saved) chartStatus.textContent = day ? "No intraday bars for this trading date." : "Intraday history is unavailable for this interval.";
        return;
      }
      if (brokerQuote) void writeSnapshot(symbol,key,{at:Date.now(),day,bars:source});
      get("stock-time").textContent=quote.cachedAt ? "저장 시세 · "+savedTime(quote.cachedAt) : "";
      chartStatus.hidden=true;
      finishFrame(source,saved);
    } catch {
      if (id===requestId && !saved) chartStatus.textContent = "Intraday history is temporarily unavailable. Select another interval.";
    }
  }
  const tradingDate = new Intl.DateTimeFormat("en-CA", {
    timeZone:"America/New_York", year:"numeric", month:"2-digit", day:"2-digit"
  });
  function renderQuoteSigma() {
    if (!quote) return;
    const bars = quote.daily ?? [];
    const closes = bars.slice(-20).map(bar => bar[4]);
    const hasPrice = Number.isFinite(quote.price) && quote.price > 0;
    const price = hasPrice ? quote.price : closes.at(-1);
    const mean = closes.length === 20 && closes.every(value => Number.isFinite(value) && value > 0)
      ? closes.reduce((sum, close) => sum + close, 0) / 20 : null;
    let sigma = null, label = "20D Sigma";
    const stamp = hasPrice && quote.fromKiwoom ? Date.now() / 1000
      : (hasPrice ? quote.asOf : null) ?? bars.at(-1)?.[0];
    const date = Number.isFinite(stamp) ? tradingDate.format(stamp * 1000) : "";
    if (weeklyBand && date >= weeklyBand.fromDate && date <= weeklyBand.through && price > 0) {
      try {
        sigma = calculateSigma({...weeklyBand, close:price}).z;
        label = "Weekly Sigma";
      } catch { /* Use the historical band when the option inputs are incomplete. */ }
    }
    if (sigma === null && mean && price > 0) {
      const deviation = Math.sqrt(closes.reduce((sum, close) => sum + (close - mean) ** 2, 0) / 20);
      if (deviation > 0 && !closes.every(close => close === closes[0])) sigma = (price - mean) / deviation;
    }
    const badge = get("stock-sigma");
    const visible = Number.isFinite(sigma) && Boolean(get("stock-change").textContent);
    badge.hidden = !visible;
    badge.textContent = visible ? "(" + signed(sigma) + "σ)" : "";
    badge.title = visible ? label : "";
    tools.setQuoteSigma(Number.isFinite(sigma)?{
      value:sigma,text:signed(sigma)+"σ · "+(label==="Weekly Sigma"?"주간 옵션":"20일 종가")
    }:null);
  }
  function renderQuote(preserve = false) {
    const pct = quote.percent, price = quote.price;
    const hasChange = Number.isFinite(price) && Number.isFinite(pct) && pct > -100;
    get("stock-price").textContent = Number.isFinite(price) ? price.toFixed(2) : "—";
    get("stock-change").textContent = hasChange
      ? (pct < 0 ? "▼ " : "▲ ") + signed(price - price / (1 + pct / 100)) + "  " + signed(pct) + "%" : "";
    if (hasChange) get("stock-price").parentElement.dataset.direction = pct < 0 ? "down" : "up";
    renderQuoteSigma();
    get("stock-name").textContent = [quote.name || nameFor(current), quote.exchange === "NasdaqGS" ? "NASDAQ" : quote.exchange].filter(Boolean).join("  ");
    get("stock-chart-sign-in").hidden = isSignedIn();
    get("stock-time").textContent = quote.cachedAt
      ? "저장 시세 · "+savedTime(quote.cachedAt)
      : "";
    const when = !quote.fromKiwoom && Number.isFinite(quote.asOf) ? dateFormat.format(quote.asOf * 1000) + " ET" : "";
    get("stock-price").title = [quote.fromKiwoom ? "Kiwoom" : quote.source || "Snapshot", when].filter(Boolean).join(" · ");
    get("stock-frames").hidden=false;
    if (!preserve || !chart) setFrame(frame);
    else if (frame==="fourHour") showFourHours(true);
    else if (!isIntraday(frame)) finishFrame(quote.daily, true);
    else tools.refreshElliott();
  }
  async function loadInstrumentQuote(symbol) {
    const id = ++quoteRequest;
    get("stock-quote-retry").hidden = true;
    historyAbort?.abort();
    historyAbort = new AbortController();
    const signal = historyAbort.signal;
    let message = "Chart unavailable";
    try {
      const [snapshot,hourSnapshot,saved]=await Promise.all([
        readSnapshot(symbol,"chart").catch(()=>null),readSnapshot(symbol,"intraday:hour").catch(()=>null),publicQuote(symbol)
      ]);
      if (id !== quoteRequest) return;
      const stored=snapshot?.data;
      const preferStored=stored?.daily?.length && (!saved || stored.daily.at(-1)[0]>=saved.daily.at(-1)[0]);
      const history=preferStored?mergeDaily(saved?.daily,stored.daily):saved?.daily;
      const hourly=mergeHourly(saved?.hourly,stored?.hourly,hourSnapshot?.bars,quote?.hourly);
      if (!quote || !quote.fromKiwoom && !quote.cachedAt) {
        if (preferStored || saved) {
          quote=preferStored?{...stored,daily:history,hourly,cachedAt:snapshot.at}:
            {...saved,hourly,cachedAt:saved.asOf*1000};
          renderQuote();
        }
      }
      if (canLoadChart()) {
        const result = await loadChart(symbol, "day", null, signal);
        if (id !== quoteRequest || !result) return;
        const asOf = new Date().toISOString().slice(0,10);
        const cached = fullHistory.get(symbol);
        let before = cached?.asOf === asOf ? null : result.before;
        let bars = mergeDaily(cached?.asOf === asOf ? cached.bars : history, result.daily);
        if (quote?.cachedAt) executions.reset();
        quote = {...saved, ...result, hourly:mergeHourly(hourly,result.hourly), daily:bars, fromKiwoom:!result.source};
        if (quote.fromKiwoom) void refreshHours(symbol,id,signal);
        renderQuote(Boolean(chart));
        const at=Date.now();
        if (bars.length) writeSnapshot(symbol,"chart",{at,data:quote});
        stockTrades.warm();
        while (before) {
          const part = await loadChart(symbol, "day", before, signal);
          if (id !== quoteRequest) return;
          if (!Array.isArray(part?.bars) || part.before && part.before >= before) throw Error("Invalid history page");
          before = part.before;
          bars = mergeDaily(bars, part.bars);
          quote.daily = bars;
          renderQuoteSigma();
          if (!isIntraday(frame)) finishFrame(bars, Boolean(chart));
          else tools.refreshElliott();
        }
        if (bars.length) void writeSnapshot(symbol,"chart",{at,data:quote});
        if (fullHistory.size >= 24) fullHistory.delete(fullHistory.keys().next().value);
        fullHistory.set(symbol, {asOf,bars});
        return;
      }
      if (saved) return;
    } catch (error) {
      message = error.message;
      if (id === quoteRequest && quote?.daily?.length) {
        if (!isIntraday(frame)) finishFrame(quote.daily, Boolean(chart));
        get("stock-quote-retry").hidden = !canLoadChart();
        return;
      }
    }
    if (id !== quoteRequest) return;
    get("stock-time").textContent = isSignedIn() ? message : "Sign in to load the chart.";
    get("stock-chart-sign-in").hidden = isSignedIn();
    get("stock-quote-retry").hidden = !canLoadChart();
    get("stock-frames").hidden = true;
  }
  async function open(symbol) {
    executions.reset();
    get("trend-menu").open=false;
    if (trade.open) trade.close();
    resetConversion();
    get("soxl-controls").hidden=symbol!=="SOXX";
    current=symbol;stockTrades.reset(symbol);quote=null;weeklyBand=null;sessionDate.value="";
    document.body.classList.add("instrument-open");
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
    dialog.classList.remove("expanded");
    get("stock-expand").setAttribute("aria-pressed","false");
    get("stock-price").parentElement.removeAttribute("data-direction");
    get("stock-symbol").textContent=displaySymbol(symbol);
    document.title=displaySymbol(symbol)+" · TradeInSight";
    get("stock-name").textContent=nameFor(symbol);
    get("stock-price").textContent = "—";
    get("stock-price").title = "";
    tools.setQuoteSigma(null);
    get("stock-sigma").hidden = true;
    get("stock-sigma").textContent = "";
    get("stock-change").textContent="";get("stock-time").textContent="Loading quote…";
    get("stock-chart-sign-in").hidden = isSignedIn();
    get("external-chart").replaceChildren();get("external-chart").hidden=true;
    canvas.hidden=true;get("stock-frames").hidden=true;
    loadWeeklyBand(symbol, band => {
      if (current !== symbol) return;
      weeklyBand = band;
      renderQuoteSigma();
    }).catch(() => {});
    setFavorite();setFrame("day");
    await loadInstrumentQuote(symbol);
  }
  function sync() {
    const symbol=new URLSearchParams(location.hash.slice(1)).get("stock")?.toUpperCase();
    if (symbol && validSymbol.test(symbol)) {
      if(symbol!==current)open(symbol);
      return;
    }
    requestId += 1;
    quoteRequest += 1;
    historyAbort?.abort();
    if (trade.open) trade.close();
    executions.reset();
    stockTrades.reset();
    resetConversion();
    current="";quote=null;chart=null;endDrag();
    tools.updateSeries(null,current,frame);
    if(dialog.open) dialog.close();
    document.body.classList.remove("instrument-open");
    get("external-chart").replaceChildren();
    document.title="TradeInSight";
    if(afterClose){const fn=afterClose;afterClose=null;fn();}
  }
  function back(action) {
    afterClose=action;
    if(history.state?.stockEntry) history.back();
    else {history.replaceState(null,"",location.pathname+location.search);sync();}
  }
  get("stock-back").onclick=()=>{
    if (dialog.classList.contains("expanded")) setExpanded(false);
    else back();
  };
  dialog.addEventListener("cancel",e=>{e.preventDefault();back();});
  get("stock-search").onclick=()=>back(search);
  get("stock-chart-sign-in").onclick = () => {
    const symbol = current;
    back(() => signIn(symbol));
  };
  get("stock-quote-retry").onclick = () => loadInstrumentQuote(current);
  get("stock-buy").onclick = () => openTrade("buy");
  get("stock-sell").onclick = () => openTrade("sell");
  get("stock-star").onclick=()=>{
    const items=readList();
    if(saveList(items.includes(current)?items.filter(v=>v!==current):[...items,current]))setFavorite();
  };
  get("stock-intraday").onclick=e=>{
    const item=e.target.closest("button[data-frame]");
    if (!item) return;
    setFrame(item.dataset.frame);
    get("stock-intraday").querySelector("summary").focus({preventScroll:true});
  };
  dialog.addEventListener("click",e=>{
    for (const id of ["stock-intraday","trend-menu"]) {
      const menu=get(id);
      if (menu.open && !menu.contains(e.target)) menu.open=false;
    }
  });
  get("stock-frames").onclick=e=>{
    const item=e.target.closest("button[data-frame]");
    if (item) setFrame(item.dataset.frame);
  };
  function setExpanded(expanded) {
    dialog.classList.toggle("expanded",expanded);
    get("stock-expand").setAttribute("aria-pressed",String(expanded));
    dialog.scrollTop=0;draw();
  }
  get("stock-expand").onclick=()=>setExpanded(!dialog.classList.contains("expanded"));
  window.addEventListener("hashchange",sync);
  window.addEventListener("popstate",sync);
  sync();
  return {
    leave:back,
    clearAccountData() { resetPosition(); executions.reset(); },
    open(symbol) {
      history.pushState({stockEntry:true},"","#stock="+encodeURIComponent(symbol));
      sync();
    },
    refresh() {
      get("stock-chart-sign-in").hidden=isSignedIn();
      if (current && canLoadChart()) loadInstrumentQuote(current);
    }
  };
}
