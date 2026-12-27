const strokes = {solid:[],dash:[7,5],dot:[1,4]};
function gap(px, py, [x1,y1], [x2,y2]) {
  const dx=x2-x1, dy=y2-y1;
  const position=Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/(dx*dx+dy*dy || 1)));
  return Math.hypot(px-x1-position*dx,py-y1-position*dy);
}

export function editableDrawing(drawing) {
  return Boolean(drawing && !drawing.elliott && !drawing.forecast && !drawing.detail);
}

export function renderAnnotations(ctx, drawings, view, selected) {
  const targets = [];
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, view.top, view.width, view.bottom - view.top);
  ctx.clip();
  ctx.strokeStyle = "#e6ba6e";
  ctx.fillStyle = "#fae0ad";
  ctx.lineWidth = 1.3;
  ctx.font = "11px system-ui";
  for (const drawing of drawings) {
    const color = drawing.color || "#e6ba6e";
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = "round";
    ctx.lineWidth = drawing === selected ? 2.5 : 1.3;
    ctx.setLineDash(strokes[drawing.style] || []);
    ctx.lineDashOffset=drawing.dashOffset??0;
    const targetsForDrawing = [];
    if (editableDrawing(drawing)) targets.push([drawing, targetsForDrawing]);
    const points = drawing.points.map(p => [view.xAt(p.time,drawing.detail), view.y(p.price)]);
    const [[x, y], second, third] = points;
    function line(path) {
      for (let i=1; i<path.length; i+=1) targetsForDrawing.push([path[i-1],path[i]]);
      ctx.beginPath();
      for (const [px, py] of path) ctx.lineTo(px, py);
      ctx.stroke();
    }
    if (drawing.type === "horizontal") line([[0, y], [view.width, y]]);
    else if (drawing.type === "vertical") line([[x, view.top], [x, view.bottom]]);
    else if (drawing.type === "note") {
      ctx.fillRect(x - 2, y - 2, 4, 4);
      ctx.fillText(drawing.text, x + 5, drawing.detail ? Math.min(view.bottom-2,y+15) : y-6);
      targetsForDrawing.push([[x,y],[x+ctx.measureText(drawing.text).width+5,y-6]]);
    } else if (drawing.type === "extended" && second) {
      const [endX, endY] = second;
      if (x === endX) line([[x,view.top],[x,view.bottom]]);
      else {
        const slope = (endY-y)/(endX-x);
        line([[0,y-x*slope],[view.width,y+(view.width-x)*slope]]);
      }
    } else if (second && (drawing.type === "fibonacci" || (drawing.type === "extension" && third))) {
      const isExtension = drawing.type === "extension";
      const levels = isExtension ? [.618,1,1.272,1.618,2,2.618] : [0,.236,.382,.5,.618,.786,1];
      const begin = isExtension ? third[0] : Math.min(x, second[0]);
      for (const level of levels) {
        const [first, last, pivot] = drawing.points;
        const price = (isExtension ? pivot.price : first.price) + level * (last.price-first.price);
        const levelY = view.y(price);
        if (!Number.isFinite(levelY)) continue;
        line([[begin, levelY], [view.width, levelY]]);
        ctx.fillText((level * 100).toFixed(1) + "%  " + price.toFixed(2), Math.max(8,begin+4), levelY-4);
      }
    } else if (drawing.type === "parallel" && third) {
      const [endX, endY] = second;
      const offset = third[1] - (y + (endY - y) * (third[0] - x) / (endX - x || 1));
      line([[x, y], second]);
      line([[x, y + offset], [endX, endY + offset]]);
    } else {
      line(points);
      if (drawing.type === "measure" && second) {
        const [first, last] = drawing.points;
        const change = last.price - first.price;
        const label = (change >= 0 ? "+" : "") + change.toFixed(2)
          + (first.price ? " (" + (100 * change / first.price).toFixed(2) + "%)" : "");
        ctx.fillText(label, Math.max(8, Math.min(x, second[0]) + 3), Math.min(y, second[1]) - 6);
      }
    }
    if (points.length === 1 && !["note", "horizontal", "vertical"].includes(drawing.type)) {
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  // Label one reference path after all alternatives so dashed lines cannot cover the text.
  const reference=drawings.find(d=>d.showTransitions);
  if (reference) {
    ctx.font="bold 11px system-ui";
    ctx.textAlign="center";
    ctx.setLineDash([]);
    reference.points.slice(1).forEach((p,i)=>{
      const x=view.xAt(p.time),y=view.y(p.price);
      if (y<view.top || y>view.bottom) return;
      const text=p.wave===5 || p.wave==="C" ? p.wave+"파 끝" : p.wave+"→"+(p.wave==="A"?"B":p.wave==="B"?"C":p.wave+1);
      const w=ctx.measureText(text).width+6;
      const cx=Math.min(view.width-w/2,Math.max(w/2,x));
      const cy=Math.max(view.top+9,Math.min(view.bottom-9,y+(p.price>reference.points[i].price?-13:13)));
      ctx.fillStyle="#10172a";
      ctx.fillRect(cx-w/2,cy-8,w,16);
      ctx.fillStyle=reference.color;
      ctx.fillText(text,cx,cy+4);
      ctx.beginPath();
      ctx.arc(x,y,3,0,Math.PI*2);
      ctx.fill();
    });
  }
  ctx.restore();
  return (px,py) => {
    if (px<0 || px>view.width || py<view.top || py>view.bottom) return null;
    let nearest = null, threshold = 13;
    for (const [drawing,segments] of targets) {
      for (const segment of segments) {
        const distance=gap(px,py,...segment);
        if (distance <= threshold) {
          nearest=drawing;
          threshold=distance;
        }
      }
    }
    return nearest;
  };
}
