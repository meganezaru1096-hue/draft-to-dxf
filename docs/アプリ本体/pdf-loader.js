// The original PDF.js MJS bytes are imported from a local Blob, not converted to legacy JS.
let pdfLibrary;
let pdfWorkerUrl;
let activePdfTask=null,activePdfRender=null,pdfReadGeneration=0;
window.cancelPdfRead=()=>{pdfReadGeneration++;activePdfRender?.cancel();activePdfTask?.destroy();activePdfTask=null;activePdfRender=null;};
function decodeBase64Bytes(data) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(data);
  const bin = atob(data), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function pdfBytes(name) {
  const data = window.pdfAssets?.[name];
  if (!data) throw new Error('同梱PDFデータがありません: ' + name);
  return decodeBase64Bytes(data);
}
class LocalPdfBinaryData {
  async fetch({kind, filename}) {
    const folder = {cMapUrl:'cmaps', standardFontDataUrl:'standard_fonts', wasmUrl:'wasm'}[kind];
    if (!folder || filename.includes('..') || filename.includes('/')) throw new Error('不正なPDFデータ指定');
    return pdfBytes(folder + '/' + filename);
  }
}
async function ensurePdfAssets() {
  if (window.pdfAssets) return;
  const src = window.draftPdfAssetsSrc || document.querySelector('meta[name="draft-pdf-assets"]')?.content || 'pdf-assets.js';
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('PDF読込モジュールの読み込みに失敗しました。'));
    document.head.appendChild(s);
  });
}
async function getPdfLibrary() {
  if (!pdfLibrary) pdfLibrary = (async () => {
    await ensurePdfAssets();
    const moduleUrl = URL.createObjectURL(new Blob([pdfBytes('pdf.mjs')], {type:'text/javascript'}));
    try {
      const lib = await import(moduleUrl);
      pdfWorkerUrl = URL.createObjectURL(new Blob([pdfBytes('pdf.worker.mjs')], {type:'text/javascript'}));
      lib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return lib;
    } finally {
      URL.revokeObjectURL(moduleUrl);
    }
  })().catch(error => { pdfLibrary = null; throw error; });
  return pdfLibrary;
}
window.renderLocalPdf = async (file, pageNumber, dpi=300, {vectors=false,mode=vectors?'vector':'raster',handdrawn=false,scanAssist=false}={}) => {
  if(!Number.isFinite(dpi)||dpi<72||dpi>1200)throw Error('読込DPIは72〜1200で指定してください。');
  const generation=++pdfReadGeneration;
  const lib = await getPdfLibrary();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if(generation!==pdfReadGeneration)throw Error('PDF読込を中止しました。');
  const task = lib.getDocument({data:bytes,
    BinaryDataFactory:LocalPdfBinaryData, useWorkerFetch:false,
    cMapUrl:'local/',cMapPacked:true,standardFontDataUrl:'local/',wasmUrl:'local/',
    useSystemFonts:false,isEvalSupported:false,isImageDecoderSupported:false,stopAtErrors:true});
  // Do not display or execute embedded PDF JavaScript; password UI is deliberately unsupported.
  let passwordRejected = false;
  task.onPassword = () => { passwordRejected = true; task.destroy(); };
  activePdfTask=task;
  try {
    let doc;
    try { doc = await task.promise; }
    catch (err) {
      if (passwordRejected || err?.name === 'PasswordException') throw new Error('パスワード保護されたPDFには対応していません。');
      throw err;
    }
    if(generation!==pdfReadGeneration)throw Error('PDF読込を中止しました。');
    document.getElementById('pageCount').textContent = '全' + doc.numPages + 'ページ';
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages) throw new Error('ページは1〜' + doc.numPages + 'で指定してください。');
    const page = await doc.getPage(pageNumber);
    const wantTexts=document.getElementById('textMode')?.value!=='off';
    let textContent=wantTexts?await page.getTextContent():null;
    if(textContent&&!DraftTexts.safeNativePdfText(await page.getOperatorList(),lib.OPS))textContent=null;
    const fullViewport=page.getViewport({scale:dpi/72}),fullWidth=Math.ceil(fullViewport.width),fullHeight=Math.ceil(fullViewport.height);
    const rasterTooLarge=fullWidth*fullHeight>40000000||Math.max(fullWidth,fullHeight)>20000;
    const large=fullWidth*fullHeight>24000000||Math.max(fullWidth,fullHeight)>20000;
    const sizeError=()=>Error(`${dpi}dpiでは4000万画素または縦横2万pxの上限を超えます。読込DPIを下げるか、PDFを分割してください。`);
    if(rasterTooLarge&&mode==='raster')throw sizeError();
    const previewScale=large&&mode!=='raster'?Math.min(Math.sqrt(20000000/(fullViewport.width*fullViewport.height)),19000/fullViewport.width,19000/fullViewport.height):1;
    let effectiveDpi=dpi*previewScale,viewport=page.getViewport({scale:effectiveDpi/72});
    let width = Math.ceil(viewport.width), height = Math.ceil(viewport.height);
    if (width*height > 40000000) throw sizeError();
    const canvas = document.createElement('canvas');
    canvas.width=width; canvas.height=height;
    let method='raster',fallbackReason=null,extracted=null;
    if(mode!=='raster'){
      try{
        const operators=await page.getOperatorList();
        extracted=DraftPdfVector.extract(operators,lib.OPS,viewport.transform,[width,height]);
        if(extracted.images||extracted.fills||extracted.text){
          if(extracted.unsafeOverpaint)throw Error('線の上に画像・塗り等が重なるため、隠れた線を復元しないよう見た目から抽出します。');
          if(rasterTooLarge)throw sizeError();
          if(previewScale!==1){effectiveDpi=dpi;viewport=fullViewport;width=fullWidth;height=fullHeight;canvas.width=width;canvas.height=height;extracted=DraftPdfVector.extract(operators,lib.OPS,viewport.transform,[width,height]);}
          method='hybrid';
        }else{canvas.draftPaths=extracted.paths;method='vector';}
        canvas.draftSummary=extracted.summary+(large&&method==='vector'?' 大判プレビューのみ解像度調整（線の実寸は維持）。':'');
        document.getElementById('pdfVectorWarning').textContent='';
      }catch(error){
        // A requested vector import must not stop merely because visible clipping needs rendering.
        const clipping=error.code==='PDF_VECTOR_CLIPPING';
        if(mode==='vector'&&!clipping&&!extracted?.unsafeOverpaint)throw error;
        if(rasterTooLarge)throw sizeError();
        // Vector preview reduction must never lower raster tracing resolution.
        effectiveDpi=dpi;viewport=fullViewport;width=fullWidth;height=fullHeight;canvas.width=width;canvas.height=height;
        fallbackReason=error.message;
        canvas.draftImportNote=(clipping?'表示範囲を反映して画像から抽出':'自動判定：画像から抽出')+'（'+fallbackReason+'）';
        document.getElementById('pdfVectorWarning').textContent='';
      }
    }
    if(handdrawn&&method==='raster'&&dpi===300){
      const boostViewport=page.getViewport({scale:400/72});
      const bw=Math.ceil(boostViewport.width),bh=Math.ceil(boostViewport.height);
      if(bw*bh<=16500000&&Math.max(bw,bh)<=12000){
        effectiveDpi=400;viewport=boostViewport;width=bw;height=bh;canvas.width=width;canvas.height=height;
        canvas.draftImportNote=[canvas.draftImportNote,'手書き細線保護：400dpi高精細読込'].filter(Boolean).join(' ／ ');
      }
    }
    activePdfRender=page.render({canvasContext:canvas.getContext('2d'),viewport,background:'rgb(255,255,255)'});
    await activePdfRender.promise;
    if(scanAssist && !wantTexts && !handdrawn && method==='raster' && effectiveDpi===300 && width*height<=18000000){
      try{await lowDpiScan.prepare(page,lib,canvas,generation);}
      catch(error){if(generation===pdfReadGeneration)console.warn('スキャン補間を省略',error);}
      if(generation!==pdfReadGeneration)throw Error('PDF読込を中止しました。');
    }
    let semantic=textContent?DraftTexts.fromPdf(textContent,viewport):{texts:[],rejected:0};
    if(extracted?.unsafeOverpaint||fallbackReason&&!fallbackReason.startsWith('直接利用できるベクター線がありません'))semantic={texts:[],rejected:semantic.texts.length};
    canvas.draftTexts=semantic.texts;
    if(method==='hybrid'){
      const remainder=document.createElement('canvas');remainder.width=width;remainder.height=height;
      const nativeOps=new Set(extracted.nativeOps);
      const textOps=new Set(['showText','showSpacedText','nextLineShowText','nextLineSetSpacingShowText'].map(k=>lib.OPS[k]));
      const operators=await page.getOperatorList();
      const skipText=semantic.texts.length>0&&semantic.rejected===0;
      activePdfRender=page.render({canvasContext:remainder.getContext('2d'),viewport,background:'rgb(255,255,255)',operationsFilter:index=>!nativeOps.has(index)&&!(skipText&&textOps.has(operators.fnArray[index]))});
      await activePdfRender.promise;
      canvas.draftTraceCanvas=remainder;canvas.draftNativePaths=extracted.paths;
      canvas.draftImportNote='ベクター線を直接保持'+(semantic.texts.length?'・文字情報を保持':'')+'し、その他の部分を追加抽出';
    }
    canvas.draftDpi=effectiveDpi;
    canvas.draftTotalPages=doc.numPages;
    window.lastPdfRender = {version:lib.version,page:pageNumber,pages:doc.numPages,width,height,dpi:effectiveDpi,requestedDpi:dpi,method,fallbackReason};
    return canvas;
  } finally { if(activePdfTask===task){activePdfTask=null;activePdfRender=null;}try{await task.destroy();}catch(_){} }
};

