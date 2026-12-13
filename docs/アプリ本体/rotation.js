// Keep the original PNG and comparison geometry; rotate their canvas presentation losslessly.
window.DraftRotation={
  // Separate raw raster input/processing buffer ceiling from post-rotation logical drawing bounds.
  MAX_RASTER_SIDE:20000,
  MAX_RASTER_PIXELS:40000000,
  MAX_LOGICAL_SIDE:30000,
  MAX_LOGICAL_PIXELS:85000000,
  point(p,w,h,d){return d===1?[h-p[1],p[0]]:[p[1],w-p[0]];},
  turns(n){return (n%4+4)%4;},
  quarterMatrix(w,h,d){
    return [[1,0,0,1,0,0],[0,1,-1,0,h,0],[-1,0,0,-1,w,h],[0,-1,1,0,0,w]][this.turns(d)];
  },
  map(m,[x,y]){return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];},
  compose(a,b){
    const [x,y]=this.map(a,[b[4],b[5]]);
    return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],
      a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],x,y];
  },
  validateMatrix(m){
    if(m==null)return null;
    if(!Array.isArray(m)||m.length!==6||m.some(v=>!Number.isFinite(v)||Math.abs(v)>1e7)
      ||Math.abs(m[0]*m[3]-m[1]*m[2])<1e-8)throw Error('図面の回転状態が不正です。');
    return m;
  },
  pngDimensions(dataUrl){
    if(typeof dataUrl!=='string'||!dataUrl.startsWith('data:image/png;base64,'))return null;
    const b64=dataUrl.slice(22,54);
    if(b64.length<32||!/^[A-Za-z0-9+/]{32}$/.test(b64))return null;
    const bin=atob(b64),b=i=>bin.charCodeAt(i);
    if(b(0)!==137||b(1)!==80||b(2)!==78||b(3)!==71||b(4)!==13||b(5)!==10||b(6)!==26||b(7)!==10)return null;
    if(b(12)!==73||b(13)!==72||b(14)!==68||b(15)!==82)return null;
    const width=((b(16)<<24)|(b(17)<<16)|(b(18)<<8)|b(19))>>>0;
    const height=((b(20)<<24)|(b(21)<<16)|(b(22)<<8)|b(23))>>>0;
    return {width,height};
  },
  validateSourceSize(size){
    if(size==null)return null;
    if(!Array.isArray(size)||size.length!==2||!Number.isInteger(size[0])||!Number.isInteger(size[1])
      ||size[0]<1||size[1]<1||size[0]>this.MAX_RASTER_SIDE||size[1]>this.MAX_RASTER_SIDE
      ||size[0]*size[1]>this.MAX_RASTER_PIXELS){
      throw Error('基準寸法が不正です。');
    }
    return [size[0],size[1]];
  },
  resolveSourceSize(p){
    const saved=this.validateSourceSize(p?.sourceSize);
    if(p&&!p.backgroundTransform&&!p.baselineTransform&&Number.isInteger(p.width)&&Number.isInteger(p.height)&&p.width>=1&&p.height>=1){
      const hasBg=!!(p.background||p.backgroundData);
      const turns=hasBg?(p.backgroundTurns??0):(p.baselineTurns??p.backgroundTurns??0);
      const sz=turns%2?[p.height,p.width]:[p.width,p.height];
      return this.validateSourceSize(sz);
    }
    return saved;
  },
  isRotatedFrame(p){return !!(p&&(p.backgroundTransform||p.baselineTransform));},
  validateProjectDimensions(p,errorMsg='画像寸法が不正です。'){
    const w=p?.width,h=p?.height;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1)throw Error(errorMsg);
    if(p.sourceSize!==undefined&&p.sourceSize!==null)this.validateSourceSize(p.sourceSize);
    if(p.background){
      const png=this.pngDimensions(p.background);
      if(png&&(png.width<1||png.height<1||png.width>this.MAX_RASTER_SIDE||png.height>this.MAX_RASTER_SIDE||png.width*png.height>this.MAX_RASTER_PIXELS)){
        throw Error('下絵の画像寸法が上限を超えています。');
      }
    }
    const rotated=this.isRotatedFrame(p);
    const maxSide=rotated?this.MAX_LOGICAL_SIDE:this.MAX_RASTER_SIDE;
    const maxArea=rotated?this.MAX_LOGICAL_PIXELS:this.MAX_RASTER_PIXELS;
    if(w>maxSide||h>maxSide||w*h>maxArea)throw Error(errorMsg);
  },
  bounds(b,rotate){
    const pts=[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]].map(rotate);
    const x=pts.map(p=>p[0]),y=pts.map(p=>p[1]);
    return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
  },
  sourceCorners(e){
    if(e.backgroundTransform){
      return [[0,0],[1,0],[1,1],[0,1]].map(p=>this.map(e.backgroundTransform,p));
    }
    if(e.baselineTransform&&Array.isArray(e.sourceSize)&&e.sourceSize.length===2){
      const [sw,sh]=e.sourceSize;
      return [[0,0],[sw,0],[sw,sh],[0,sh]].map(p=>this.map(e.baselineTransform,p));
    }
    return [[0,0],[e.doc.width,0],[e.doc.width,e.doc.height],[0,e.doc.height]];
  },
  rotatedContentBounds(e,m,angleDeg){
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    const addPt=([x,y])=>{if(x<minX)minX=x;if(y<minY)minY=y;if(x>maxX)maxX=x;if(y>maxY)maxY=y;};
    const addBox=b=>{if(b[0]<minX)minX=b[0];if(b[1]<minY)minY=b[1];if(b[2]>maxX)maxX=b[2];if(b[3]>maxY)maxY=b[3];};
    for(const c of this.sourceCorners(e))addPt(this.map(m,c));
    const angleRad=angleDeg*Math.PI/180;
    for(const path of e.doc.paths||[]){
      for(const s of path.segments||[]){
        if(s.type==='line'){addPt(this.map(m,s.p0));addPt(this.map(m,s.p1));}
        else if(s.type==='arc'){
          const rot={...s,center:this.map(m,s.center),start_deg:s.start_deg+angleDeg};
          addBox(window.DraftGeometry?DraftGeometry.bounds(rot):[rot.center[0]-rot.radius,rot.center[1]-rot.radius,rot.center[0]+rot.radius,rot.center[1]+rot.radius]);
        }else if(s.type==='ellipse'){
          const rot={...s,center:this.map(m,s.center),rotation:s.rotation+angleRad};
          addBox(window.DraftGeometry?DraftGeometry.bounds(rot):[rot.center[0]-rot.rx,rot.center[1]-rot.rx,rot.center[0]+rot.rx,rot.center[1]+rot.rx]);
        }
      }
    }
    if(window.DraftTexts){
      for(const t of e.doc.texts||[])for(const c of DraftTexts.corners(t))addPt(this.map(m,c));
    }
    for(const pt of e.calibration?.points||[])addPt(this.map(m,pt));
    for(const pt of e.measurePoints||[])addPt(this.map(m,pt));
    return [minX,minY,maxX,maxY];
  },
  referenceLine(e){
    if(!e.doc||e.selected.size!==1)return null;
    const [pi,si]=[...e.selected][0].split(':').map(Number),s=e.doc.paths[pi]?.segments[si];
    return s?.type==='line'&&Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1])>1e-6?s:null;
  },
  prepareAngle(e,a,b){
    const norm=Math.hypot(a,b);
    if(!Number.isFinite(norm)||norm<1e-9)throw Error('回転角が不正です。');
    const c=a/norm,s=b/norm;
    if(Math.abs(s)<1e-10&&c>0)return null;
    const m=[c,s,-s,c,0,0];
    const angleDeg=Math.atan2(s,c)*180/Math.PI;
    const [x0,y0,x1,y1]=this.rotatedContentBounds(e,m,angleDeg);
    const w=Math.max(1,Math.ceil(x1-x0-1e-6)),h=Math.max(1,Math.ceil(y1-y0-1e-6));
    if(w>this.MAX_LOGICAL_SIDE||h>this.MAX_LOGICAL_SIDE||w*h>this.MAX_LOGICAL_PIXELS){
      throw Error('傾き補正後の図面が論理座標の上限を超えるため、回転できません。');
    }
    m[4]=-x0;m[5]=-y0;
    const meta=this.metadata(e,m,w,h,angleDeg,0);
    return {meta,rotation:[c,s,m[4],m[5]]};
  },
  prepareLevel(e){
    const s=this.referenceLine(e);
    if(!s)throw Error('水平の基準にする直線を1本選択してください。');
    let dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1];
    if(dx<0||(dx===0&&dy<0)){dx=-dx;dy=-dy;}
    const length=Math.hypot(dx,dy);
    if(Math.abs(dy/length)<1e-10)return null;
    return this.prepareAngle(e,dx/length,-dy/length);
  },
  prepare(e,action){
    const d=action==='rotateCW'?1:action==='rotateCCW'?-1:action==='undo'?-(e.rotationUndo.at(-1)||0):action==='redo'?(e.rotationRedo.at(-1)||0):0;
    if(!d)return null;
    const w=e.doc.width,h=e.doc.height;
    return this.metadata(e,this.quarterMatrix(w,h,d),h,w,d*90,d);
  },
  metadata(e,m,width,height,angle,d){
    const rotate=p=>this.map(m,p);
    const calibration=c=>c?DraftMeasure.validate({...c,points:c.points.map(rotate)}):null;
    const measurePoints=e.measurePoints.map(rotate);
    if(measurePoints.some(p=>p.some(v=>!Number.isFinite(v)||Math.abs(v)>1e7)))throw Error('回転後の測定点が範囲外です。');
    const protection=e.protection.map(b=>this.bounds(b,rotate).map(v=>Math.max(-1e7,Math.min(1e7,v))));
    const transformedTexts=(e.doc.texts||[]).map(t=>{
      const [x,y]=rotate([t.x,t.y]);return {...t,x,y,angle:t.angle+angle};
    });
    const w=e.doc.width,h=e.doc.height,odd=e.backgroundTurns%2;
    const rawBackground=this.compose(this.quarterMatrix(odd?h:w,odd?w:h,e.backgroundTurns),[odd?h:w,0,0,odd?w:h,0,0]);
    const backgroundTransform=(!d||e.backgroundTransform)&&e.backgroundData?this.compose(m,e.backgroundTransform||rawBackground):null;
    const baselineTransform=(!d||e.baselineTransform)?this.compose(m,e.baselineTransform||this.quarterMatrix(e.baselineTurns%2?h:w,e.baselineTurns%2?w:h,e.baselineTurns)):null;
    const regionBox=e.regionBox?this.bounds(e.regionBox,rotate).map((v,i)=>Math.max(0,Math.min(i%2?height:width,i<2?Math.floor(v):Math.ceil(v)))):null;
    return {width,height,texts:window.DraftTexts?DraftTexts.validate(transformedTexts):[],backgroundTurns:this.turns(e.backgroundTurns+d),baselineTurns:this.turns(e.baselineTurns+d),
      backgroundTransform:this.validateMatrix(backgroundTransform),baselineTransform:this.validateMatrix(baselineTransform),calibration:calibration(e.calibration),scaleHistory:e.scaleHistory.map(calibration),measurePoints,protection,regionBox};
  },
  apply(e,meta){
    e.doc.width=meta.width;e.doc.height=meta.height;
    if(meta.texts)e.doc.texts=meta.texts;
    for(const key of ['backgroundTurns','baselineTurns','backgroundTransform','baselineTransform','calibration','scaleHistory','measurePoints','protection','regionBox'])e[key]=meta[key];
    e.hasFullAiMaps=false;e.fullAiMapsPreset=null;e.fullAiMapsOcrSig='';
    window.DraftPartialRepair?.clearLocalAiCache?.();
    window.DraftInspect?.resetDiff?.(e,'図面を回転したため差分候補をクリアしました。再検出してください。');
    window.DraftInspect?.reset?.(e,'図面を回転したため点検候補をクリアしました。再検出してください。');
    e.mode='select';document.getElementById('mode').value='select';
  },
  context(c,w,h,turns,transform=null){
    if(transform){c.transform(...transform);return;}
    if(turns===1){c.translate(w,0);c.rotate(Math.PI/2);}
    else if(turns===2){c.translate(w,h);c.rotate(Math.PI);}
    else if(turns===3){c.translate(0,h);c.rotate(-Math.PI/2);}
  },
  drawBackground(e,c){
    if(!e.background)return;c.save();
    if(e.backgroundTransform){
      const [a,b,d,f,x,y]=e.backgroundTransform,w=e.background.naturalWidth,h=e.background.naturalHeight;
      c.transform(a/w,b/w,d/h,f/h,x,y);c.drawImage(e.background,0,0);
    }else{
      this.context(c,e.doc.width,e.doc.height,e.backgroundTurns);
      const odd=e.backgroundTurns%2;c.drawImage(e.background,0,0,odd?e.doc.height:e.doc.width,odd?e.doc.width:e.doc.height);
    }
    c.restore();
  },
  paperColor(e){
    const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,32,32);c.drawImage(e.background,0,0,32,32);
    const pixels=c.getImageData(0,0,32,32).data;
    let light=0;
    for(let i=0;i<pixels.length;i+=4)if((pixels[i]*77+pixels[i+1]*150+pixels[i+2]*29)>>8>=115)light++;
    return light>=512?'white':'black';
  },
  // Pure math helper for Step 1B-2 two-point leveling (shared by preview UI and tests).
  computeTwoPointHorizontal(p0,p1,origW,origH){
    if(!Array.isArray(p0)||!Array.isArray(p1)||p0.length!==2||p1.length!==2||![...p0,...p1].every(Number.isFinite)){
      throw Error('2点の座標が不正です。');
    }
    let dx=p1[0]-p0[0],dy=p1[1]-p0[1];
    const dist=Math.hypot(dx,dy);
    const minDist=Math.max(20,Math.min(80,Math.min(origW||0,origH||0)*0.02));
    if(dist<minDist){
      throw Error(`2点が近すぎます（${Math.round(dist)}px / 最小 ${Math.round(minDist)}px）。より離れた2点を指定してください。`);
    }
    // Order-invariant normalization: reversing point 1 and point 2 NEVER flips 180 degrees.
    if(dx<0||(dx===0&&dy<0)){dx=-dx;dy=-dy;}
    const c=dx/dist,s=-dy/dist;
    const angleDeg=Math.atan2(s,c)*180/Math.PI; // CCW in screen coords (same as prepareLevel)
    const cvAngle=-angleDeg; // OpenCV getRotationMatrix2D positive CCW angle
    const rad=Math.abs(cvAngle)*Math.PI/180;
    const expW=Math.max(1,Math.ceil(origW*Math.cos(rad)+origH*Math.sin(rad)-1e-6));
    const expH=Math.max(1,Math.ceil(origW*Math.sin(rad)+origH*Math.cos(rad)-1e-6));
    const fitsPreRotate=expW<=this.MAX_RASTER_SIDE&&expH<=this.MAX_RASTER_SIDE&&expW*expH<=this.MAX_RASTER_PIXELS;
    return {p0:p0.slice(),p1:p1.slice(),c,s,angleDeg,cvAngle,dist,origW,origH,expW,expH,fitsPreRotate};
  },
  computePostRotatePlan(origW,origH,c,s){
    const m=[c,s,-s,c,0,0];
    const [x0,y0,x1,y1]=this.bounds([0,0,origW,origH],p=>this.map(m,p));
    const width=Math.max(1,Math.ceil(x1-x0-1e-6)),height=Math.max(1,Math.ceil(y1-y0-1e-6));
    if(width>this.MAX_LOGICAL_SIDE||height>this.MAX_LOGICAL_SIDE||width*height>this.MAX_LOGICAL_PIXELS){
      throw Error('回転後の論理座標が上限を超えるため、回転できません。');
    }
    const tx=-x0,ty=-y0;
    const fullM=[c,s,-s,c,tx,ty];
    const backgroundTransform=this.compose(fullM,[origW,0,0,origH,0,0]);
    const angleDeg=Math.atan2(s,c)*180/Math.PI;
    return {matrix:[c,s,tx,ty],width,height,angleDeg,backgroundTransform,origW,origH};
  }
};

