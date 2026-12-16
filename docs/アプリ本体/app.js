const status=document.getElementById('status'),input=document.getElementById('input'),convertButton=document.getElementById('convert'),logBox=document.getElementById('log');
const workerBlobParts=window.workerSource?[window.workerSource]:[
  'const payload=',JSON.stringify({lock:window.workerRuntimeParts.lock,sources:window.workerAppParts.sources,assets:window.workerRuntimeParts.assets}),';\n',
  window.workerRuntimeParts.pyodideAsm,'\n',
  window.workerRuntimeParts.pyodideJs,'\n',
  window.workerAppParts.workerCode
];
const workerUrl=URL.createObjectURL(new Blob(workerBlobParts,{type:'text/javascript'}));
workerBlobParts.length=0; // The Blob owns the bytes; do not retain the large source strings.
let worker=new Worker(workerUrl),recovering=false,conversionToken=0,deskewSeq=0;
const pendingDeskew=new Map();
let pendingBridgeModel=null;
function rejectPendingDeskew(reason){for(const entry of pendingDeskew.values())entry.reject(Error(reason));pendingDeskew.clear();}
window.requestDraftBridgeProposals=({requestId,width,height,pixels,channels=4,offset=null,ownBox=null,fullSize=null,model})=>{
  pendingBridgeModel=model;
  worker.postMessage({kind:'bridgeProposals',requestId,width,height,channels,pixels,offset,ownBox,fullSize},[pixels]);
};
window.requestDraftDiffInspect=(msg)=>{
  const transfer=msg.pixels instanceof ArrayBuffer?[msg.pixels]:[];
  worker.postMessage({kind:'diffInspect',...msg},transfer);
};
window.requestDraftRectClosure=(msg)=>{
  const transfer=msg.pixels instanceof ArrayBuffer?[msg.pixels]:[];
  worker.postMessage({kind:'rectClosure',...msg},transfer);
};
window.requestDraftDenseBranches=(msg)=>{
  const transfer=msg.pixels instanceof ArrayBuffer?[msg.pixels]:[];
  worker.postMessage({kind:'denseBranches',...msg},transfer);
};
function deskewCanvasInWorker(canvas,dpi,noise,token,options={}){
  const empty={angle:0,candidateAngle:0,status:'cancelled',reason:'cancelled',reasonJa:'',independentLines:0,clippedPixels:0};
  return new Promise((resolve,reject)=>{
    if(token!==conversionToken){resolve(empty);return;}
    const requestId=++deskewSeq;
    const ctx=canvas.getContext('2d'),imageData=ctx.getImageData(0,0,canvas.width,canvas.height);
    const buffer=imageData.data.buffer;
    pendingDeskew.set(requestId,{resolve:data=>{
      if(token!==conversionToken){resolve(empty);return;}
      const angle=Number(data.angle)||0;
      if(data.pixels&&Math.abs(angle)>=1e-3){
        if(canvas.width!==data.width||canvas.height!==data.height){canvas.width=data.width;canvas.height=data.height;}
        canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.pixels),data.width,data.height),0,0);
      }
      resolve({
        angle,
        candidateAngle:Number(data.candidateAngle)||0,
        status:data.status||(Math.abs(angle)>=1e-3?'applied':'level'),
        reason:data.reason||(Math.abs(angle)>=1e-3?'applied':'already_level'),
        reasonJa:data.reasonJa||'',
        independentLines:Number(data.independentLines)||0,
        clippedPixels:Number(data.clippedPixels)||0
      });
    },reject});
    const msg={kind:'deskew',requestId,width:canvas.width,height:canvas.height,pixels:buffer,channels:4,dpi,noise};
    if(Number.isFinite(options.explicitAngle)){
      msg.explicitAngle=options.explicitAngle;
      msg.expandCanvas=!!options.expandCanvas;
    }
    worker.postMessage(msg,[buffer]);
  });
}
window.workerSource=null;window.workerRuntimeParts=null;window.workerAppParts=null;
window.probeState={ready:false,results:[],errors:[],enableWhitebandGuard:true,whitebandGuardTestOpts:null};
const logLines=[];
function appendLog(text){
  const parts=String(text).split('\n');
  for(const line of parts)logLines.push(line);
  if(logLines.length>500)logLines.splice(0,logLines.length-500);
  logBox.textContent=logLines.join('\n')+'\n';
}
const editor=window.draftEditor=new DraftEditor(document.getElementById('preview'),message=>{
  if(!recovering&&message.action!=='historyRestore')DraftHistory.begin(editor,DraftCommandLabel(message));
  editor.lastRequest={...message};
  setBusy(true);
  const transfer=[message.pixels,message.aiInkBytes,message.aiSkelBytes,message.aiOriginalBytes,message.aiJuncBytes,message.aiCurveBytes,message.aiSemanticBytes].filter(v=>v instanceof ArrayBuffer);
  worker.postMessage(message,[...new Set(transfer)]);
});
let pendingProject=null,nextMetadata=null,lastDeskewStatusNote='';
const repairFields=['repairGap','repairOffset','repairAngle'];
function syncRepairStrength(){const values=repairFields.map(id=>Number(document.getElementById(id).value));document.getElementById('repairStrength').value=Object.entries(DraftRepairPresets).find(([,preset])=>preset.every((v,i)=>v===values[i]))?.[0]||'custom';}
for(const id of repairFields)for(const event of ['input','change'])document.getElementById(id).addEventListener(event,syncRepairStrength);
document.getElementById('repairStrength').onchange=event=>{if(editor.busy)return;const preset=DraftRepairPresets[event.target.value];if(!preset)return;repairFields.forEach((id,i)=>{const n=document.getElementById(id);n.value=String(preset[i]);n.dispatchEvent(new Event('input',{bubbles:true}));n.dispatchEvent(new Event('change',{bubbles:true}));});syncRepairStrength();};
syncRepairStrength();DraftSettings.ready.then(syncRepairStrength);
document.getElementById('applyLineStyle').onclick=()=>{
  if(editor.busy||!editor.selected.size)return;
  editor.send({kind:'edit',action:'lineStyle',label:'線種変更',refs:[...editor.selected].map(k=>k.split(':').map(Number)),style:document.getElementById('lineStyle').value});
};
document.getElementById('selectConnected').onclick=()=>{
  if(editor.busy||!editor.doc||!editor.selected.size)return;
  try{
    const before=editor.selected.size;
    editor.selected=DraftGeometry.connected(editor,Number(document.getElementById('connectedGap').value));
    editor.anchors.clear();editor.update();editor.draw();
    status.textContent=`つながり選択：${editor.selected.size}要素（${editor.selected.size-before}要素追加）。分岐・曖昧な接続では停止します。`;
  }catch(error){status.textContent=error.message;}
};
document.getElementById('repairLines').onclick=()=>{
  if(editor.busy||!editor.doc)return;
  const refs=[...editor.selected].map(k=>k.split(':').map(Number));
  editor.send({kind:'edit',action:'repairLines',label:'途切れの一括修復',refs,gap:Number(document.getElementById('repairGap').value),offset:Number(document.getElementById('repairOffset').value),angle:Number(document.getElementById('repairAngle').value)});
};
function setBusy(value){input.disabled=value;convertButton.disabled=value;editor.setBusy(value);}
function extractErrorMessage(text){
  const raw=String(text);
  const valueMatches=[...raw.matchAll(/ValueError: ([^\n]+)/g)];
  if(valueMatches.length)return valueMatches.at(-1)[1];
  const pyMatches=[...raw.matchAll(/(?:RuntimeError|TypeError|KeyError|OverflowError|MemoryError|OSError): ([^\n]+)/g)];
  if(pyMatches.length)return pyMatches.at(-1)[1];
  const errMatch=raw.match(/^Error:\s*(.+)$/m);
  return errMatch?errMatch[1]:raw;
}
function fail(text){
  status.textContent='エラー: '+extractErrorMessage(text);
  appendLog(text);
  window.probeState.errors.push(text);
  if(!window.probeState.ready)window.DraftStartup?.fail();
}
function bindWorker(){
  const runtime=worker;
  runtime.onerror=event=>{
    if(runtime!==worker)return;
    event.preventDefault();
    rejectPendingDeskew('処理エンジンが停止しました。');
    pendingBridgeModel=null;window.DraftBridgeProposals?.reset(editor);
    window.DraftInspect?.cancelDiff?.(editor,{keepBusy:true});
    window.DraftInspect?.cancelRectClosure?.(editor,{keepBusy:true});
    window.DraftInspect?.cancelDenseBranches?.(editor,{keepBusy:true});
    window.DraftPartialRepair?.cancel?.(editor,{keepBusy:true});
    editor.hasFullAiMaps=false;editor.fullAiMapsPreset=null;editor.fullAiMapsOcrSig='';
    editor.pendingTexts=null;window.DraftJapaneseOcr?.cancel();
    window.DraftRuntime.failed=true;
    DraftHistory.abort(editor);
    editor.comparing=false;editor.pendingMove=null;editor.pendingPreview=null;editor.drag=null;
    if(window.DraftSession){DraftSession.switching=null;DraftSession.pendingWorkspace=null;DraftSession.pending=null;}
    fail(event.message);
    setBusy(true);
    status.textContent+=' 編集データを保存できます。「処理を再起動」で復旧してください。';
  };
  runtime.onmessage=async({data})=>{
    if(runtime!==worker)return;
    if(data.kind==='startup')window.DraftStartup?.stage(data.phase);
    if(data.kind==='deskewed'){
      const entry=pendingDeskew.get(data.requestId);
      if(entry){pendingDeskew.delete(data.requestId);if(data.error)entry.reject(Error(data.error));else entry.resolve(data);}
      return;
    }
    if(data.kind==='bridgeProposals'){
      const model=pendingBridgeModel;pendingBridgeModel=null;
      window.DraftBridgeProposals?.receive(editor,data,model);
      return;
    }
    if(data.kind==='diffInspect'){
      window.DraftInspect?.receiveDiff?.(editor,data);
      return;
    }
    if(data.kind==='rectClosure'){
      window.DraftInspect?.receiveRectClosure?.(editor,data);
      return;
    }
    if(data.kind==='denseBranches'){
      window.DraftInspect?.receiveDenseBranches?.(editor,data);
      return;
    }
    if(data.kind==='log')appendLog(data.text);
    if(data.kind==='progress')status.textContent=data.text;
    if(data.kind==='preview'){DraftWorkflow.showPreview(editor,data.response,data.label);status.textContent='編集を反映しています…';}
    if(data.kind==='error'){
      nextMetadata=null;lastDeskewStatusNote='';
      if(window.DraftSession){DraftSession.pending=null;DraftSession.switching=null;DraftSession.pendingWorkspace=null;}
      DraftHistory.abort(editor);
      fail(data.text);
      if(!window.probeState.ready){window.DraftRuntime.failed=true;setBusy(true);}
    }
    if(data.kind==='editError'){
      const failedKind=editor.lastRequest?.kind;
      editor.pendingTexts=null;
      pendingProject=null;editor.lastRequest=null;editor.pendingRotationMeta=null;editor.pendingMove=null;
      if(window.DraftSession){DraftSession.switching=null;DraftSession.pendingWorkspace=null;}
      DraftHistory.abort(editor);
      fail(data.text);
      if(failedKind==='partialRepair'||failedKind==='partialRepairApply'||failedKind==='partialRepairApplyAll'){
        window.DraftPartialRepair?.onError(editor,extractErrorMessage(data.text),failedKind);
      }
      setBusy(false);
      editor.draw();
    }
    if(data.kind==='edited'){
      const editLabel=editor.lastRequest?DraftCommandLabel(editor.lastRequest):'編集';
      if(data.response.partialRepair&&!data.response.partialRepair.changed){
        DraftHistory.abort(editor);editor.lastRequest=null;setBusy(false);
        window.DraftPartialRepair?.receive(editor,data.response.partialRepair);
        editor.draw();return;
      }
      if(recovering){
        recovering=false;pendingProject=null;editor.revision=data.response.revision;
        window.DraftRuntime.failed=false;window.probeState.ready=true;setBusy(false);
        status.textContent='処理を再起動しました。直前の図面を維持して再開できます。';
        return;
      }
      if(data.restored&&pendingProject){
        const p=pendingProject;pendingProject=null;
        document.getElementById('dpi').value=p.dpi;
        editor.setDocument({...p,paths:data.response.paths},{
          background:p.background,dpi:p.dpi,name:p.name,dirty:false,calibration:p.calibration,
          baselineLabel:p.baselinePaths?(p.baselineLabel||'保存した比較基準'):'編集データの読込時',
          baselinePaths:data.response.baselinePaths,protection:p.protection,
          backgroundTurns:p.backgroundTurns??0,baselineTurns:p.baselinePaths?(p.baselineTurns??0):0,
          backgroundTransform:p.backgroundTransform,baselineTransform:p.baselinePaths?p.baselineTransform:null,
          sourceSize:(p.backgroundTransform||(p.baselinePaths&&p.baselineTransform))?(p.sourceSize??null):null
        });
        input.value='';document.getElementById('pageCount').textContent='';
        window.DraftSession?.restored(editor);
        window.DraftLayout?.switchPane('edit');
      }else{
        editor.acceptEdit(data.response);
        if(data.response.regionStats)window.probeState.lastRegionStats=data.response.regionStats;
      }
      setBusy(false);
      lastDeskewStatusNote='';
      status.textContent=editLabel+'を反映しました。';
      if(data.response.partialRepair){
        window.DraftPartialRepair?.receive(editor,data.response.partialRepair);
      }
    }
    if(data.kind==='ready'){
      await DraftSettings.ready;
      if(runtime!==worker)return;
      if(recovering&&editor.doc){worker.postMessage({kind:'restore',paths:editor.doc.paths});return;}
      recovering=false;window.DraftRuntime.failed=false;window.probeState.ready=true;
      window.DraftStartup?.finish();
      setBusy(false);
      if(!window.probeState.errors.length)status.textContent=editor.doc?(lastDeskewStatusNote?`準備完了（${lastDeskewStatusNote}）`:'準備完了'):'図面を開いてください';
    }
    if(data.kind==='result'&&!recovering){
      const r=data.result;
      const meta=nextMetadata||{name:'test-drawing',dpi:300,dirty:false};nextMetadata=null;
      let texts=meta.texts||[];
      if(meta.postRotate&&texts.length){
        const [c,s,tx,ty]=meta.postRotate.matrix,ang=meta.postRotate.angleDeg;
        texts=texts.map(t=>({...t,x:c*t.x-s*t.y+tx,y:s*t.x+c*t.y+ty,angle:t.angle+ang}));
      }
      r.texts=texts;
      if(meta.note)r.summary=meta.note+'\n'+r.summary;
      const ds=r.stats?.deskew;
      if(ds?.status==='deferred')lastDeskewStatusNote='自動傾き補正を見送り：'+(ds.reasonJa||ds.reason);
      else if(ds?.status==='off')lastDeskewStatusNote='傾き補正：補正なし';
      else if(ds?.status==='two_point_prerotate')lastDeskewStatusNote=`2点水平（変換前画像回転） ${Number(ds.angle)>=0?'+':''}${Number(ds.angle).toFixed(2)}°`;
      else if(ds?.status==='two_point_postrotate')lastDeskewStatusNote=`2点水平（大判・トレース後座標回転） ${Number(ds.angle)>=0?'+':''}${Number(ds.angle).toFixed(2)}°`;
      else if(ds?.status==='applied'&&Math.abs(Number(ds.angle)||0)>=1e-3)lastDeskewStatusNote=`自動傾き補正 ${Number(ds.angle)>=0?'+':''}${Number(ds.angle).toFixed(2)}°`;
      else lastDeskewStatusNote='';
      window.probeState.results.push({summary:r.summary,width:r.width,height:r.height,stats:r.stats,input_sha256:r.input_sha256,stages:r.stages,paths:r.paths,trace:r.trace?(r.trace.approximations?r.trace:{angle:r.trace.angle}):undefined});
      if(window.probeState.results.length>2)window.probeState.results.shift();
      document.getElementById('summary').textContent=r.summary;
      if(r.versions)appendLog(JSON.stringify(r.versions,null,2));
      document.getElementById('dpi').value=meta.dpi;
      editor.setDocument(r,{...meta,backgroundTransform:r.backgroundTransform||null,sourceSize:meta.postRotate?[meta.postRotate.origW,meta.postRotate.origH]:null,background:meta.originalBackground||(r.trace?.gray_png?'data:image/png;base64,'+r.trace.gray_png:null)});
      editor.hasFullAiMaps=!!r.hasFullAiMaps&&!r.backgroundTransform&&(editor.backgroundTurns||0)===0;
      editor.fullAiMapsPreset=editor.hasFullAiMaps?(meta.drawingMode||'standard'):null;
      editor.fullAiMapsOcrSig=editor.hasFullAiMaps?(window.DraftPartialRepair?.ocrSignature?.(editor,[0,0,editor.doc.width,editor.doc.height])||''):'';
      window.DraftSession?.converted(editor,meta.totalPages||null);
      window.DraftLayout?.switchPane('edit');
    }
  };
}
window.DraftRuntime={
  failed:false,
  restart(){
    conversionToken++;
    rejectPendingDeskew('処理を再起動しました。');
    pendingBridgeModel=null;window.DraftBridgeProposals?.reset(editor);
    window.DraftInspect?.cancelDiff?.(editor,{keepBusy:true});
    window.DraftInspect?.cancelRectClosure?.(editor,{keepBusy:true});
    window.DraftInspect?.cancelDenseBranches?.(editor,{keepBusy:true});
    window.DraftPartialRepair?.cancel?.(editor,{keepBusy:true});
    window.DraftPartialRepair?.clearLocalAiCache?.();
    editor.hasFullAiMaps=false;editor.fullAiMapsPreset=null;editor.fullAiMapsOcrSig='';
    window.DraftPreprocessMl?.cancel();
    window.DraftJapaneseOcr?.cancel();editor.pendingTexts=null;
    window.cancelPdfRead?.();window.cancelTiffRead?.();
    worker.terminate();
    recovering=!!editor.doc;pendingProject=null;nextMetadata=null;lastDeskewStatusNote='';
    if(window.DraftSession){DraftSession.pending=null;DraftSession.switching=null;DraftSession.pendingWorkspace=null;}
    DraftHistory.abort(editor);
    editor.lastRequest=null;editor.comparing=false;editor.pendingRotationMeta=null;editor.pendingMove=null;editor.pendingPreview=null;editor.drag=null;editor.trimDraft=null;editor.stopBrush();
    window.probeState.ready=false;window.probeState.errors=[];
    setBusy(true);
    status.textContent='処理を再起動しています。図面の保存は引き続き使えます。';
    worker=new Worker(workerUrl);bindWorker();
  }
};
bindWorker();
function allowReplace(targetPage=null){
  const currentDirty=!!editor.dirty;
  const targetDirty=!!(targetPage&&targetPage.id!==window.DraftSession?.current&&targetPage.dirty);
  if(!currentDirty&&!targetDirty)return true;
  if(targetDirty){
    const name=targetPage.project?.name||'別ページ';
    return confirm(`「${name}」に未保存の編集データがあります。保存せずに置き換えますか？`);
  }
  return confirm('未保存の編集データがあります。保存せずに現在の作業を置き換えますか？');
}
async function convertSelected(eventOrOptions=null){
  let existingSourceId=null,requestedPage=null,fromInput=false;
  if(typeof eventOrOptions==='string'){existingSourceId=eventOrOptions;}
  else if(eventOrOptions&&typeof eventOrOptions==='object'&&!(eventOrOptions instanceof Event)){
    existingSourceId=eventOrOptions.sourceId||null;
    requestedPage=eventOrOptions.page??null;
    fromInput=!!eventOrOptions.fromInput;
  }
  const currentPage=window.DraftSession?.pages.find(p=>p.id===DraftSession.current);
  const tpTarget=(!existingSourceId&&!fromInput)?window.DraftTwoPointDeskew?.target:null;
  if(tpTarget?.sourceId)existingSourceId=tpTarget.sourceId;
  const pickedFile=existingSourceId?window.DraftSession?.sources.get(existingSourceId)?.file:(tpTarget?.file||input.files[0]);
  const file=pickedFile||window.DraftSession?.sources.get(currentPage?.sourceId)?.file;
  if(!existingSourceId&&!input.files[0]&&file)existingSourceId=currentPage?.sourceId||null;
  if(!file||editor.busy)return;
  const isPdf=file.name.toLowerCase().endsWith('.pdf')||file.type==='application/pdf',isTiff=isDraftTiff(file);
  const page=isPdf||isTiff?(requestedPage!=null?requestedPage:fromInput?1:Number(document.getElementById('pdfPage').value)):1;
  const sourceId=existingSourceId&&window.DraftSession?.sources.has(existingSourceId)?existingSourceId:file.name+'|'+file.size+'|'+file.lastModified;
  const collision=window.DraftSession?.pages.find(p=>p.sourceId===sourceId&&p.page===page)||null;
  if(!allowReplace(collision)){
    if(fromInput)input.value='';
    return;
  }
  const deskewModeRaw=document.getElementById('deskewMode')?.value||'auto';
  const deskewMode=['off','twoPoint'].includes(deskewModeRaw)?deskewModeRaw:'auto';
  if(deskewMode==='twoPoint'&&!window.DraftTwoPointDeskew?.getFor(file,page)){
    status.textContent='「原図で2点を指定」から水平の基準にする2点を指定してください（自動補正／補正なしへ切替えて変換することもできます）。';
    return;
  }
  if(isPdf||isTiff)document.getElementById('pdfPage').value=page;
  const token=++conversionToken;
  setBusy(true);window.probeState.errors=[];window.probeState.ready=false;lastDeskewStatusNote='';
  let canvas=null,tracing=null;
  try{
    window.DraftSession?.beforeConvert(file,page,existingSourceId);
    document.getElementById('pdfVectorWarning').textContent='';
    const drawingMode=(document.getElementById('drawingMode')?.value==='handdrawn')?'handdrawn':'standard';
    if(isPdf){status.textContent='PDFを読み込んでいます…';canvas=await window.renderLocalPdf(file,page,Number(document.getElementById('pdfDpi').value),{mode:document.getElementById('pdfInputMode').value,handdrawn:drawingMode==='handdrawn',scanAssist:true});}
    else if(isTiff){status.textContent='TIFFを読み込んでいます…';canvas=await renderLocalTiff(file,page,{grayOnly:true});}
    else{
      document.getElementById('pageCount').textContent='';
      const bitmap=await createImageBitmap(file);
      if(bitmap.width>20000||bitmap.height>20000||bitmap.width*bitmap.height>24000000){bitmap.close();throw Error('縦横2万px以下・2400万画素以下でお試しください。');}
      canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0);bitmap.close();
    }
    if(token!==conversionToken)return;
    tracing=canvas.draftTraceCanvas||canvas;
    const dpi=canvas.draftDpi||(isPdf?300:Number(document.getElementById('dpi').value));
    if(!Number.isFinite(dpi)||dpi<1||dpi>9600)throw Error('出力解像度は1〜9600dpiで指定してください。');
    let texts=canvas.draftTexts||[],deskewAngle=0,deskewInfo=null,deskewHandled=false,postRotatePlan=null;
    const noiseValue=drawingMode==='handdrawn'?1.25:1.0;
    const useAiPreprocess=!canvas.draftPaths;
    if((document.getElementById('textMode').value==='auto'&&!texts.length)||useAiPreprocess){
      if(canvas.draftGrayPixels){const tmp=document.createElement('canvas');tmp.width=canvas.width;tmp.height=canvas.height;const ctx=tmp.getContext('2d'),data=ctx.createImageData(tmp.width,tmp.height),gray=new Uint8Array(canvas.draftGrayPixels);for(let i=0;i<gray.length;i++){data.data[i*4]=data.data[i*4+1]=data.data[i*4+2]=gray[i];data.data[i*4+3]=255;}ctx.putImageData(data,0,0);for(const key of ['draftDpi','draftTotalPages','draftImportNote','draftNativePaths'])if(canvas[key]!==undefined)tmp[key]=canvas[key];canvas=tmp;tracing=canvas;}
      if(!canvas.draftPaths&&!canvas.draftNativePaths){
        deskewHandled=true;
        if(deskewMode==='off'){
          deskewAngle=0;
          deskewInfo={angle:0,candidateAngle:0,status:'off',reason:'user_off',reasonJa:'「補正なし」設定のため自動傾き補正を行いませんでした',independentLines:0,clippedPixels:0};
          appendLog('[傾き補正] 補正なし（設定により自動傾き補正をスキップ）');
        }else if(deskewMode==='twoPoint'){
          const tp=DraftTwoPointDeskew.resolveForCanvas(file,page,canvas.width,canvas.height);
          if(!tp)throw Error('原図の2点指定が見つかりません。もう一度指定してください。');
          if(Math.abs(tp.cvAngle)<1e-3){
            deskewAngle=0;
            deskewInfo={angle:0,candidateAngle:0,status:'level',reason:'two_point_level',reasonJa:'指定した2点はすでに水平です',independentLines:2,clippedPixels:0};
            appendLog('[傾き補正] 2点水平指定：すでに水平（0.00°）のため回転なし');
          }else if(tp.fitsPreRotate){
            const origW=canvas.width,origH=canvas.height;
            deskewInfo=await deskewCanvasInWorker(canvas,dpi,noiseValue,token,{explicitAngle:tp.cvAngle,expandCanvas:true});
            if(token!==conversionToken)return;
            deskewAngle=deskewInfo.angle;
            tracing=canvas;
            appendLog(`[傾き補正] 2点水平指定（変換前画像回転） ${deskewAngle>=0?'+':''}${deskewAngle.toFixed(2)}°（${origW}×${origH} → ${canvas.width}×${canvas.height}px・四隅保持）`);
          }else{
            postRotatePlan=DraftRotation.computePostRotatePlan(canvas.width,canvas.height,tp.c,tp.s);
            deskewAngle=0;
            deskewInfo={
              angle:tp.cvAngle,candidateAngle:tp.cvAngle,status:'two_point_postrotate',reason:'two_point_postrotate',
              reasonJa:`展開後 ${postRotatePlan.width}×${postRotatePlan.height}px が4000万画素上限を超えるため、原寸 ${canvas.width}×${canvas.height}px でトレース後に論理座標を回転しました（変換前の画像回転とは処理経路が異なります）`,
              independentLines:2,clippedPixels:0
            };
            appendLog(`[傾き補正] 2点水平指定（大判・トレース後座標回転） ${tp.cvAngle>=0?'+':''}${tp.cvAngle.toFixed(2)}°（原寸 ${canvas.width}×${canvas.height} でトレース後に論理座標 ${postRotatePlan.width}×${postRotatePlan.height} へ剛体回転）`);
          }
        }else{
          deskewInfo=await deskewCanvasInWorker(canvas,dpi,noiseValue,token);
          if(token!==conversionToken)return;
          deskewAngle=deskewInfo.angle;
          if(deskewInfo.status==='applied'){
            appendLog(`[傾き補正] 自動適用 ${deskewAngle>=0?'+':''}${deskewAngle.toFixed(2)}°（独立基準線 ${deskewInfo.independentLines}本）`);
          }else if(deskewInfo.status==='deferred'){
            const cand=deskewInfo.candidateAngle;
            appendLog(`[傾き補正] 見送り（候補 ${cand>=0?'+':''}${cand.toFixed(2)}°）：${deskewInfo.reasonJa}`);
          }else{
            appendLog(`[傾き補正] 回転なし（${deskewInfo.reasonJa||'水平'}）`);
          }
        }
      }else if(deskewMode==='twoPoint'){
        appendLog('[傾き補正] ベクター／混在PDFの元座標を維持するため2点水平指定は適用しませんでした');
      }
      if(document.getElementById('textMode').value==='auto'&&!texts.length){
        const includeVertical=!!document.getElementById('includeVerticalOcr')?.checked;
        texts=await DraftJapaneseOcr.recognize(canvas,{includeVertical,progress:message=>{if(token===conversionToken)status.textContent=message;},cancelled:()=>token!==conversionToken});
        if(token!==conversionToken)return;
      }
    }
    if(texts.length){
      if(canvas.draftPaths)canvas.draftPaths=DraftTexts.removeOutlines(canvas.draftPaths,texts);
      if(canvas.draftNativePaths)canvas.draftNativePaths=DraftTexts.removeOutlines(canvas.draftNativePaths,texts);
      tracing=DraftJapaneseOcr.eraseRecognized(tracing,texts);
    }
    let aiGrayBuffer=null,aiInkProbBuffer=null,aiJuncBuffer=null,aiCurveBuffer=null,aiSemanticBuffer=null,aiUpstreamOptions=null,aiNote=null,aiRepair={};
    const scanAssist=!!canvas.draftScanGray && tracing===canvas && !deskewAngle && !postRotatePlan && !texts.length;
    if(useAiPreprocess&&window.DraftPreprocessMl){
      const wAi=canvas.width,hAi=canvas.height;
      let srcGray;
      if(scanAssist){
        srcGray=canvas.draftScanGray;
        delete canvas.draftScanGray;
      }else if(tracing.draftGrayPixels){
        srcGray=new Uint8Array(tracing.draftGrayPixels);
      }else{
        const rgba=tracing.getContext('2d').getImageData(0,0,wAi,hAi).data;
        srcGray=new Uint8Array(wAi*hAi);
        for(let i=0,p=0;i<srcGray.length;i++,p+=4)srcGray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
      }
      const aiRes=await DraftPreprocessMl.restoreGray(srcGray,wAi,hAi,{
        preset:drawingMode,
        progress:message=>{if(token===conversionToken)status.textContent=message;},
        cancelled:()=>token!==conversionToken
      });
      if(token!==conversionToken||!aiRes)return;
      aiGrayBuffer=aiRes.grayU8.buffer;
      aiInkProbBuffer=(!aiRes.localRepairOptions&&aiRes.inkProbU8)?aiRes.inkProbU8.buffer:null;
      aiJuncBuffer=aiRes.juncU8?aiRes.juncU8.buffer:null;
      aiCurveBuffer=aiRes.curveU8?aiRes.curveU8.buffer:null;
      aiSemanticBuffer=aiRes.semanticU8?aiRes.semanticU8.buffer:null;
      aiUpstreamOptions=aiRes.upstreamOptions||window.DraftPreprocessMlModel?.metadata?.upstream||null;
      if(aiRes.localRepairOptions)aiRepair={aiInkBytes:aiRes.inkU8.buffer,aiSkelBytes:aiRes.skelU8.buffer,aiOriginalBytes:aiRes.normalizedOriginalU8.buffer,aiLocalRepairOptions:aiRes.localRepairOptions};
      else aiRepair={aiOriginalBytes:(aiRes.normalizedOriginalU8||srcGray).buffer};
      const modePrefix=drawingMode==='handdrawn'?'高精度変換［手書き・古い図面］':'高精度変換';
      aiNote=`${modePrefix}（${aiRes.modelName||'CADLineUNet v5.2 (4-head ONNX)'}）適用：${aiRes.elapsedMs}ms（${aiRes.tilesTotal}タイル中 空${aiRes.tilesSkipped}スキップ）`;
    }
    const mergedNote=[canvas.draftImportNote,aiNote].filter(Boolean).join(' / ')||undefined;
    nextMetadata={name:file.name.replace(/\.[^.]+$/,'')+(isPdf||isTiff?'_p'+page:''),dpi,dirty:true,note:mergedNote,totalPages:canvas.draftTotalPages||null,texts,drawingMode,postRotate:postRotatePlan,originalBackground:(texts.length||aiGrayBuffer||postRotatePlan)?canvas.toDataURL('image/png'):null};
    status.textContent='変換中…';
    if(canvas.draftPaths){
      const background=canvas.toDataURL('image/png');
      worker.postMessage({kind:'import',paths:canvas.draftPaths,width:canvas.width,height:canvas.height,background,summary:canvas.draftSummary});
      return;
    }
    const channels=aiGrayBuffer?1:(tracing.draftGrayPixels?1:4);
    const pixels=aiGrayBuffer||tracing.draftGrayPixels||tracing.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data.buffer;
    const diagnostics=!!window.probeState.enableDiagnostics;
    const ocrTextBoxes=texts.map(t=>{const b=DraftTexts.bounds(t);return {x0:b[0],y0:b[1],x1:b[2],y1:b[3],height:t.height};});
    const transfers=[pixels];
    if(aiInkProbBuffer)transfers.push(aiInkProbBuffer);
    if(aiJuncBuffer)transfers.push(aiJuncBuffer);
    if(aiCurveBuffer)transfers.push(aiCurveBuffer);
    if(aiSemanticBuffer)transfers.push(aiSemanticBuffer);
    for(const key of ['aiInkBytes','aiSkelBytes','aiOriginalBytes'])if(aiRepair[key])transfers.push(aiRepair[key]);
    worker.postMessage({
      kind:'image',width:canvas.width,height:canvas.height,pixels,channels,dpi,diagnostics,
      noise:noiseValue,
      drawingMode,
      aiPreprocessed:!!aiGrayBuffer,
      scanAssist,
      aiInkProbBytes:aiInkProbBuffer,
      aiJuncBytes:aiJuncBuffer,
      aiCurveBytes:aiCurveBuffer,
      aiSemanticBytes:aiSemanticBuffer,
      aiUpstreamOptions,
      ...aiRepair,
      textAligned:texts.length>0||Math.abs(deskewAngle)>=1e-3||!!aiGrayBuffer,
      deskewMode,
      deskewHandled,
      preDeskewedAngle:deskewAngle,
      preDeskewInfo:deskewInfo,
      postRotate:postRotatePlan,
      ocrTextBoxes,
      enableWhitebandGuard:!!window.probeState?.enableWhitebandGuard,
      whitebandGuardTestOpts:window.probeState?.whitebandGuardTestOpts||null,
      ...(canvas.draftNativePaths?{nativePaths:canvas.draftNativePaths,background:canvas.toDataURL('image/png')}:{})
    },transfers);
  }catch(error){
    if(token!==conversionToken)return;
    nextMetadata=null;
    if(window.DraftSession)DraftSession.pending=null;
    window.probeState.ready=true;
    fail(String(error));
    setBusy(false);
  }finally{
    if(tracing&&tracing!==canvas&&'width' in tracing)tracing.width=tracing.height=0;
    if(canvas&&'width' in canvas&&canvas instanceof HTMLCanvasElement)canvas.width=canvas.height=0;
  }
}
function onDrawingFileSelected(){
  if(editor.busy)return;
  window.DraftTwoPointDeskew?.clear();
  const deskewMode=document.getElementById('deskewMode')?.value||'auto';
  if(editor.doc){
    if(input.files[0]){
      if(deskewMode==='twoPoint'){
        document.getElementById('pdfPage').value=1;
        document.getElementById('pageCount').textContent='';
        status.textContent='新しい図面を選択しました。「原図で2点を指定」で水平の基準線を選んでから「変換」を押してください。';
        editor.update();
        return;
      }
      convertSelected({fromInput:true});
    }
    return;
  }
  document.getElementById('pdfPage').value=1;
  document.getElementById('pageCount').textContent='';
  status.textContent=input.files[0]?(deskewMode==='twoPoint'?'「原図で2点を指定」で2点を選び、「変換」を押してください。':'図面タイプを選び、「変換」を押してください。'):'図面ファイルを選択してください。';
  editor.update();
}
input.onchange=onDrawingFileSelected;
convertButton.onclick=()=>convertSelected();
window.convertDraftSessionSource=(sourceId,page=null)=>convertSelected({sourceId,page});
for(const id of ['delete','merge','mergeArcs','mergeEllipse','align','linearize','corner','horizontal','vertical','rotateCW','rotateCCW','levelDrawing','undo','redo'])document.getElementById(id).onclick=()=>editor.edit(id);
document.getElementById('mode').onchange=e=>editor.setMode(e.target.value);
document.getElementById('fit').onclick=()=>editor.fit();document.getElementById('zoomIn').onclick=()=>editor.zoom(1.5);document.getElementById('zoomOut').onclick=()=>editor.zoom(1/1.5);
for(const id of ['showOriginal','opacity'])document.getElementById(id).oninput=()=>editor.draw();
document.getElementById('dpi').oninput=()=>{
  const v=Number(document.getElementById('dpi').value);
  if(Number.isFinite(v)&&v>=1&&v<=9600)editor.dpi=v;
  if(editor.doc){editor.dirty=true;editor.editSeq=(editor.editSeq||0)+1;}
  editor.update();
};
function basename(){return(editor.name||'drawing').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,120);}
for(const[id,kind]of[['exportDxf','dxf'],['exportPdf','pdf']])document.getElementById(id).onclick=async()=>{
  try{
    if(!editor.doc)return;
    if(kind==='pdf'&&editor.doc.texts?.length&&!window.DraftPdfTextFont){
      status.textContent='PDF用日本語フォントを読み込んでいます…';
      await DraftExport.ensurePdfFont();
    }
    const dxfOpts=kind==='dxf'?{layerMode:document.getElementById('dxfLayerMode')?.value||'ai'}:undefined;
    DraftExport.download(DraftExport[kind](editor.doc,Number(document.getElementById('dpi').value),editor.calibration?.mmPerPixel,dxfOpts),basename()+'_edited.'+kind);
    status.textContent=kind.toUpperCase()+'のダウンロードを開始しました。作業再開には編集データも保存してください。';
  }catch(error){fail(String(error));}
};
document.getElementById('saveProject').onclick=()=>{
  try{
    const p=editor.project();
    if(!Number.isFinite(p.dpi)||p.dpi<1||p.dpi>9600)throw Error('解像度が不正です。');
    DraftExport.download(new Blob([JSON.stringify(p)],{type:'application/json'}),basename()+'.d2d.json');
    editor.saveRequested=true;editor.dirty=false;editor.update();
    status.textContent='編集データのダウンロードを開始しました。保存先を確認してください。';
  }catch(error){fail(String(error));}
};
function restoreProjectData(p){
  if(p.format!=='draft-to-dxf-project'||p.version!==1)throw Error('対応していない編集データです。');
  p=DraftPaths.project(p);
  p.calibration=DraftMeasure.validate(p.calibration);
  p.protection=DraftWorkflow.validate(p.protection);
  for(const key of ['backgroundTurns','baselineTurns'])if(p[key]!==undefined&&(!Number.isInteger(p[key])||p[key]<0||p[key]>3))throw Error('図面の回転状態が不正です。');
  for(const key of ['backgroundTransform','baselineTransform'])DraftRotation.validateMatrix(p[key]);
  if(p.baselineLabel!==undefined&&(typeof p.baselineLabel!=='string'||p.baselineLabel.length>100))throw Error('比較基準の名前が不正です。');
  if(!Number.isFinite(p.dpi)||p.dpi<1||p.dpi>9600)throw Error('解像度が不正です。');
  if(typeof p.name!=='string'||p.name.length>1000)throw Error('図面名が不正です。');
  if(p.background!==null&&p.background!==undefined&&!(typeof p.background==='string'&&/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.background)))throw Error('下絵が不正です。');
  DraftRotation.validateProjectDimensions(p,'画像寸法が不正です。');
  pendingProject=p;
  worker.postMessage({kind:'restore',paths:p.paths,baselinePaths:p.baselinePaths});
}
window.restoreDraftProject=p=>{
  if(editor.busy||!allowReplace())return;
  try{window.DraftSession?.store();}catch(_){}
  setBusy(true);
  try{restoreProjectData(p);}
  catch(error){pendingProject=null;fail(String(error));setBusy(false);}
};
window.openDraftSessionPage=p=>{
  if(editor.busy)return;
  setBusy(true);
  try{restoreProjectData(p);}
  catch(error){
    pendingProject=null;
    if(window.DraftSession){DraftSession.switching=null;DraftSession.pendingWorkspace=null;}
    fail(String(error));setBusy(false);
  }
};
document.getElementById('openProject').onchange=async event=>{
  const file=event.target.files[0];
  if(!file||editor.busy)return;
  if(!allowReplace()){event.target.value='';return;}
  try{window.DraftSession?.store();}catch(_){}
  setBusy(true);
  try{
    if(file.size>80*1024*1024)throw Error('編集データは80MB以下で指定してください。');
    restoreProjectData(JSON.parse(await file.text()));
  }catch(error){pendingProject=null;fail(String(error));setBusy(false);}
  finally{event.target.value='';}
};
DraftBackup.init(editor);
DraftWorkbench.init(editor);
DraftSession.init(editor);
window.DraftTwoPointDeskew?.init();
DraftSettings.ready.then(()=>window.DraftTwoPointDeskew?.updateUi());
window.DraftTextTools?.init(editor);
window.DraftBridgeProposals?.init(editor);

