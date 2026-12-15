// Read-only review candidates. No geometry is removed or changed by a scan.
window.DraftInspect={
  labels:{rectClosure:'閉じる直角輪郭',denseBranch:'太線・密集部の余分な枝',short:'短い線',duplicate:'完全重複',overlap:'部分重複',isolated:'孤立した短い線',gap:'端点の隙間',junction:'線の途中への接続不足'},
  diffMeta:{
    missing_in_vector:{label:'原図のみ',shortTag:'赤',color:'#dc2626',fill:'rgba(220,38,38,0.14)',desc:'原図に連続した線跡がありますが、変換後の線が見当たりません。'},
    extra_in_vector:{label:'変換後のみ',shortTag:'青',color:'#2563eb',fill:'rgba(37,99,235,0.14)',desc:'変換後の線に対応する線跡が原図に見当たりません。'},
    connection_suspect:{label:'接続疑い',shortTag:'橙',color:'#ea580c',fill:'rgba(234,88,12,0.16)',desc:'線の端点付近に隙間・接続不足の疑いがあります。'}
  },
  _diffReqId:0,
  _diffJob:null,
  _rcReqId:0,
  _rcJob:null,
  _dbReqId:0,
  _dbJob:null,
  criteriaIds:['shortThreshold','gapThreshold','inspectRectClosure','inspectDenseBranches','inspectGaps','inspectOverlap','overlapTolerance','inspectIsolated','isolationDistance','inspectJunctions','inspectContinuity'],
  criteriaSignature(){
    return this.criteriaIds.map(id=>{const n=document.getElementById(id);return n?(n.type==='checkbox'?String(!!n.checked):String(n.value)):'';}).join('|');
  },
  init(e){
    document.getElementById('trimOverlap').textContent='重複区間を削除';
    e.inspection=null;
    e.diffInspection=null;
    document.getElementById('scanCandidates').onclick=()=>this.scan(e);
    document.getElementById('applyCadProposal').onclick=()=>{
      const result=e.inspection,item=result?.items[result.index];
      if(e.busy||!e.doc||e.mode!=='select'||!result?.cadReviewScanned||!item||item.blocked)return;
      if(result.cadSig!==this.diffDocSignature(e)||result.scanId!==this._dbReqId){
        this.reset(e,'図面が変わりました。復元案を再検出してください。');
        e.update();e.draw();return;
      }
      e.send({kind:'edit',action:'applyCadProposal',revision:e.revision,scanId:result.scanId,
        candidateIndex:result.index,label:item.subkind==='main_gap'?'主線の接続':item.subkind==='hole_row'?'穴列の円の復元':'交差部の枝の削除'});
    };
    document.getElementById('scanLocalCad').onclick=()=>{
      if(e.busy||!e.doc||!e.background)return;
      if(e.mode==='cadScope'){e.setMode('select');return;}
      this.reset(e);
      e.setMode('cadScope');
    };
    document.getElementById('scanCadReview').onclick=()=>{
      if(e.busy||!e.doc||!e.background)return;
      if(e.inspection?.cadReviewScanned){
        this.reset(e);
        document.getElementById('status').textContent='復元案の表示を閉じました。';
        e.update();e.draw();return;
      }
      e.setMode('select');
      e.selected.clear();e.anchors.clear();
      this.scanDenseBranches(e,null,{cadReview:true});
    };
    document.getElementById('candidateList').onchange=ev=>this.focus(e,Number(ev.target.value));
    for(const [id,delta] of [['previousCandidate',-1],['nextCandidate',1]])document.getElementById(id).onclick=()=>this.focus(e,(e.inspection?.index??-1)+delta);
    const scanDiffBtn=document.getElementById('scanOriginalDiff');
    if(scanDiffBtn)scanDiffBtn.onclick=()=>this.scanDiff(e);
    const clearDiffBtn=document.getElementById('clearOriginalDiff');
    if(clearDiffBtn)clearDiffBtn.onclick=()=>{this.resetDiff(e,'原図との差分表示を閉じました。');e.update();e.draw();};
    const diffFilter=document.getElementById('diffFilter');
    if(diffFilter)diffFilter.onchange=()=>this.filterDiff(e);
    const diffList=document.getElementById('diffList');
    if(diffList)diffList.onchange=ev=>this.focusDiff(e,Number(ev.target.value));
    for(const [id,delta] of [['prevDiffCandidate',-1],['nextDiffCandidate',1]]){
      const btn=document.getElementById(id);
      if(btn)btn.onclick=()=>this.focusDiff(e,(e.diffInspection?.index??-1)+delta);
    }
    const onCriteriaChange=()=>{this.reset(e,'条件が変わりました。再検出してください。');e.update();e.draw();};
    for(const id of this.criteriaIds){
      const n=document.getElementById(id);
      if(!n)continue;
      n.onchange=onCriteriaChange;
      if(n.type!=='checkbox')n.addEventListener('input',()=>{if(e.inspection)onCriteriaChange();});
    }
    document.getElementById('candidateFilter').onchange=()=>this.filter(e);
    document.getElementById('selectCandidateBatch').onclick=()=>this.selectBatch(e);
    document.getElementById('deleteCandidateBatch').onclick=()=>this.deleteBatch(e);
    document.getElementById('trimOverlap').onclick=()=>{
      const item=e.inspection?.items[e.inspection.index];if(e.busy||item?.kind!=='overlap')return;
      e.send({kind:'edit',action:'trimLine',refs:[item.ref],first:item.interval[0],second:item.interval[1]});
    };
    document.getElementById('editCandidateArc').onclick=()=>{const item=e.inspection?.items[e.inspection.index];if(e.busy||!item)return;e.setMode('select');e.selected.add(item.ref.join(':'));e.update();e.draw();DraftWorkflow.readArc(e);window.DraftLayout?.reveal('arc',false);const button=document.getElementById('readArc');button.closest('details').open=true;button.scrollIntoView({block:'nearest'});};
    document.getElementById('moveGapEndpoint').onclick=()=>{
      const item=e.inspection?.items[e.inspection.index];if(e.busy||!['gap','junction'].includes(item?.kind)||e.doc.paths[item.ref[0]].segments[item.ref[1]].type!=='line')return;
      e.setMode('endpoint');const segment=e.doc.paths[item.ref[0]].segments[item.ref[1]];
      e.endpointDraft={ref:item.ref.slice(),endpoint:item.endpoint,segment};
      e.endpointTarget={point:item.points[0].slice(),kind:'元の端点'};e.endpointSuggestedTarget=item.points[1].slice();e.update();e.draw();
      window.DraftLayout?.reveal('endpoint',false);
      const button=document.getElementById('cancelEndpoint');button.closest('details').open=true;button.scrollIntoView({block:'nearest'});
    };
  },
  reset(e,message='候補は未検出です。'){
    this._rcReqId++;
    this._rcJob=null;
    this._dbReqId++;
    this._dbJob=null;
    const hadBatch=!!e.inspection?.batch;
    e.inspection=null;
    if(hadBatch&&e.selected){e.selected.clear();e.anchors?.clear();}
    document.getElementById('candidateList').replaceChildren();document.getElementById('candidateSummary').textContent=message;document.getElementById('candidateDetail').textContent='候補は誤りと限りません。形状を確認してから編集してください。';
  },
  scanBox(e,a,b){
    if(e.busy||!e.doc||!e.background||e.mode!=='cadScope')return;
    const scope=[Math.max(0,Math.floor(Math.min(a[0],b[0]))),Math.max(0,Math.floor(Math.min(a[1],b[1]))),
      Math.min(e.doc.width,Math.ceil(Math.max(a[0],b[0]))),Math.min(e.doc.height,Math.ceil(Math.max(a[1],b[1])))];
    if(scope[2]-scope[0]<4||scope[3]-scope[1]<4){
      document.getElementById('candidateSummary').textContent='図面内をもう少し広く囲んでください。';
      return;
    }
    e.setMode('select');
    this.scanDenseBranches(e,null,{cadReview:true,scope});
  },
  cancelRectClosure(e,{keepBusy=false}={}){
    const wasActive=!!this._rcJob;
    this._rcReqId++;
    this._rcJob=null;
    if(wasActive&&!keepBusy){
      try{window.requestDraftRectClosure?.({requestId:this._rcReqId,mode:'abort'});}catch(_){}
      if(e&&window.probeState?.ready&&!window.DraftRuntime?.failed)e.setBusy(false);
    }
    if(wasActive){
      this.reset(e,'点検候補の検出を中止しました。必要に応じて再検出してください。');
    }
  },
  cancelDenseBranches(e,{keepBusy=false}={}){
    const wasActive=!!this._dbJob;
    this._dbReqId++;
    this._dbJob=null;
    if(wasActive&&!keepBusy){
      try{window.requestDraftDenseBranches?.({requestId:this._dbReqId,mode:'abort'});}catch(_){}
      if(e&&window.probeState?.ready&&!window.DraftRuntime?.failed)e.setBusy(false);
    }
    if(wasActive){
      this.reset(e,'点検候補の検出を中止しました。必要に応じて再検出してください。');
    }
  },
  refreshAfterEdit(e){
    if(!e.inspection||!e.doc){this.reset(e,'図面を編集しました。候補を再検出してください。');return;}
    if(e.inspection.rectClosureScanned||e.inspection.denseBranchScanned||e.inspection.cadReviewScanned){
      this.reset(e,'図面を編集したため点検候補をクリアしました。再検出してください。');
      return;
    }
    const prevIndex=e.inspection.index;
    const savedSelection=new Set(e.selected);
    const savedMode=e.mode;
    const threshold=Number(document.getElementById('shortThreshold').value);
    const gap=Number(document.getElementById('gapThreshold').value),gaps=document.getElementById('inspectGaps').checked,junctions=document.getElementById('inspectJunctions').checked;
    const overlapTolerance=Number(document.getElementById('overlapTolerance').value),isolationDistance=Number(document.getElementById('isolationDistance').value);
    try{
      const next=this.collect(e.doc.paths,threshold,gaps||junctions?gap:0,{overlaps:document.getElementById('inspectOverlap').checked,overlapTolerance,isolated:document.getElementById('inspectIsolated').checked,isolationDistance,junctions,endpointGaps:gaps,continuity:document.getElementById('inspectContinuity').checked});
      next.rectClosure=0;next.buckets.rectClosure=[];
      next.denseBranch=0;next.buckets.denseBranch=[];
      next.allItems=next.items;
      e.inspection=next;
      const kind=document.getElementById('candidateFilter').value,list=document.getElementById('candidateList');
      next.items=kind==='all'?next.allItems:(next.buckets[kind]||[]);
      next.index=prevIndex>=0&&next.items.length?Math.min(prevIndex,next.items.length-1):-1;
      list.replaceChildren();
      next.items.forEach((item,i)=>list.add(new Option(`${i+1}. ${this.labels[item.kind]} (${item.length.toFixed(2)} px)`,String(i))));
      list.selectedIndex=next.index;
      const total=Object.keys(this.labels).reduce((n,k)=>n+(next[k]||0),0),displayedTotal=kind==='all'?total:(next[kind]||0);
      document.getElementById('candidateSummary').textContent=`短い線 ${next.short} / 完全重複 ${next.duplicate} / 部分重複 ${next.overlap} / 孤立 ${next.isolated} / 隙間 ${next.gap} / 接続不足 ${next.junction}件${displayedTotal>500?'（先頭500候補まで）':''}（編集後に自動更新）`;
      e.selected=savedSelection;e.mode=savedMode;
    }catch(_){this.reset(e,'図面を編集しました。候補を再検出してください。');}
  },
  collect(paths,threshold,gapThreshold=0,options={}){return DraftCandidateEngine.collect(paths,{threshold,gapThreshold,...options});},
  currentSelectFilter(){return document.getElementById('selectFilter')?.value||'all';},
  protectionSignature(e){
    const boxes=e?.protection;
    return boxes?.length?boxes.map(b=>b.join(',')).join(';'):'';
  },
  isProtected(e,s){
    const boxes=e?.protection;
    if(!boxes?.length||!s)return false;
    const sb=DraftGeometry.bounds(s);
    for(const b of boxes){
      if(sb[2]<b[0]||sb[0]>b[2]||sb[3]<b[1]||sb[1]>b[3])continue;
      if(DraftGeometry.touches(s,b))return true;
    }
    return false;
  },
  batchPlan(e,result,kind){
    const empty={kind,allowedKinds:[],listedCount:result?.items?.length||0,targets:new Map(),countsByKind:{short:0,isolated:0,duplicate:0},overlapDedup:0,excludedProtected:0,excludedFilter:0,excludedShortInAll:0};
    if(!result||result.cadReviewScanned)return empty;
    // Under "all", never indiscriminately include arbitrary short lines; keep short batch delete for explicit "short" filter.
    const allowedKinds=kind==='all'?['isolated','duplicate']:(['short','isolated','duplicate'].includes(kind)?[kind]:[]);
    if(!allowedKinds.length)return empty;
    const paths=e?.doc?.paths||null,keepers=result.duplicateKeepers||new Set();
    const keepGuard=kind==='all'||kind==='duplicate';
    // Never batch-delete whole segments referenced by read-only denseBranch candidates (incl. partial thick-line overlaps).
    const dbProtectedKeys=new Set();
    for(const db of result.buckets?.denseBranch||[]){
      for(const r of db.suspect_refs||[])dbProtectedKeys.add(r.join(':'));
    }
    const targets=new Map(),countsByKind={short:0,isolated:0,duplicate:0};
    const seenProtected=new Set(),seenFiltered=new Set();
    let totalRawAdded=0;
    for(const k of allowedKinds){
      const perKind=new Set();
      for(const ref of result.deletionRefs?.[k]||[]){
        const key=ref.join(':');
        if(perKind.has(key))continue;
        perKind.add(key);
        if(dbProtectedKeys.has(key))continue;
        if(keepGuard&&keepers.has(key))continue;
        if(paths){
          const path=paths[ref[0]],seg=path?.segments?.[ref[1]];
          if(!seg)continue;
          if(!DraftGeometry.allowed(path,seg)){seenFiltered.add(key);continue;}
          if(this.isProtected(e,seg)){seenProtected.add(key);continue;}
        }
        countsByKind[k]++;
        totalRawAdded++;
        if(!targets.has(key))targets.set(key,ref);
      }
    }
    let excludedShortInAll=0;
    if(kind==='all'){
      for(const ref of result.deletionRefs?.short||[]){
        const key=ref.join(':');
        if(!targets.has(key)&&!seenProtected.has(key)&&!seenFiltered.has(key))excludedShortInAll++;
      }
    }
    return {
      kind,allowedKinds,listedCount:result.items?.length||0,targets,countsByKind,
      overlapDedup:Math.max(0,totalRawAdded-targets.size),
      excludedProtected:seenProtected.size,
      excludedFilter:seenFiltered.size,
      excludedShortInAll
    };
  },
  batchTargets(result,kind,e=window.draftEditor){
    return this.batchPlan(e,result,kind).targets;
  },
  selectedBatch(e){
    const batch=e.inspection?.batch;
    if(!batch||batch.paths!==e.doc?.paths||batch.kind!==document.getElementById('candidateFilter').value||!e.selected.size)return null;
    if(batch.selectFilter!==undefined&&batch.selectFilter!==this.currentSelectFilter())return null;
    if(batch.protectionKey!==undefined&&batch.protectionKey!==this.protectionSignature(e))return null;
    if(batch.criteriaKey!==undefined&&batch.criteriaKey!==this.criteriaSignature())return null;
    const enforceFilter=batch.selectFilter!==undefined;
    for(const key of e.selected){
      const ref=batch.targets.get(key);
      if(!ref)return null;
      const path=e.doc.paths[ref[0]],seg=path?.segments?.[ref[1]];
      if(!seg||(enforceFilter&&!DraftGeometry.allowed(path,seg))||this.isProtected(e,seg))return null;
    }
    return batch;
  },
  isStaleBatch(e){
    return !!(e?.inspection?.batch&&e.selected?.size&&!this.selectedBatch(e));
  },
  handleDelete(e){
    if(!e?.inspection?.batch)return false;
    const batch=this.selectedBatch(e);
    if(batch){this.deleteBatch(e);return true;}
    document.getElementById('status').textContent='検出条件・フィルターまたは保護条件が変更されたため、古い候補選択では削除できません。再検出のうえ再度「候補をまとめて選択」を実行してください。';
    e.update();
    return true;
  },
  selectBatch(e){
    if(e.busy||!e.doc||!e.inspection)return;
    const result=e.inspection,kind=document.getElementById('candidateFilter').value,plan=this.batchPlan(e,result,kind);
    if(!plan.targets.size)return;
    e.setMode('select');
    result.batch={kind,selectFilter:this.currentSelectFilter(),protectionKey:this.protectionSignature(e),criteriaKey:this.criteriaSignature(),targets:plan.targets,paths:e.doc.paths};
    result.index=-1;
    e.selected=new Set(plan.targets.keys());e.anchors.clear();
    document.getElementById('candidateList').selectedIndex=-1;
    document.getElementById('candidateDetail').textContent='候補をまとめて選択しました。残したい線はCtrl＋クリックで選択から外せます。図形はまだ変更していません。';
    const shortcut=window.DraftSettings?.key('delete');
    const detailParts=[];
    if(kind==='all')detailParts.push(`孤立 ${plan.countsByKind.isolated}・完全重複 ${plan.countsByKind.duplicate}`);
    else detailParts.push(`${this.labels[kind]} ${plan.targets.size}`);
    if(plan.excludedProtected)detailParts.push(`保護除外 ${plan.excludedProtected}本`);
    if(plan.excludedFilter)detailParts.push(`選択フィルター外 ${plan.excludedFilter}本`);
    document.getElementById('status').textContent=`一覧 ${plan.listedCount}件に対し、対象 ${plan.targets.size}本を選択しました（${detailParts.join(' ／ ')}）。原図と確認してから「選んだ候補を一括削除」${shortcut?'、または'+shortcut+'キー':''}で削除できます。`;
    e.update();e.draw();e.canvas.focus({preventScroll:true});
  },
  deleteBatch(e){
    if(e.busy||!e.doc)return;
    const batch=this.selectedBatch(e);
    if(!batch){
      if(e.inspection?.batch)document.getElementById('status').textContent='フィルターまたは保護条件が変更されたため、古い候補選択では削除できません。';
      return;
    }
    const refs=[...e.selected].map(key=>batch.targets.get(key));
    // One ordinary edit transaction: immediate application, one common Undo.
    e.send({kind:'edit',action:'delete',refs,label:'気になる線の一括削除'});
  },
  scan(e){
    if(e.busy||!e.doc)return;
    const threshold=Number(document.getElementById('shortThreshold').value);
    if(!Number.isFinite(threshold)||threshold<=0||threshold>10000){this.reset(e,'短い線の基準は0より大きく10000px以下にしてください。');this.update(e);e.draw();return;}
    const gap=Number(document.getElementById('gapThreshold').value),gaps=document.getElementById('inspectGaps').checked,junctions=document.getElementById('inspectJunctions').checked;
    if((gaps||junctions)&&(!Number.isFinite(gap)||gap<=0.01||gap>100)){this.reset(e,'隙間の基準は0.01pxより大きく100px以下にしてください。');this.update(e);e.draw();return;}
    const overlapTolerance=Number(document.getElementById('overlapTolerance').value),isolationDistance=Number(document.getElementById('isolationDistance').value);
    if(document.getElementById('inspectOverlap').checked&&(!Number.isFinite(overlapTolerance)||overlapTolerance<0||overlapTolerance>10)){this.reset(e,'部分重複の許容ずれは0〜10pxで指定してください。');this.update(e);e.draw();return;}
    if(document.getElementById('inspectIsolated').checked&&(!Number.isFinite(isolationDistance)||isolationDistance<0||isolationDistance>100)){this.reset(e,'孤立判定の距離は0〜100pxで指定してください。');this.update(e);e.draw();return;}
    e.setMode('select');
    const baseResult=this.collect(e.doc.paths,threshold,gaps||junctions?gap:0,{overlaps:document.getElementById('inspectOverlap').checked,overlapTolerance,isolated:document.getElementById('inspectIsolated').checked,isolationDistance,junctions,endpointGaps:gaps,continuity:document.getElementById('inspectContinuity').checked});
    baseResult.rectClosure=0;
    baseResult.buckets.rectClosure=[];
    baseResult.denseBranch=0;
    baseResult.buckets.denseBranch=[];
    baseResult.allItems=baseResult.items;
    const wantRc=!!document.getElementById('inspectRectClosure')?.checked&&!!e.background&&!!window.requestDraftRectClosure;
    const wantDb=!!document.getElementById('inspectDenseBranches')?.checked&&!!e.background&&!!window.requestDraftDenseBranches;
    if(!wantRc&&!wantDb){
      e.inspection=baseResult;
      this.filter(e);
      return;
    }
    if(wantRc){
      this.scanRectClosure(e,baseResult,{chainDenseBranches:wantDb});
    }else{
      this.scanDenseBranches(e,baseResult);
    }
  },
  _distPointToPolyline(pt,poly){
    if(!Array.isArray(poly)||!poly.length)return Infinity;
    if(poly.length===1)return Math.hypot(pt[0]-poly[0][0],pt[1]-poly[0][1]);
    let best=Infinity;
    for(let k=0;k<poly.length-1;k++){
      const a=poly[k],b=poly[k+1],vx=b[0]-a[0],vy=b[1]-a[1],den=vx*vx+vy*vy;
      const t=den>1e-12?Math.max(0,Math.min(1,((pt[0]-a[0])*vx+(pt[1]-a[1])*vy)/den)):0;
      const d=Math.hypot(pt[0]-(a[0]+t*vx),pt[1]-(a[1]+t*vy));
      if(d<best)best=d;
    }
    return best;
  },
  _sameBridgeSpot(ptsA,refsA,rc,tol=4.5){
    if(Array.isArray(refsA)&&refsA.length===2&&Array.isArray(rc.refs)&&rc.refs.length===2){
      const a0=refsA[0].join(':'),a1=refsA[1].join(':'),b0=rc.refs[0].join(':'),b1=rc.refs[1].join(':');
      if((a0===b0&&a1===b1)||(a0===b1&&a1===b0))return true;
    }
    if(Array.isArray(ptsA)&&ptsA.length>=2&&Array.isArray(rc.bridge_points)&&rc.bridge_points.length>=2){
      if(ptsA.every(pt=>this._distPointToPolyline(pt,rc.bridge_points)<=tol))return true;
    }
    return false;
  },
  scanRectClosure(e,baseResult,{chainDenseBranches=false}={}){
    const requestId=++this._rcReqId;
    const doc=e.doc;
    const sig=this.diffDocSignature(e);
    const paper=this.probePaperInfo(e);
    const ocrBoxes=(window.DraftTexts&&Array.isArray(doc.texts))
      ?doc.texts.filter(t=>t.source==='ocr'||t.source==='pdf').map(t=>DraftTexts.bounds(t))
      :[];
    const protectionBoxes=(e.protection||[]).map(b=>b.slice());
    const useFull=doc.width<=4096&&doc.height<=4096&&doc.width*doc.height<=8000000;
    this._rcJob={requestId,doc,sig,paper,baseResult,ocrBoxes,protectionBoxes,crops:[],cropIndex:0,useFull,chainDenseBranches:!!chainDenseBranches,t0:performance.now()};
    e.inspection=null;
    e.setBusy(true);
    const status=document.getElementById('status');
    if(status)status.textContent='確認候補（閉じる直角輪郭を含む）を検出しています…';
    try{
      if(useFull){
        const cv=document.createElement('canvas');
        cv.width=doc.width;cv.height=doc.height;
        let grayBuffer;
        try{
          const ctx=cv.getContext('2d');
          ctx.fillStyle=paper.paperFill;ctx.fillRect(0,0,doc.width,doc.height);
          DraftRotation.drawBackground(e,ctx);
          const rgba=ctx.getImageData(0,0,doc.width,doc.height).data;
          const gray=new Uint8Array(doc.width*doc.height);
          for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
          grayBuffer=gray.buffer;
        }finally{cv.width=cv.height=0;}
        window.requestDraftRectClosure({
          requestId,mode:'full',width:doc.width,height:doc.height,channels:1,pixels:grayBuffer,
          fullSize:[doc.width,doc.height],darkLines:paper.darkLines,paperGray:paper.paperGray,
          ocrBoxes,protectionBoxes,finalize:true
        });
      }else{
        window.requestDraftRectClosure({
          requestId,mode:'plan',fullSize:[doc.width,doc.height],ocrBoxes,protectionBoxes
        });
      }
    }catch(err){
      this._rcJob=null;e.setBusy(false);
      e.inspection=baseResult;this.filter(e);
      if(status)status.textContent='エラー: '+(err?.message||err);
    }
  },
  _dispatchNextRectClosureCrop(e){
    const job=this._rcJob;
    if(!job||job.requestId!==this._rcReqId||e.doc!==job.doc){this._rcJob=null;return;}
    const crop=job.crops[job.cropIndex];
    const status=document.getElementById('status');
    if(status&&job.crops.length>1)status.textContent=`閉じる直角輪郭の原図確認中（${job.cropIndex+1}/${job.crops.length}）…`;
    const cv=document.createElement('canvas');
    cv.width=crop.w;cv.height=crop.h;
    let grayBuffer;
    try{
      const ctx=cv.getContext('2d');
      ctx.fillStyle=job.paper.paperFill;ctx.fillRect(0,0,crop.w,crop.h);
      ctx.translate(-crop.x0,-crop.y0);
      DraftRotation.drawBackground(e,ctx);
      const rgba=ctx.getImageData(0,0,crop.w,crop.h).data;
      const gray=new Uint8Array(crop.w*crop.h);
      for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
      grayBuffer=gray.buffer;
    }finally{cv.width=cv.height=0;}
    window.requestDraftRectClosure({
      requestId:job.requestId,mode:'verify',width:crop.w,height:crop.h,channels:1,pixels:grayBuffer,
      offset:[crop.x0,crop.y0],fullSize:[job.doc.width,job.doc.height],
      darkLines:job.paper.darkLines,paperGray:job.paper.paperGray,
      candidateIndices:crop.candidate_indices,finalize:job.cropIndex===job.crops.length-1
    });
  },
  receiveRectClosure(e,data){
    const job=this._rcJob;
    if(!job||data.requestId!==this._rcReqId||data.requestId!==job.requestId)return;
    const status=document.getElementById('status');
    if(data.error){
      this._rcJob=null;e.setBusy(false);
      this.reset(e,'確認候補の検出に失敗しました：'+data.error);
      if(status)status.textContent='エラー: '+data.error;
      this.update(e);return;
    }
    if(!data.done){
      if(Array.isArray(data.crops)&&!job.crops.length){
        job.crops=data.crops;job.cropIndex=0;
      }else{
        job.cropIndex++;
      }
      if(job.cropIndex<job.crops.length){
        try{this._dispatchNextRectClosureCrop(e);}
        catch(err){
          this._rcJob=null;e.setBusy(false);
          this.reset(e,'確認候補の検出に失敗しました：'+(err?.message||err));
          if(status)status.textContent='エラー: '+(err?.message||err);
          this.update(e);
        }
        return;
      }
    }
    this._rcJob=null;
    if(e.doc!==job.doc||this.diffDocSignature(e)!==job.sig){
      e.setBusy(false);
      this.reset(e,'図面が変更されたため点検候補を破棄しました。再検出してください。');
      this.update(e);return;
    }
    this.mergeRectClosures(e,job.baseResult,data,job);
    if(job.chainDenseBranches&&!!e.background&&!!window.requestDraftDenseBranches){
      this.scanDenseBranches(e,job.baseResult,{paper:job.paper,sig:job.sig,ocrBoxes:job.ocrBoxes,protectionBoxes:job.protectionBoxes});
      return;
    }
    e.setBusy(false);
    e.inspection=job.baseResult;
    this.filter(e);
    if(status){
      const rcN=job.baseResult.rectClosure||0;
      status.textContent=rcN
        ?`確認候補を検出しました（あと1か所で閉じる直角輪郭 ${rcN}件を含む）。確認用表示のみで自動適用はしません。`
        :'確認候補を検出しました（閉じる直角輪郭の候補は0件・自動適用なし）。';
    }
  },
  scanDenseBranches(e,baseResult,shared=null){
    const cadReview=!!shared?.cadReview;
    const requestId=++this._dbReqId;
    const doc=e.doc;
    const sig=shared?.sig||this.diffDocSignature(e);
    const paper=shared?.paper||this.probePaperInfo(e);
    const ocrBoxes=shared?.ocrBoxes||((window.DraftTexts&&Array.isArray(doc.texts))
      ?doc.texts.filter(t=>t.source==='ocr'||t.source==='pdf').map(t=>DraftTexts.bounds(t))
      :[]);
    const protectionBoxes=shared?.protectionBoxes||(e.protection||[]).map(b=>b.slice());
    const useFull=!cadReview&&doc.width<=4096&&doc.height<=4096&&doc.width*doc.height<=8000000;
    const cadScope=shared?.scope||null;
    this._dbJob={requestId,doc,sig,paper,baseResult,ocrBoxes,protectionBoxes,crops:[],cropIndex:0,useFull,cadReview,cadScope,t0:performance.now()};
    e.inspection=null;
    e.setBusy(true);
    const status=document.getElementById('status');
    if(status)status.textContent=cadScope?'範囲内の主線と枝を原図と照合しています…':cadReview?'穴列と交差部を原図と照合しています…':'確認候補（太線・密集部の余分な枝を含む）を検出しています…';
    try{
      if(useFull){
        const cv=document.createElement('canvas');
        cv.width=doc.width;cv.height=doc.height;
        let grayBuffer;
        try{
          const ctx=cv.getContext('2d');
          ctx.fillStyle=paper.paperFill;ctx.fillRect(0,0,doc.width,doc.height);
          DraftRotation.drawBackground(e,ctx);
          const rgba=ctx.getImageData(0,0,doc.width,doc.height).data;
          const gray=new Uint8Array(doc.width*doc.height);
          for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
          grayBuffer=gray.buffer;
        }finally{cv.width=cv.height=0;}
        window.requestDraftDenseBranches({
          requestId,mode:'full',width:doc.width,height:doc.height,channels:1,pixels:grayBuffer,
          fullSize:[doc.width,doc.height],darkLines:paper.darkLines,paperGray:paper.paperGray,
          ocrBoxes,protectionBoxes,finalize:true
        });
      }else{
        window.requestDraftDenseBranches({
          requestId,mode:'plan',fullSize:[doc.width,doc.height],ocrBoxes,protectionBoxes,cadReview,cadScope
        });
      }
    }catch(err){
      this._dbJob=null;e.setBusy(false);
      if(cadReview){this.reset(e,'復元案の検出を開始できませんでした。');this.update(e);}
      else{e.inspection=baseResult;this.filter(e);}
      if(status)status.textContent='エラー: '+(err?.message||err);
    }
  },
  _dispatchNextDenseBranchCrop(e){
    const job=this._dbJob;
    if(!job||job.requestId!==this._dbReqId||e.doc!==job.doc){this._dbJob=null;return;}
    const crop=job.crops[job.cropIndex];
    const status=document.getElementById('status');
    if(status&&job.crops.length>1)status.textContent=`${job.cadReview?'復元案を照合中':'太線・密集部の原図確認中'}（${job.cropIndex+1}/${job.crops.length}）…`;
    const cv=document.createElement('canvas');
    cv.width=crop.w;cv.height=crop.h;
    let grayBuffer;
    try{
      const ctx=cv.getContext('2d');
      ctx.fillStyle=job.paper.paperFill;ctx.fillRect(0,0,crop.w,crop.h);
      ctx.translate(-crop.x0,-crop.y0);
      DraftRotation.drawBackground(e,ctx);
      const rgba=ctx.getImageData(0,0,crop.w,crop.h).data;
      const gray=new Uint8Array(crop.w*crop.h);
      for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
      grayBuffer=gray.buffer;
    }finally{cv.width=cv.height=0;}
    window.requestDraftDenseBranches({
      requestId:job.requestId,mode:'verify',width:crop.w,height:crop.h,channels:1,pixels:grayBuffer,
      offset:[crop.x0,crop.y0],fullSize:[job.doc.width,job.doc.height],
      darkLines:job.paper.darkLines,paperGray:job.paper.paperGray,
      candidateIndices:crop.candidate_indices,finalize:job.cropIndex===job.crops.length-1
    });
  },
  receiveDenseBranches(e,data){
    const job=this._dbJob;
    if(!job||data.requestId!==this._dbReqId||data.requestId!==job.requestId)return;
    const status=document.getElementById('status');
    if(data.error){
      this._dbJob=null;e.setBusy(false);
      this.reset(e,'確認候補の検出に失敗しました：'+data.error);
      if(status)status.textContent='エラー: '+data.error;
      this.update(e);return;
    }
    if(!data.done){
      if(Array.isArray(data.crops)&&!job.crops.length){
        job.crops=data.crops;job.cropIndex=0;
      }else{
        job.cropIndex++;
      }
      if(job.cropIndex<job.crops.length){
        try{this._dispatchNextDenseBranchCrop(e);}
        catch(err){
          this._dbJob=null;e.setBusy(false);
          this.reset(e,'確認候補の検出に失敗しました：'+(err?.message||err));
          if(status)status.textContent='エラー: '+(err?.message||err);
          this.update(e);
        }
        return;
      }
    }
    this._dbJob=null;
    e.setBusy(false);
    if(e.doc!==job.doc||this.diffDocSignature(e)!==job.sig){
      this.reset(e,'図面が変更されたため点検候補を破棄しました。再検出してください。');
      this.update(e);return;
    }
    if(job.cadReview){
      const items=data.items||[];
      const holes=items.filter(i=>i.subkind==='hole_row').length;
      const gaps=items.filter(i=>i.subkind==='main_gap').length;
      e.inspection={cadReviewScanned:true,cadScope:job.cadScope,cadSig:job.sig,scanId:job.requestId,items,index:-1,buckets:{},allItems:items};
      const list=document.getElementById('candidateList');
      list.replaceChildren();
      items.forEach((it,i)=>list.add(new Option(`${i+1}. ${it.subkind==='main_gap'?'主線を接続　'+it.length.toFixed(1)+' px':it.subkind==='hole_row'
        ?'穴列の円を復元　直径 '+(it.radius*2).toFixed(1)+' px'
        :(it.basis==='continuous_shaft'?'太線の途中':'交差部')+'　枝 '+it.suspect_refs.length+' 本'}${it.blocked?'（手動確認）':''}`,String(i))));
      list.selectedIndex=-1;
      const summary=(job.cadScope?`範囲内：主線 ${gaps}件 ／ 枝 ${items.length-gaps}件`:`復元案：穴列 ${holes}件 ／ 交差部 ${items.length-holes}件`)
        +(data.truncated?'（検索上限。範囲を絞ってください）':'');
      document.getElementById('candidateSummary').textContent=summary;
      document.getElementById('candidateDetail').textContent=items.length?'候補を選ぶと拡大します。適用するまで図面は変わりません。':'原図から確認できる復元案はありません。';
      if(status)status.textContent=summary+'。図面は変更していません。';
      this.update(e);e.draw();return;
    }
    this.mergeDenseBranches(e,job.baseResult,data,job);
    e.inspection=job.baseResult;
    this.filter(e);
    if(status){
      const rcN=job.baseResult.rectClosure||0,dbN=job.baseResult.denseBranch||0;
      const parts=[];
      if(job.baseResult.rectClosureScanned)parts.push(`閉じる直角輪郭 ${rcN}件`);
      parts.push(`太線・密集部の余分な枝 ${dbN}件`);
      status.textContent=`確認候補を検出しました（${parts.join(' ／ ')}）。確認用表示のみで自動適用・自動削除はしません。`;
    }
  },
  _distPointToDbSuspect(pt,db){
    const polys=db?.suspect_polylines||[];
    let best=Infinity;
    for(const poly of polys){
      const d=this._distPointToPolyline(pt,poly);
      if(d<best)best=d;
    }
    return best;
  },
  mergeDenseBranches(e,baseResult,dbData,job){
    const dbItems=Array.isArray(dbData.items)?dbData.items:[];
    const suspectRefToDbs=new Map();
    const allRefToDbs=new Map();
    const itemSets=new Map();
    for(const db of dbItems){
      const suspSet=new Set(),allSet=new Set();
      for(const r of db.suspect_refs||[]){
        const k=r.join(':');
        suspSet.add(k);allSet.add(k);
        if(!suspectRefToDbs.has(k))suspectRefToDbs.set(k,[]);
        suspectRefToDbs.get(k).push(db);
        if(!allRefToDbs.has(k))allRefToDbs.set(k,[]);
        allRefToDbs.get(k).push(db);
      }
      for(const r of db.keep_refs||[]){
        const k=r.join(':');
        allSet.add(k);
        if(!allRefToDbs.has(k))allRefToDbs.set(k,[]);
        allRefToDbs.get(k).push(db);
      }
      itemSets.set(db,{suspSet,allSet});
    }
    const overlapTolVal=Number(document.getElementById('overlapTolerance')?.value)||0.25;
    const paths=e?.doc?.paths||[];
    const matchesSameSpot=(item,db)=>{
      const sets=itemSets.get(db);
      if(!sets||!item?.ref)return false;
      const rk=item.ref.join(':');
      const refk=item.reference?item.reference.join(':'):null;
      const rkSusp=sets.suspSet.has(rk),rkAll=sets.allSet.has(rk);
      const refkSusp=!!(refk&&sets.suspSet.has(refk)),refkAll=!!(refk&&sets.allSet.has(refk));
      if(item.kind==='gap'||item.kind==='junction'){
        if(!Array.isArray(item.points)||item.points.length<2)return false;
        const tol=3.0;
        if(rkSusp&&this._distPointToDbSuspect(item.points[0],db)<=tol)return true;
        if(refkSusp&&this._distPointToDbSuspect(item.points[1],db)<=tol)return true;
        return false;
      }
      if(item.kind==='overlap'){
        if(!((rkSusp&&(!refk||refkAll))||(refkSusp&&rkAll)))return false;
        if(!Array.isArray(item.points)||item.points.length<2)return false;
        const pA=item.points[0],pB=item.points[item.points.length-1];
        const pM=[(pA[0]+pB[0])*0.5,(pA[1]+pB[1])*0.5];
        const tol=Math.max(4.5,overlapTolVal+2.0);
        return this._distPointToDbSuspect(pA,db)<=tol&&this._distPointToDbSuspect(pM,db)<=tol&&this._distPointToDbSuspect(pB,db)<=tol;
      }
      if(item.kind==='short'||item.kind==='isolated'||item.kind==='duplicate'){
        if(item.kind==='duplicate'){
          if(!((rkSusp&&(!refk||refkAll))||(refkSusp&&rkAll)))return false;
        }else if(!rkSusp){
          return false;
        }
        const seg=paths[item.ref[0]]?.segments?.[item.ref[1]];
        if(!seg||seg.type!=='line')return false;
        const tol=3.0;
        return this._distPointToDbSuspect(seg.p0,db)<=tol&&this._distPointToDbSuspect(seg.p1,db)<=tol;
      }
      return false;
    };
    let dedupExisting=0;
    const isCoveredByDb=item=>{
      if(!['short','overlap','isolated','duplicate','gap','junction'].includes(item.kind)||!item.ref)return false;
      const rk=item.ref.join(':');
      const refk=item.reference?item.reference.join(':'):null;
      const candidates=new Set();
      for(const db of suspectRefToDbs.get(rk)||[])candidates.add(db);
      if(refk){
        for(const db of suspectRefToDbs.get(refk)||[])candidates.add(db);
      }
      for(const db of candidates){
        if(matchesSameSpot(item,db)){
          db.dedupedFromExisting=true;
          return true;
        }
      }
      return false;
    };
    if(dbItems.length){
      // Never allow batch deletion of whole segments that belong to any denseBranch suspect_refs.
      const removedDelKeys=new Set(suspectRefToDbs.keys());
      for(const k of ['short','overlap','isolated','duplicate','gap','junction']){
        const keep=[];let removed=0;
        for(const it of baseResult.buckets[k]||[]){
          if(isCoveredByDb(it)){
            removed++;dedupExisting++;
            if(it.ref&&k!=='gap'&&k!=='junction')removedDelKeys.add(it.ref.join(':'));
          }else keep.push(it);
        }
        baseResult.buckets[k]=keep;
        baseResult[k]=Math.max(0,(baseResult[k]||0)-removed);
        if(Array.isArray(baseResult.deletionRefs?.[k])){
          baseResult.deletionRefs[k]=baseResult.deletionRefs[k].filter(r=>!removedDelKeys.has(r.join(':')));
        }
      }
      const filteredBase=(baseResult.allItems||[]).filter(it=>!isCoveredByDb(it));
      const rcHead=filteredBase.filter(it=>it.kind==='rectClosure');
      const rest=filteredBase.filter(it=>it.kind!=='rectClosure');
      baseResult.allItems=[...rcHead,...dbItems,...rest].slice(0,500);
    }
    baseResult.buckets.denseBranch=dbItems.slice(0,500);
    baseResult.denseBranch=Number(dbData.count ?? dbItems.length)||0;
    baseResult.denseBranchScanned=true;
    baseResult.denseBranchSig=job.sig;
    baseResult.denseBranchCrops=job.useFull?1:(job.crops.length||0);
    baseResult.denseBranchDedupedExisting=dedupExisting;
    baseResult.denseBranchTruncated=!!dbData.truncated;
    baseResult.denseBranchElapsedMs=Math.round(performance.now()-job.t0);
    baseResult.items=baseResult.allItems;
  },
  mergeRectClosures(e,baseResult,rcData,job){
    const rcItems=Array.isArray(rcData.items)?rcData.items:[];
    // 1. Deduplicate against existing gap/junction candidates in the same inspection list (never list twice!).
    let dedupGapCount=0,dedupJunctionCount=0;
    const overlapsRc=item=>{
      if(!['gap','junction'].includes(item.kind))return false;
      const refs=item.ref&&item.reference?[item.ref,item.reference]:null;
      for(const rc of rcItems){
        if(this._sameBridgeSpot(item.points,refs,rc,4.5)){
          rc.dedupedFromGap=true;
          return true;
        }
      }
      return false;
    };
    if(rcItems.length){
      const keepGap=[];
      for(const it of baseResult.buckets.gap||[]){if(overlapsRc(it))dedupGapCount++;else keepGap.push(it);}
      baseResult.buckets.gap=keepGap;
      baseResult.gap=Math.max(0,(baseResult.gap||0)-dedupGapCount);
      const keepJun=[];
      for(const it of baseResult.buckets.junction||[]){if(overlapsRc(it))dedupJunctionCount++;else keepJun.push(it);}
      baseResult.buckets.junction=keepJun;
      baseResult.junction=Math.max(0,(baseResult.junction||0)-dedupJunctionCount);
      const filteredBase=(baseResult.allItems||[]).filter(it=>!overlapsRc(it));
      baseResult.allItems=[...rcItems,...filteredBase].slice(0,500);
    }
    // 2. Cross-check active diffInspection, DraftBridgeProposals, and partialRepairSession to annotate & suppress duplicate overlay.
    const diffConns=(e.diffInspection?.allItems||[]).filter(it=>it.kind==='connection_suspect'&&Array.isArray(it.points));
    const bridgeItems=window.DraftBridgeProposals?.state?.items||[];
    const prItems=e.partialRepairSession?.candidates||[];
    for(const rc of rcItems){
      if(diffConns.some(d=>this._sameBridgeSpot(d.points,d.refs,rc,6.0)))rc.sameAsDiff=true;
      if(bridgeItems.some(b=>b.p&&b.q&&this._sameBridgeSpot([b.p,b.q],null,rc,6.0)))rc.sameAsBridge=true;
      if(prItems.some(p=>p.p0&&p.p1&&this._sameBridgeSpot([p.p0,p.p1],null,rc,6.0)))rc.sameAsPartialRepair=true;
    }
    baseResult.buckets.rectClosure=rcItems.slice(0,500);
    baseResult.rectClosure=Number(rcData.count ?? rcItems.length)||0;
    baseResult.rectClosureScanned=true;
    baseResult.rectClosureSig=job.sig;
    baseResult.rectClosureCrops=job.useFull?1:(job.crops.length||0);
    baseResult.rectClosureDedupedGaps=dedupGapCount+dedupJunctionCount;
    baseResult.rectClosureDroppedCompeting=Number(rcData.dropped_competing)||0;
    baseResult.rectClosureTruncated=!!rcData.truncated;
    baseResult.rectClosureElapsedMs=Math.round(performance.now()-job.t0);
    baseResult.items=baseResult.allItems;
  },
  filter(e){
    if(e.busy||!e.inspection||e.inspection.cadReviewScanned)return;
    e.setMode('select');
    const result=e.inspection,kind=document.getElementById('candidateFilter').value,list=document.getElementById('candidateList');
    result.batch=null;
    result.items=kind==='all'?result.allItems:(result.buckets[kind]||[]);result.index=-1;e.selected.clear();e.anchors.clear();list.replaceChildren();
    result.items.forEach((item,i)=>{
      const label=item.kind==='rectClosure'
        ?`${i+1}. 閉じる${item.shapeLabel||'直角輪郭'}・${item.subkindLabel||'接続欠落'} (隙間 ${Number(item.length).toFixed(1)} px / ${item.n_sides||4}辺)`
        :item.kind==='denseBranch'
        ?`${i+1}. ${item.subkindLabel||'太線・密集部の余分な枝'} (余分候補 ${item.suspect_count||1}本 / 残す主線 ${item.keep_count||0}本)`
        :`${i+1}. ${this.labels[item.kind]} (${item.length.toFixed(2)} px)`;
      list.add(new Option(label,String(i)));
    });
    list.selectedIndex=-1;
    const total=Object.keys(this.labels).reduce((n,k)=>n+(result[k]||0),0),displayedTotal=kind==='all'?total:(result[kind]||0);
    const rcPart=(result.rectClosureScanned||result.rectClosure>0)?`閉じる直角輪郭 ${result.rectClosure||0} / `:'';
    const dbPart=(result.denseBranchScanned||result.denseBranch>0)?`太線・密集部の枝 ${result.denseBranch||0} / `:'';
    const rcTrunc=result.rectClosureTruncated?' ※閉じる直角輪郭は上限200件まで':'';
    const dbTrunc=result.denseBranchTruncated?' ※太線・密集部の枝は上限200件まで':'';
    document.getElementById('candidateSummary').textContent=`${rcPart}${dbPart}短い線 ${result.short} / 完全重複 ${result.duplicate} / 部分重複 ${result.overlap} / 孤立 ${result.isolated} / 隙間 ${result.gap} / 接続不足 ${result.junction}件${displayedTotal>500?'（表示中の種類は先頭500候補まで）':''}${result.incomplete?' ※計算量の上限に達したため、一部の検索・件数は途中までです。':''}${rcTrunc}${dbTrunc}`;
    document.getElementById('candidateDetail').textContent='種類で絞って候補を選ぶと拡大します。検出だけでは図面を変更しません。';this.update(e);e.draw();
  },
  focus(e,index){
    if(e.busy||!e.inspection||index<0||index>=e.inspection.items.length)return;
    const result=e.inspection,item=result.items[index];result.batch=null;result.index=index;e.setMode('select');
    if(item.kind==='cadReview'){
      e.selected.clear();e.anchors.clear();
      const hole=item.subkind==='hole_row',r=e.canvas.getBoundingClientRect();
      const [x,y]=item.center;
      const span=hole?2*(item.pitch+item.radius+12):110;
      e.view.scale=Math.max(.005,Math.min(9,(r.width-36)/span,(r.height-36)/span));
      e.view.x=r.width/2-x*e.view.scale;e.view.y=r.height/2-y*e.view.scale;
      document.getElementById('candidateList').value=String(index);
      const detail=item.blocked?'手動確認：':item.subkind==='main_gap'
        ?`青緑の2本を橙の点線でつなぎます。既存の線は動かさず、隙間 ${item.length.toFixed(1)} px に直線を1本追加します。`:hole
        ?`${item.fragment_refs.length?'赤紫の断片が置換対象です。':'原図にのみ線跡があります。'}青緑は基準穴、橙の点線は復元案です。ピッチ ${item.pitch.toFixed(1)} px、円周の線跡 ${Math.round(item.ring_coverage*100)}%。`
        :`赤紫の枝を省き、青緑の主線だけで描き直すと原図との差が局所的に${Math.round(item.confidence*100)}%減ります。`;
      document.getElementById('candidateDetail').textContent=`${index+1}/${result.items.length} ${detail} ${item.blocked||'適用後は Ctrl+Z で元に戻せます。'}`;
      e.update();e.draw();return;
    }
    if(item.kind==='rectClosure'){
      e.selected.clear();e.anchors.clear();
      const cb=item.contour_bbox||item.bridge_bbox,bb=item.bridge_bbox||cb;
      const cw=cb[2]-cb[0],ch=cb[3]-cb[1];
      let b;
      if(Math.max(cw,ch)<=720){
        const pad=Math.max(36,Math.max(cw,ch)*0.22);
        b=[cb[0]-pad,cb[1]-pad,cb[2]+pad,cb[3]+pad];
      }else{
        const pad=220;
        b=[Math.max(cb[0]-40,bb[0]-pad),Math.max(cb[1]-40,bb[1]-pad),Math.min(cb[2]+40,bb[2]+pad),Math.min(cb[3]+40,bb[3]+pad)];
      }
      const r=e.canvas.getBoundingClientRect();
      e.view.scale=Math.max(.005,Math.min(6,(r.width-48)/Math.max(80,b[2]-b[0]),(r.height-48)/Math.max(80,b[3]-b[1])));
      e.view.x=r.width/2-(b[0]+b[2])/2*e.view.scale;e.view.y=r.height/2-(b[1]+b[3])/2*e.view.scale;
      document.getElementById('candidateList').value=String(index);
      const notes=[];
      if(item.dedupedFromGap)notes.push('既存の隙間候補と統合済み');
      if(item.sameAsDiff)notes.push('原図差分点検と同一箇所');
      if(item.sameAsBridge)notes.push('線切れ候補と同一箇所');
      if(item.sameAsPartialRepair)notes.push('部分修復候補と同一箇所');
      const noteStr=notes.length?`（${notes.join('・')}）`:'';
      document.getElementById('candidateDetail').textContent=`${index+1}/${result.items.length} ${item.shapeLabel||'直角輪郭'}（${item.n_sides||4}辺）の${item.subkindLabel||'接続欠落'}：つなぐ区間 約${Number(item.length).toFixed(1)}px・原図インク一致 ${Math.round((item.ink_support||0)*100)}%${noteStr}。緑の輪郭がこの1か所の接続で閉じ、橙の点線がつなぐ区間です。確認用表示のみで自動適用はしません。`;
      e.update();e.draw();
      return;
    }
    if(item.kind==='denseBranch'){
      e.selected.clear();e.anchors.clear();
      const sb=item.site_bbox||item.bbox||[0,0,20,20];
      const sw=sb[2]-sb[0],sh=sb[3]-sb[1];
      const pad=Math.max(48,Math.max(sw,sh)*0.65);
      const b=[sb[0]-pad,sb[1]-pad,sb[2]+pad,sb[3]+pad];
      const r=e.canvas.getBoundingClientRect();
      e.view.scale=Math.max(.005,Math.min(8,(r.width-48)/Math.max(60,b[2]-b[0]),(r.height-48)/Math.max(60,b[3]-b[1])));
      e.view.x=r.width/2-(b[0]+b[2])/2*e.view.scale;e.view.y=r.height/2-(b[1]+b[3])/2*e.view.scale;
      document.getElementById('candidateList').value=String(index);
      const notes=[];
      if(item.is_partial_overlap)notes.push('重複区間のみ強調・線全体は一括削除対象外');
      if(item.dedupedFromExisting)notes.push('同一箇所の既存候補を統合済み');
      const dedupNote=notes.length?`（${notes.join('／')}）`:'';
      document.getElementById('candidateDetail').textContent=`${index+1}/${result.items.length} ${item.subkindLabel||'太線・密集部の余分な枝'}：${item.reason_ja||''}（余分候補 ${item.suspect_count||1}本 ／ 残す主線 ${item.keep_count||0}本）${dedupNote}。赤紫が余分と疑われる枝、青緑が残すべき主線です。確認用表示のみで自動削除・一括削除はしません。`;
      e.update();e.draw();
      return;
    }
    e.selected.add(item.ref.join(':'));
    const s=e.doc.paths[item.ref[0]].segments[item.ref[1]],b=item.points?[Math.min(...item.points.map(p=>p[0])),Math.min(...item.points.map(p=>p[1])),Math.max(...item.points.map(p=>p[0])),Math.max(...item.points.map(p=>p[1]))]:e.bounds(s),r=e.canvas.getBoundingClientRect();
    e.view.scale=Math.max(.005,Math.min(8,(r.width-40)/Math.max(40,b[2]-b[0]+30),(r.height-40)/Math.max(40,b[3]-b[1]+30)));
    e.view.x=r.width/2-(b[0]+b[2])/2*e.view.scale;e.view.y=r.height/2-(b[1]+b[3])/2*e.view.scale;
    document.getElementById('candidateList').value=String(index);
    document.getElementById('candidateDetail').textContent=item.kind==='duplicate'?'端点が完全一致する直線です。重複側の1本だけを選択しています。残す線があることを確認してから削除してください。':'短い線・円弧の候補です。寸法線や細部の場合があります。孤立ノイズと断定するものではありません。';
    if(['gap','junction'].includes(item.kind))document.getElementById('candidateDetail').textContent=`${item.kind==='junction'?'線・円弧の途中まで':'端点間'} ${item.length.toFixed(3)} px。青い点線は確認用です。${s.type==='line'?'「候補の端点を移動」で目標点をクリックして確定できます。':'「候補の円弧を数値編集」で開始角・開き角等を調整できます。'}意図的な隙間の場合もあります。`;
    if(item.kind==='overlap')document.getElementById('candidateDetail').textContent=`約 ${item.length.toFixed(3)} pxの重なり候補です。「重複区間を削除」で赤い区間だけを削除します。元に戻すで取消できます。線全体を削除すると重複以外の部分も消えます。原図を確認してください。`;
    if(item.kind==='isolated')document.getElementById('candidateDetail').textContent='周囲の表示中の要素から離れた短い線・円弧です。ノイズとは限りません。点、寸法矢印、図面の細部を原図で確認してから編集してください。';
    e.update();e.draw();
  },
  update(e){
    const curSig=(e?.inspection?.rectClosureScanned||e?.inspection?.denseBranchScanned||e?.inspection?.cadReviewScanned)?this.diffDocSignature(e):null;
    if((e?.inspection?.cadReviewScanned&&e.inspection.cadSig!==curSig)
      ||(e?.inspection?.rectClosureScanned&&e.inspection.rectClosureSig&&e.inspection.rectClosureSig!==curSig)
      ||(e?.inspection?.denseBranchScanned&&e.inspection.denseBranchSig&&e.inspection.denseBranchSig!==curSig)){
      this.reset(e,'図面が変更されたため点検候補をクリアしました。再検出してください。');
    }
    const busy=e.busy||!e.doc,result=e.inspection;
    const resultsBox=document.getElementById('inspectionResults');
    if(resultsBox){resultsBox.hidden=!result;resultsBox.classList.toggle('cad-review',!!result?.cadReviewScanned);}
    const cadScan=document.getElementById('scanCadReview');
    const localScan=document.getElementById('scanLocalCad'),scoping=e.mode==='cadScope';
    localScan.disabled=busy||!e.background||!window.requestDraftDenseBranches;
    if(localScan.getAttribute('aria-pressed')!==String(scoping)){
      localScan.setAttribute('aria-pressed',String(scoping));
      localScan.textContent=scoping?'範囲点検を中止（Esc）':'範囲を囲んで主線・枝を点検';
      e.canvas.classList.toggle('cad-scope',scoping);
      if(!result)document.getElementById('candidateSummary').textContent=scoping?'調べる場所をドラッグで囲んでください。':'候補は未検出です。';
    }
    if(cadScan){
      cadScan.disabled=busy||!e.background||!window.requestDraftDenseBranches;
      const label=result?.cadReviewScanned?'復元案を閉じる':'穴列・交差部の復元案';
      if(cadScan.textContent!==label)cadScan.textContent=label;
      cadScan.title=result?.cadReviewScanned?'候補の一覧と強調表示を消します。':'原図と照合して、欠けた円と太い交差部の整理案を表示します。図面は変更しません。';
    }
    for(const id of ['scanCandidates','shortThreshold','gapThreshold','inspectRectClosure','inspectDenseBranches','inspectGaps','inspectOverlap','overlapTolerance','inspectIsolated','isolationDistance','inspectJunctions','inspectContinuity']){const n=document.getElementById(id);if(n)n.disabled=busy;}
    const item=result?.items[result.index],segment=(item&&!['rectClosure','denseBranch'].includes(item.kind)&&item.ref)?e.doc.paths[item.ref[0]]?.segments?.[item.ref[1]]:null;
    const applyCad=document.getElementById('applyCadProposal');
    applyCad.hidden=item?.kind!=='cadReview'||!!item.blocked||e.mode!=='select';
    applyCad.disabled=busy||applyCad.hidden;
    if(!applyCad.hidden){
      applyCad.textContent=item.subkind==='main_gap'?'隙間に直線を追加':item.subkind==='junction'?`赤紫の枝 ${item.suspect_refs.length}本を削除`
        :item.fragment_refs.length?`断片 ${item.fragment_refs.length}本を円に置換`:'この位置に円を追加';
    }
    document.getElementById('moveGapEndpoint').disabled=busy||!['gap','junction'].includes(item?.kind)||segment?.type!=='line';
    document.getElementById('trimOverlap').disabled=busy||item?.kind!=='overlap';
    document.getElementById('editCandidateArc').disabled=busy||segment?.type!=='arc';
    document.getElementById('candidateFilter').disabled=busy||!result;
    document.getElementById('candidateList').disabled=busy||!result?.items.length;
    document.getElementById('previousCandidate').disabled=busy||!result||result.index<=0;
    document.getElementById('nextCandidate').disabled=busy||!result||result.index>=result.items.length-1;
    const kind=document.getElementById('candidateFilter').value,plan=this.batchPlan(e,result,kind),targets=plan.targets,batch=this.selectedBatch(e);
    document.getElementById('selectCandidateBatch').disabled=busy||!targets.size;
    document.getElementById('deleteCandidateBatch').disabled=busy||!batch;
    document.getElementById('deleteCandidateBatch').textContent=batch?`選んだ候補 ${e.selected.size}本を一括削除`:'選んだ候補を一括削除';
    const hint=document.getElementById('candidateBatchHint');
    if(!result)hint.textContent='検出後、種類で絞ってまとめて選択できます。選択しただけでは削除しません。';
    else if(kind==='rectClosure')hint.textContent='「あと1か所で閉じる直角輪郭」は確認用表示のみ（自動適用・一括削除の対象外）です。';
    else if(kind==='denseBranch')hint.textContent='「太線・密集部の余分な枝」は確認用表示のみ（自動削除・一括削除の対象外）です。赤紫＝余分候補、青緑＝残す主線を確認してください。';
    else if(!['all','short','isolated','duplicate'].includes(kind))hint.textContent='この種類は一括削除の対象外です。隙間・接続不足は補修、部分重複は「重複区間を削除」を使ってください。';
    else{
      const breakdown=kind==='all'
        ?`内訳（重複除外後 ${targets.size}本）：孤立 ${plan.countsByKind.isolated}本・完全重複 ${plan.countsByKind.duplicate}本`
        :`内訳：${this.labels[kind]} ${targets.size}本`;
      const excl=[];
      if(plan.excludedProtected)excl.push(`保護範囲で除外 ${plan.excludedProtected}本`);
      if(plan.excludedFilter)excl.push(`選択フィルター外で除外 ${plan.excludedFilter}本`);
      const actualSelected=batch?` ／ 現在の実選択 ${e.selected.size}本`:'';
      const capNote=targets.size>plan.listedCount?`（一覧表示の上限500件を超えて全${targets.size}本を対象）`:'';
      const allShortNote=kind==='all'?'「すべて」では短い線を無差別に選びません（短線の一括削除は候補の種類で「短い線」を選択）。':'';
      const dupNote=kind==='duplicate'?'同一レイヤー・同一線種の重複のみ対象とし、必ず1本を残します。':'';
      const staleNote=this.isStaleBatch(e)?' ※条件変更により古い選択は無効です。再度「候補をまとめて選択」を実行してください。':'';
      hint.textContent=`一覧表示 ${plan.listedCount}件 ／ 一括対象 ${targets.size}本${actualSelected}（${breakdown}${excl.length?' ／ '+excl.join('・'):''}）${capNote}。${allShortNote}${dupNote}${result.incomplete?'検索は上限に達したため、検出できた候補のみが対象です。':''}${staleNote}細部・小円・寸法矢印が含まれる場合があります。削除は「元に戻す」1回で取り消せます。`;
    }
    this.updateDiff(e);
  },
  diffDocSignature(e){
    const doc=e?.doc;
    if(!doc)return 'none';
    const tf=Array.isArray(e.backgroundTransform)?e.backgroundTransform.map(v=>Number(v).toFixed(6)).join(','):'none';
    const texts=(doc.texts||[]).filter(t=>t.source==='ocr'||t.source==='pdf').map(t=>`${t.x.toFixed(1)},${t.y.toFixed(1)},${t.width.toFixed(1)},${t.height.toFixed(1)}`).join(';');
    return `${e.docToken||0}|${e.revision||0}|${e.editSeq||0}|${doc.width}x${doc.height}|t${e.backgroundTurns||0}|${tf}|${e.backgroundData?.length||0}|${this.protectionSignature(e)}|${texts}`;
  },
  probePaperInfo(e){
    const cv=document.createElement('canvas');cv.width=cv.height=32;
    const ctx=cv.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,32,32);ctx.drawImage(e.background,0,0,32,32);
    const data=ctx.getImageData(0,0,32,32).data,levels=new Uint8Array(1024);
    for(let i=0,p=0;i<1024;i++,p+=4)levels[i]=(data[p]*77+data[p+1]*150+data[p+2]*29)>>8;
    levels.sort();
    cv.width=cv.height=0;
    const darkLines=levels[512]>=115;
    const paperGray=darkLines?levels[870]:levels[150];
    return {darkLines,paperGray,paperFill:`rgb(${paperGray},${paperGray},${paperGray})`};
  },
  buildDiffTiles(doc){
    const w=doc.width,h=doc.height;
    if(w<=4096&&h<=4096&&w*h<=8000000){
      return [{mode:'full',ownBox:[0,0,w,h],cropX0:0,cropY0:0,cropW:w,cropH:h}];
    }
    const pad=128,step=2048;
    const tiles=[];
    for(let y0=0;y0<h;y0+=step){
      const y1=Math.min(h,y0+step);
      for(let x0=0;x0<w;x0+=step){
        const x1=Math.min(w,x0+step);
        const cx0=Math.max(0,x0-pad),cy0=Math.max(0,y0-pad);
        const cx1=Math.min(w,x1+pad),cy1=Math.min(h,y1+pad);
        tiles.push({mode:'tile',ownBox:[x0,y0,x1,y1],cropX0:cx0,cropY0:cy0,cropW:cx1-cx0,cropH:cy1-cy0});
      }
    }
    return tiles;
  },
  resetDiff(e,message='原図との差分は未検出です（確認用・自動修正なし）。'){
    this._diffReqId++;
    this._diffJob=null;
    if(e)e.diffInspection=null;
    const list=document.getElementById('diffList');if(list)list.replaceChildren();
    const sum=document.getElementById('diffSummary');if(sum)sum.textContent=message;
    const det=document.getElementById('diffDetail');if(det)det.textContent='候補を選ぶか「前の差分／次の差分」で拡大表示します。図形は変更しません。';
    const box=document.getElementById('diffResults');if(box)box.hidden=true;
    const clr=document.getElementById('clearOriginalDiff');if(clr)clr.hidden=true;
  },
  cancelDiff(e,{keepBusy=false}={}){
    const wasActive=!!this._diffJob;
    this._diffReqId++;
    this._diffJob=null;
    if(wasActive&&!keepBusy){
      try{window.requestDraftDiffInspect?.({requestId:this._diffReqId,mode:'abort'});}catch(_){}
      if(e&&window.probeState?.ready&&!window.DraftRuntime?.failed)e.setBusy(false);
    }
    if(e?.diffInspection||wasActive){
      this.resetDiff(e,'原図との差分検出を中止しました。必要に応じて再検出してください。');
    }
  },
  scanDiff(e){
    if(e.busy||!e.doc)return;
    if(!e.background){
      this.resetDiff(e,'下絵（原図画像）がないため、原図との差分を検出できません。');
      this.updateDiff(e);return;
    }
    if(!window.requestDraftDiffInspect){
      this.resetDiff(e,'差分検出エンジンが利用できません。');
      this.updateDiff(e);return;
    }
    const requestId=++this._diffReqId;
    const doc=e.doc;
    const sig=this.diffDocSignature(e);
    const paper=this.probePaperInfo(e);
    const tiles=this.buildDiffTiles(doc);
    const ocrBoxes=(window.DraftTexts&&Array.isArray(doc.texts))
      ?doc.texts.filter(t=>t.source==='ocr'||t.source==='pdf').map(t=>DraftTexts.bounds(t))
      :[];
    const protectionBoxes=(e.protection||[]).map(b=>b.slice());
    const useStoredAiMaps=tiles.length===1&&!!window.DraftPartialRepair?.hasUsableFullAiMaps?.(e);
    this._diffJob={requestId,doc,sig,paper,tiles,index:0,ocrBoxes,protectionBoxes,useStoredAiMaps,t0:performance.now()};
    e.diffInspection=null;
    e.setBusy(true);
    const status=document.getElementById('status');
    if(status)status.textContent=tiles.length>1?`原図との差分を検出しています（1/${tiles.length}）…`:'原図との差分を検出しています…';
    try{
      this._dispatchNextDiffTile(e);
    }catch(err){
      this._diffJob=null;
      e.setBusy(false);
      this.resetDiff(e,'差分検出に失敗しました：'+(err?.message||err));
      if(status)status.textContent='エラー: '+(err?.message||err);
      this.updateDiff(e);
    }
  },
  _dispatchNextDiffTile(e){
    const job=this._diffJob;
    if(!job||job.requestId!==this._diffReqId||e.doc!==job.doc){
      this._diffJob=null;return;
    }
    const t=job.tiles[job.index];
    const status=document.getElementById('status');
    if(status&&job.tiles.length>1)status.textContent=`原図との差分を検出しています（${job.index+1}/${job.tiles.length}）…`;
    const cv=document.createElement('canvas');
    cv.width=t.cropW;cv.height=t.cropH;
    let grayBuffer;
    try{
      const ctx=cv.getContext('2d');
      ctx.fillStyle=job.paper.paperFill;
      ctx.fillRect(0,0,t.cropW,t.cropH);
      ctx.translate(-t.cropX0,-t.cropY0);
      DraftRotation.drawBackground(e,ctx);
      const rgba=ctx.getImageData(0,0,t.cropW,t.cropH).data;
      const gray=new Uint8Array(t.cropW*t.cropH);
      for(let i=0,p=0;i<gray.length;i++,p+=4)gray[i]=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
      grayBuffer=gray.buffer;
    }finally{
      cv.width=cv.height=0;
    }
    window.requestDraftDiffInspect({
      requestId:job.requestId,
      mode:t.mode,
      width:t.cropW,
      height:t.cropH,
      channels:1,
      pixels:grayBuffer,
      offset:[t.cropX0,t.cropY0],
      ownBox:t.ownBox,
      fullSize:[job.doc.width,job.doc.height],
      darkLines:job.paper.darkLines,
      ocrBoxes:job.ocrBoxes,
      protectionBoxes:job.protectionBoxes,
      useStoredAiMaps:job.useStoredAiMaps,
      finalize:job.index===job.tiles.length-1
    });
  },
  receiveDiff(e,data){
    const job=this._diffJob;
    if(!job||data.requestId!==this._diffReqId||data.requestId!==job.requestId)return;
    const status=document.getElementById('status');
    if(data.error){
      this._diffJob=null;
      e.setBusy(false);
      this.resetDiff(e,'差分検出に失敗しました：'+data.error);
      if(status)status.textContent='エラー: '+data.error;
      this.updateDiff(e);return;
    }
    if(!data.done){
      job.index++;
      if(job.index<job.tiles.length){
        try{this._dispatchNextDiffTile(e);}
        catch(err){
          this._diffJob=null;e.setBusy(false);
          this.resetDiff(e,'差分検出に失敗しました：'+(err?.message||err));
          if(status)status.textContent='エラー: '+(err?.message||err);
          this.updateDiff(e);
        }
        return;
      }
    }
    this._diffJob=null;
    e.setBusy(false);
    // Guard against stale completion if document mutated while tile ran.
    if(e.doc!==job.doc||this.diffDocSignature(e)!==job.sig){
      this.resetDiff(e,'図面が変更されたため差分結果を破棄しました。再検出してください。');
      this.updateDiff(e);return;
    }
    const elapsedMs=Math.round(performance.now()-job.t0);
    const tileDroppedMissing=Number(data.tile_dropped_missing)||0;
    const tileDroppedConnection=Number(data.tile_dropped_connection)||0;
    e.diffInspection={
      sig:job.sig,
      allItems:Array.isArray(data.items)?data.items:[],
      items:[],
      counts:data.counts||{missing_in_vector:0,extra_in_vector:0,connection_suspect:0,total:0},
      truncated:!!data.truncated,
      listTruncated:!!data.list_truncated,
      tileTruncated:!!data.tile_truncated,
      truncatedTiles:Number(data.truncated_tiles)||0,
      tileDroppedMissing,
      tileDroppedConnection,
      tileDroppedTotal:tileDroppedMissing+tileDroppedConnection,
      lw:Number(data.lw)||2.0,
      tilesCount:Number(data.tilesCount)||job.tiles.length,
      elapsedMs,
      index:-1
    };
    const filterEl=document.getElementById('diffFilter');
    if(filterEl)filterEl.value='all';
    this.filterDiff(e);
    const c=e.diffInspection.counts;
    const truncNote=this.diffTruncationNote(e.diffInspection);
    if(status){
      status.textContent=c.total
        ?`原図との差分を ${c.total}件 検出しました（原図のみ ${c.missing_in_vector} / 変換後のみ ${c.extra_in_vector} / 接続疑い ${c.connection_suspect}）。${truncNote?truncNote+' ':''}自動修正は行いません。`
        :`原図との大きな差分候補は見つかりませんでした（確認用・図形未変更）。${truncNote?' '+truncNote:''}`;
    }
  },
  diffTruncationNote(state){
    if(!state)return '';
    const notes=[];
    if(state.tileTruncated){
      const tCount=state.truncatedTiles||1;
      const dropped=state.tileDroppedTotal||0;
      const dropStr=dropped>0?`（省略 ${dropped}件）`:'';
      notes.push(`※一部領域（${tCount}領域）でタイル上限に達し打ち切りました${dropStr}`);
    }
    if(state.listTruncated||(state.truncated&&!state.tileTruncated)){
      notes.push('※全体表示は先頭500件まで');
    }
    return notes.join(' ');
  },
  filterDiff(e){
    if(e.busy||!e.diffInspection)return;
    const state=e.diffInspection;
    const kind=document.getElementById('diffFilter')?.value||'all';
    state.items=kind==='all'?state.allItems:state.allItems.filter(it=>it.kind===kind);
    state.index=-1;
    const list=document.getElementById('diffList');
    if(list){
      list.replaceChildren();
      state.items.forEach((it,i)=>{
        const m=this.diffMeta[it.kind]||{label:it.kind,shortTag:'?'};
        const subSuffix=it.kind==='extra_in_vector'&&it.subkind==='partial_span'?'・区間':'';
        const lenStr=it.kind==='connection_suspect'?`隙間 ${Number(it.length).toFixed(1)}px`:`長さ ${Math.round(Number(it.length)||0)}px`;
        const tagNote=(it.notes&&it.notes.length)?` [${it.notes[0]}]`:'';
        list.add(new Option(`${i+1}. [${m.shortTag}:${m.label}${subSuffix}] ${lenStr}${tagNote}`,String(i)));
      });
      list.selectedIndex=-1;
    }
    const c=state.counts;
    const sum=document.getElementById('diffSummary');
    if(sum){
      const tileNote=state.tilesCount>1?`（${state.tilesCount}分割解析）`:'';
      const truncNote=this.diffTruncationNote(state);
      sum.textContent=`原図のみ(赤) ${c.missing_in_vector} / 変換後のみ(青) ${c.extra_in_vector} / 接続疑い(橙) ${c.connection_suspect}件${tileNote}${truncNote?' '+truncNote:''}`;
    }
    const det=document.getElementById('diffDetail');
    if(det){
      det.textContent=state.items.length
        ?'候補を選ぶか「次の差分」で拡大表示します。読み取り専用のため、図形・縮尺・DXFは変更しません。'
        :'この種類の差分候補はありません。';
    }
    this.updateDiff(e);
    e.draw();
  },
  focusDiff(e,index){
    if(e.busy||!e.diffInspection)return;
    const state=e.diffInspection;
    if(index<0||index>=state.items.length)return;
    state.index=index;
    const item=state.items[index];
    const b=item.bbox||[item.center[0]-10,item.center[1]-10,item.center[0]+10,item.center[1]+10];
    const r=e.canvas.getBoundingClientRect();
    const pad=Math.max(40,Math.max(b[2]-b[0],b[3]-b[1])*0.6);
    e.view.scale=Math.max(.005,Math.min(6,(r.width-48)/Math.max(60,b[2]-b[0]+pad*2),(r.height-48)/Math.max(60,b[3]-b[1]+pad*2)));
    e.view.x=r.width/2-(b[0]+b[2])/2*e.view.scale;
    e.view.y=r.height/2-(b[1]+b[3])/2*e.view.scale;
    const list=document.getElementById('diffList');
    if(list)list.value=String(index);
    const m=this.diffMeta[item.kind]||{label:item.kind,shortTag:'',desc:''};
    const isPartialExtra=item.kind==='extra_in_vector'&&item.subkind==='partial_span';
    const desc=isPartialExtra?'変換後の線の一部区間に、原図の線跡が見当たりません（青い強調区間のみ確認してください）。':m.desc;
    const notesStr=(item.notes&&item.notes.length)?` 補足：${item.notes.join('・')}。`:'';
    const metricStr=item.kind==='connection_suspect'
      ?`隙間約 ${Number(item.length).toFixed(1)}px`
      :(isPartialExtra?`原図にない連続区間約 ${Math.round(Number(item.length)||0)}px`:`対象長さ約 ${Math.round(Number(item.length)||0)}px`);
    const det=document.getElementById('diffDetail');
    if(det)det.textContent=`${index+1}/${state.items.length} [${m.shortTag}：${m.label}${isPartialExtra?'・区間':''}] ${metricStr}（優先度 ${Math.round((item.priority||0)*100)}%）。${desc}${notesStr} 確認用表示のみで自動修正はしません。`;
    this.updateDiff(e);
    e.draw();
  },
  updateDiff(e){
    const scanBtn=document.getElementById('scanOriginalDiff');
    if(!scanBtn)return;
    if(e?.diffInspection&&e.diffInspection.sig!==this.diffDocSignature(e)){
      this.resetDiff(e,'図面が変更されたため差分候補をクリアしました。「原図との差分を検出」で再検出してください。');
    }
    const state=e?.diffInspection||null;
    const busy=!!e?.busy||!e?.doc;
    const hasBg=!!e?.background;
    scanBtn.disabled=busy||!hasBg;
    scanBtn.title=hasBg?'原図（下絵）と変換後の線を比較し、見落とし・余分な線・接続疑いを一覧表示します（自動修正なし）':'下絵（原図画像）がない図面では差分検出できません';
    const clrBtn=document.getElementById('clearOriginalDiff');
    if(clrBtn){clrBtn.hidden=!state;clrBtn.disabled=busy||!state;}
    const resultsBox=document.getElementById('diffResults');
    if(resultsBox)resultsBox.hidden=!state;
    const filterEl=document.getElementById('diffFilter');
    if(filterEl)filterEl.disabled=busy||!state;
    const listEl=document.getElementById('diffList');
    if(listEl)listEl.disabled=busy||!state||!state.items.length;
    const prevBtn=document.getElementById('prevDiffCandidate');
    if(prevBtn)prevBtn.disabled=busy||!state||state.index<=0;
    const nextBtn=document.getElementById('nextDiffCandidate');
    if(nextBtn)nextBtn.disabled=busy||!state||!state.items.length||state.index>=state.items.length-1;
  },
  drawDiff(e,c){
    const state=e?.diffInspection;
    if(!state||!state.items.length||e.comparing)return;
    const scale=e.view.scale;
    const drawItem=(item,focused)=>{
      const m=this.diffMeta[item.kind]||this.diffMeta.missing_in_vector;
      c.save();
      if(item.kind==='missing_in_vector'){
        const polys=(Array.isArray(item.polylines)&&item.polylines.length)?item.polylines:(item.polyline?[item.polyline]:[]);
        const tracePolys=()=>{
          c.beginPath();
          for(const poly of polys){
            if(!poly||poly.length<2)continue;
            c.moveTo(poly[0][0],poly[0][1]);
            for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
          }
          c.stroke();
        };
        if(focused){
          c.strokeStyle='rgba(255,255,255,.92)';c.lineWidth=6/scale;c.setLineDash([]);tracePolys();
        }
        c.strokeStyle=m.color;c.lineWidth=(focused?3.2:2.2)/scale;
        c.setLineDash(focused?[]:[6/scale,3/scale]);
        tracePolys();
        c.setLineDash([]);
        if(!polys.length||focused||(Math.max(item.bbox[2]-item.bbox[0],item.bbox[3]-item.bbox[1])*scale<16)){
          const b=item.bbox,pad=(focused?6:3)/scale;
          c.fillStyle=m.fill;c.fillRect(b[0]-pad,b[1]-pad,b[2]-b[0]+pad*2,b[3]-b[1]+pad*2);
          c.strokeStyle=m.color;c.lineWidth=(focused?2:1.2)/scale;c.strokeRect(b[0]-pad,b[1]-pad,b[2]-b[0]+pad*2,b[3]-b[1]+pad*2);
        }
      }else if(item.kind==='extra_in_vector'){
        const ref=item.ref,seg=ref?e.doc?.paths?.[ref[0]]?.segments?.[ref[1]]:null;
        const isPartial=item.subkind==='partial_span'&&Array.isArray(item.polyline)&&item.polyline.length>=2;
        if(isPartial){
          const poly=item.polyline;
          if(focused&&seg){
            c.strokeStyle='rgba(37,99,235,.28)';c.lineWidth=1.5/scale;c.setLineDash([4/scale,4/scale]);
            c.beginPath();DraftGeometry.trace(c,seg);c.stroke();c.setLineDash([]);
          }
          const traceRun=()=>{
            c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
            for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
            c.stroke();
          };
          if(focused){
            c.strokeStyle='rgba(255,255,255,.94)';c.lineWidth=6.5/scale;traceRun();
          }
          c.strokeStyle=m.color;c.lineWidth=(focused?3.8:2.8)/scale;traceRun();
          for(const ep of [poly[0],poly[poly.length-1]]){
            c.beginPath();c.arc(ep[0],ep[1],(focused?4.5:3)/scale,0,Math.PI*2);c.fillStyle=m.fill;c.fill();c.stroke();
          }
        }else if(seg){
          if(focused){
            c.strokeStyle='rgba(255,255,255,.92)';c.lineWidth=6.5/scale;c.beginPath();DraftGeometry.trace(c,seg);c.stroke();
          }
          c.strokeStyle=m.color;c.lineWidth=(focused?3.6:2.6)/scale;c.beginPath();DraftGeometry.trace(c,seg);c.stroke();
        }
        if(focused&&item.bbox){
          const b=item.bbox,pad=6/scale;
          c.strokeStyle=m.color;c.lineWidth=1.5/scale;c.setLineDash([5/scale,3/scale]);
          c.strokeRect(b[0]-pad,b[1]-pad,b[2]-b[0]+pad*2,b[3]-b[1]+pad*2);c.setLineDash([]);
        }
      }else if(item.kind==='connection_suspect'){
        const pts=item.points;
        if(pts&&pts.length===2){
          if(focused){
            c.strokeStyle='rgba(255,255,255,.92)';c.lineWidth=6/scale;c.beginPath();c.moveTo(...pts[0]);c.lineTo(...pts[1]);c.stroke();
          }
          c.strokeStyle=m.color;c.lineWidth=(focused?3.2:2.2)/scale;c.setLineDash([4/scale,3/scale]);
          c.beginPath();c.moveTo(...pts[0]);c.lineTo(...pts[1]);c.stroke();c.setLineDash([]);
          for(const pt of pts){
            c.beginPath();c.arc(pt[0],pt[1],(focused?6:4)/scale,0,Math.PI*2);c.fillStyle=m.fill;c.fill();c.stroke();
          }
        }
        if(focused&&item.bbox){
          const b=item.bbox,pad=8/scale;
          c.strokeStyle=m.color;c.lineWidth=1.5/scale;c.setLineDash([5/scale,3/scale]);
          c.strokeRect(b[0]-pad,b[1]-pad,b[2]-b[0]+pad*2,b[3]-b[1]+pad*2);c.setLineDash([]);
        }
      }
      if(focused&&item.bbox){
        const b=item.bbox,isPartial=item.kind==='extra_in_vector'&&item.subkind==='partial_span';
        const tagText=`${m.shortTag}：${m.label}${isPartial?'（区間）':''}`;
        const fs=12/scale,padX=6/scale,padY=3/scale;
        c.font=`600 ${fs}px system-ui,sans-serif`;
        const tw=c.measureText(tagText).width;
        const lx=b[0],ly=b[1]-8/scale-fs-padY*2;
        c.fillStyle=m.color;
        c.fillRect(lx,ly,tw+padX*2,fs+padY*2);
        c.fillStyle='#ffffff';c.textBaseline='top';c.textAlign='left';
        c.fillText(tagText,lx+padX,ly+padY);
      }
      c.restore();
    };
    const focusedRc=(e.inspection?.items?.[e.inspection.index]?.kind==='rectClosure')?e.inspection.items[e.inspection.index]:null;
    const isCoveredByFocusedRc=item=>{
      if(!focusedRc||item.kind!=='connection_suspect'||!Array.isArray(item.points))return false;
      return this._sameBridgeSpot(item.points,item.refs,focusedRc,6.0);
    };
    for(let i=0;i<state.items.length;i++){
      if(i!==state.index&&!isCoveredByFocusedRc(state.items[i]))drawItem(state.items[i],false);
    }
    if(state.index>=0&&state.index<state.items.length&&!isCoveredByFocusedRc(state.items[state.index])){
      drawItem(state.items[state.index],true);
    }
  },
  draw(e,c){
    const scope=e.inspection?.cadScope;
    if(scope&&e.inspection.index<0&&e.mode==='select'){
      c.save();c.strokeStyle='#0f766e';c.lineWidth=1.5/e.view.scale;
      c.setLineDash([6/e.view.scale,4/e.view.scale]);
      c.strokeRect(scope[0],scope[1],scope[2]-scope[0],scope[3]-scope[1]);c.restore();
    }
    const item=e.inspection?.items[e.inspection.index];
    if(!item||e.mode!=='select')return;
    const scale=e.view.scale;
    if(item.kind==='cadReview'){
      c.save();c.lineCap='round';
      const drawRef=([pi,si],color)=>{
        const seg=e.doc.paths[pi]?.segments[si];if(!seg)return;
        c.beginPath();c.strokeStyle=color;c.lineWidth=2.7/scale;
        if(seg.type==='arc'){
          const rad=Math.PI/180;
          c.arc(...seg.center,seg.radius,seg.start_deg*rad,(seg.start_deg+seg.extent_deg)*rad,seg.extent_deg<0);
        }
        else if(seg.type==='line'){c.moveTo(...seg.p0);c.lineTo(...seg.p1);}
        c.stroke();
      };
      c.setLineDash([]);
      for(const ref of item.support_refs||item.keep_refs||[])drawRef(ref,'#0d9488');
      if(item.subkind==='main_gap'){
        c.beginPath();c.moveTo(...item.bridge[0]);c.lineTo(...item.bridge[1]);
        c.strokeStyle='rgba(255,255,255,.8)';c.lineWidth=5/scale;c.stroke();
        c.setLineDash([5/scale,3/scale]);c.strokeStyle='#e45c10';c.lineWidth=3/scale;c.stroke();
      }else if(item.subkind==='hole_row'){
        c.beginPath();c.arc(...item.center,item.radius,0,2*Math.PI);
        c.strokeStyle='rgba(255,255,255,.8)';c.lineWidth=5/scale;c.stroke();
        for(const ref of item.fragment_refs)drawRef(ref,'#e11d48');
        c.beginPath();c.arc(...item.center,item.radius,0,2*Math.PI);
        c.setLineDash([6/scale,4/scale]);c.strokeStyle='#e45c10';c.lineWidth=3/scale;c.stroke();
      }else{
        for(const ref of item.suspect_refs)drawRef(ref,'#e11d48');
      }
      c.restore();return;
    }
    if(item.kind==='rectClosure'){
      const poly=item.closed_polygon||[];
      const contour=item.contour_polyline||[];
      const bridge=item.bridge_points||item.points||[];
      c.save();
      // 1. Subtle teal fill showing the closed contour area
      if(poly.length>=3){
        c.fillStyle='rgba(13,148,136,0.08)';
        c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
        for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
        c.closePath();c.fill();
      }
      // 2. Existing closing contour edges highlighted clearly in teal (#0d9488)
      if(contour.length>=2){
        c.lineCap='round';c.lineJoin='round';
        c.strokeStyle='rgba(13,148,136,0.26)';c.lineWidth=8/scale;c.setLineDash([]);
        c.beginPath();c.moveTo(contour[0][0],contour[0][1]);
        for(let k=1;k<contour.length;k++)c.lineTo(contour[k][0],contour[k][1]);
        c.stroke();
        c.strokeStyle='#0d9488';c.lineWidth=2.6/scale;
        c.beginPath();c.moveTo(contour[0][0],contour[0][1]);
        for(let k=1;k<contour.length;k++)c.lineTo(contour[k][0],contour[k][1]);
        c.stroke();
      }
      // 3. The single missing closing connection highlighted boldly in orange (#ea580c) dashed + halo
      if(bridge.length>=2){
        c.lineCap='round';c.lineJoin='round';
        c.strokeStyle='rgba(255,255,255,0.95)';c.lineWidth=6.5/scale;c.setLineDash([]);
        c.beginPath();c.moveTo(bridge[0][0],bridge[0][1]);
        for(let k=1;k<bridge.length;k++)c.lineTo(bridge[k][0],bridge[k][1]);
        c.stroke();
        c.strokeStyle='#ea580c';c.lineWidth=3.4/scale;c.setLineDash([6/scale,3/scale]);
        c.beginPath();c.moveTo(bridge[0][0],bridge[0][1]);
        for(let k=1;k<bridge.length;k++)c.lineTo(bridge[k][0],bridge[k][1]);
        c.stroke();
        c.setLineDash([]);
        // Endpoint rings at bridge ends
        for(const pt of [bridge[0],bridge[bridge.length-1]]){
          c.beginPath();c.arc(pt[0],pt[1],5.2/scale,0,Math.PI*2);
          c.fillStyle='rgba(234,88,12,0.18)';c.fill();
          c.strokeStyle='#ea580c';c.lineWidth=2/scale;c.stroke();
        }
        // Distinct diamond vertex marker when closing a missing 90deg corner
        if(item.corner_vertex){
          const [vx,vy]=item.corner_vertex,d=5.5/scale;
          c.beginPath();c.moveTo(vx,vy-d);c.lineTo(vx+d,vy);c.lineTo(vx,vy+d);c.lineTo(vx-d,vy);c.closePath();
          c.fillStyle='#ffffff';c.fill();c.strokeStyle='#ea580c';c.lineWidth=2.2/scale;c.stroke();
        }
      }
      // 4. Two distinct non-overlapping badges: closing contour (teal) vs closing bridge (orange)
      const drawBadge=(text,x,y,bg)=>{
        const fs=12/scale,padX=6/scale,padY=3/scale;
        c.font=`600 ${fs}px system-ui,sans-serif`;
        const tw=c.measureText(text).width;
        c.fillStyle=bg;c.fillRect(x,y,tw+padX*2,fs+padY*2);
        c.fillStyle='#ffffff';c.textBaseline='top';c.textAlign='left';
        c.fillText(text,x+padX,y+padY);
      };
      const cb=item.contour_bbox,bb=item.bridge_bbox;
      const fs=12/scale,bh=fs+6/scale;
      if(bb){
        drawBadge(`つなぐ区間（約${Number(item.length).toFixed(1)}px）`,bb[0],bb[1]-bh-8/scale,'#ea580c');
      }
      if(cb){
        // Place contour label at bottom-left of contour so it never collides with top-side bridge badge
        const cy=(bb&&Math.abs(bb[3]-cb[3])<24/scale)?cb[1]-bh-8/scale:cb[3]+8/scale;
        const cx=(bb&&Math.abs(cy-(bb[1]-bh-8/scale))<bh*1.4)?Math.max(cb[0],bb[2]+12/scale):cb[0];
        drawBadge(`閉じる輪郭（${item.shapeLabel||'直角輪郭'}・${item.n_sides||4}辺）`,cx,cy,'#0d9488');
      }
      c.restore();
      return;
    }
    if(item.kind==='denseBranch'){
      const keeps=item.keep_polylines||[];
      const suspects=item.suspect_polylines||[];
      const sb=item.site_bbox||item.bbox;
      c.save();
      c.lineCap='round';c.lineJoin='round';
      // 1. Primary main lines to KEEP highlighted in crisp teal (#0d9488) with soft translucent halo
      for(const poly of keeps){
        if(!Array.isArray(poly)||poly.length<2)continue;
        c.strokeStyle='rgba(13,148,136,0.22)';c.lineWidth=8/scale;c.setLineDash([]);
        c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
        for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
        c.stroke();
        c.strokeStyle='#0d9488';c.lineWidth=2.6/scale;
        c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
        for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
        c.stroke();
      }
      // 2. Subtle dashed crimson guide box around the site so tiny branches stand out immediately
      if(sb){
        const pad=8/scale;
        c.fillStyle='rgba(225,29,72,0.06)';
        c.fillRect(sb[0]-pad,sb[1]-pad,sb[2]-sb[0]+pad*2,sb[3]-sb[1]+pad*2);
        c.strokeStyle='rgba(225,29,72,0.55)';c.lineWidth=1.3/scale;c.setLineDash([4/scale,3/scale]);
        c.strokeRect(sb[0]-pad,sb[1]-pad,sb[2]-sb[0]+pad*2,sb[3]-sb[1]+pad*2);
        c.setLineDash([]);
      }
      // 3. Suspected extra branches highlighted boldly on top in crimson/magenta (#e11d48) with white halo + endpoint markers
      for(const poly of suspects){
        if(!Array.isArray(poly)||poly.length<2)continue;
        c.strokeStyle='rgba(255,255,255,0.95)';c.lineWidth=6.5/scale;c.setLineDash([]);
        c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
        for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
        c.stroke();
        c.strokeStyle='#e11d48';c.lineWidth=3.4/scale;c.setLineDash([]);
        c.beginPath();c.moveTo(poly[0][0],poly[0][1]);
        for(let k=1;k<poly.length;k++)c.lineTo(poly[k][0],poly[k][1]);
        c.stroke();
        for(const pt of [poly[0],poly[poly.length-1]]){
          c.beginPath();c.arc(pt[0],pt[1],3.4/scale,0,Math.PI*2);
          c.fillStyle='#ffffff';c.fill();
          c.strokeStyle='#e11d48';c.lineWidth=1.8/scale;c.stroke();
        }
      }
      // 4. Two distinct non-overlapping badges: suspect extra branches (crimson) vs kept main lines (teal)
      const drawBadge=(text,x,y,bg)=>{
        const fs=12/scale,padX=6/scale,padY=3/scale;
        c.font=`600 ${fs}px system-ui,sans-serif`;
        const tw=c.measureText(text).width;
        c.fillStyle=bg;c.fillRect(x,y,tw+padX*2,fs+padY*2);
        c.fillStyle='#ffffff';c.textBaseline='top';c.textAlign='left';
        c.fillText(text,x+padX,y+padY);
      };
      if(sb){
        const fs=12/scale,bh=fs+6/scale;
        drawBadge(`余分な枝候補（${item.suspect_count||suspects.length}本）`,sb[0]-8/scale,sb[1]-bh-12/scale,'#e11d48');
        if(keeps.length){
          drawBadge(`残す主線（${item.keep_count||keeps.length}本）`,sb[0]-8/scale,sb[3]+12/scale,'#0d9488');
        }
      }
      c.restore();
      return;
    }
    if(!['gap','junction','overlap'].includes(item.kind)||!e.selected.has(item.ref.join(':')))return;
    if(item.kind==='overlap'){
      const reference=e.doc.paths[item.reference[0]].segments[item.reference[1]];DraftWorkflow.stroke(e,c,reference,'#168547',true);
      c.strokeStyle='#dc2626';c.lineWidth=4/e.view.scale;c.beginPath();c.moveTo(...item.points[0]);c.lineTo(...item.points[1]);c.stroke();return;
    }
    c.save();
    c.strokeStyle='rgba(255,255,255,.9)';c.lineWidth=4.5/scale;c.beginPath();c.moveTo(...item.points[0]);c.lineTo(...item.points[1]);c.stroke();
    c.strokeStyle='#0077b6';c.lineWidth=2.2/scale;c.setLineDash([4/scale,3/scale]);c.beginPath();c.moveTo(...item.points[0]);c.lineTo(...item.points[1]);c.stroke();c.setLineDash([]);
    for(const p of item.points){c.beginPath();c.arc(...p,5/scale,0,Math.PI*2);c.stroke();}
    c.restore();
  }
};
