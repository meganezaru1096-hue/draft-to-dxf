// Measurements use processing-image coordinates; calibration affects DXF only.
window.DraftMeasure = {
  method(){return document.getElementById('calibrationMethod').value;},
  reference(editor){
    if(this.method()==='points')return editor.measurePoints.length===2?editor.measurePoints.map(p=>p.slice()):null;
    if(editor.selected.size!==1)return null;
    const [pi,si]=[...editor.selected][0].split(':').map(Number),s=editor.doc?.paths[pi]?.segments[si];
    return s?.type==='line'&&DraftGeometry.length(s)>=1e-6?[s.p0.slice(),s.p1.slice()]:null;
  },
  validate(value){
    if(value==null)return null;
    if(typeof value!=='object'||!Array.isArray(value.points)||value.points.length!==2||value.points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>1e7)))throw Error('縮尺の基準点が不正です。');
    const distance=Math.hypot(value.points[1][0]-value.points[0][0],value.points[1][1]-value.points[0][1]);
    if(distance<1e-6||!Number.isFinite(value.knownMm)||value.knownMm<=0||!Number.isFinite(value.mmPerPixel)||value.mmPerPixel<1e-6||value.mmPerPixel>1e6||Math.abs(value.knownMm/distance/value.mmPerPixel-1)>1e-8)throw Error('縮尺の値が不正です。');
    return {points:value.points.map(p=>p.slice()),knownMm:value.knownMm,mmPerPixel:value.mmPerPixel};
  },
  verifyScale(measuredMm,knownMm){
    if(typeof measuredMm!=='number'||!Number.isFinite(measuredMm)||measuredMm<=0){
      throw Error('検算対象の距離が不正です。長さのある直線または離れた2点を指定してください。');
    }
    if(typeof knownMm!=='number'||!Number.isFinite(knownMm)||knownMm<=0||knownMm>1e9){
      throw Error('検算の既知寸法は0より大きい数値（mm）で入力してください。');
    }
    const rawDiff=measuredMm-knownMm;
    const diffMm=Math.abs(rawDiff)<1e-12?0:rawDiff;
    const rawPct=(diffMm/knownMm)*100;
    const diffPct=Math.abs(rawPct)<1e-12?0:rawPct;
    return {measuredMm,knownMm,diffMm,diffPct};
  },
  formatSigned(value,digits=3){
    const v=Math.abs(value)<1e-12?0:value;
    const fixed=Math.abs(v).toFixed(digits);
    if(Number(fixed)===0)return '0.'+'0'.repeat(digits);
    return (v>0?'+':'-')+fixed;
  },
  verifyInputSignature(editor){
    const method=this.method();
    const pts=this.reference(editor);
    const knownText=String(document.getElementById('verifyKnownMm')?.value??'').trim();
    const scale=editor?.calibration?.mmPerPixel??null;
    const ptsKey=pts?pts.map(p=>`${p[0]},${p[1]}`).join('|'):'';
    return `${method}|${scale}|${ptsKey}|${knownText}`;
  },
  check(editor,rawKnown){
    if(!editor?.doc)throw Error('図面を開いてから検算してください。');
    if(!editor.calibration)throw Error('先に実寸の縮尺を設定してから検算してください。');
    const points=this.reference(editor);
    if(!points)throw Error(this.method()==='line'?'検算する直線を1本だけ選択してください。':'検算する2点を指定してください。');
    const text=rawKnown===undefined?String(document.getElementById('verifyKnownMm')?.value??'').trim():String(rawKnown).trim();
    if(!text)throw Error('検算の既知寸法をmmで入力してください。');
    const knownMm=Number(text);
    const dxPx=Math.abs(points[1][0]-points[0][0]),dyPx=Math.abs(points[1][1]-points[0][1]),distPx=Math.hypot(dxPx,dyPx);
    if(distPx<1e-6)throw Error('検算対象の距離が不正です。離れた2点を指定してください。');
    const scale=editor.calibration.mmPerPixel;
    const res=this.verifyScale(distPx*scale,knownMm);
    res.dxMm=dxPx*scale;res.dyMm=dyPx*scale;res.method=this.method();res.points=points.map(p=>p.slice());
    res.signature=this.verifyInputSignature(editor);
    res.text=`検算結果：実測 ${res.measuredMm.toFixed(3)} mm ／ 既知 ${knownMm} mm ／ 差 ${this.formatSigned(res.diffMm,3)} mm（${this.formatSigned(res.diffPct,2)}%）［横 ${res.dxMm.toFixed(3)} / 縦 ${res.dyMm.toFixed(3)} mm］（縮尺は変更していません）`;
    editor.scaleVerification=res;
    return res;
  },
  init(editor){
    editor.measurePoints=[];editor.measureVisible=false;editor.calibration=null;editor.scaleHistory=[];editor.scaleVerification=null;
    const dismiss=()=>{if(editor.measurePoints.length===2&&this.dismiss(editor))editor.draw();};
    document.addEventListener('click',event=>{if(event.target!==editor.canvas)dismiss();},true);
    document.addEventListener('change',dismiss,true);
    document.addEventListener('keydown',event=>{if(!['Control','Shift','Alt','Meta'].includes(event.key))dismiss();},true);
    editor.canvas.addEventListener('wheel',dismiss,{passive:true,capture:true});
    editor.canvas.addEventListener('pointerdown',event=>{if(event.button!==0||event.shiftKey||editor.spacePan||editor.mode!=='measure')dismiss();},true);
    document.getElementById('mode').add(new Option('距離・縮尺','measure'));
    document.getElementById('measureMode').onclick=()=>{if(this.method()==='points')editor.setMode('measure');else{if(editor.mode!=='select'){const selected=new Set(editor.selected);editor.setMode('select');editor.selected=selected;}window.DraftLayout?.reveal('measure');editor.update();editor.draw();}};
    document.getElementById('calibrationMethod').addEventListener('change',()=>{if(this.method()==='line'&&editor.mode==='measure')editor.setMode('select');editor.scaleVerification=null;editor.update();editor.draw();});
    editor.canvas.addEventListener('keydown',event=>{if(editor.mode!=='measure')return;if(event.key==='Escape'){editor.measurePoints=[];editor.update();editor.draw();}if(event.key==='Escape'||DraftSettings.is(event,'delete')){event.preventDefault();event.stopImmediatePropagation();}});
    document.getElementById('applyScale').onclick=()=>{
      if(editor.busy)return;
      try{
        const points=this.reference(editor),knownMm=Number(document.getElementById('knownMm').value);
        if(!points)throw Error(this.method()==='line'?'長さのある直線を1本だけ選択してください。':'基準になる2点を指定してください。');
        const distance=Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1]);
        const next=this.validate({points,knownMm,mmPerPixel:knownMm/distance});
        this.commit(editor,next);
      }catch(error){document.getElementById('measureResult').textContent=error.message;}
    };
    document.getElementById('verifyScale')?.addEventListener('click',()=>{
      if(editor.busy)return;
      try{this.check(editor);}
      catch(error){editor.scaleVerification={error:error.message,signature:this.verifyInputSignature(editor)};}
      this.update(editor);
    });
    for(const ev of ['input','change'])document.getElementById('verifyKnownMm')?.addEventListener(ev,()=>this.update(editor));
    document.getElementById('resetScale').onclick=()=>{if(!editor.busy&&editor.calibration)this.commit(editor,null);};
    document.getElementById('undoScale').onclick=()=>{if(editor.busy||!editor.scaleHistory.length)return;editor.calibration=editor.scaleHistory.pop();editor.scaleVerification=null;editor.dirty=true;editor.update();editor.draw();};
    document.getElementById('clearMeasure').onclick=()=>{editor.measurePoints=[];editor.scaleVerification=null;editor.update();editor.draw();};
  },
  dismiss(editor){const visible=!!editor.measureVisible;editor.measureVisible=false;return visible;},
  commit(editor,value){this.dismiss(editor);editor.scaleHistory.push(editor.calibration);if(editor.scaleHistory.length>30)editor.scaleHistory.shift();editor.calibration=value;editor.scaleVerification=null;editor.dirty=true;editor.update();editor.draw();},
  reset(editor,value){editor.calibration=this.validate(value);editor.scaleHistory=[];editor.measurePoints=[];editor.measureVisible=false;editor.measureHover=null;editor.scaleVerification=null;},
  hover(editor,point){
    if(editor.mode!=='measure'||editor.measurePoints.length>=2){editor.measureHover=null;return;}
    editor.measureHover=document.getElementById('measureSnap').checked?DraftGeometry.snap(editor,point):{point:point.slice(),kind:'自由位置'};
  },
  pick(editor,point){
    if(document.getElementById('measureSnap').checked){
      point=DraftGeometry.snap(editor,point).point;
    }
    if(editor.measurePoints.length===2)editor.measurePoints=[];
    editor.measurePoints.push(point);editor.measureVisible=true;editor.measureHover=null;editor.update();editor.draw();
  },
  update(editor){
    const ready=!!editor.doc&&!editor.busy,points=editor.measurePoints||[],cal=editor.calibration;
    const lineMode=this.method()==='line',reference=this.reference(editor);
    document.getElementById('measureMode').textContent=lineMode?'直線を選んで実寸合わせ':'距離・縮尺を測る';
    document.getElementById('knownMm').closest('label').firstChild.textContent=lineMode?'選択した直線の実際の長さ':'指定した2点の実寸';
    document.getElementById('applyScale').textContent=lineMode?'この線の長さで実寸設定':'この寸法で縮尺設定';
    document.getElementById('measureMode').disabled=!ready;
    for(const id of ['knownMm','measureSnap'])document.getElementById(id).disabled=!ready;
    document.getElementById('applyScale').disabled=!ready||!reference;
    document.getElementById('resetScale').disabled=!ready||!cal;
    document.getElementById('undoScale').disabled=!ready||!editor.scaleHistory?.length;
    document.getElementById('clearMeasure').disabled=!ready||!points.length;
    const scale=cal?.mmPerPixel??25.4/Number(document.getElementById('dpi').value);
    let result=points.length===1?'1点目を指定しました。2点目をクリックしてください。':'「距離・縮尺」モードで2点をクリックしてください。';
    if(points.length===2){const dx=(points[1][0]-points[0][0])*scale,dy=(points[1][1]-points[0][1])*scale;
      result=Number.isFinite(scale)&&scale>0?`距離 ${Math.hypot(dx,dy).toFixed(3)} mm ／ 横 ${Math.abs(dx).toFixed(3)} mm ／ 縦 ${Math.abs(dy).toFixed(3)} mm（${cal?'設定した実寸':'用紙上の寸法・実寸未設定'}）`:'有効なDPIを入力してください。';
    }
    if(lineMode){const distance=reference?Math.hypot(reference[1][0]-reference[0][0],reference[1][1]-reference[0][1]):null;result=reference?Number.isFinite(scale)&&scale>0?`選択した直線：${(distance*scale).toFixed(3)} mm（${cal?'現在の実寸':'用紙上の寸法'}）。実際の長さをmmで入力して適用してください。`:'有効なDPIを入力してください。':'直線を1本だけ選択し、実際の長さをmmで入力してください。方式は「設定 → 縮尺設定」で変更できます。';}
    document.getElementById('measureResult').textContent=result;
    document.getElementById('scaleState').textContent=cal?`DXF：実寸設定済み（1 px = ${cal.mmPerPixel.toPrecision(7)} mm）`:'DXF：実寸未設定（用紙上の寸法）';
    const vInput=document.getElementById('verifyKnownMm'),vBtn=document.getElementById('verifyScale'),vOut=document.getElementById('verifyScaleResult');
    if(vInput)vInput.disabled=!ready||!cal;
    if(vBtn)vBtn.disabled=!ready||!cal||!reference;
    if(vOut){
      let v=editor.scaleVerification;
      if(!cal){
        editor.scaleVerification=null;
        vOut.classList.remove('is-error');
        vOut.textContent='縮尺設定後、別の既知寸法（選択した直線または2点）で誤差を検算できます。';
      }else{
        const curSig=this.verifyInputSignature(editor);
        if(v&&!v.stale&&v.signature!==curSig){
          v=editor.scaleVerification={stale:true};
        }
        vOut.classList.toggle('is-error',!!v?.error);
        if(v?.error)vOut.textContent=v.error;
        else if(v?.stale)vOut.textContent='検算対象または既知寸法が変更されました。再検算が必要です（「実寸を検算」を押してください／縮尺は変更しません）。';
        else if(v?.text)vOut.textContent=v.text;
        else vOut.textContent=lineMode?'別の既知寸法の直線を1本選び、既知値（mm）を入力して「実寸を検算」を押してください（縮尺は変更しません）。':'別の既知寸法の2点を指定し、既知値（mm）を入力して「実寸を検算」を押してください（縮尺は変更しません）。';
      }
    }
  },
  draw(editor,c){
    if(editor.mode!=='measure')return;
    const pts=editor.measurePoints||[];
    if(editor.measureHover&&pts.length<2&&editor.pointerInside){
      DraftGeometry.drawSnapMarker(c,editor.measureHover.point,editor.measureHover.kind,editor.view.scale);
      if(pts.length===1){
        const scale=editor.calibration?.mmPerPixel??25.4/Number(document.getElementById('dpi').value);
        if(Number.isFinite(scale)&&scale>0){
          const d=Math.hypot(editor.measureHover.point[0]-pts[0][0],editor.measureHover.point[1]-pts[0][1])*scale;
          DraftGeometry.drawHud(c,editor.measureHover.point,`${d.toFixed(2)} mm`,editor.view.scale);
        }
      }
    }
    if(!editor.measureVisible||!pts.length)return;
    c.save();
    c.strokeStyle='#148443';c.fillStyle='#148443';c.lineWidth=2/editor.view.scale;
    if(pts.length===2){c.beginPath();c.moveTo(...pts[0]);c.lineTo(...pts[1]);c.stroke();}
    pts.forEach((p,i)=>{c.beginPath();c.arc(...p,5/editor.view.scale,0,Math.PI*2);c.stroke();c.font=`${14/editor.view.scale}px sans-serif`;c.fillText(String(i+1),p[0]+8/editor.view.scale,p[1]-8/editor.view.scale);});
    c.restore();
  }
};