// Low-resolution, image-only scans. Keep the PDF.js canvas for preview and fallback.
const lowDpiScan = (() => {
  function detect(ops, OPS, userUnit=1) {
    const {fnArray,argsArray}=ops;
    const stack=[];
    let matrix=[1,0,0,1,0,0], highest=0;
    const ignore=new Set(['setRenderingIntent','setFlatness','setGState','beginMarkedContent',
      'beginMarkedContentProps','endMarkedContent','dependency','setFillRGBColor','setStrokeRGBColor',
      'setLineWidth','setLineCap','setLineJoin','setMiterLimit','setDash','setFillGray','setStrokeGray',
      'setFillColorSpace','setStrokeColorSpace','clip','eoClip','endPath'].map(name=>OPS[name]).filter(Number.isFinite));
    for(let i=0;i<fnArray.length;i++){
      const op=fnArray[i],args=argsArray[i];
      if(op===OPS.save)stack.push(matrix);
      else if(op===OPS.restore){if(!stack.length)return 0;matrix=stack.pop();}
      else if(op===OPS.transform){
        const [a,b,c,d]=matrix,[u,v,w,h]=args;
        matrix=[a*u+c*v,b*u+d*v,a*w+c*h,b*w+d*h];
      }else if(op===OPS.paintImageXObject){
        const [a,b,c,d]=matrix;
        const dx=72*args[1]/(Math.hypot(a,b)*userUnit),dy=72*args[2]/(Math.hypot(c,d)*userUnit);
        if(!Number.isFinite(dx+dy)||Math.min(dx,dy)<71.995||Math.max(dx,dy)>1.03*Math.min(dx,dy))return 0;
        highest=Math.max(highest,dx,dy);
      }else if(op===OPS.constructPath && args[0]===OPS.endPath){
        // PDF.js combines non-painting clipping paths into constructPath.
      }else if(!ignore.has(op))return 0;
    }
    const dpi=Math.round(highest*100)/100;
    return !stack.length&&dpi>=72&&dpi<225?dpi:0;
  }
  const toGray = (canvas) => {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const g = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (77 * d[j] + 150 * d[j + 1] + 29 * d[j + 2]) >> 8;
    return g;
  };

  const narrowValleys = (eNat, ew, eh, brightTh = 160, darkTh = 145, prominence = 35, minRun3x3 = 3) => {
    const cand = new Uint8Array(ew * eh);
    const clampX = (x) => (x < 0 ? 0 : (x >= ew ? ew - 1 : x));
    const clampY = (y) => (y < 0 ? 0 : (y >= eh ? eh - 1 : y));
    const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
    for (let y = 0; y < eh; y++) {
      const row = y * ew;
      for (let x = 0; x < ew; x++) {
        const c = eNat[row + x];
        if (c < brightTh) continue;
        let hit = 0;
        for (let d = 0; d < 4; d++) {
          const dy = dirs[d][0], dx = dirs[d][1];
          const m1a = eNat[clampY(y - dy) * ew + clampX(x - dx)];
          const m1b = eNat[clampY(y - 2 * dy) * ew + clampX(x - 2 * dx)];
          const m1 = m1a < m1b ? m1a : m1b;
          if (m1 > darkTh) continue;
          const p1a = eNat[clampY(y + dy) * ew + clampX(x + dx)];
          const p1b = eNat[clampY(y + 2 * dy) * ew + clampX(x + 2 * dx)];
          const p1 = p1a < p1b ? p1a : p1b;
          if (p1 > darkTh) continue;
          const wallMax = m1 > p1 ? m1 : p1;
          if (c - wallMax >= prominence) { hit = 1; break; }
        }
        if (hit) cand[row + x] = 1;
      }
    }
    const valley = new Uint8Array(ew * eh);
    for (let y = 0; y < eh; y++) {
      const y0 = y > 0 ? y - 1 : 0, y1 = y < eh - 1 ? y + 1 : eh - 1;
      for (let x = 0; x < ew; x++) {
        if (!cand[y * ew + x]) continue;
        const x0 = x > 0 ? x - 1 : 0, x1 = x < ew - 1 ? x + 1 : ew - 1;
        let cnt = 0;
        for (let yy = y0; yy <= y1; yy++) {
          const rr = yy * ew;
          for (let xx = x0; xx <= x1; xx++) cnt += cand[rr + xx];
        }
        if (cnt >= minRun3x3) valley[y * ew + x] = 1;
      }
    }
    return valley;
  };

  const interpolate = (cHigh, eNat, ew, eh, dw, dh) => {
    // 1. 3x3 local contrast range S = max3x3 - min3x3 on native image
    const sNat = new Uint8Array(ew * eh);
    for (let y = 0; y < eh; y++) {
      const y0 = y > 0 ? y - 1 : 0, y1 = y < eh - 1 ? y + 1 : eh - 1;
      for (let x = 0; x < ew; x++) {
        const x0 = x > 0 ? x - 1 : 0, x1 = x < ew - 1 ? x + 1 : ew - 1;
        let lo = 255, hi = 0;
        for (let yy = y0; yy <= y1; yy++) {
          const rr = yy * ew;
          for (let xx = x0; xx <= x1; xx++) {
            const v = eNat[rr + xx];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        }
        sNat[y * ew + x] = hi - lo;
      }
    }
    // 2. Separable Lanczos-3 resample (float32) + local 2x2 native bounds [lo2, hi2]
    const lanczos3 = (x) => {
      const a = Math.abs(x);
      if (a < 1e-6) return 1.0;
      if (a >= 3.0) return 0.0;
      const px = Math.PI * a;
      return (Math.sin(px) / px) * (Math.sin(px / 3.0) / (px / 3.0));
    };
    function buildL3Table(srcN, dstN) {
      const scale = srcN / dstN;
      const maxTaps = 8;
      const idx0 = new Int32Array(dstN), count = new Int32Array(dstN), weights = new Float32Array(dstN * maxTaps);
      const i0Arr = new Int32Array(dstN), i1Arr = new Int32Array(dstN), fracArr = new Float32Array(dstN);
      for (let d = 0; d < dstN; d++) {
        const f = (d + 0.5) * scale - 0.5;
        const fl = Math.floor(f);
        i0Arr[d] = Math.max(0, Math.min(srcN - 1, fl));
        i1Arr[d] = Math.max(0, Math.min(srcN - 1, fl + 1));
        fracArr[d] = Math.max(0, Math.min(1, f - fl));
        const lo = Math.max(0, fl - 2), hi = Math.min(srcN - 1, fl + 3);
        idx0[d] = lo; const n = hi - lo + 1; count[d] = n;
        let sum = 0; const base = d * maxTaps;
        for (let k = 0; k < n; k++) { const w = lanczos3(lo + k - f); weights[base + k] = w; sum += w; }
        if (sum !== 0) { const inv = 1.0 / sum; for (let k = 0; k < n; k++) weights[base + k] *= inv; }
      }
      return { idx0, count, weights, maxTaps, i0Arr, i1Arr, fracArr };
    }
    const tx = buildL3Table(ew, dw), ty = buildL3Table(eh, dh);
    const tmp = new Float32Array(eh * dw);
    const rowMin = new Uint8Array(eh * dw), rowMax = new Uint8Array(eh * dw);
    for (let y = 0; y < eh; y++) {
      const sR = y * ew, dR = y * dw;
      for (let x = 0; x < dw; x++) {
        const lo = tx.idx0[x], n = tx.count[x], base = x * tx.maxTaps; let acc = 0;
        for (let k = 0; k < n; k++) acc += eNat[sR + lo + k] * tx.weights[base + k];
        tmp[dR + x] = acc;
        const a = eNat[sR + tx.i0Arr[x]], b = eNat[sR + tx.i1Arr[x]];
        rowMin[dR + x] = a < b ? a : b;
        rowMax[dR + x] = a > b ? a : b;
      }
    }
    const valley = narrowValleys(eNat, ew, eh);
    const sx = ew / dw, sy = eh / dh;
    const xiNN = new Int32Array(dw), yiNN = new Int32Array(dh);
    for (let x = 0; x < dw; x++) xiNN[x] = Math.max(0, Math.min(ew - 1, Math.round((x + 0.5) * sx - 0.5)));
    for (let y = 0; y < dh; y++) yiNN[y] = Math.max(0, Math.min(eh - 1, Math.round((y + 0.5) * sy - 0.5)));

    const out = new Uint8Array(dw * dh);
    const invRange = 1.0 / (115.0 - 35.0);
    for (let y = 0; y < dh; y++) {
      const lo = ty.idx0[y], n = ty.count[y], base = y * ty.maxTaps;
      const y0 = ty.i0Arr[y], y1 = ty.i1Arr[y], fy = ty.fracArr[y];
      const r0 = y0 * dw, r1 = y1 * dw, sR0 = y0 * ew, sR1 = y1 * ew;
      const oR = y * dw, nnR = yiNN[y] * ew;
      for (let x = 0; x < dw; x++) {
        let acc = 0;
        for (let k = 0; k < n; k++) acc += tmp[(lo + k) * dw + x] * ty.weights[base + k];
        const lo2 = rowMin[r0 + x] < rowMin[r1 + x] ? rowMin[r0 + x] : rowMin[r1 + x];
        const hi2 = rowMax[r0 + x] > rowMax[r1 + x] ? rowMax[r0 + x] : rowMax[r1 + x];
        const clamped = acc < lo2 ? lo2 : (acc > hi2 ? hi2 : acc);
        // Bilinear edge strength S_up
        const x0 = tx.i0Arr[x], x1 = tx.i1Arr[x], fx = tx.fracArr[x];
        const s00 = sNat[sR0 + x0], s10 = sNat[sR0 + x1], s01 = sNat[sR1 + x0], s11 = sNat[sR1 + x1];
        const sUp = (s00 * (1 - fx) + s10 * fx) * (1 - fy) + (s01 * (1 - fx) + s11 * fx) * fy;
        let alpha = (sUp - 35.0) * invRange;
        if (alpha < 0) alpha = 0; else if (alpha > 1) alpha = 1;
        let val = (1 - alpha) * cHigh[oR + x] + alpha * clamped;
        const si = nnR + xiNN[x];
        if (valley[si]) {
          const cap = eNat[si] < hi2 ? eNat[si] : hi2;
          if (cap > val) val = cap;
        }
        out[oR + x] = val <= 0 ? 0 : (val >= 255 ? 255 : Math.round(val));
      }
    }
    return out;
  };

  function preserveRings(src,w,h,baseline,adaptive,W,H) {
    if(src.length!==w*h || baseline.length!==W*H || adaptive.length!==W*H) throw Error('image shape');
    const seen=new Uint8Array(w*h), queue=new Int32Array(w*h), holes=[];
    for(let i=0;i<w*h;i++) {
      if(src[i]<=148 || seen[i]) continue;
      let head=0,n=1,x0=w,y0=h,x1=0,y1=0;
      queue[0]=i; seen[i]=1;
      while(head<n){
        const k=queue[head++],x=k%w,y=(k/w)|0;
        x0=Math.min(x,x0); x1=Math.max(x,x1); y0=Math.min(y,y0); y1=Math.max(y,y1);
        for(let t=0;t<4;t++){
          const j=k+[-w,w,-1,1][t];
          if((t===2&&!x)||(t===3&&x===w-1)||seen[j]||!(src[j]>148))continue;
          seen[j]=1; queue[n++]=j;
        }
      }
      if(holes.length>5000)return {skip:true};
      const a=x1-x0+1,b=y1-y0+1,d=Math.max(a,b);
      if(n>=5 && d<=100 && Math.min(a,b)>=0.62*d && x0*y0 && x1<w-1&&y1<h-1)
        holes.push({x:(x0+x1+1)/2,y:(y0+y1+1)/2,d,fill:n/(a*b)});
    }
    const candidates=[];
    if(holes.length>5000)return {masks:[],skip:'budget'};
    for(const a of holes){
      if(candidates.length>512)return {skip:true};
      if(a.d>=13 && a.fill<0.52 && holes.some(b=>((b.fill>=.60 && b.d>=.55*a.d)) && b.d>=0.28*a.d && b.d<=0.9*a.d &&
          Math.hypot(b.x-a.x,b.y-a.y)<0.12*a.d)){
        candidates.push({x:a.x,y:a.y,r:0.7*a.d+6,kind:'nested'});
      }
      if(a.d>13)continue;
      // Four enclosed light patches in quadrants of a bolt with a cross.
      const nearby=holes.filter(b=>b!==a && b.d>=a.d*0.55 && b.d<=a.d*1.65 &&
        Math.abs(b.x-a.x)<3*a.d && Math.abs(b.y-a.y)<3*a.d);
      for(const b of nearby){
        const dx=b.x-a.x,dy=b.y-a.y;
        if(Math.min(dx,dy)<0.9*a.d || Math.abs(dx-dy)>0.4*Math.max(dx,dy))continue;
        const at=(x,y)=>nearby.some(c=>Math.hypot(c.x-x,c.y-y)<0.28*Math.min(dx,dy));
        if(at(a.x,b.y)&&at(b.x,a.y))candidates.push({x:a.x+dx/2,y:a.y+dy/2,r:1.85*Math.max(dx,dy)+8,kind:'cross'});
      }
    }
    if(candidates.length>512)return {masks:[],skip:'mask budget'};
    const masks=candidates.filter(a=>a.kind==='nested'||candidates.some(b=>
      Math.hypot(a.x-b.x,a.y-b.y)<2 && b.r<0.8*a.r));
    const mask=new Uint8Array(W*H);
    let count=0;
    for(const {x,y,r} of masks){
      const cx=x*W/w,cy=y*H/h,rad=r*W/w;
      for(let j=Math.max(0,Math.floor(cy-rad));j<Math.min(H,cy+rad);j++)
        for(let i=Math.max(0,Math.floor(cx-rad));i<Math.min(W,cx+rad);i++){
          const k=j*W+i,dist=Math.sqrt((i+.5-cx)**2+(j+.5-cy)**2);
          if(dist>=rad)continue;
          if(!mask[k])count++;
          mask[k]=Math.max(mask[k],Math.ceil(255*Math.min(1,(rad-dist)/4)));
        }
    }
    if(count>0.08*W*H) return {masks:[],skip:'area budget'};
    for(let i=0;i<W*H;i++)if(mask[i])adaptive[i]=Math.round((mask[i]*baseline[i]+(255-mask[i])*adaptive[i])/255);
    return {masks,frac:count/(W*H)};
  }


  function valley(gray,w,h){
    const spans=[];
    function scan(n,m,along,across){
      for(let y=6;y<m-6;y++){
        let start=0;
        for(let x=0,i=y*across;x<=n;x++,i+=along){
          const v=gray[i],k=across;
          if(x<n && v>=135 && v<=205 && v-gray[i-k]>=10 && v-gray[i+k]>=10 &&
            Math.max(Math.min(gray[i-2*k],gray[i-3*k]),Math.min(gray[i+2*k],gray[i+3*k]))<=Math.min(v-45,110) &&
            gray[i-6*k]>=220 && gray[i+6*k]>=220) continue;
          if(x-start>=120)spans.push([start*along+y*across,x-start,along]);
          start=x+1;
        }
      }
    }
    scan(w,h,1,w);scan(h,w,w,1);
    for(const [i,n,s] of spans)for(let x=0;x<n;x++)gray[i+x*s]=248;
    return spans.length;
  };


  async function prepare(page,lib,canvas,generation){
    const dpi=detect(await page.getOperatorList(),lib.OPS,page.userUnit);
    if(!dpi||generation!==pdfReadGeneration)return;
    const vp=page.getViewport({scale:dpi/72});
    const nw=Math.round(vp.width),nh=Math.round(vp.height),{width:w,height:h}=canvas;
    if(Math.min(nw,nh)<8||nw*nh>w*h||nw*nh>10000000)return;
    const native=document.createElement('canvas'),high=document.createElement('canvas');
    try{
      native.width=nw;native.height=nh;
      activePdfRender=page.render({canvasContext:native.getContext('2d'),viewport:vp,background:'rgb(255,255,255)'});
      await activePdfRender.promise;
      if(generation!==pdfReadGeneration)return;
      high.width=w;high.height=h;
      const ctx=high.getContext('2d');
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(native,0,0,nw,nh,0,0,w,h);
      const smooth=toGray(high),src=toGray(native);
      native.width=high.width=0;
      const gray=interpolate(smooth,src,nw,nh,w,h);
      if(preserveRings(src,nw,nh,toGray(canvas),gray,w,h).skip)return;
      valley(gray,w,h);
      canvas.draftScanGray=gray;
    }finally{
      native.width=native.height=high.width=high.height=0;
    }
  }
  return {prepare,detect};
})();
