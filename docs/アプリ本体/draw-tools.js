window.DraftDraw = {
  active(editor){return ['drawLine','drawCircle','drawArc','drawTrace'].includes(editor.mode);},
  init(editor){
    editor.drawPoints=[];editor.drawHover=null;
    for(const [mode,label] of [['drawLine','直線を追加'],['drawCircle','円を追加'],['drawArc','3点円弧を追加']]){
      document.getElementById('mode').add(new Option(label,mode));
      document.getElementById(mode).onclick=()=>editor.setMode(mode);
    }
    document.getElementById('cancelDraw').onclick=()=>this.cancel(editor);
    const trace=document.createElement('button'),apply=document.createElement('button');
    trace.id='startLineTrace';trace.type='button';trace.textContent='下絵から直線';
    trace.title='下絵をクリックして直線を拾います。既存の線は置き換えません。';
    apply.id='applyLineTrace';apply.type='button';apply.textContent='この直線を追加';apply.hidden=true;
    document.getElementById('cancelDraw').before(trace,apply);
    document.getElementById('mode').add(new Option('下絵から直線','drawTrace'));
    trace.onclick=()=>{
      if(editor.mode==='drawTrace'){editor.setMode('drawLine');return;}
      const show=document.getElementById('showOriginal');
      if(!show.checked)show.click();
      editor.setMode('drawTrace');
    };
    apply.onclick=()=>this.applyTrace(editor);
    const contLabel=document.createElement('label'),contInput=document.createElement('input');
    contInput.id='drawContinuous';contInput.type='checkbox';
    contLabel.append(contInput,'連続で直線を描く');
    document.getElementById('drawExact')?.closest('label')?.before(contLabel);
    editor.canvas.addEventListener('keydown',event=>{
      if(!this.active(editor))return;
      if(event.key==='Escape'||DraftSettings.is(event,'delete')||(DraftSettings.is(event,'undo')&&editor.drawPoints.length)){
        event.preventDefault();event.stopImmediatePropagation();this.cancel(editor);
      }
    });
  },
  resetTrace(editor){editor.lineTrace=null;editor.lineTraceNote='';},
  cancel(editor){editor.drawPoints=[];editor.drawHover=null;editor.drawPendingStart=null;this.resetTrace(editor);this.update(editor);editor.draw();},
  update(editor){
    for(const id of ['drawLine','drawCircle','drawArc','drawSnap'])document.getElementById(id).disabled=editor.busy||!editor.doc;
    const cont=document.getElementById('drawContinuous');if(cont)cont.disabled=editor.busy||!editor.doc;
    const tracing=editor.mode==='drawTrace',trace=document.getElementById('startLineTrace'),apply=document.getElementById('applyLineTrace');
    trace.disabled=editor.busy||!editor.doc||!editor.background;
    trace.setAttribute('aria-pressed',String(tracing));
    trace.classList.toggle('active-tool',tracing);
    document.getElementById('drawPrecision').hidden=tracing;
    apply.hidden=!tracing||!editor.lineTrace||!!editor.lineTrace.blocked;
    apply.disabled=apply.hidden||editor.busy;
    document.getElementById('cancelDraw').disabled=(!editor.drawPoints?.length&&!editor.lineTrace)||editor.busy;
    if(tracing){
      document.getElementById('drawHint').textContent=editor.lineTraceNote||'下絵の直線をクリック（通常の2点作図に戻るには Esc）';
      return;
    }
    if(!editor.busy&&editor.drawPendingStart&&editor.mode==='drawLine'&&!editor.drawPoints.length){
      editor.drawPoints=[editor.drawPendingStart];editor.drawPendingStart=null;
    }
    const n=editor.drawPoints?.length||0;
    const messages={drawLine:['始点をクリック','終点をクリックして確定'],drawCircle:['中心をクリック','円周上の点をクリックして確定'],drawArc:['始点をクリック','円弧が通る中間点をクリック','終点をクリックして確定']};
    document.getElementById('drawHint').textContent=this.active(editor)?messages[editor.mode][n]+'（Escで中止）':'直線：2点 ／ 円：中心・円周 ／ 円弧：始点・中間点・終点';
  },
  snap(editor,point){
    const origin=editor.mode==='drawLine'&&editor.drawPoints.length?editor.drawPoints[0]:null;
    const hit=document.getElementById('drawSnap').checked?DraftGeometry.snap(editor,point,null,{origin}):{point:point.slice(),kind:'自由位置'};
    let result=hit.point;editor.drawSnapKind=hit.kind;
    if(editor.mode==='drawLine'&&editor.drawPoints.length){
      const start=editor.drawPoints[0],axis=document.getElementById('drawAxis').value;
      if(document.getElementById('drawExact').checked){
        const length=Number(document.getElementById('drawLength').value),angle=Number(document.getElementById('drawAngle').value)*Math.PI/180;
        const scale=editor.calibration?.mmPerPixel??25.4/Number(document.getElementById('dpi').value);
        if(Number.isFinite(length)&&length>0&&Number.isFinite(angle)&&Number.isFinite(scale)&&scale>0){const r=length/scale;result=[start[0]+r*Math.cos(angle),start[1]-r*Math.sin(angle)];editor.drawSnapKind='長さ・角度の数値指定';}
      }else if(axis==='horizontal'||axis==='orthogonal'&&Math.abs(result[0]-start[0])>=Math.abs(result[1]-start[1]))result[1]=start[1];
      else if(axis==='vertical'||axis==='orthogonal')result[0]=start[0];
      if(!document.getElementById('drawExact').checked&&axis!=='free'){
        const axisLabel=axis==='horizontal'?'水平拘束':axis==='vertical'?'垂直拘束':'直交拘束';
        editor.drawSnapKind=hit.kind!=='自由位置'?`${axisLabel}＋${hit.kind}`:axisLabel;
      }
    }
    return result;
  },
  segment(mode,points){
    const [a,b,c]=points;
    if(points.some(p=>p.some(v=>!Number.isFinite(v)||Math.abs(v)>1e7)))throw Error('座標が不正です。');
    const distance=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(distance<1e-6)throw Error('異なる点を指定してください。');
    if(mode==='drawLine')return {type:'line',p0:a.slice(),p1:b.slice()};
    if(mode==='drawCircle')return {type:'arc',center:a.slice(),radius:distance,start_deg:0,extent_deg:360};
    const ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-a[0],vy=c[1]-a[1],cross=ux*vy-uy*vx;
    if(Math.abs(cross)<1e-6*Math.max(distance*Math.hypot(vx,vy),1))throw Error('3点が一直線または近すぎます。中間点を選び直してください。');
    const uu=ux*ux+uy*uy,vv=vx*vx+vy*vy;
    const center=[a[0]+(uu*vy-vv*uy)/(2*cross),a[1]+(ux*vv-vx*uu)/(2*cross)];
    const radius=Math.hypot(a[0]-center[0],a[1]-center[1]);
    if(!Number.isFinite(radius)||radius>1e7||center.some(v=>Math.abs(v)>1e7))throw Error('円弧の半径が大きすぎます。');
    const angle=p=>Math.atan2(p[1]-center[1],p[0]-center[0])*180/Math.PI,mod=v=>(v%360+360)%360;
    const start=angle(a),middle=mod(angle(b)-start),end=mod(angle(c)-start);
    return {type:'arc',center,radius,start_deg:start,extent_deg:middle<end?end:end-360};
  },
  pick(editor,point){
    if(editor.mode==='drawTrace'){this.pickTrace(editor,point);return;}
    if(editor.mode==='drawLine'&&editor.drawPoints.length&&document.getElementById('drawExact').checked){
      const length=Number(document.getElementById('drawLength').value),angle=Number(document.getElementById('drawAngle').value);
      if(!Number.isFinite(length)||length<=0||!Number.isFinite(angle)){document.getElementById('drawHint').textContent='長さは正のmm、角度は数値で入力してください。';return;}
    }
    point=this.snap(editor,point);
    const count=editor.mode==='drawArc'?3:2,points=[...editor.drawPoints,point];
    if(points.length<count){
      if(points.length===2&&Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1])<1e-6){document.getElementById('drawHint').textContent='異なる点を指定してください。';return;}
      editor.drawPoints=points;this.update(editor);editor.draw();return;
    }
    try{
      const segment=this.segment(editor.mode,points),closed=editor.mode==='drawCircle';
      const style=document.getElementById('lineStyle').value;
      const continueChain=editor.mode==='drawLine'&&document.getElementById('drawContinuous')?.checked;
      const nextStart=continueChain?points[1].slice():null;
      this.cancel(editor);editor.drawPendingStart=nextStart;
      editor.setBusy(true);editor.send({kind:'edit',action:'add',paths:[{closed,segments:[segment],...(style==='solid'?{}:{line_style:style})}]});
    }catch(error){document.getElementById('drawHint').textContent=error.message+' Escで描き直せます。';}
  },
  draw(editor,c){
    if(!this.active(editor))return;
    if(editor.mode==='drawTrace'){
      if(!editor.lineTrace)return;
      const {p0,p1}=editor.lineTrace.line,scale=editor.view.scale;
      c.save();c.strokeStyle=editor.lineTrace.blocked?'#475569':'#b45309';c.lineWidth=2.5/scale;c.setLineDash([6/scale,3/scale]);
      c.beginPath();c.moveTo(...p0);c.lineTo(...p1);c.stroke();c.setLineDash([]);
      for(const p of [p0,p1]){c.beginPath();c.arc(...p,3/scale,0,Math.PI*2);c.stroke();}
      c.restore();return;
    }
    const pts=editor.drawPoints,hover=editor.drawHover,scale=editor.view.scale;
    c.save();
    c.strokeStyle='#006d77';c.fillStyle='#006d77';c.lineWidth=2/scale;
    for(const p of pts){c.beginPath();c.arc(...p,4/scale,0,Math.PI*2);c.stroke();}
    if(!hover){c.restore();return;}
    DraftGeometry.drawSnapMarker(c,hover,editor.drawSnapKind,scale);
    if(!pts.length){
      if(editor.drawSnapKind&&editor.drawSnapKind!=='自由位置')DraftGeometry.drawHud(c,hover,editor.drawSnapKind,scale);
      c.restore();return;
    }
    c.strokeStyle='#006d77';c.lineWidth=2/scale;c.setLineDash([5/scale,3/scale]);c.beginPath();
    try{
      if(editor.mode==='drawArc'&&pts.length===1){c.moveTo(...pts[0]);c.lineTo(...hover);}
      else{const s=this.segment(editor.mode,[...pts,hover]);if(s.type==='line'){c.moveTo(...s.p0);c.lineTo(...s.p1);}else c.arc(...s.center,s.radius,s.start_deg*Math.PI/180,(s.start_deg+s.extent_deg)*Math.PI/180,s.extent_deg<0);}
      c.stroke();
      const mm=DraftWorkflow.scale(editor);
      if(Number.isFinite(mm)&&mm>0){
        if(editor.mode==='drawLine'){
          const dx=hover[0]-pts[0][0],dy=hover[1]-pts[0][1],len=Math.hypot(dx,dy)*mm,ang=-Math.atan2(dy,dx)*180/Math.PI;
          DraftGeometry.drawHud(c,hover,`${len.toFixed(2)} mm · ${ang.toFixed(1)}°`,scale);
        }else if(editor.mode==='drawCircle'){
          const r=Math.hypot(hover[0]-pts[0][0],hover[1]-pts[0][1])*mm;
          DraftGeometry.drawHud(c,hover,`R ${r.toFixed(2)} mm (Ø ${(2*r).toFixed(2)})`,scale);
        }
      }
    }catch(_){/* Invalid candidates are not committed or rendered as geometry. */}
    c.setLineDash([]);c.restore();
  },
  // Operate only on a click-local crop. A connected component that cannot
  // be explained by one straight ink band is deliberately left to 2-point drawing.
  fitTrace(gray,w,h,sx,sy,radius){
    const vertical=Math.floor(sy),horizontal=Math.floor(sx),r=Math.ceil(radius+1);
    const histogram=new Uint32Array(256);
    for(const g of gray)histogram[g]++;
    let paper=255,n=0;
    while(paper>0&&(n+=histogram[paper])<gray.length*.18)paper--;
    const near=[];let darkest=paper;
    for(let y=Math.max(0,vertical-r);y<=Math.min(h-1,vertical+r);y++){
      for(let x=Math.max(0,horizontal-r);x<=Math.min(w-1,horizontal+r);x++){
        const d=Math.hypot(x+.5-sx,y+.5-sy),k=y*w+x;
        if(d<=radius){near.push({d,k});darkest=Math.min(darkest,gray[k]);}
      }
    }
    if(paper-darkest<30)return {reason:'empty'};
    const threshold=paper-Math.max(24,Math.min(85,(paper-darkest)*.43));
    const seeds=near.filter(({k})=>gray[k]<=threshold).sort((a,b)=>a.d-b.d);
    if(!seeds.length)return {reason:'empty'};
    const seek=()=>this.fitTraceStrand(gray,w,h,sx,sy,seeds[0].k,threshold);
    const visited=new Uint8Array(w*h),points=new Int32Array(18000);
    const grow=(start)=>{
      visited[start]=1;points[0]=start;
      let size=1,edge=false,mx=0,my=0,xx=0,yy=0,xy=0;
      for(let i=0;i<size;i++){
        const y=Math.floor(points[i]/w),x=points[i]%w;
        edge||=x===0||y===0||x===w-1||y===h-1;
        mx+=x;my+=y;xx+=x*x;yy+=y*y;xy+=x*y;
        for(let ny=Math.max(0,y-1);ny<=Math.min(h-1,y+1);ny++){
          for(let nx=Math.max(0,x-1);nx<=Math.min(w-1,x+1);nx++){
            const k=ny*w+nx;
            if(visited[k]||gray[k]>threshold)continue;
            if(size===points.length)return {overflow:true};
            visited[k]=1;points[size++]=k;
          }
        }
      }
      return {size,edge,mx,my,xx,yy,xy};
    };
    const {size,edge,mx,my,xx,yy,xy,overflow}=grow(seeds[0].k);
    if(overflow||size<14)return seek();
    const cx=mx/size,cy=my/size;
    const angle=.5*Math.atan2(2*(xy/size-cx*cy),xx/size-cx*cx-(yy/size-cy*cy));
    const ux=Math.cos(angle),uy=Math.sin(angle);
    let lo=Infinity,hi=-Infinity,spread=0,error=0;
    const coords=(k)=>{
      const x=k%w-cx,y=Math.floor(k/w)-cy;
      return [x*ux+y*uy,y*ux-x*uy];
    };
    for(let i=0;i<size;i++){
      const [t,d]=coords(points[i]);lo=Math.min(lo,t);hi=Math.max(hi,t);
      spread=Math.max(spread,Math.abs(d));error+=d*d;
    }
    const len=hi-lo,width=size/(len+1);
    if(len<14||width>11||len<width*6||spread>Math.max(1.3,.67*width+.6)||Math.sqrt(error/size)>width*.38+.3)
      return seek();
    const bins=Array.from({length:Math.ceil((len+1)/3)},()=>({n:0,sum:0}));
    for(let i=0;i<size;i++){
      const [t,d]=coords(points[i]),b=bins[Math.min(bins.length-1,Math.floor((t-lo)/3))];
      b.n++;b.sum+=d;
    }
    if(bins.slice(1,-1).some(b=>b.n<Math.max(1,1.25*width)||b.n>5.25*width+2||
      Math.abs(b.sum/b.n)>Math.max(.65,Math.min(1.15,.22*width))))return seek();
    // If another connected stroke is almost equally close to the pointer,
    // don't silently pick a neighboring line.
    for(const {d,k} of seeds){
      if(d>seeds[0].d+.8)break;
      if(visited[k])continue;
      const other=grow(k);
      if(other.overflow||other.size>=8)return {reason:'ambiguous'};
    }
    if(edge)return {reason:'edge'};
    const point=t=>[cx+.5+t*ux,cy+.5+t*uy];
    return {line:{type:'line',p0:point(lo),p1:point(hi)}};
  },
  // Connected ink can include an entire drawing at a junction. Use only the
  // cross-sections on one consistent straight axis in that case.
  fitTraceStrand(gray,w,h,sx,sy,seed,threshold){
    let x0=seed%w,y0=Math.floor(seed/w);
    const read=(x,y)=>{
      const i=Math.floor(x),j=Math.floor(y);
      if(i<0||j<0||i+1>=w||j+1>=h)return 255;
      const u=x-i,v=y-j,k=j*w+i;
      return (gray[k]*(1-u)+gray[k+1]*u)*(1-v)+(gray[k+w]*(1-u)+gray[k+w+1]*u)*v;
    };
    const section=(t,ux,uy,limit)=>{
      const x=x0+t*ux,y=y0+t*uy;
      let start=null,near=null;
      const remember=(a,b)=>{
        const d=(a+b)/2,dist=Math.max(0,a,-b);
        if(dist>.8||near&&dist>=near.dist)return;
        near={t,d,width:b-a,dist};
      };
      for(let i=-14;i<=15;i++){
        const k=i*.5;
        if(i<15&&read(x-k*uy,y+k*ux)<=threshold){if(start===null)start=k-.25;}
        else if(start!==null){remember(start,k-.25);start=null;}
      }
      return !near?null:near.width>limit?false:near;
    };
    const search=[];
    for(let i=0;i<72;i++){
      const a=i*Math.PI/72,ux=Math.cos(a),uy=Math.sin(a);
      const rows=[];
      for(let t=-18;t<=18;t+=2){
        const s=section(t,ux,uy,10);
        if(s&&Math.abs(s.d)<=2.75)rows.push(s);
      }
      if(rows.length<13||rows.filter(s=>s.t<0).length<5||rows.filter(s=>s.t>0).length<5)continue;
      const widths=rows.map(s=>s.width).sort((a,b)=>a-b),width=widths[widths.length>>1];
      const trim=rows.filter(s=>s.width<=width*1.5+1);
      if(trim.length<13)continue;
      const mt=trim.reduce((sum,s)=>sum+s.t,0)/trim.length,md=trim.reduce((sum,s)=>sum+s.d,0)/trim.length;
      const slope=trim.reduce((sum,s)=>sum+(s.t-mt)*(s.d-md),0)/
        trim.reduce((sum,s)=>sum+(s.t-mt)**2,0);
      const base=md-slope*mt;
      const err=Math.sqrt(trim.reduce((sum,s)=>sum+(s.d-base-slope*s.t)**2,0)/trim.length);
      if(err>.58||Math.abs(slope)>.060)continue;
      search.push({a,ux,uy,base,slope,width,score:trim.length-4*err-24*Math.abs(slope)});
    }
    if(!search.length)return {reason:'shape'};
    search.sort((a,b)=>b.score-a.score);
    const best=search[0];
    if(search.some(v=>Math.abs(Math.sin(v.a-best.a))>.25&&v.score>=best.score*.77))return {reason:'ambiguous'};
    x0-=best.uy*best.base;y0+=best.ux*best.base;
    const a=best.a+Math.atan(best.slope),ux=Math.cos(a),uy=Math.sin(a),width=best.width;
    if(Math.abs((sx-.5-x0)*uy-(sy-.5-y0)*ux)>Math.max(1,width*.65))
      return {reason:'ambiguous'};
    const trace=sign=>{
      let last=0,miss=0,wide=false;
      const good=[];
      for(let step=1;step<=Math.ceil(Math.hypot(w,h))+1;step++){
        const t=sign*step,x=x0+t*ux,y=y0+t*uy;
        if(x<1||y<1||x>w-2||y>h-2)return {last,edge:Math.abs(t-last)<=2,good};
        const s=section(t,ux,uy,Math.min(10,width*1.55+1));
        if(s&&Math.abs(s.d)<=Math.max(.82,width*.28)){
          good.push(s);last=t;miss=0;wide=false;
        }else{
          miss++;wide||=s===false;
          // A broad intersection may be crossed only if the same ink band
          // comes back on axis. Never extend the endpoints into the break.
          if(miss>(wide?Math.min(11,Math.max(5,Math.ceil(width*2.4))):0))break;
        }
      }
      return {last,good};
    };
    const left=trace(-1),right=trace(1),len=right.last-left.last;
    const rows=[...left.good,...right.good];
    if(left.last>-8||right.last<8||len<25||rows.length<len*.80)return {reason:'shape'};
    if(left.edge||right.edge)return {reason:'edge'};
    // Fit the centers again on the recovered span and veto drift.
    const mt=rows.reduce((sum,s)=>sum+s.t,0)/rows.length,md=rows.reduce((sum,s)=>sum+s.d,0)/rows.length;
    const slope=rows.reduce((sum,s)=>sum+(s.t-mt)*(s.d-md),0)/rows.reduce((sum,s)=>sum+(s.t-mt)**2,0);
    const base=md-slope*mt;
    if(rows.some(s=>Math.abs(s.d-base-s.t*slope)>Math.max(.75,.27*width)))return {reason:'shape'};
    const point=t=>[x0+t*ux-(base+t*slope)*uy+.5,y0+t*uy+(base+t*slope)*ux+.5];
    return {line:{type:'line',p0:point(left.last),p1:point(right.last)}};
  },
  pickTrace(e,point){
    this.resetTrace(e);
    const fail=message=>{e.lineTraceNote=message;this.update(e);e.draw();};
    if(!e.background||!document.getElementById('showOriginal').checked||point.some((v,i)=>v<0||v>=[e.doc.width,e.doc.height][i])){
      fail('表示中の下絵の線をクリックしてください。');return;
    }
    const paper=DraftInspect.probePaperInfo(e),radius=Math.max(2,Math.min(6,7/e.view.scale));
    const canvas=document.createElement('canvas');
    let result;
    try{
      for(const half of [160,512]){
        const x=Math.max(0,Math.floor(point[0])-half),y=Math.max(0,Math.floor(point[1])-half);
        const w=Math.min(e.doc.width,Math.floor(point[0])+half)-x;
        const h=Math.min(e.doc.height,Math.floor(point[1])+half)-y;
        canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.fillStyle=paper.paperFill;ctx.fillRect(0,0,w,h);ctx.translate(-x,-y);
        DraftRotation.drawBackground(e,ctx);
        const rgba=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h);
        for(let i=0,p=0;i<gray.length;i++,p+=4){
          const g=(rgba[p]*77+rgba[p+1]*150+rgba[p+2]*29)>>8;
          gray[i]=paper.darkLines?g:255-g;
        }
        result=this.fitTrace(gray,w,h,point[0]-x,point[1]-y,radius);
        if(result.line){
          for(const p of [result.line.p0,result.line.p1]){p[0]+=x;p[1]+=y;}
        }
        if(result.reason!=='edge')break;
      }
    }catch(_){fail('下絵を読み取れませんでした。通常の2点作図を使ってください。');return;}
    finally{canvas.width=canvas.height=0;}
    if(!result.line){
      fail(({empty:'下絵の線の上をクリックしてください。',edge:'線の端まで確認できません。長い線は通常の2点作図を使ってください。',
        ambiguous:'線の向きを絞れません。交差点を避け、拾いたい線の上をクリックしてください。'})[result.reason]||
        '1本の直線に絞れませんでした。別の場所をクリックするか、通常の2点作図を使ってください。');
      return;
    }
    const issue=this.traceBlock(e,result.line);
    e.lineTrace={line:result.line,doc:e.doc,paths:e.doc.paths,revision:e.revision,blocked:!!issue};
    const mm=DraftWorkflow.scale(e),length=DraftGeometry.length(result.line);
    e.lineTraceNote=issue||`橙の線を追加：${Number.isFinite(mm)&&mm>0?(length*mm).toFixed(2)+' mm':length.toFixed(1)+' px'}（Enterで追加、Escで取消）`;
    this.update(e);e.draw();
  },
  traceBlock(e,line){
    const box=DraftGeometry.bounds(line),pad=1.2,near=[box[0]-pad,box[1]-pad,box[2]+pad,box[3]+pad];
    const [a,b]=[line.p0,line.p1],len=DraftGeometry.length(line),ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len;
    const protectedLine=(e.protection||[]).some(rect=>{
      let lo=0,hi=1;
      for(let i=0;i<2;i++){
        const d=b[i]-a[i],l=rect[i]-pad,h=rect[i+2]+pad;
        if(Math.abs(d)<1e-9){if(a[i]<l||a[i]>h)return false;continue;}
        const s=(l-a[i])/d,t=(h-a[i])/d;
        lo=Math.max(lo,Math.min(s,t));hi=Math.min(hi,Math.max(s,t));
        if(lo>hi)return false;
      }
      return true;
    });
    if(protectedLine)return '保護範囲の近くです。直線を自動追加しません。';
    for(const {s} of DraftGeometry.spatialIndex(e.doc)?.queryBox(near)||[]){
      if(s.type!=='line')continue;
      const parts=[s.p0,s.p1].map(p=>[(p[0]-a[0])*ux+(p[1]-a[1])*uy,(p[1]-a[1])*ux-(p[0]-a[0])*uy]);
      const min=Math.min(parts[0][0],parts[1][0]),max=Math.max(parts[0][0],parts[1][0]);
      if(Math.min(max,len)-Math.max(min,0)<3)continue;
      const dy=parts[1][1]-parts[0][1],dx=parts[1][0]-parts[0][0];
      if(Math.abs(dy/dx)>.08)continue;
      const at=t=>parts[0][1]+(t-parts[0][0])*dy/dx;
      if(Math.max(Math.abs(at(Math.max(min,0))),Math.abs(at(Math.min(max,len))))<=pad)
        return '既存の直線と重なります。線を確認してから通常の作図で調整してください。';
    }
    return '';
  },
  applyTrace(e){
    const draft=e.lineTrace;
    if(e.mode!=='drawTrace'||e.busy||!draft||draft.blocked)return;
    const issue=(draft.doc!==e.doc||draft.paths!==e.doc.paths||draft.revision!==e.revision)?
      '図面が変わりました。下絵をクリックし直してください。':this.traceBlock(e,draft.line);
    this.resetTrace(e);
    if(issue){e.lineTraceNote=issue;this.update(e);e.draw();return;}
    const style=document.getElementById('lineStyle').value;
    e.send({kind:'edit',action:'add',label:'下絵から直線',paths:[{closed:false,segments:[draft.line],...(style==='solid'?{}:{line_style:style})}]});
    e.draw();
  }
};