// Pre-conversion lightweight preview dialog for 2-point horizontal leveling (Step 1B-2).
// Opens ONLY when explicitly requested; never starts conversion automatically.
window.DraftTwoPointDeskew=(()=>{
  const $=id=>document.getElementById(id);
  const fileKey=f=>f?`${f.name}|${f.size}|${f.lastModified}`:'';
  const isMultiFile=f=>!!f&&(/\.(pdf|tiff?)$/i.test(f.name)||f.type==='application/pdf'||/^image\/(?:x-)?tiff$/i.test(f.type));
  const currentPage=f=>{
    if(!f)return 1;
    return isMultiFile(f)?Math.max(1,parseInt($('pdfPage')?.value,10)||target?.page||1):1;
  };
  let selection=null; // {key,page,origW,origH,u0,v0,u1,v1,cvAngle,dist,fitsPreRotate}
  let target=null;    // {sourceId,file,page} explicitly targeted (e.g., via "次ページを変換")
  let dialog=null,canvas=null,hintEl=null,zoomEl=null,confirmBtn=null,resetBtn=null;
  let previewImg=null,origW=0,origH=0,activeFile=null,activePage=1;
  let draftPts=[],view={scale:1,x:0,y:0},drag=null,spacePan=false,loading=false,loadSeq=0;

  function activeSourceFile(){
    if(target?.file)return target.file;
    const picked=$('input')?.files?.[0];
    if(picked)return picked;
    const cur=window.DraftSession?.pages.find(p=>p.id===DraftSession.current);
    return cur?window.DraftSession?.sources.get(cur.sourceId)?.file||null:null;
  }
  function setHint(text,isError=false){
    if(!hintEl)return;
    hintEl.textContent=text;
    hintEl.classList.toggle('is-error',!!isError);
  }
  function clearPreviewBitmap(){
    if(previewImg&&'width' in previewImg){previewImg.width=previewImg.height=0;}
    previewImg=null;
  }
  function fit(){
    if(!canvas||!origW||!origH)return;
    const r=canvas.getBoundingClientRect();
    const cw=Math.max(100,r.width||800),ch=Math.max(100,r.height||520);
    view.scale=Math.max(.02,Math.min(20,Math.min((cw-32)/origW,(ch-32)/origH)));
    view.x=(cw-origW*view.scale)/2;
    view.y=(ch-origH*view.scale)/2;
    draw();
  }
  function world(pt){return [(pt[0]-view.x)/view.scale,(pt[1]-view.y)/view.scale];}
  function zoom(factor,at){
    if(!canvas||!origW)return;
    const r=canvas.getBoundingClientRect();
    at??=[r.width/2,r.height/2];
    const p=world(at);
    view.scale=Math.max(.02,Math.min(20,view.scale*factor));
    view.x=at[0]-p[0]*view.scale;
    view.y=at[1]-p[1]*view.scale;
    draw();
  }
  function draw(){
    if(!canvas)return;
    const r=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
    const w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    const c=canvas.getContext('2d');
    c.setTransform(dpr,0,0,dpr,0,0);
    c.fillStyle='#dce5e5';c.fillRect(0,0,r.width,r.height);
    if(!previewImg||!origW||!origH){
      c.fillStyle='#355357';c.font='14px system-ui';c.textAlign='center';
      c.fillText(loading?'原図プレビューを読み込んでいます…':'プレビューなし',r.width/2,r.height/2);
      return;
    }
    c.save();
    c.translate(view.x,view.y);c.scale(view.scale,view.scale);
    c.fillStyle='white';c.fillRect(0,0,origW,origH);
    c.imageSmoothingEnabled=view.scale<1.5;
    c.drawImage(previewImg,0,0,origW,origH);
    c.strokeStyle='#7a9895';c.lineWidth=1/view.scale;c.strokeRect(0,0,origW,origH);
    if(draftPts.length===2){
      c.strokeStyle='#0f766e';c.lineWidth=2.2/view.scale;
      c.beginPath();c.moveTo(draftPts[0][0],draftPts[0][1]);c.lineTo(draftPts[1][0],draftPts[1][1]);c.stroke();
    }
    draftPts.forEach((pt,i)=>{
      const rad=6/view.scale;
      c.fillStyle='#0f766e';c.strokeStyle='#ffffff';c.lineWidth=2/view.scale;
      c.beginPath();c.arc(pt[0],pt[1],rad,0,Math.PI*2);c.fill();c.stroke();
      c.font=`bold ${13/view.scale}px system-ui`;
      c.fillStyle='#0b4f4a';c.fillText(String(i+1),pt[0]+9/view.scale,pt[1]-8/view.scale);
    });
    c.restore();
    if(zoomEl)zoomEl.textContent=`表示 ${Math.round(view.scale*100)}%`;
  }
  function updateDialogState(){
    if(!confirmBtn)return;
    confirmBtn.disabled=true;
    if(draftPts.length===0){
      setHint('水平にしたい線上の1点目をクリックしてください（ホイールで拡大、Shift＋ドラッグ／右ドラッグで移動）。');
    }else if(draftPts.length===1){
      setHint(`1点目 (${Math.round(draftPts[0][0])}, ${Math.round(draftPts[0][1])})。離れた2点目をクリックしてください。`);
    }else{
      try{
        const calc=DraftRotation.computeTwoPointHorizontal(draftPts[0],draftPts[1],origW,origH);
        confirmBtn.disabled=false;
        const pathNote=calc.fitsPreRotate
          ?`変換前に画像を ${calc.expW}×${calc.expH}px へ拡張回転`
          :`4000万画素超のため原寸トレース後に論理座標 ${calc.expW}×${calc.expH}px へ回転`;
        setHint(`水平基準：${calc.cvAngle>=0?'+':''}${calc.cvAngle.toFixed(2)}°（2点距離 ${Math.round(calc.dist)}px ／ ${pathNote}）。「この2点で確定」を押しても変換は開始しません。`);
      }catch(err){
        draftPts=[draftPts[0]];
        setHint(err.message,true);
      }
    }
    draw();
  }
  function ensureDialog(){
    if(dialog)return;
    dialog=document.createElement('dialog');dialog.id='twoPointDialog';dialog.className='two-point-dialog';
    dialog.setAttribute('aria-labelledby','twoPointTitle');
    const header=document.createElement('div');header.className='two-point-header';
    const title=document.createElement('h2');title.id='twoPointTitle';title.textContent='原図の2点で水平を指定';
    const cancelBtn=document.createElement('button');cancelBtn.id='twoPointCancel';cancelBtn.type='button';cancelBtn.textContent='キャンセル';
    cancelBtn.onclick=()=>closeDialog();
    header.append(title,cancelBtn);

    const bar=document.createElement('div');bar.className='two-point-bar';
    const zOut=document.createElement('button');zOut.id='twoPointZoomOut';zOut.type='button';zOut.textContent='−';zOut.onclick=()=>zoom(1/1.35);
    const zIn=document.createElement('button');zIn.id='twoPointZoomIn';zIn.type='button';zIn.textContent='＋';zIn.onclick=()=>zoom(1.35);
    const zFit=document.createElement('button');zFit.id='twoPointFit';zFit.type='button';zFit.textContent='全体表示';zFit.onclick=()=>fit();
    zoomEl=document.createElement('span');zoomEl.id='twoPointZoomLevel';
    resetBtn=document.createElement('button');resetBtn.id='twoPointReset';resetBtn.type='button';resetBtn.textContent='2点を指定し直す';
    resetBtn.onclick=()=>{draftPts=[];updateDialogState();};
    confirmBtn=document.createElement('button');confirmBtn.id='twoPointConfirm';confirmBtn.type='button';confirmBtn.textContent='この2点で確定';confirmBtn.disabled=true;
    confirmBtn.onclick=()=>{
      if(draftPts.length!==2||!activeFile)return;
      try{
        const calc=DraftRotation.computeTwoPointHorizontal(draftPts[0],draftPts[1],origW,origH);
        selection={
          key:fileKey(activeFile),page:activePage,origW,origH,
          u0:calc.p0[0]/origW,v0:calc.p0[1]/origH,u1:calc.p1[0]/origW,v1:calc.p1[1]/origH,
          p0:calc.p0,p1:calc.p1,cvAngle:calc.cvAngle,dist:calc.dist,fitsPreRotate:calc.fitsPreRotate
        };
        closeDialog();
        updateUi();
        const st=$('status');
        if(st)st.textContent=`原図の2点水平基準（${calc.cvAngle>=0?'+':''}${calc.cvAngle.toFixed(2)}°）を指定しました。「変換」を押して変換を開始してください。`;
      }catch(err){setHint(err.message,true);}
    };
    bar.append(zOut,zIn,zFit,zoomEl,resetBtn,confirmBtn);

    hintEl=document.createElement('p');hintEl.id='twoPointHint';hintEl.className='two-point-hint';hintEl.setAttribute('role','status');
    const stage=document.createElement('div');stage.className='two-point-stage';
    canvas=document.createElement('canvas');canvas.id='twoPointCanvas';canvas.setAttribute('aria-label','原図2点指定プレビュー');
    stage.append(canvas);
    dialog.append(header,bar,hintEl,stage);
    document.body.append(dialog);

    dialog.addEventListener('close',()=>{loadSeq++;loading=false;drag=null;spacePan=false;clearPreviewBitmap();});
    canvas.addEventListener('contextmenu',ev=>ev.preventDefault());
    canvas.addEventListener('wheel',ev=>{
      if(!origW)return;ev.preventDefault();
      const r=canvas.getBoundingClientRect();
      zoom(ev.deltaY<0?1.2:1/1.2,[ev.clientX-r.left,ev.clientY-r.top]);
    },{passive:false});
    canvas.addEventListener('pointerdown',ev=>{
      if(!origW||loading)return;ev.preventDefault();canvas.setPointerCapture(ev.pointerId);
      const r=canvas.getBoundingClientRect(),pt=[ev.clientX-r.left,ev.clientY-r.top];
      const pan=ev.button===1||ev.button===2||ev.shiftKey||spacePan;
      drag={id:ev.pointerId,start:pt,last:pt,pan};
      canvas.classList.toggle('is-panning',pan);
    });
    canvas.addEventListener('pointermove',ev=>{
      if(!drag||drag.id!==ev.pointerId)return;
      const r=canvas.getBoundingClientRect(),pt=[ev.clientX-r.left,ev.clientY-r.top];
      if(drag.pan){view.x+=pt[0]-drag.last[0];view.y+=pt[1]-drag.last[1];draw();}
      drag.last=pt;
    });
    canvas.addEventListener('pointerup',ev=>{
      if(!drag||drag.id!==ev.pointerId)return;
      const r=canvas.getBoundingClientRect(),pt=[ev.clientX-r.left,ev.clientY-r.top];
      const d=drag;drag=null;canvas.classList.remove('is-panning');
      if(!d.pan&&ev.button===0&&Math.hypot(pt[0]-d.start[0],pt[1]-d.start[1])<5){
        const wp=world(pt);
        if(wp[0]<0||wp[1]<0||wp[0]>origW||wp[1]>origH){setHint('原図の範囲内をクリックしてください。',true);return;}
        if(draftPts.length>=2)draftPts=[wp];
        else draftPts.push(wp);
        updateDialogState();
      }
    });
    canvas.addEventListener('pointercancel',()=>{drag=null;canvas.classList.remove('is-panning');});
    dialog.addEventListener('keydown',ev=>{
      if(ev.code==='Space'){ev.preventDefault();spacePan=true;canvas.classList.add('is-panning');}
    });
    dialog.addEventListener('keyup',ev=>{
      if(ev.code==='Space'){spacePan=false;if(!drag?.pan)canvas.classList.remove('is-panning');}
    });
    new ResizeObserver(()=>{if(dialog.open)draw();}).observe(stage);
  }
  function closeDialog(){
    if(dialog?.open)dialog.close();
  }
  function makeDownsampledCanvas(srcCanvasOrGray,w,h){
    const maxSide=2400;
    const scale=Math.min(1,maxSide/Math.max(w,h));
    const pw=Math.max(1,Math.round(w*scale)),ph=Math.max(1,Math.round(h*scale));
    const out=document.createElement('canvas');out.width=pw;out.height=ph;
    const ctx=out.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,pw,ph);
    if(srcCanvasOrGray instanceof HTMLCanvasElement||srcCanvasOrGray instanceof ImageBitmap){
      ctx.drawImage(srcCanvasOrGray,0,0,pw,ph);
      return out;
    }
    // Downsample 1-byte grayscale directly without allocating a full-size RGBA buffer!
    const gray=new Uint8Array(srcCanvasOrGray),imgData=ctx.createImageData(pw,ph),dst=imgData.data;
    for(let y=0;y<ph;y++){
      const sy=Math.min(h-1,Math.floor((y+0.5)*h/ph))*w;
      for(let x=0;x<pw;x++){
        const v=gray[sy+Math.min(w-1,Math.floor((x+0.5)*w/pw))];
        const di=(y*pw+x)*4;
        dst[di]=dst[di+1]=dst[di+2]=v;dst[di+3]=255;
      }
    }
    ctx.putImageData(imgData,0,0);
    return out;
  }
  async function open(){
    const file=activeSourceFile();
    if(!file||window.draftEditor?.busy)return;
    const page=currentPage(file);
    ensureDialog();
    clearPreviewBitmap();
    activeFile=file;activePage=page;origW=0;origH=0;
    const titleEl=$('twoPointTitle');
    if(titleEl)titleEl.textContent=isMultiFile(file)?`原図の2点で水平を指定（ページ ${page}）`:'原図の2点で水平を指定';
    const existing=getFor(file,page);
    draftPts=existing?[existing.p0.slice(),existing.p1.slice()]:[];
    loading=true;const seq=++loadSeq;
    setHint('原図プレビューを読み込んでいます…');
    confirmBtn.disabled=true;
    if(!dialog.open)dialog.showModal();
    draw();
    try{
      const isPdf=file.name.toLowerCase().endsWith('.pdf')||file.type==='application/pdf';
      const isTiff=window.isDraftTiff?.(file);
      if(isPdf){
        const dpi=Number($('pdfDpi')?.value)||300;
        const previewDpi=Math.min(150,dpi);
        const cv=await window.renderLocalPdf(file,page,previewDpi,{mode:'raster'});
        if(seq!==loadSeq||!dialog.open){if(cv instanceof HTMLCanvasElement)cv.width=cv.height=0;return;}
        origW=Math.max(1,Math.round(cv.width*dpi/previewDpi));
        origH=Math.max(1,Math.round(cv.height*dpi/previewDpi));
        previewImg=makeDownsampledCanvas(cv,cv.width,cv.height);
        cv.width=cv.height=0;
      }else if(isTiff){
        const res=await window.renderLocalTiff(file,page,{grayOnly:true});
        if(seq!==loadSeq||!dialog.open){if(res instanceof HTMLCanvasElement)res.width=res.height=0;return;}
        origW=res.width;origH=res.height;
        previewImg=res.draftGrayPixels?makeDownsampledCanvas(res.draftGrayPixels,origW,origH):makeDownsampledCanvas(res,origW,origH);
        if(res instanceof HTMLCanvasElement)res.width=res.height=0;
      }else{
        const bmp=await createImageBitmap(file);
        if(seq!==loadSeq||!dialog.open){bmp.close();return;}
        if(bmp.width>20000||bmp.height>20000||bmp.width*bmp.height>24000000){bmp.close();throw Error('縦横2万px以下・2400万画素以下でお試しください。');}
        origW=bmp.width;origH=bmp.height;
        previewImg=makeDownsampledCanvas(bmp,origW,origH);
        bmp.close();
      }
      loading=false;
      if(existing&&(existing.origW!==origW||existing.origH!==origH)){
        draftPts=[[existing.u0*origW,existing.v0*origH],[existing.u1*origW,existing.v1*origH]];
      }
      fit();
      updateDialogState();
    }catch(err){
      if(seq!==loadSeq)return;
      loading=false;
      setHint('プレビュー読込エラー: '+(err?.message||err),true);
      draw();
    }
  }
  function getFor(file,page){
    if(!selection||!file)return null;
    if(selection.key!==fileKey(file)||selection.page!==page)return null;
    return selection;
  }
  function resolveForCanvas(file,page,canvasW,canvasH){
    const sel=getFor(file,page);
    if(!sel)return null;
    const p0=sel.origW===canvasW&&sel.origH===canvasH?sel.p0:[sel.u0*canvasW,sel.v0*canvasH];
    const p1=sel.origW===canvasW&&sel.origH===canvasH?sel.p1:[sel.u1*canvasW,sel.v1*canvasH];
    return DraftRotation.computeTwoPointHorizontal(p0,p1,canvasW,canvasH);
  }
  function setTarget(sourceId,file,page){
    selection=null;
    closeDialog();
    target=file?{sourceId:sourceId||null,file,page:Math.max(1,Number(page)||1)}:null;
    updateUi();
  }
  function clearTarget(){
    if(!target)return;
    target=null;
    updateUi();
  }
  function clear({keepTarget=false}={}){
    selection=null;
    if(!keepTarget)target=null;
    updateUi();
  }
  function updateUi(){
    const mode=$('deskewMode')?.value||'auto';
    const row=$('twoPointDeskewRow'),btn=$('openTwoPointDeskew'),clr=$('clearTwoPointDeskew'),st=$('twoPointDeskewState');
    if(!row)return;
    const active=mode==='twoPoint';
    row.hidden=!active;
    if(!active)return;
    const file=activeSourceFile(),page=currentPage(file);
    const busy=!!window.draftEditor?.busy||!window.probeState?.ready;
    if(btn)btn.disabled=busy||!file;
    const sel=getFor(file,page);
    if(clr)clr.hidden=!sel||busy;
    if(st){
      const pageNote=file&&isMultiFile(file)?`（ページ ${page}）`:'';
      if(!file)st.textContent='図面ファイルを選択してから2点を指定してください。';
      else if(sel)st.textContent=`指定済み${pageNote}：${sel.cvAngle>=0?'+':''}${sel.cvAngle.toFixed(2)}°（距離 ${Math.round(sel.dist)}px）—「変換」で適用`;
      else st.textContent=`未指定${pageNote}：「原図で2点を指定」から水平の基準線を選んでください。`;
    }
  }
  function init(){
    $('openTwoPointDeskew')?.addEventListener('click',()=>open());
    $('clearTwoPointDeskew')?.addEventListener('click',()=>clear({keepTarget:true}));
    $('deskewMode')?.addEventListener('change',()=>{
      if($('deskewMode').value!=='twoPoint')clear({keepTarget:true});
      else updateUi();
    });
    for(const ev of ['input','change'])$('pdfPage')?.addEventListener(ev,()=>{
      if(target)target={...target,page:Math.max(1,parseInt($('pdfPage').value,10)||1)};
      clear({keepTarget:true});
    });
    updateUi();
  }
  return {init,open,close:closeDialog,setTarget,clearTarget,clear,getFor,resolveForCanvas,updateUi,get selection(){return selection;},get target(){return target;}};
})();
