// Keep the original PNG and comparison geometry; rotate their canvas presentation losslessly.
window.DraftRotation={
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
  bounds(b,rotate){
    const pts=[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]].map(rotate);
    const x=pts.map(p=>p[0]),y=pts.map(p=>p[1]);
    return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
  },
  referenceLine(e){
    if(!e.doc||e.selected.size!==1)return null;
    const [pi,si]=[...e.selected][0].split(':').map(Number),s=e.doc.paths[pi]?.segments[si];
    return s?.type==='line'&&Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1])>1e-6?s:null;
  },
  prepareLevel(e){
    const s=this.referenceLine(e);
    if(!s)throw Error('水平の基準にする直線を1本選択してください。');
    let dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1];
    if(dx<0||(dx===0&&dy<0)){dx=-dx;dy=-dy;}
    const length=Math.hypot(dx,dy);
    if(Math.abs(dy/length)<1e-10)return null;
    const a=dx/length,b=-dy/length,m=[a,b,-b,a,0,0];
    const [x0,y0,x1,y1]=this.bounds([0,0,e.doc.width,e.doc.height],p=>this.map(m,p));
    const w=Math.ceil(x1-x0),h=Math.ceil(y1-y0);
    if(w>20000||h>20000||w*h>40000000)throw Error('傾き補正後の図面が画像寸法の上限を超えるため、回転できません。');
    m[4]=-x0;m[5]=-y0;
    const meta=this.metadata(e,m,w,h,Math.atan2(b,a)*180/Math.PI,0);
    return {meta,rotation:[a,b,m[4],m[5]]};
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
  }
};