// Full-canvas drag-and-drop file loading (PDF / images / .d2d.json / .d2dw.json).
(() => {
  const wrap=document.getElementById('canvasWrap'),overlay=document.getElementById('dropOverlay');
  if(!wrap)return;
  const hasFiles=ev=>Array.from(ev.dataTransfer?.types||[]).includes('Files');
  const setOver=active=>{
    wrap.classList.toggle('is-dragover',active);
    if(overlay)overlay.hidden=!active;
  };
  let dragDepth=0;
  window.addEventListener('dragover',ev=>{if(hasFiles(ev))ev.preventDefault();});
  window.addEventListener('drop',ev=>{if(hasFiles(ev))ev.preventDefault();});
  wrap.addEventListener('dragenter',ev=>{
    if(!hasFiles(ev))return;
    ev.preventDefault();
    dragDepth++;
    setOver(true);
  });
  wrap.addEventListener('dragover',ev=>{
    if(!hasFiles(ev))return;
    ev.preventDefault();
    if(ev.dataTransfer)ev.dataTransfer.dropEffect='copy';
  });
  wrap.addEventListener('dragleave',ev=>{
    if(!hasFiles(ev))return;
    dragDepth=Math.max(0,dragDepth-1);
    if(dragDepth===0)setOver(false);
  });
  wrap.addEventListener('drop',ev=>{
    if(!hasFiles(ev))return;
    ev.preventDefault();
    dragDepth=0;
    setOver(false);
    const file=ev.dataTransfer?.files?.[0];
    if(!file)return;
    if(editor.busy||!window.probeState.ready){
      status.textContent='処理中または準備中です。完了してからファイルをドロップしてください。';
      return;
    }
    const lower=file.name.toLowerCase();
    const feedInput=(targetId,f)=>{
      const node=document.getElementById(targetId);
      if(!node)return false;
      const dt=new DataTransfer();
      dt.items.add(f);
      node.files=dt.files;
      node.dispatchEvent(new Event('change',{bubbles:true}));
      return true;
    };
    if(lower.endsWith('.d2dw.json')){
      feedInput('openWorkspace',file);
    }else if(lower.endsWith('.d2d.json')||lower.endsWith('.json')){
      feedInput('openProject',file);
    }else if(/\.(pdf|png|jpe?g|tiff?)$/i.test(lower)||/^(application\/pdf|image\/(png|jpeg|tiff|x-tiff))$/i.test(file.type)){
      const dt=new DataTransfer();
      dt.items.add(file);
      input.files=dt.files;
      onDrawingFileSelected();
    }else{
      status.textContent='未対応のファイル形式です（PDF / PNG / JPEG / TIFF / .d2d.json / .d2dw.json に対応）。';
    }
  });
})();
