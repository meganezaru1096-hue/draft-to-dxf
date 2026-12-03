// PDF.js 5.x drawing commands -> image-coordinate CAD paths (vector-drawing specialized).
// Recovers exact Circle / Arc / Ellipse primitives from Bezier curves, faceted polylines,
// split cross-stroke curves, and exploded dashed circles while strictly protecting CAD polygons.
window.DraftPdfVector={
  multiply(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];},
  isLightColor(args){
    if(!args||!args.length)return false;
    if(typeof args[0]==='string'){
      const m=args[0].match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
      if(m)return parseInt(m[1],16)>235&&parseInt(m[2],16)>235&&parseInt(m[3],16)>235;
      return false;
    }
    if(args.length===1)return Number(args[0])>.92;
    return args.slice(0,3).every(v=>Number(v)>.92);
  },
  classifyDash(dashArray){
    if(!Array.isArray(dashArray)||!dashArray.length)return 'solid';
    const raw=dashArray.map(Number).filter(v=>Number.isFinite(v)&&v>=0);
    if(!raw.length)return 'solid';
    // PDF spec repeats odd-length dash arrays once to form on/off pairs.
    const nums=raw.length%2===1?raw.concat(raw):raw;
    const onLengths=[],offLengths=[];
    for(let i=0;i<nums.length;i+=2){onLengths.push(nums[i]);offLengths.push(nums[i+1]);}
    if(!offLengths.some(v=>v>1e-6))return 'solid';
    if(onLengths.length>=2){
      const maxOn=Math.max(...onLengths),minOn=Math.min(...onLengths);
      // Support both short dashes ([28,3,3,3]) and zero-length round-cap dots ([8,2,0,2]).
      if(maxOn>1e-6&&(minOn<=1e-6||maxOn>=minOn*1.9))return 'dashdot';
    }
    return 'dashed';
  },
  _dedupPoints(pts,eps=1e-4){
    if(!pts||pts.length<2)return pts?pts.slice():[];
    const out=[pts[0]];
    for(let i=1;i<pts.length;i++){
      const p=pts[i],prev=out[out.length-1];
      if(Math.hypot(p[0]-prev[0],p[1]-prev[1])>eps)out.push(p);
    }
    if(out.length>=2){
      const last=pts[pts.length-1],tail=out[out.length-1];
      if(Math.hypot(last[0]-tail[0],last[1]-tail[1])>1e-7)out.push(last);
    }
    return out;
  },
  fitLinePoints(rawPts,tol=0.15){
    const pts=this._dedupPoints(rawPts,1e-5);
    if(pts.length<2)return null;
    const p0=pts[0],p1=pts[pts.length-1];
    const dx=p1[0]-p0[0],dy=p1[1]-p0[1],len=Math.hypot(dx,dy);
    if(len<1e-6)return null;
    const ux=dx/len,uy=dy/len;
    let prevT=0;
    for(let i=1;i<pts.length-1;i++){
      const vx=pts[i][0]-p0[0],vy=pts[i][1]-p0[1];
      const perp=Math.abs(vx*uy-vy*ux);
      if(perp>tol)return null;
      const t=(vx*ux+vy*uy)/len;
      if(t<-0.01||t>1.01||t<prevT-0.015)return null;
      if(t>prevT)prevT=t;
    }
    return {type:'line',p0:p0.slice(),p1:p1.slice()};
  },
  _refineCircleGN(pts,cx0,cy0,r0,iters=4){
    let cx=cx0,cy=cy0,r=r0;
    const n=pts.length;
    const calcSS=(x,y,rad)=>{
      let ss=0;
      for(let i=0;i<n;i++){const d=Math.hypot(pts[i][0]-x,pts[i][1]-y)-rad;ss+=d*d;}
      return ss;
    };
    let bestSS=calcSS(cx,cy,r);
    for(let it=0;it<iters;it++){
      // Gauss-Newton step on f_i = dist(p_i, c) - r; Jacobian row = [-(px-cx)/di, -(py-cy)/di, -1]
      let h00=0,h01=0,h02=0,h11=0,h12=0,g0=0,g1=0,g2=0;
      for(let i=0;i<n;i++){
        const dx=pts[i][0]-cx,dy=pts[i][1]-cy,di=Math.hypot(dx,dy);
        if(di<1e-9)continue;
        const jx=-dx/di,jy=-dy/di,res=di-r;
        h00+=jx*jx;h01+=jx*jy;h02-=jx;
        h11+=jy*jy;h12-=jy;
        g0+=jx*res;g1+=jy*res;g2-=res;
      }
      const h22=n;
      // Solve 3x3 symmetric system (H + lam*I) * step = -g
      const a00=h00+1e-9,a01=h01,a02=h02,a11=h11+1e-9,a12=h12,a22=h22+1e-9;
      const det=a00*(a11*a22-a12*a12)-a01*(a01*a22-a12*a02)+a02*(a01*a12-a11*a02);
      if(!Number.isFinite(det)||Math.abs(det)<1e-12)break;
      const r0=-g0,r1=-g1,r2=-g2;
      const dx=(r0*(a11*a22-a12*a12)-a01*(r1*a22-a12*r2)+a02*(r1*a12-a11*r2))/det;
      const dy=(a00*(r1*a22-a12*r2)-r0*(a01*a22-a12*a02)+a02*(a01*r2-r1*a02))/det;
      const dr=(a00*(a11*r2-r1*a12)-a01*(a01*r2-r1*a02)+r0*(a01*a12-a11*a02))/det;
      if(!Number.isFinite(dx)||!Number.isFinite(dy)||!Number.isFinite(dr))break;
      const nx=cx+dx,ny=cy+dy,nr=r+dr;
      if(nr<=1e-6)break;
      const ss=calcSS(nx,ny,nr);
      if(ss<bestSS){cx=nx;cy=ny;r=nr;bestSS=ss;if(Math.hypot(dx,dy)+Math.abs(dr)<1e-7)break;}
      else break;
    }
    return [cx,cy,r];
  },
  fitCirclePoints(rawPts,opts={}){
    const pts=this._dedupPoints(rawPts,1e-4);
    const n=pts.length;
    const minPts=opts.minPts??5;
    if(n<minPts)return null;
    // Exclude duplicate closing point when fitting center so seam isn't double-weighted
    const fitN=(n>=minPts+1&&Math.hypot(pts[0][0]-pts[n-1][0],pts[0][1]-pts[n-1][1])<1e-3)?n-1:n;
    let mx=0,my=0;for(let i=0;i<fitN;i++){mx+=pts[i][0];my+=pts[i][1];}mx/=fitN;my/=fitN;
    let sxx=0,sxy=0,syy=0,sxz=0,syz=0,szz=0;
    for(let i=0;i<fitN;i++){
      const x=pts[i][0]-mx,y=pts[i][1]-my,z=x*x+y*y;
      sxx+=x*x;sxy+=x*y;syy+=y*y;sxz+=x*z;syz+=y*z;szz+=z;
    }
    const mz=szz/fitN;
    const det=sxx*syy-sxy*sxy;
    if(Math.abs(det)<1e-12)return null;
    const cx0=mx+(sxz*syy-syz*sxy)/(2*det),cy0=my+(sxx*syz-sxy*sxz)/(2*det);
    const r2=mz+(cx0-mx)**2+(cy0-my)**2;
    if(!Number.isFinite(r2)||r2<=1e-8)return null;
    let [cx,cy,radius]=this._refineCircleGN(pts.slice(0,fitN),cx0,cy0,Math.sqrt(r2),4);
    const minR=opts.minRadius??1.0,maxR=opts.maxRadius??1e6;
    if(!Number.isFinite(radius)||radius<minR||radius>maxR)return null;
    const isPoly=opts.source==='polyline';
    const maxTol=opts.maxTol??(isPoly?Math.max(0.45,Math.min(2.0,radius*0.012)):Math.max(0.45,Math.min(2.2,radius*0.004)));
    const rmsTol=opts.rmsTol??(isPoly?Math.max(0.25,Math.min(0.9,radius*0.006)):Math.max(0.22,Math.min(1.0,radius*0.0018)));
    let maxE=0,sumE2=0;
    for(let i=0;i<n;i++){
      const e=Math.abs(Math.hypot(pts[i][0]-cx,pts[i][1]-cy)-radius);
      if(e>maxE)maxE=e;
      sumE2+=e*e;
    }
    if(maxE>maxTol||Math.sqrt(sumE2/n)>rmsTol)return null;
    const deltas=[];
    for(let j=1;j<n;j++){
      const a0=Math.atan2(pts[j-1][1]-cy,pts[j-1][0]-cx)*180/Math.PI;
      const a1=Math.atan2(pts[j][1]-cy,pts[j][0]-cx)*180/Math.PI;
      deltas.push((a1-a0+540)%360-180);
    }
    const sweep=deltas.reduce((u,v)=>u+v,0),absSweep=Math.abs(sweep),dir=Math.sign(sweep);
    if(!dir||absSweep<(opts.minSweep??4.0)||absSweep>362.0)return null;
    // Allow tiny Bezier-join micro-reversal jitter while strictly rejecting non-monotone curves
    const jitterLim=opts.jitterLim??(isPoly?0.6:Math.max(1.5,Math.min(4.0,32/Math.max(6,radius))));
    let revSum=0;
    for(const d of deltas){
      if(dir*d<-jitterLim)return null;
      if(dir*d<0)revSum+=-dir*d;
    }
    if(revSum>Math.min(3.5,absSweep*0.06))return null;
    const endGap=Math.hypot(pts[0][0]-pts[n-1][0],pts[0][1]-pts[n-1][1]);
    // A near-full CAD arc can have an intentional break. Only numerical
    // coincidence (or an explicit closing command) justifies a full circle.
    const closeTol=1e-3;
    const isClosed=endGap<=closeTol&&absSweep>=355.0;
    if(!isClosed){
      const sagitta=radius*(1-Math.cos(Math.min(180,absSweep)*Math.PI/360));
      const minSag=opts.minSagitta??(isPoly?1.0:0.38);
      if(sagitta<minSag)return null;
      // Project center onto perpendicular bisector of outer endpoints to preserve exact CAD joins
      const p0=pts[0],p1=pts[n-1],chord=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]);
      if(opts.preserveEndpoints!==false&&chord>=1.0){
        const bmx=0.5*(p0[0]+p1[0]),bmy=0.5*(p0[1]+p1[1]);
        const nx=-(p1[1]-p0[1])/chord,ny=(p1[0]-p0[0])/chord;
        const hProj=(cx-bmx)*nx+(cy-bmy)*ny;
        const cxP=bmx+hProj*nx,cyP=bmy+hProj*ny,rP=Math.hypot(0.5*chord,hProj);
        if(Number.isFinite(rP)&&rP>=minR&&rP<=maxR){
          let mEP=0,sE2P=0;
          for(let i=0;i<n;i++){const e=Math.abs(Math.hypot(pts[i][0]-cxP,pts[i][1]-cyP)-rP);if(e>mEP)mEP=e;sE2P+=e*e;}
          if(mEP<=maxTol*1.25&&Math.sqrt(sE2P/n)<=rmsTol*1.25){cx=cxP;cy=cyP;radius=rP;}
        }
      }
      const startDeg=Math.atan2(p0[1]-cy,p0[0]-cx)*180/Math.PI;
      const endDeg=Math.atan2(p1[1]-cy,p1[0]-cx)*180/Math.PI;
      const rawDiff=((endDeg-startDeg)%360+360)%360;
      const exactExt=dir>0?(rawDiff>1e-3?rawDiff:360):-(rawDiff<359.999?360-rawDiff:360);
      if(Math.abs(exactExt)>=359.999999||Math.abs(exactExt-sweep)>25.0)return null;
      return {type:'arc',center:[cx,cy],radius,start_deg:startDeg,extent_deg:exactExt};
    }
    const start_deg=Math.atan2(pts[0][1]-cy,pts[0][0]-cx)*180/Math.PI;
    return {type:'arc',center:[cx,cy],radius,start_deg,extent_deg:dir*360};
  },
  _solveLinear(A,b){
    const n=b.length;
    const M=A.map((row,i)=>row.concat([b[i]]));
    for(let col=0;col<n;col++){
      let piv=col,best=Math.abs(M[col][col]);
      for(let r=col+1;r<n;r++){const v=Math.abs(M[r][col]);if(v>best){best=v;piv=r;}}
      if(best<1e-12)return null;
      if(piv!==col)[M[col],M[piv]]=[M[piv],M[col]];
      const diag=M[col][col];
      for(let j=col;j<=n;j++)M[col][j]/=diag;
      for(let r=0;r<n;r++){
        if(r===col)continue;
        const f=M[r][col];
        if(Math.abs(f)<1e-15)continue;
        for(let j=col;j<=n;j++)M[r][j]-=f*M[col][j];
      }
    }
    return M.map(row=>row[n]);
  },
  fitEllipsePoints(rawPts,opts={}){
    const pts=this._dedupPoints(rawPts,1e-4);
    const n=pts.length;
    if(n<(opts.minPts??16))return null;
    const fitN=(Math.hypot(pts[0][0]-pts[n-1][0],pts[0][1]-pts[n-1][1])<1e-3)?n-1:n;
    if(fitN<12)return null;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,mx=0,my=0;
    for(let i=0;i<fitN;i++){
      const p=pts[i];mx+=p[0];my+=p[1];
      if(p[0]<x0)x0=p[0];if(p[1]<y0)y0=p[1];if(p[0]>x1)x1=p[0];if(p[1]>y1)y1=p[1];
    }
    mx/=fitN;my/=fitN;
    const diag=Math.hypot(x1-x0,y1-y0);
    if(diag<8.0)return null;
    const endGap=Math.hypot(pts[0][0]-pts[n-1][0],pts[0][1]-pts[n-1][1]);
    if(endGap>1e-3)return null;
    const scale=Math.max(1e-3,0.5*diag);
    // Fit A*u^2 + B*u*v + C*v^2 + D*u + E*v = 1 via normal equations
    const ATA=Array.from({length:5},()=>new Array(5).fill(0));
    const ATb=new Array(5).fill(0);
    for(let i=0;i<fitN;i++){
      const u=(pts[i][0]-mx)/scale,v=(pts[i][1]-my)/scale;
      const row=[u*u,u*v,v*v,u,v];
      for(let r=0;r<5;r++){
        ATb[r]+=row[r];
        for(let c=0;c<5;c++)ATA[r][c]+=row[r]*row[c];
      }
    }
    const sol=this._solveLinear(ATA,ATb);
    if(!sol)return null;
    let [A,B,C,D,E]=sol;
    const disc=4*A*C-B*B;
    if(!Number.isFinite(disc)||disc<=1e-7)return null;
    const u0=(B*E-2*C*D)/disc,v0=(B*D-2*A*E)/disc;
    const val=1+A*u0*u0+B*u0*v0+C*v0*v0+D*u0+E*v0;
    if(!Number.isFinite(val)||Math.abs(val)<1e-9)return null;
    const sign=val>0?1:-1;
    const a=sign*A/Math.abs(val),b=sign*B/Math.abs(val),c=sign*C/Math.abs(val);
    const tr=a+c,diff=a-c,rad=Math.hypot(diff,b);
    const lam1=0.5*(tr+rad),lam2=0.5*(tr-rad);
    if(lam1<=1e-9||lam2<=1e-9)return null;
    let rx=scale/Math.sqrt(lam2),ry=scale/Math.sqrt(lam1);
    let rot=0.5*Math.atan2(b,diff)+Math.PI/2;
    if(ry>rx){[rx,ry]=[ry,rx];rot+=Math.PI/2;}
    while(rot>=Math.PI/2)rot-=Math.PI;
    while(rot<-Math.PI/2)rot+=Math.PI;
    const center=[mx+u0*scale,my+v0*scale];
    if(!Number.isFinite(rx)||!Number.isFinite(ry)||ry<3.5||rx>1e5)return null;
    const ratio=rx/ry;
    if(ratio<1.06||ratio>8.0)return null;
    const cand={type:'ellipse',center,rx,ry,rotation:rot};
    if(DraftGeometry.bounds(cand).some(v=>!Number.isFinite(v)||Math.abs(v)>1e7))return null;
    // Verify exact Euclidean distance on all vertices and chord midpoints + full monotone coverage
    const maxTol=opts.maxTol??Math.max(0.45,Math.min(2.2,rx*0.012));
    const rmsTol=opts.rmsTol??Math.max(0.22,Math.min(1.0,rx*0.005));
    let maxE=0,sumE2=0,cnt=0;
    const quads=new Set();
    let sweep=0;
    for(let i=0;i<n;i++){
      const p=pts[i];
      const e=DraftGeometry.nearestEllipse(cand,p).distance;
      if(e>maxE)maxE=e;
      sumE2+=e*e;cnt++;
      const loc=DraftGeometry.ellipseLocal(cand,p);
      quads.add((loc[0]>=0?1:0)|(loc[1]>=0?2:0));
      if(i>0){
        const prev=pts[i-1],mid=[0.5*(prev[0]+p[0]),0.5*(prev[1]+p[1])];
        const em=DraftGeometry.nearestEllipse(cand,mid).distance;
        if(em>maxE)maxE=em;
        const a0=Math.atan2(prev[1]-center[1],prev[0]-center[0])*180/Math.PI;
        const a1=Math.atan2(p[1]-center[1],p[0]-center[0])*180/Math.PI;
        sweep+=((a1-a0+540)%360-180);
      }
    }
    if(quads.size<4||Math.abs(sweep)<350.0||Math.abs(sweep)>362.0)return null;
    if(maxE>maxTol||Math.sqrt(sumE2/cnt)>rmsTol)return null;
    return cand;
  },
  _fitCurveChunks(chunks,allowEllipse){
    const allPts=[];
    for(let i=0;i<chunks.length;i++){
      const ch=chunks[i];
      for(let k=(i===0?0:1);k<ch.length;k++)allPts.push(ch[k]);
    }
    if(allPts.length<2)return [];
    // 1. Whole run as single Line (straight Bezier) -> Circle/Arc -> Ellipse
    const lineWhole=this.fitLinePoints(allPts,0.15);
    if(lineWhole)return [lineWhole];
    const arcWhole=this.fitCirclePoints(allPts,{source:'curve'});
    if(arcWhole)return [arcWhole];
    if(allowEllipse&&allPts.length>=16){
      const ellWhole=this.fitEllipsePoints(allPts);
      if(ellWhole)return [ellWhole];
    }
    // 2. Compound curve segmentation across Bezier command boundaries (S-curves, multi-R fillets)
    const emitPoly=pts=>{
      const segs=[];
      for(let k=1;k<pts.length;k++){
        const p0=pts[k-1],p1=pts[k];
        if(Math.hypot(p1[0]-p0[0],p1[1]-p0[1])>1e-7)segs.push({type:'line',p0,p1,_fromFlatten:true});
      }
      return segs;
    };
    if(chunks.length===1)return emitPoly(allPts);
    const out=[];
    let i=0;
    while(i<chunks.length){
      let bestJ=i,bestSeg=null;
      const merged=[...chunks[i]];
      for(let j=i;j<chunks.length;j++){
        if(j>i)for(let k=1;k<chunks[j].length;k++)merged.push(chunks[j][k]);
        const seg=this.fitLinePoints(merged,0.15)||this.fitCirclePoints(merged,{source:'curve'});
        if(seg){bestJ=j;bestSeg=seg;}
        else if(bestSeg)break;
      }
      if(bestSeg){out.push(bestSeg);i=bestJ+1;}
      else{out.push(...emitPoly(chunks[i]));i++;}
    }
    return out;
  },
  _segEnds(s){
    if(s.type==='line')return [s.p0,s.p1];
    if(s.type==='arc')return [DraftGeometry.point(s,0),DraftGeometry.point(s,1)];
    return null;
  },
  _reverseSeg(s){
    if(s.type==='line'){const r={type:'line',p0:s.p1.slice(),p1:s.p0.slice()};if(s._fromFlatten)r._fromFlatten=true;return r;}
    if(s.type==='arc')return {type:'arc',center:s.center.slice(),radius:s.radius,start_deg:s.start_deg+s.extent_deg,extent_deg:-s.extent_deg};
    return s;
  },
  _isFullCircle(s){return s.type==='arc'&&Math.abs(s.extent_deg)>=359.999999;},
  _isClosedSeg(s){return s.type==='ellipse'||this._isFullCircle(s);},
  _consolidateVectorPaths(paths,clipBox){
    const stats={deduped:0,subsumedLines:0,chained:0,polyCircles:0,polyArcs:0,ellipses:0,arcsMerged:0,linesMerged:0,dashedCircles:0,dashedLines:0,dashdotLines:0};
    if(!paths.length)return {paths,stats};
    const styleOf=p=>p.line_style||'solid';
    const insideClip=s=>{
      if(!clipBox)return true;
      const b=DraftGeometry.bounds(s);
      return b[0]>=clipBox[0]-1e-6&&b[1]>=clipBox[1]-1e-6&&b[2]<=clipBox[2]+1e-6&&b[3]<=clipBox[3]+1e-6;
    };

    // Pass 1: Drop degenerate segments and exact overstruck duplicates (same line_style)
    const dedupMap=new Map();
    const q=(v,step)=>Math.round(v/step);
    let work=[];
    for(const p of paths){
      const st=styleOf(p),kept=[];
      for(const s of p.segments){
        if(s.type==='line'){
          if(Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1])<1e-4)continue;
          const a=s.p0,b=s.p1;
          const fwd=(a[0]<b[0]-1e-6)||(Math.abs(a[0]-b[0])<=1e-6&&a[1]<=b[1]);
          const u=fwd?a:b,v=fwd?b:a;
          const key=`L|${st}|${q(u[0],0.12)}|${q(u[1],0.12)}|${q(v[0],0.12)}|${q(v[1],0.12)}`;
          if(dedupMap.has(key)){stats.deduped++;continue;}
          dedupMap.set(key,1);kept.push(s);
        }else if(s.type==='arc'){
          if(Math.abs(s.extent_deg)<1e-3||s.radius<1e-4)continue;
          let key;
          if(this._isFullCircle(s)){
            key=`C|${st}|${q(s.center[0],0.15)}|${q(s.center[1],0.15)}|${q(s.radius,0.15)}`;
          }else{
            const a=DraftGeometry.point(s,0),b=DraftGeometry.point(s,1),m=DraftGeometry.point(s,0.5);
            const fwd=(a[0]<b[0]-1e-6)||(Math.abs(a[0]-b[0])<=1e-6&&a[1]<=b[1]);
            const u=fwd?a:b,v=fwd?b:a;
            key=`A|${st}|${q(s.center[0],0.2)}|${q(s.center[1],0.2)}|${q(s.radius,0.2)}|${q(u[0],0.15)}|${q(u[1],0.15)}|${q(v[0],0.15)}|${q(v[1],0.15)}|${q(m[0],0.2)}|${q(m[1],0.2)}`;
          }
          if(dedupMap.has(key)){stats.deduped++;continue;}
          dedupMap.set(key,1);kept.push(s);
        }else if(s.type==='ellipse'){
          const key=`E|${st}|${q(s.center[0],0.15)}|${q(s.center[1],0.15)}|${q(s.rx,0.15)}|${q(s.ry,0.15)}|${q(s.rotation,0.01)}`;
          if(dedupMap.has(key)){stats.deduped++;continue;}
          dedupMap.set(key,1);kept.push(s);
        }
      }
      if(kept.length){
        const np={closed:!!p.closed&&kept.length===p.segments.length,segments:kept};
        if(p.line_style)np.line_style=p.line_style;
        work.push(np);
      }
    }

    // Pass 1b: Spatially indexed containment deduplication for solid strokes only.
    // A nested dashed stroke can fill the host's gaps, even with the same line style.
    if(work.length>=2&&work.length<=60000){
      const cosSub=Math.cos(0.25*Math.PI/180),perpSub=0.18,padSub=0.25;
      const cellS=32.0;
      const hostBins=Array.from({length:18},()=>new Map());
      const hostLarge=Array.from({length:18},()=>[]);
      const hosts=[];
      for(let pi=0;pi<work.length;pi++){
        const p=work[pi],st=styleOf(p);
        if(st!=='solid')continue;
        for(let si=0;si<p.segments.length;si++){
          const s=p.segments[si];
          if(s.type!=='line'||s._fromFlatten)continue;
          const dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1],ln=Math.hypot(dx,dy);
          if(ln<0.5)continue;
          const ux=dx/ln,uy=dy/ln;
          const ang=((Math.atan2(uy,ux)%Math.PI)+Math.PI)%Math.PI;
          const ab=Math.min(17,Math.floor(ang*18/Math.PI));
          const t0=s.p0[0]*ux+s.p0[1]*uy,t1=s.p1[0]*ux+s.p1[1]*uy;
          const rec={pi,si,st,p0:s.p0,ln,ux,uy,lo:Math.min(t0,t1),hi:Math.max(t0,t1),ab,
            x0:Math.min(s.p0[0],s.p1[0]),y0:Math.min(s.p0[1],s.p1[1]),
            x1:Math.max(s.p0[0],s.p1[0]),y1:Math.max(s.p0[1],s.p1[1])};
          const hIdx=hosts.length;hosts.push(rec);
          const gx0=Math.floor((rec.x0-1)/cellS),gx1=Math.floor((rec.x1+1)/cellS);
          const gy0=Math.floor((rec.y0-1)/cellS),gy1=Math.floor((rec.y1+1)/cellS);
          if((gx1-gx0+1)*(gy1-gy0+1)>64){hostLarge[ab].push(hIdx);}
          else{
            const m=hostBins[ab];
            for(let gx=gx0;gx<=gx1;gx++)for(let gy=gy0;gy<=gy1;gy++){
              const k=`${gx},${gy}`;let a=m.get(k);if(!a){a=[];m.set(k,a);}a.push(hIdx);
            }
          }
        }
      }
      const droppedPi=new Set();
      // On a dense page keep unchecked geometry instead of falling back to a quadratic scan.
      const checkLimit=Math.max(16000,hosts.length*96);
      let checked=0;
      scan:for(let pi=0;pi<work.length;pi++){
        const p=work[pi];
        if(p.closed||p.segments.length!==1||styleOf(p)!=='solid')continue;
        const s=p.segments[0];
        if(s.type!=='line'||s._fromFlatten)continue;
        const dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1],ln=Math.hypot(dx,dy);
        if(ln<0.2)continue;
        const st=styleOf(p),ux=dx/ln,uy=dy/ln;
        const ang=((Math.atan2(uy,ux)%Math.PI)+Math.PI)%Math.PI;
        const ab=Math.min(17,Math.floor(ang*18/Math.PI));
        const mx=0.5*(s.p0[0]+s.p1[0]),my=0.5*(s.p0[1]+s.p1[1]);
        const gx=Math.floor(mx/cellS),gy=Math.floor(my/cellS);
        let subsumed=false;
        for(const db of [-1,0,1]){
          if(subsumed)break;
          const b=(ab+db+18)%18;
          const checkHost=hIdx=>{
            const h=hosts[hIdx];
            if(h.pi===pi||droppedPi.has(h.pi)||h.st!==st)return false;
            if(h.ln<ln-0.05||(Math.abs(h.ln-ln)<=0.05&&h.pi>pi))return false;
            if(Math.abs(ux*h.ux+uy*h.uy)<cosSub)return false;
            const d0=Math.abs((s.p0[0]-h.p0[0])*h.uy-(s.p0[1]-h.p0[1])*h.ux);
            const d1=Math.abs((s.p1[0]-h.p0[0])*h.uy-(s.p1[1]-h.p0[1])*h.ux);
            if(d0>perpSub||d1>perpSub)return false;
            const q0=s.p0[0]*h.ux+s.p0[1]*h.uy,q1=s.p1[0]*h.ux+s.p1[1]*h.uy;
            const qLo=Math.min(q0,q1),qHi=Math.max(q0,q1);
            return qLo>=h.lo-padSub&&qHi<=h.hi+padSub;
          };
          for(const hIdx of hostLarge[b]){
            if(++checked>checkLimit)break scan;
            if(checkHost(hIdx)){subsumed=true;break;}
          }
          if(subsumed)break;
          const arr=hostBins[b].get(`${gx},${gy}`);
          if(arr)for(const hIdx of arr){
            if(++checked>checkLimit)break scan;
            if(checkHost(hIdx)){subsumed=true;break;}
          }
        }
        if(subsumed){droppedPi.add(pi);stats.deduped++;stats.subsumedLines++;}
      }
      if(droppedPi.size)work=work.filter((_,pi)=>!droppedPi.has(pi));
    }

    // Pass 2: Strict degree-2 cross-path chaining (same line_style, tol=0.45px)
    // Reunites split single-stroke circle chords, 4-quadrant Bezier strokes, and split walls
    {
      const tol=0.45,juncTol=0.85,cell=3.0;
      const allEpGrid=new Map();
      const addAll=(pi,pt)=>{
        const k=`${Math.floor(pt[0]/cell)},${Math.floor(pt[1]/cell)}`;
        let arr=allEpGrid.get(k);if(!arr){arr=[];allEpGrid.set(k,arr);}arr.push([pi,pt]);
      };
      const openIdx=[];
      for(let pi=0;pi<work.length;pi++){
        const p=work[pi];
        for(const s of p.segments){
          const ends=this._segEnds(s);
          if(ends){addAll(pi,ends[0]);addAll(pi,ends[1]);}
        }
        if(!p.closed&&!p.segments.some(s=>this._isClosedSeg(s))){
          const e0=this._segEnds(p.segments[0]),e1=this._segEnds(p.segments[p.segments.length-1]);
          if(e0&&e1){
            if(p.segments.length>=3&&Math.hypot(e0[0][0]-e1[1][0],e0[0][1]-e1[1][1])<=1e-3){
              p.closed=true;
            }else{
              openIdx.push(pi);
            }
          }
        }
      }
      const tipGrid=new Map();
      const openTips=new Map();
      for(const pi of openIdx){
        const p=work[pi],p0=this._segEnds(p.segments[0])[0],p1=this._segEnds(p.segments[p.segments.length-1])[1];
        openTips.set(pi,[p0,p1]);
        for(const [end,pt] of [[0,p0],[1,p1]]){
          const k=`${Math.floor(pt[0]/cell)},${Math.floor(pt[1]/cell)}`;
          let arr=tipGrid.get(k);if(!arr){arr=[];tipGrid.set(k,arr);}arr.push([pi,end,pt]);
        }
      }
      const countOtherPathsNear=(pt,exclA,exclB)=>{
        const gx=Math.floor(pt[0]/cell),gy=Math.floor(pt[1]/cell);
        const hit=new Set();
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          const arr=allEpGrid.get(`${gx+dx},${gy+dy}`);if(!arr)continue;
          for(const [opi,opt] of arr){
            if(opi!==exclA&&opi!==exclB&&Math.hypot(pt[0]-opt[0],pt[1]-opt[1])<=juncTol)hit.add(opi);
          }
        }
        return hit.size;
      };
      // Build unique mutual degree-2 endpoint links
      const link=new Map();
      for(const pi of openIdx){
        const stA=styleOf(work[pi]),tips=openTips.get(pi);
        for(let end=0;end<2;end++){
          const pt=tips[end],gx=Math.floor(pt[0]/cell),gy=Math.floor(pt[1]/cell);
          const cands=[];
          for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
            const arr=tipGrid.get(`${gx+dx},${gy+dy}`);if(!arr)continue;
            for(const [pj,endB,ptB] of arr){
              if(pj===pi)continue;
              const d=Math.hypot(pt[0]-ptB[0],pt[1]-ptB[1]);
              if(d<=tol)cands.push([pj,endB,d]);
            }
          }
          if(cands.length===1){
            const [pj,endB]=cands[0];
            if(styleOf(work[pj])===stA&&countOtherPathsNear(pt,pi,pj)===0){
              link.set(`${pi}:${end}`,[pj,endB]);
            }
          }
        }
      }
      const mutual=(pi,end)=>{
        const to=link.get(`${pi}:${end}`);if(!to)return null;
        const back=link.get(`${to[0]}:${to[1]}`);
        return back&&back[0]===pi&&back[1]===end?to:null;
      };
      const used=new Set(),nextWork=[];
      for(let pi=0;pi<work.length;pi++){
        if(!openTips.has(pi))nextWork.push(work[pi]);
      }
      const trace=(startPi,startDir)=>{
        // Walk from startPi along startDir (0 or 1); collect ordered segments
        const chain=[];
        let cur=startPi,exitEnd=startDir,closed=false;
        while(true){
          used.add(cur);
          const segs=work[cur].segments;
          if(exitEnd===1)for(const s of segs)chain.push(s);
          else for(let k=segs.length-1;k>=0;k--)chain.push(this._reverseSeg(segs[k]));
          const nxt=mutual(cur,exitEnd);
          if(!nxt)break;
          const [nj,enterEnd]=nxt;
          if(nj===startPi){
            const [a,b]=[this._segEnds(chain[0])[0],this._segEnds(chain[chain.length-1])[1]];
            const endGap=Math.hypot(a[0]-b[0],a[1]-b[1]);
            if(endGap<=1e-3){
              closed=true;
            }else if(endGap<=tol&&chain.length>=4&&chain.every(s=>s.type==='line'&&!s._fromFlatten)){
              // Close coordinate-quantized pure-Line rings (never touches open Bezier/Arc curves!)
              const last=chain[chain.length-1];
              chain[chain.length-1]={type:'line',p0:last.p0.slice(),p1:a.slice()};
              closed=true;
            }
            break;
          }
          if(used.has(nj))break;
          cur=nj;exitEnd=1-enterEnd;
        }
        return {segs:chain,closed};
      };
      // First trace open chains starting from true endpoints (degree 0 or 1)
      for(const pi of openIdx){
        if(used.has(pi))continue;
        const m0=mutual(pi,0),m1=mutual(pi,1);
        if(m0&&m1)continue;
        const startDir=(m0&&!m1)?0:1;
        const before=used.size;
        const tr=trace(pi,startDir);
        if(used.size-before>1)stats.chained+=used.size-before-1;
        const np={closed:tr.closed,segments:tr.segs};
        if(work[pi].line_style)np.line_style=work[pi].line_style;
        nextWork.push(np);
      }
      // Then trace closed rings (all degree 2)
      for(const pi of openIdx){
        if(used.has(pi))continue;
        const before=used.size;
        const tr=trace(pi,1);
        if(used.size-before>1)stats.chained+=used.size-before-1;
        const np={closed:tr.closed,segments:tr.segs};
        if(work[pi].line_style)np.line_style=work[pi].line_style;
        nextWork.push(np);
      }
      work=nextWork;
    }

    // Pass 2b: Exact-collinear adjacent Line merging BEFORE circle/arc recovery so split chords don't break polygons
    const mergeCollinearInPaths=list=>{
      const cosCol=Math.cos(0.4*Math.PI/180);
      for(const p of list){
        if(p.segments.length<2)continue;
        const s=p.segments,out=[];
        let i=0;
        while(i<s.length){
          if(s[i].type!=='line'||s[i]._fromFlatten){out.push(s[i]);i++;continue;}
          const verts=[s[i].p0,s[i].p1];
          let cur=s[i],j=i+1;
          while(j<s.length&&s[j].type==='line'&&!s[j]._fromFlatten){
            const b=s[j];
            if(Math.hypot(cur.p1[0]-b.p0[0],cur.p1[1]-b.p0[1])>0.35)break;
            const la=Math.hypot(cur.p1[0]-cur.p0[0],cur.p1[1]-cur.p0[1]);
            const lb=Math.hypot(b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]);
            if(la<1e-6||lb<1e-6)break;
            const ua=[(cur.p1[0]-cur.p0[0])/la,(cur.p1[1]-cur.p0[1])/la];
            const ub=[(b.p1[0]-b.p0[0])/lb,(b.p1[1]-b.p0[1])/lb];
            if(ua[0]*ub[0]+ua[1]*ub[1]<cosCol)break;
            const candP0=verts[0],candP1=b.p1;
            const lc=Math.hypot(candP1[0]-candP0[0],candP1[1]-candP0[1]);
            if(lc<Math.max(la,lb)*0.99)break;
            const uc=[(candP1[0]-candP0[0])/lc,(candP1[1]-candP0[1])/lc];
            let ok=true;
            for(let k=1;k<verts.length;k++){
              const perp=Math.abs((verts[k][0]-candP0[0])*uc[1]-(verts[k][1]-candP0[1])*uc[0]);
              if(perp>0.12){ok=false;break;}
            }
            if(!ok)break;
            verts.push(candP1);
            cur={type:'line',p0:candP0.slice(),p1:candP1.slice()};
            stats.linesMerged++;
            j++;
          }
          out.push(cur);
          i=j;
        }
        if(p.closed&&out.length>=2&&out[0].type==='line'&&!out[0]._fromFlatten&&out[out.length-1].type==='line'&&!out[out.length-1]._fromFlatten){
          const a=out[out.length-1],b=out[0];
          const la=Math.hypot(a.p1[0]-a.p0[0],a.p1[1]-a.p0[1]),lb=Math.hypot(b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]);
          if(la>1e-6&&lb>1e-6&&Math.hypot(a.p1[0]-b.p0[0],a.p1[1]-b.p0[1])<=0.35){
            const ua=[(a.p1[0]-a.p0[0])/la,(a.p1[1]-a.p0[1])/la],ub=[(b.p1[0]-b.p0[0])/lb,(b.p1[1]-b.p0[1])/lb];
            if(ua[0]*ub[0]+ua[1]*ub[1]>=cosCol){
              const lc=Math.hypot(b.p1[0]-a.p0[0],b.p1[1]-a.p0[1]);
              if(lc>=Math.max(la,lb)*0.99){
                const uc=[(b.p1[0]-a.p0[0])/lc,(b.p1[1]-a.p0[1])/lc];
                if(Math.abs((a.p1[0]-a.p0[0])*uc[1]-(a.p1[1]-a.p0[1])*uc[0])<=0.12){
                  out[0]={type:'line',p0:a.p0.slice(),p1:b.p1.slice()};
                  out.pop();
                  stats.linesMerged++;
                }
              }
            }
          }
        }
        p.segments=out;
      }
    };
    mergeCollinearInPaths(work);

    // Pass 3: Polygonal Circle / Ellipse & Faceted Curved-Run Arc recovery inside paths
    const recovered=[];
    for(const p of work){
      const st=p.line_style;
      const pushPath=(segs,closed)=>{
        if(!segs.length)return;
        const np={closed:!!closed,segments:segs};
        if(st)np.line_style=st;
        recovered.push(np);
      };
      if(p.segments.length===1&&this._isClosedSeg(p.segments[0])){pushPath(p.segments,true);continue;}

      // 3a. Closed pure-line polygon -> exact Circle or Ellipse (strictly protects 6-gon, 8-gon, digit '0')
      const allLines=p.segments.every(s=>s.type==='line'&&!s._fromFlatten);
      if(allLines&&p.segments.length>=10){
        const pts=[p.segments[0].p0,...p.segments.map(s=>s.p1)];
        const gap=Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1]);
        let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
        for(const qPt of pts){if(qPt[0]<x0)x0=qPt[0];if(qPt[1]<y0)y0=qPt[1];if(qPt[0]>x1)x1=qPt[0];if(qPt[1]>y1)y1=qPt[1];}
        const bw=x1-x0,bh=y1-y0;
        const isClosedLoop=p.closed||gap<=1e-3;
        if(isClosedLoop&&bw>2&&bh>2){
          // Compute exterior turning angles around the loop (including closing vertex)
          const m=p.segments.length;
          const lens=p.segments.map(s=>Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1]));
          let maxTurn=0,posTurns=0,negTurns=0,turnOk=true;
          for(let k=0;k<m;k++){
            const a=p.segments[k],b=p.segments[(k+1)%m];
            const la=lens[k],lb=lens[(k+1)%m];
            if(la<1e-6||lb<1e-6){turnOk=false;break;}
            const va=[a.p1[0]-a.p0[0],a.p1[1]-a.p0[1]],vb=[b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]];
            const ang=Math.atan2(va[0]*vb[1]-va[1]*vb[0],va[0]*vb[0]+va[1]*vb[1])*180/Math.PI;
            const aa=Math.abs(ang);
            if(aa>maxTurn)maxTurn=aa;
            if(ang>0.2)posTurns++;else if(ang<-0.2)negTurns++;
          }
          const majorTurns=Math.max(posTurns,negTurns),minorTurns=Math.min(posTurns,negTurns);
          const monotone=turnOk&&majorTurns>=m*0.85&&minorTurns<=Math.max(1,Math.floor(m*0.05));
          const maxChord=Math.max(...lens);
          const aspect=Math.min(bw,bh)/Math.max(bw,bh);
          if(monotone&&maxTurn<=40.0&&aspect>=0.90){
            const circ=this.fitCirclePoints(pts,{source:'polyline',minPts:10});
            if(circ&&this._isFullCircle(circ)&&maxChord<=circ.radius*0.65&&(m>=12||circ.radius<=25.0)&&insideClip(circ)){
              stats.polyCircles++;
              pushPath([circ],true);
              continue;
            }
          }
          if(monotone&&m>=16&&maxTurn<=35.0&&aspect<0.94){
            const ell=this.fitEllipsePoints(pts,{minPts:16});
            if(ell&&insideClip(ell)){
              stats.ellipses++;
              pushPath([ell],true);
              continue;
            }
          }
        }
      }

      // 3b. Intra-path faceted curved-run Arc recovery (>=4 smooth chords) & mixed Arc+chords
      let segs=p.segments.slice();
      if(p.closed&&segs.length>=4){
        // Rotate closed path so a long straight line (or sharp corner) is at index 0
        let rotIdx=-1;
        for(let k=0;k<segs.length;k++){
          const prev=segs[(k-1+segs.length)%segs.length],cur=segs[k];
          if(prev.type==='line'&&cur.type==='line'){
            const va=[prev.p1[0]-prev.p0[0],prev.p1[1]-prev.p0[1]],vb=[cur.p1[0]-cur.p0[0],cur.p1[1]-cur.p0[1]];
            const la=Math.hypot(va[0],va[1]),lb=Math.hypot(vb[0],vb[1]);
            if(la>1e-6&&lb>1e-6){
              const turn=Math.abs(Math.atan2(va[0]*vb[1]-va[1]*vb[0],va[0]*vb[0]+va[1]*vb[1])*180/Math.PI);
              if(turn>=42.0){rotIdx=k;break;}
            }
          }
        }
        if(rotIdx>0)segs=segs.slice(rotIdx).concat(segs.slice(0,rotIdx));
      }

      const outSegs=[];
      let i=0;
      while(i<segs.length){
        if(segs[i].type!=='line'||segs[i]._fromFlatten){outSegs.push(segs[i]);i++;continue;}
        // Grow maximal smooth monotone curved run of consecutive Line segments
        let j=i+1,runSign=0,totTurn=0;
        while(j<segs.length&&segs[j].type==='line'&&!segs[j]._fromFlatten){
          const a=segs[j-1],b=segs[j];
          const la=Math.hypot(a.p1[0]-a.p0[0],a.p1[1]-a.p0[1]),lb=Math.hypot(b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]);
          if(la<1e-6||lb<1e-6)break;
          if(Math.max(la,lb)/Math.min(la,lb)>2.6)break;
          const va=[a.p1[0]-a.p0[0],a.p1[1]-a.p0[1]],vb=[b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]];
          const ang=Math.atan2(va[0]*vb[1]-va[1]*vb[0],va[0]*vb[0]+va[1]*vb[1])*180/Math.PI;
          const aa=Math.abs(ang);
          if(aa<1.0||aa>36.0)break;
          const sg=Math.sign(ang);
          if(runSign===0)runSign=sg;
          else if(sg!==runSign)break;
          if(Math.abs(totTurn+ang)>358.0)break;
          totTurn+=ang;
          j++;
        }
        const runLen=j-i;
        if((runLen>=4&&Math.abs(totTurn)>=20.0)||(runLen===3&&Math.abs(totTurn)>=25.0)){
          const sub=segs.slice(i,j);
          const pts=[sub[0].p0,...sub.map(s=>s.p1)];
          let tight3Ok=true;
          if(runLen===3){
            const ls=sub.map(s=>Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1]));
            if(Math.max(...ls)/Math.max(1e-6,Math.min(...ls))>1.6)tight3Ok=false;
            for(let k=0;k<2&&tight3Ok;k++){
              const a=sub[k],b=sub[k+1];
              const va=[a.p1[0]-a.p0[0],a.p1[1]-a.p0[1]],vb=[b.p1[0]-b.p0[0],b.p1[1]-b.p0[1]];
              const tDeg=Math.abs(Math.atan2(va[0]*vb[1]-va[1]*vb[0],va[0]*vb[0]+va[1]*vb[1])*180/Math.PI);
              if(tDeg<6.0||tDeg>34.0)tight3Ok=false;
            }
          }
          const arc=tight3Ok?this.fitCirclePoints(pts,{
            source:'polyline',minPts:runLen===3?4:5,
            minSweep:runLen===3?25.0:20.0,minSagitta:runLen===3?1.2:1.0,preserveEndpoints:true,
          }):null;
          if(arc&&insideClip(arc)){
            // Verify chord-fit tightness explicitly for faceted runs
            const r=arc.radius;
            const tolC=runLen===3?Math.max(0.25,Math.min(0.8,r*0.004)):Math.max(0.38,Math.min(1.5,r*0.008));
            let maxE=0;
            for(const pt of pts)maxE=Math.max(maxE,Math.abs(Math.hypot(pt[0]-arc.center[0],pt[1]-arc.center[1])-r));
            if(maxE<=tolC){
              stats.polyArcs++;
              outSegs.push(arc);
              i=j;
              continue;
            }
          }
        }
        outSegs.push(segs[i]);
        i++;
      }
      const isClosedOut=p.closed||(outSegs.length===1&&this._isClosedSeg(outSegs[0]));
      pushPath(outSegs,isClosedOut);
    }

    // Pass 4: Intra-path & Cross-path Co-Circular Arc Merging (even across crossing centerlines!)
    // First merge consecutive co-circular arcs within each path (including closed wrap-around seam)
    const tryMergeTwoArcs=(a,b)=>{
      if(a.type!=='arc'||b.type!=='arc'||this._isFullCircle(a)||this._isFullCircle(b))return null;
      const rAvg=0.5*(a.radius+b.radius);
      const rTol=Math.max(0.45,Math.min(2.0,rAvg*0.006));
      if(Math.hypot(a.center[0]-b.center[0],a.center[1]-b.center[1])>rTol||Math.abs(a.radius-b.radius)>rTol)return null;
      const endA=DraftGeometry.point(a,1),startB=DraftGeometry.point(b,0);
      const gapTol=Math.max(0.65,Math.min(2.5,rAvg*0.012));
      let bAligned=b;
      if(Math.hypot(endA[0]-startB[0],endA[1]-startB[1])>gapTol){
        const endB=DraftGeometry.point(b,1);
        if(Math.hypot(endA[0]-endB[0],endA[1]-endB[1])<=gapTol)bAligned=this._reverseSeg(b);
        else return null;
      }
      if(Math.sign(a.extent_deg)!==Math.sign(bAligned.extent_deg))return null;
      const combExt=a.extent_deg+bAligned.extent_deg;
      if(Math.abs(combExt)>362.0)return null;
      const wa=Math.abs(a.extent_deg),wb=Math.abs(bAligned.extent_deg),wt=wa+wb;
      let cx=(a.center[0]*wa+bAligned.center[0]*wb)/wt;
      let cy=(a.center[1]*wa+bAligned.center[1]*wb)/wt;
      const r=(a.radius*wa+bAligned.radius*wb)/wt;
      const p0=DraftGeometry.point(a,0),p1=DraftGeometry.point(bAligned,1);
      const chord=Math.hypot(p0[0]-p1[0],p0[1]-p1[1]);
      const full=Math.abs(combExt)>=357.0&&chord<=1e-3;
      if(!full){
        if(chord<=1e-3)return null;
        // Constrain the fitted circle to both original outside tips.
        const mx=(p0[0]+p1[0])/2,my=(p0[1]+p1[1])/2;
        const nx=(p0[1]-p1[1])/chord,ny=(p1[0]-p0[0])/chord;
        const h=(cx-mx)*nx+(cy-my)*ny;
        cx=mx+h*nx;cy=my+h*ny;
      }
      const radius=Math.hypot(p0[0]-cx,p0[1]-cy);
      if(Math.abs(radius-r)>rTol||Math.hypot(cx-a.center[0],cy-a.center[1])>rTol||Math.hypot(cx-bAligned.center[0],cy-bAligned.center[1])>rTol)return null;
      const startDeg=Math.atan2(p0[1]-cy,p0[0]-cx)*180/Math.PI;
      const dir=Math.sign(combExt),endDeg=Math.atan2(p1[1]-cy,p1[0]-cx)*180/Math.PI;
      const span=full?360:((dir*(endDeg-startDeg)%360)+360)%360;
      if(!full&&(span<=1e-6||span>=359.999999||Math.abs(span-Math.abs(combExt))>3))return null;
      const merged={type:'arc',center:[cx,cy],radius,start_deg:startDeg,extent_deg:dir*span};
      const [m0,m1]=this._segEnds(merged);
      if(Math.max(Math.hypot(m0[0]-p0[0],m0[1]-p0[1]),Math.hypot(m1[0]-p1[0],m1[1]-p1[1]))>0.002)return null;
      return insideClip(merged)?merged:null;
    };

    for(const p of recovered){
      if(p.segments.length>=2){
        const s=p.segments;
        let idx=0;
        while(idx<s.length-1){
          const m=tryMergeTwoArcs(s[idx],s[idx+1]);
          if(m){s.splice(idx,2,m);stats.arcsMerged++;}
          else idx++;
        }
        if(p.closed&&s.length>=2){
          const m=tryMergeTwoArcs(s[s.length-1],s[0]);
          if(m){s[0]=m;s.pop();stats.arcsMerged++;}
        }
        if(s.length===1&&this._isFullCircle(s[0]))p.closed=true;
      }
    }

    // Pass 4b: Cross-path co-circular single-arc merging (reunites 4x90° or 2x180° arcs even when centerlines touch them!)
    {
      const singleArcIdxs=[];
      for(let pi=0;pi<recovered.length;pi++){
        const p=recovered[pi];
        if(p.segments.length===1&&p.segments[0].type==='arc'&&!this._isFullCircle(p.segments[0]))singleArcIdxs.push(pi);
      }
      const removed=new Set();
      // Cross-path consolidation is optional. Stop searching on very large
      // drawings rather than spending quadratic time scanning every pair.
      let pairBudget=1000000;
      const mergedIdxs=new Set();
      for(let aPos=0;aPos<singleArcIdxs.length&&pairBudget>0;aPos++){
        const pi=singleArcIdxs[aPos];
        if(removed.has(pi)||mergedIdxs.has(pi))continue;
        let curArc=recovered[pi].segments[0];
        const st=styleOf(recovered[pi]);
        let didMerge=false;
        // Repeatedly absorb any touching co-circular single-arc path
        for(let round=0;round<8&&pairBudget>0&&!this._isFullCircle(curArc);round++){
          let absorbed=false;
          for(let bPos=aPos+1;bPos<singleArcIdxs.length&&pairBudget>0;bPos++,pairBudget--){
            const pj=singleArcIdxs[bPos];
            if(removed.has(pj)||styleOf(recovered[pj])!==st)continue;
            const other=recovered[pj].segments[0];
            // Fast bounding reject
            const rTol=Math.max(0.5,Math.min(2.0,curArc.radius*0.006));
            if(Math.abs(curArc.center[0]-other.center[0])>rTol||Math.abs(curArc.center[1]-other.center[1])>rTol||Math.abs(curArc.radius-other.radius)>rTol)continue;
            const m=tryMergeTwoArcs(curArc,other)||tryMergeTwoArcs(other,curArc);
            if(m){
              curArc=m;removed.add(pj);stats.arcsMerged++;didMerge=true;absorbed=true;
              if(this._isFullCircle(curArc))break;
            }
          }
          if(!absorbed)break;
        }
        if(didMerge){
          recovered[pi].segments=[curArc];
          if(this._isFullCircle(curArc))recovered[pi].closed=true;
          mergedIdxs.add(pi);
        }
      }
      if(removed.size){
        work=recovered.filter((_,idx)=>!removed.has(idx));
      }else{
        work=recovered;
      }
      // Also merge facing co-circular Arc tips across open multi-segment paths (e.g. slot/fillet split by centerline)
      if(work.length>=2&&work.length<=40000){
        const aCell=16.0;
        for(let round=0;round<3;round++){
          const tipMap=new Map();
          for(let pi=0;pi<work.length;pi++){
            const p=work[pi];
            if(p.closed||p.segments.length<2)continue;
            const s0=p.segments[0],s1=p.segments[p.segments.length-1];
            if(s0.type==='arc'&&!this._isFullCircle(s0)){
              const pt=DraftGeometry.point(s0,0);
              const k=`${Math.floor(pt[0]/aCell)},${Math.floor(pt[1]/aCell)}`;
              let arr=tipMap.get(k);if(!arr){arr=[];tipMap.set(k,arr);}arr.push([pi,0,pt]);
            }
            if(s1.type==='arc'&&!this._isFullCircle(s1)){
              const pt=DraftGeometry.point(s1,1);
              const k=`${Math.floor(pt[0]/aCell)},${Math.floor(pt[1]/aCell)}`;
              let arr=tipMap.get(k);if(!arr){arr=[];tipMap.set(k,arr);}arr.push([pi,1,pt]);
            }
          }
          if(!tipMap.size)break;
          const usedP=new Set(),mergedOut=[];
          let didAny=false;
          for(let pi=0;pi<work.length;pi++){
            if(usedP.has(pi))continue;
            const p=work[pi];
            if(p.closed||p.segments.length<2){mergedOut.push(p);continue;}
            const st=styleOf(p);
            let spliced=false;
            for(const [endA,segA] of [[0,p.segments[0]],[1,p.segments[p.segments.length-1]]]){
              if(spliced||segA.type!=='arc'||this._isFullCircle(segA))continue;
              const ptA=DraftGeometry.point(segA,endA);
              const gx=Math.floor(ptA[0]/aCell),gy=Math.floor(ptA[1]/aCell);
              const gapLim=Math.max(0.65,Math.min(2.5,segA.radius*0.012));
              let match=null;
              for(let dx=-1;dx<=1&&!match;dx++)for(let dy=-1;dy<=1&&!match;dy++){
                for(const [pj,endB,ptB] of tipMap.get(`${gx+dx},${gy+dy}`)||[]){
                  if(pj<=pi||usedP.has(pj)||styleOf(work[pj])!==st)continue;
                  if(Math.hypot(ptA[0]-ptB[0],ptA[1]-ptB[1])>gapLim)continue;
                  const segB=endB===0?work[pj].segments[0]:work[pj].segments[work[pj].segments.length-1];
                  const saO=endA===0?this._reverseSeg(segA):segA;
                  const sbO=endB===1?this._reverseSeg(segB):segB;
                  const m=tryMergeTwoArcs(saO,sbO);
                  if(m){match=[pj,endB,m];break;}
                }
              }
              if(match){
                const [pj,endB,m]=match;
                let sa=p.segments.slice(),sb=work[pj].segments.slice();
                if(endA===0)sa=sa.reverse().map(s=>this._reverseSeg(s));
                if(endB===1)sb=sb.reverse().map(s=>this._reverseSeg(s));
                const comb=sa.slice(0,-1).concat([m],sb.slice(1));
                const e0=this._segEnds(comb[0]),e1=this._segEnds(comb[comb.length-1]);
                const isCl=!!(e0&&e1&&comb.length>=2&&Math.hypot(e0[0][0]-e1[1][0],e0[0][1]-e1[1][1])<=1e-3);
                const np={closed:isCl,segments:comb};
                if(p.line_style)np.line_style=p.line_style;
                mergedOut.push(np);
                usedP.add(pi);usedP.add(pj);
                stats.arcsMerged++;didAny=true;spliced=true;
              }
            }
            if(!spliced)mergedOut.push(p);
          }
          if(!didAny)break;
          work=mergedOut;
        }
      }
    }

    // Pass 4c: Absorb adjacent co-circular short Line chords into a neighboring Arc (fixes mixed Arc+Line circles)
    const tryAbsorbChord=(arc,line,atStart)=>{
      if(arc.type!=='arc'||this._isFullCircle(arc)||line.type!=='line'||line._fromFlatten)return null;
      const r=arc.radius,ln=Math.hypot(line.p1[0]-line.p0[0],line.p1[1]-line.p0[1]);
      if(ln<0.2||ln>r*0.52)return null;
      const tol=Math.max(0.35,Math.min(1.2,r*0.006));
      const e0=Math.abs(Math.hypot(line.p0[0]-arc.center[0],line.p0[1]-arc.center[1])-r);
      const e1=Math.abs(Math.hypot(line.p1[0]-arc.center[0],line.p1[1]-arc.center[1])-r);
      if(e0>tol||e1>tol)return null;
      const aJoin=atStart?DraftGeometry.point(arc,0):DraftGeometry.point(arc,1);
      const lJoin=atStart?line.p1:line.p0,lFar=atStart?line.p0:line.p1;
      if(Math.hypot(aJoin[0]-lJoin[0],aJoin[1]-lJoin[1])>Math.max(0.5,tol))return null;
      const angJ=Math.atan2(lJoin[1]-arc.center[1],lJoin[0]-arc.center[0])*180/Math.PI;
      const angF=Math.atan2(lFar[1]-arc.center[1],lFar[0]-arc.center[0])*180/Math.PI;
      const delta=atStart?((angJ-angF+540)%360-180):((angF-angJ+540)%360-180);
      const dir=Math.sign(arc.extent_deg);
      if(dir*delta<=0.5||Math.abs(delta)>32.0)return null;
      const newExt=arc.extent_deg+delta;
      if(Math.abs(newExt)>362.0)return null;
      const p0=atStart?lFar:DraftGeometry.point(arc,0);
      const p1=atStart?DraftGeometry.point(arc,1):lFar;
      const full=Math.abs(newExt)>=357.0&&Math.hypot(p0[0]-p1[0],p0[1]-p1[1])<=1e-3;
      if(!full&&Math.abs(newExt)>=359.999999)return null;
      const startDeg=Math.atan2(p0[1]-arc.center[1],p0[0]-arc.center[0])*180/Math.PI;
      const cand={type:'arc',center:arc.center.slice(),radius:r,start_deg:startDeg,extent_deg:full?dir*360:newExt};
      const [c0,c1]=this._segEnds(cand);
      if(Math.max(Math.hypot(c0[0]-p0[0],c0[1]-p0[1]),Math.hypot(c1[0]-p1[0],c1[1]-p1[1]))>0.002)return null;
      return insideClip(cand)?cand:null;
    };
    for(const p of work){
      if(p.segments.length<2)continue;
      const s=p.segments;
      let changed=true;
      while(changed&&s.length>=2){
        changed=false;
        for(let idx=0;idx<s.length-1;idx++){
          const m1=tryAbsorbChord(s[idx],s[idx+1],false);
          if(m1){s.splice(idx,2,m1);stats.arcsMerged++;changed=true;break;}
          const m2=tryAbsorbChord(s[idx+1],s[idx],true);
          if(m2){s.splice(idx,2,m2);stats.arcsMerged++;changed=true;break;}
        }
        if(!changed&&p.closed&&s.length>=2){
          const m1=tryAbsorbChord(s[s.length-1],s[0],false);
          if(m1){s[0]=m1;s.pop();stats.arcsMerged++;changed=true;}
          else{
            const m2=tryAbsorbChord(s[0],s[s.length-1],true);
            if(m2){s[0]=m2;s.pop();stats.arcsMerged++;changed=true;}
          }
        }
      }
      if(s.length===1&&this._isFullCircle(s[0]))p.closed=true;
    }

    // Pass 5: Exact-collinear adjacent Line merging inside paths (post-arc polish)
    mergeCollinearInPaths(work);

    // Pass 5b: Exact-collinear touching single-Line cross-path merging (same line_style, T-junction safe!)
    // Merging (0,0)-(50,0) + (50,0)-(100,0) into (0,0)-(100,0) preserves any perpendicular stem touching (50,0).
    if(work.length>=2&&work.length<=60000){
      const cosColX=Math.cos(0.25*Math.PI/180),gapX=0.25,perpX=0.12,cellX=8.0;
      for(let round=0;round<4;round++){
        const tipG=new Map();
        const elig=[];
        for(let pi=0;pi<work.length;pi++){
          const p=work[pi];
          if(p.closed||p.segments.length!==1)continue;
          const s=p.segments[0];
          if(s.type!=='line'||s._fromFlatten)continue;
          const dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1],ln=Math.hypot(dx,dy);
          if(ln<0.2)continue;
          elig.push({pi,st:styleOf(p),p0:s.p0,p1:s.p1,ln,ux:dx/ln,uy:dy/ln});
          const eIdx=elig.length-1;
          for(const [end,pt] of [[0,s.p0],[1,s.p1]]){
            const k=`${Math.floor(pt[0]/cellX)},${Math.floor(pt[1]/cellX)}`;
            let a=tipG.get(k);if(!a){a=[];tipG.set(k,a);}a.push([eIdx,end,pt]);
          }
        }
        if(elig.length<2)break;
        const pairLink=new Map();
        for(let ei=0;ei<elig.length;ei++){
          const a=elig[ei];
          for(const [endA,ptA] of [[0,a.p0],[1,a.p1]]){
            const outA=endA===0?[-a.ux,-a.uy]:[a.ux,a.uy];
            const gx=Math.floor(ptA[0]/cellX),gy=Math.floor(ptA[1]/cellX);
            const hits=[];
            for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
              for(const [ej,endB,ptB] of tipG.get(`${gx+dx},${gy+dy}`)||[]){
                if(ej===ei)continue;
                const b=elig[ej];
                if(b.st!==a.st)continue;
                const d=Math.hypot(ptA[0]-ptB[0],ptA[1]-ptB[1]);
                if(d>gapX)continue;
                const outB=endB===0?[-b.ux,-b.uy]:[b.ux,b.uy];
                if(outA[0]*outB[0]+outA[1]*outB[1]>-cosColX)continue;
                const farA=endA===0?a.p1:a.p0,farB=endB===0?b.p1:b.p0;
                const lc=Math.hypot(farB[0]-farA[0],farB[1]-farA[1]);
                if(lc<Math.max(a.ln,b.ln)*0.995)continue;
                const ucx=(farB[0]-farA[0])/lc,ucy=(farB[1]-farA[1])/lc;
                const pA=Math.abs((ptA[0]-farA[0])*ucy-(ptA[1]-farA[1])*ucx);
                const pB=Math.abs((ptB[0]-farA[0])*ucy-(ptB[1]-farA[1])*ucx);
                if(pA>perpX||pB>perpX)continue;
                hits.push([ej,endB,d]);
              }
            }
            if(hits.length===1)pairLink.set(`${ei}:${endA}`,hits[0]);
          }
        }
        const usedPi=new Set(),added=[];
        for(const [k,[ej,endB]] of pairLink){
          const [eiS,endAS]=k.split(':'),ei=Number(eiS),endA=Number(endAS);
          if(ej<=ei)continue;
          const rev=pairLink.get(`${ej}:${endB}`);
          if(!rev||rev[0]!==ei||rev[1]!==endA)continue;
          const a=elig[ei],b=elig[ej];
          if(usedPi.has(a.pi)||usedPi.has(b.pi))continue;
          const farA=endA===0?a.p1:a.p0,farB=endB===0?b.p1:b.p0;
          const seg={type:'line',p0:farA.slice(),p1:farB.slice()};
          if(!insideClip(seg))continue;
          const np={closed:false,segments:[seg]};
          if(work[a.pi].line_style)np.line_style=work[a.pi].line_style;
          added.push(np);
          usedPi.add(a.pi);usedPi.add(b.pi);
          stats.linesMerged++;
        }
        if(!usedPi.size)break;
        work=work.filter((_,pi)=>!usedPi.has(pi)).concat(added);
      }
    }

    // Pass 5c: Post-circle/post-merge exact subsumed solid-Line dedup across multi-segment & closed paths.
    // Eliminates redundant shared edges of titleblock cells/boxes lying mathematically on top of longer solid walls
    // (perp <= 0.14px, strictly solid-on-solid, never affects dashed/centerlines or parallel walls!).
    if(work.length>=2&&work.length<=60000){
      const cosSub2=Math.cos(0.20*Math.PI/180),perpSub2=0.14,padSub2=0.20,cellS2=32.0;
      const hostBins2=Array.from({length:18},()=>new Map());
      const hostLarge2=Array.from({length:18},()=>[]);
      const hosts2=[];
      for(let pi=0;pi<work.length;pi++){
        const p=work[pi];
        if(styleOf(p)!=='solid')continue;
        for(let si=0;si<p.segments.length;si++){
          const s=p.segments[si];
          if(s.type!=='line'||s._fromFlatten)continue;
          const dx=s.p1[0]-s.p0[0],dy=s.p1[1]-s.p0[1],ln=Math.hypot(dx,dy);
          if(ln<0.4)continue;
          const ux=dx/ln,uy=dy/ln;
          const ang=((Math.atan2(uy,ux)%Math.PI)+Math.PI)%Math.PI;
          const ab=Math.min(17,Math.floor(ang*18/Math.PI));
          const t0=s.p0[0]*ux+s.p0[1]*uy,t1=s.p1[0]*ux+s.p1[1]*uy;
          const rec={pi,si,p0:s.p0,ln,ux,uy,lo:Math.min(t0,t1),hi:Math.max(t0,t1),ab,
            x0:Math.min(s.p0[0],s.p1[0]),y0:Math.min(s.p0[1],s.p1[1]),
            x1:Math.max(s.p0[0],s.p1[0]),y1:Math.max(s.p0[1],s.p1[1])};
          const hIdx=hosts2.length;hosts2.push(rec);
          const gx0=Math.floor((rec.x0-1)/cellS2),gx1=Math.floor((rec.x1+1)/cellS2);
          const gy0=Math.floor((rec.y0-1)/cellS2),gy1=Math.floor((rec.y1+1)/cellS2);
          if((gx1-gx0+1)*(gy1-gy0+1)>64){hostLarge2[ab].push(hIdx);}
          else{
            const m=hostBins2[ab];
            for(let gx=gx0;gx<=gx1;gx++)for(let gy=gy0;gy<=gy1;gy++){
              const k=`${gx},${gy}`;let a=m.get(k);if(!a){a=[];m.set(k,a);}a.push(hIdx);
            }
          }
        }
      }
      const droppedSeg=new Set();
      const checkLim2=Math.max(16000,hosts2.length*96);
      let checked2=0;
      scan2:for(let hq=0;hq<hosts2.length;hq++){
        const qRec=hosts2[hq];
        const p=work[qRec.pi],s=p.segments[qRec.si];
        const mx=0.5*(s.p0[0]+s.p1[0]),my=0.5*(s.p0[1]+s.p1[1]);
        const gx=Math.floor(mx/cellS2),gy=Math.floor(my/cellS2);
        let subsumed=false;
        for(const db of [-1,0,1]){
          if(subsumed)break;
          const b=(qRec.ab+db+18)%18;
          const checkH=hIdx=>{
            if(hIdx===hq||droppedSeg.has(hIdx))return false;
            const h=hosts2[hIdx];
            if(h.ln<qRec.ln-0.05||(Math.abs(h.ln-qRec.ln)<=0.05&&hIdx>hq))return false;
            if(Math.abs(qRec.ux*h.ux+qRec.uy*h.uy)<cosSub2)return false;
            const d0=Math.abs((s.p0[0]-h.p0[0])*h.uy-(s.p0[1]-h.p0[1])*h.ux);
            const d1=Math.abs((s.p1[0]-h.p0[0])*h.uy-(s.p1[1]-h.p0[1])*h.ux);
            if(d0>perpSub2||d1>perpSub2)return false;
            const q0=s.p0[0]*h.ux+s.p0[1]*h.uy,q1=s.p1[0]*h.ux+s.p1[1]*h.uy;
            return Math.min(q0,q1)>=h.lo-padSub2&&Math.max(q0,q1)<=h.hi+padSub2;
          };
          for(const hIdx of hostLarge2[b]){
            if(++checked2>checkLim2)break scan2;
            if(checkH(hIdx)){subsumed=true;break;}
          }
          if(subsumed)break;
          const arr=hostBins2[b].get(`${gx},${gy}`);
          if(arr)for(const hIdx of arr){
            if(++checked2>checkLim2)break scan2;
            if(checkH(hIdx)){subsumed=true;break;}
          }
        }
        if(subsumed){droppedSeg.add(hq);stats.deduped++;stats.subsumedLines++;}
      }
      if(droppedSeg.size){
        const droppedByPath=new Map();
        for(const hq of droppedSeg){
          const rec=hosts2[hq];
          let stSet=droppedByPath.get(rec.pi);
          if(!stSet){stSet=new Set();droppedByPath.set(rec.pi,stSet);}
          stSet.add(rec.si);
        }
        const nextWork2=[];
        for(let pi=0;pi<work.length;pi++){
          const p=work[pi],dropSet=droppedByPath.get(pi);
          if(!dropSet){nextWork2.push(p);continue;}
          const segs=p.segments,n=segs.length;
          if(dropSet.size>=n)continue;
          // For closed paths with dropped edge(s), start right after a dropped edge so surviving edges stay contiguous!
          let order;
          if(p.closed){
            let firstDrop=-1;
            for(let si=0;si<n;si++)if(dropSet.has(si)){firstDrop=si;break;}
            order=[];
            for(let k=1;k<n;k++)order.push((firstDrop+k)%n);
          }else{
            order=Array.from({length:n},(_,i)=>i);
          }
          let run=[];
          const flushRun=()=>{
            if(!run.length)return;
            const np={closed:false,segments:run};
            if(p.line_style)np.line_style=p.line_style;
            nextWork2.push(np);
            run=[];
          };
          for(const si of order){
            if(dropSet.has(si))flushRun();
            else run.push(segs[si]);
          }
          flushRun();
        }
        work=nextWork2;
      }
    }

    // Pass 6: Exploded Dashed Circle recovery (>=8 disjoint tangent short chords/arcs around >=270° & all 4 quadrants)
    {
      const allEpCell=4.0,allEp=new Map();
      for(let pi=0;pi<work.length;pi++){
        for(const s of work[pi].segments){
          const ends=this._segEnds(s);if(!ends)continue;
          for(const pt of ends){
            const k=`${Math.floor(pt[0]/allEpCell)},${Math.floor(pt[1]/allEpCell)}`;
            let arr=allEp.get(k);if(!arr){arr=[];allEp.set(k,arr);}arr.push([pi,pt]);
          }
        }
      }
      const isFree=(pi,pt)=>{
        const gx=Math.floor(pt[0]/allEpCell),gy=Math.floor(pt[1]/allEpCell);
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          for(const [opi,opt] of allEp.get(`${gx+dx},${gy+dy}`)||[]){
            if(opi!==pi&&Math.hypot(pt[0]-opt[0],pt[1]-opt[1])<=1.2)return false;
          }
        }
        return true;
      };
      const dashes=[];
      for(let pi=0;pi<work.length;pi++){
        const p=work[pi];
        if(p.closed||p.segments.length!==1||styleOf(p)!=='solid')continue;
        const s=p.segments[0];
        if(s.type!=='line'&&s.type!=='arc')continue;
        if(this._isFullCircle(s))continue;
        const ln=DraftGeometry.length(s);
        if(ln<2.0||ln>45.0)continue;
        const ends=this._segEnds(s);
        if(!isFree(pi,ends[0])||!isFree(pi,ends[1]))continue;
        const mid=DraftGeometry.point(s,0.5);
        const dx=ends[1][0]-ends[0][0],dy=ends[1][1]-ends[0][1],ch=Math.hypot(dx,dy);
        if(ch<1.5)continue;
        dashes.push({pi,s,p0:ends[0],p1:ends[1],mid,len:ln,ux:dx/ch,uy:dy/ch});
      }
      if(dashes.length>=8&&dashes.length<=3000){
        const dCell=40.0,dGrid=new Map();
        dashes.forEach((d,idx)=>{
          const k=`${Math.floor(d.mid[0]/dCell)},${Math.floor(d.mid[1]/dCell)}`;
          let arr=dGrid.get(k);if(!arr){arr=[];dGrid.set(k,arr);}arr.push(idx);
        });
        const usedDash=new Set(),removedPaths=new Set(),addedCircles=[];
        const perpBisectorIntersect=(a,b)=>{
          // Midpoints + normals
          const nx1=-a.uy,ny1=a.ux,nx2=-b.uy,ny2=b.ux;
          const det=nx1*ny2-ny1*nx2;
          if(Math.abs(det)<0.08)return null;
          const dx=b.mid[0]-a.mid[0],dy=b.mid[1]-a.mid[1];
          const t=(dx*ny2-dy*nx2)/det;
          return [a.mid[0]+t*nx1,a.mid[1]+t*ny1];
        };
        for(let i=0;i<dashes.length;i++){
          if(usedDash.has(i))continue;
          const a=dashes[i];
          // Find nearby tangent neighbor b (within 3.5x dash length, turned 6..48 deg)
          const gx=Math.floor(a.mid[0]/dCell),gy=Math.floor(a.mid[1]/dCell);
          const nbrs=[];
          for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
            for(const j of dGrid.get(`${gx+dx},${gy+dy}`)||[]){
              if(j<=i||usedDash.has(j))continue;
              const b=dashes[j];
              const dist=Math.hypot(b.mid[0]-a.mid[0],b.mid[1]-a.mid[1]);
              if(dist<Math.min(a.len,b.len)*0.8||dist>Math.max(a.len,b.len)*4.5)continue;
              const dot=Math.abs(a.ux*b.ux+a.uy*b.uy);
              if(dot>Math.cos(5*Math.PI/180)||dot<Math.cos(52*Math.PI/180))continue;
              nbrs.push([j,dist]);
            }
          }
          if(!nbrs.length)continue;
          nbrs.sort((u,v)=>u[1]-v[1]);
          for(const [j] of nbrs.slice(0,4)){
            const c0=perpBisectorIntersect(a,dashes[j]);
            if(!c0)continue;
            const r0=Math.hypot(a.p0[0]-c0[0],a.p0[1]-c0[1]);
            if(r0<8.0||r0>2000.0)continue;
            const r1=Math.hypot(dashes[j].p0[0]-c0[0],dashes[j].p0[1]-c0[1]);
            if(Math.abs(r1-r0)>Math.max(1.2,r0*0.03))continue;
            // Collect all unused dashes tangent to (c0, r0)
            const tol=Math.max(0.85,Math.min(2.5,r0*0.015));
            const members=[];
            for(let k=0;k<dashes.length;k++){
              if(usedDash.has(k))continue;
              const dk=dashes[k];
              if(dk.len>r0*0.55)continue;
              const e0=Math.abs(Math.hypot(dk.p0[0]-c0[0],dk.p0[1]-c0[1])-r0);
              const e1=Math.abs(Math.hypot(dk.p1[0]-c0[0],dk.p1[1]-c0[1])-r0);
              if(e0>tol||e1>tol)continue;
              const rx=dk.mid[0]-c0[0],ry=dk.mid[1]-c0[1],rl=Math.hypot(rx,ry);
              if(rl<1e-6)continue;
              // Tangent must be nearly perpendicular to radius (|dot(u, rad)| <= sin(12 deg))
              if(Math.abs((dk.ux*rx+dk.uy*ry)/rl)>0.21)continue;
              members.push(k);
            }
            if(members.length<8)continue;
            // Refine circle on all member endpoints & verify angular coverage + periodicity
            const fitPts=[];
            for(const k of members){fitPts.push(dashes[k].p0,dashes[k].p1);}
            const [cx,cy,rad]=this._refineCircleGN(fitPts,c0[0],c0[1],r0,4);
            const strictTol=Math.max(0.55,Math.min(1.8,rad*0.01));
            let maxE=0;
            for(const pt of fitPts)maxE=Math.max(maxE,Math.abs(Math.hypot(pt[0]-cx,pt[1]-cy)-rad));
            if(maxE>strictTol)continue;
            const angs=members.map(k=>{
              const d=dashes[k];
              return {k,ang:((Math.atan2(d.mid[1]-cy,d.mid[0]-cx)*180/Math.PI)%360+360)%360,len:d.len};
            }).sort((u,v)=>u.ang-v.ang);
            const quads=new Set(angs.map(u=>Math.floor(u.ang/90)));
            if(quads.size<4)continue;
            const gapsDeg=[];
            for(let m=0;m<angs.length;m++){
              const g=m+1<angs.length?angs[m+1].ang-angs[m].ang:360+angs[0].ang-angs[m].ang;
              gapsDeg.push(g);
            }
            gapsDeg.sort((a,b)=>a-b);
            const medianGap=gapsDeg[Math.floor(gapsDeg.length/2)];
            if(gapsDeg.at(-1)>Math.min(55.0,1.8*medianGap))continue;
            const circ={type:'arc',center:[cx,cy],radius:rad,start_deg:0,extent_deg:360};
            if(!insideClip(circ))continue;
            // Classify dashed vs dashdot by genuine bimodal alternating long/short lengths
            const lensArr=angs.map(u=>u.len);
            const sortedLens=lensArr.slice().sort((u,v)=>u-v);
            const loLen=sortedLens[Math.floor(sortedLens.length*0.2)];
            const hiLen=sortedLens[Math.floor(sortedLens.length*0.8)];
            let lineStyle='dashed';
            if(hiLen>=loLen*2.0){
              const split=Math.sqrt(Math.max(1e-4,loLen*hiLen));
              const cls=lensArr.map(v=>v>=split?1:0);
              let transitions=0;
              for(let m=0;m<cls.length;m++)if(cls[m]!==cls[(m+1)%cls.length])transitions++;
              if(transitions>=Math.max(4,Math.floor(cls.length*0.5)))lineStyle='dashdot';
            }
            for(const k of members){usedDash.add(k);removedPaths.add(dashes[k].pi);}
            addedCircles.push({closed:true,line_style:lineStyle,segments:[circ]});
            stats.dashedCircles++;
            break;
          }
        }
        if(removedPaths.size){
          work=work.filter((_,pi)=>!removedPaths.has(pi)).concat(addedCircles);
        }
      }
    }

    // Pass 7: Precision-first exploded straight dashed / dash-dot chain recovery
    // Detects solid short-segment collinear sequences with periodic white gaps (no PDF setDash).
    {
      const maxGap=42.0,minGap=1.0,perpTol=0.35;
      const cosLim=Math.cos(1.8*Math.PI/180),cosVec=Math.cos(8.0*Math.PI/180);
      const cell=Math.max(24.0,maxGap*1.1);
      const epGrid=new Map();
      const addEp=(pi,pt)=>{
        const k=`${Math.floor(pt[0]/cell)},${Math.floor(pt[1]/cell)}`;
        let arr=epGrid.get(k);if(!arr){arr=[];epGrid.set(k,arr);}arr.push([pi,pt]);
      };
      for(let pi=0;pi<work.length;pi++){
        for(const s of work[pi].segments){
          const ends=this._segEnds(s);if(!ends)continue;
          addEp(pi,ends[0]);addEp(pi,ends[1]);
        }
      }
      const hasOtherEpNear=(pt,exclSet,rad)=>{
        const gx=Math.floor(pt[0]/cell),gy=Math.floor(pt[1]/cell);
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          for(const [opi,opt] of epGrid.get(`${gx+dx},${gy+dy}`)||[]){
            if(!exclSet.has(opi)&&Math.hypot(pt[0]-opt[0],pt[1]-opt[1])<=rad)return true;
          }
        }
        return false;
      };
      const hasEpInGap=(pa,pb,ux,uy,gap,exclSet)=>{
        const mid=[(pa[0]+pb[0])*0.5,(pa[1]+pb[1])*0.5];
        const gx=Math.floor(mid[0]/cell),gy=Math.floor(mid[1]/cell);
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          for(const [opi,opt] of epGrid.get(`${gx+dx},${gy+dy}`)||[]){
            if(exclSet.has(opi))continue;
            const vx=opt[0]-pa[0],vy=opt[1]-pa[1];
            const along=vx*ux+vy*uy;
            if(along>0.6&&along<gap-0.6&&Math.abs(vx*uy-vy*ux)<=1.6)return true;
          }
        }
        return false;
      };
      const cands=new Map();
      const tipGrid=new Map();
      for(let pi=0;pi<work.length;pi++){
        const p=work[pi];
        if(p.closed||p.segments.length!==1||styleOf(p)!=='solid')continue;
        const s=p.segments[0];
        if(s.type!=='line'||s._fromFlatten)continue;
        const ln=Math.hypot(s.p1[0]-s.p0[0],s.p1[1]-s.p0[1]);
        if(ln<0.5||ln>180.0)continue;
        const excl=new Set([pi]);
        const free0=!hasOtherEpNear(s.p0,excl,1.2),free1=!hasOtherEpNear(s.p1,excl,1.2);
        if(!free0&&!free1)continue;
        const ux=(s.p1[0]-s.p0[0])/ln,uy=(s.p1[1]-s.p0[1])/ln;
        cands.set(pi,{pi,s,ln,ux,uy,free0,free1});
        for(const [end,pt,isFree] of [[0,s.p0,free0],[1,s.p1,free1]]){
          if(!isFree)continue;
          const k=`${Math.floor(pt[0]/cell)},${Math.floor(pt[1]/cell)}`;
          let arr=tipGrid.get(k);if(!arr){arr=[];tipGrid.set(k,arr);}arr.push([pi,end,pt]);
        }
      }
      if(cands.size>=3){
        const bestLink=new Map();
        for(const [pi,ca] of cands){
          for(const [endA,ptA,isFree] of [[0,ca.s.p0,ca.free0],[1,ca.s.p1,ca.free1]]){
            if(!isFree)continue;
            const outA=endA===0?[-ca.ux,-ca.uy]:[ca.ux,ca.uy];
            const gx=Math.floor(ptA[0]/cell),gy=Math.floor(ptA[1]/cell);
            let best=null;
            for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
              for(const [pj,endB,ptB] of tipGrid.get(`${gx+dx},${gy+dy}`)||[]){
                if(pj===pi)continue;
                const cb=cands.get(pj);
                const outB=endB===0?[-cb.ux,-cb.uy]:[cb.ux,cb.uy];
                if(outA[0]*outB[0]+outA[1]*outB[1]>-cosLim)continue;
                const dist=Math.hypot(ptB[0]-ptA[0],ptB[1]-ptA[1]);
                if(dist<minGap||dist>maxGap)continue;
                const vx=(ptB[0]-ptA[0])/dist,vy=(ptB[1]-ptA[1])/dist;
                if(vx*outA[0]+vy*outA[1]<cosVec)continue;
                // Perpendicular offset of both tips to the opposing lines
                const perpA=Math.abs((ptB[0]-ptA[0])*outA[1]-(ptB[1]-ptA[1])*outA[0]);
                const perpB=Math.abs((ptA[0]-ptB[0])*outB[1]-(ptA[1]-ptB[1])*outB[0]);
                if(perpA>perpTol||perpB>perpTol)continue;
                if(hasEpInGap(ptA,ptB,outA[0],outA[1],dist,new Set([pi,pj])))continue;
                if(!best||dist<best[2])best=[pj,endB,dist,ptA,ptB];
              }
            }
            if(best)bestLink.set(`${pi}:${endA}`,best);
          }
        }
        const adj=new Map();
        for(const [k,[pj,endB,dist,ptA,ptB]] of bestLink){
          const [piStr,endAStr]=k.split(':');
          const pi=Number(piStr),endA=Number(endAStr);
          if(pj<=pi)continue;
          const rev=bestLink.get(`${pj}:${endB}`);
          if(rev&&rev[0]===pi&&rev[1]===endA){
            if(!adj.has(pi))adj.set(pi,[]);
            if(!adj.has(pj))adj.set(pj,[]);
            adj.get(pi).push([pj,endA,endB,dist]);
            adj.get(pj).push([pi,endB,endA,dist]);
          }
        }
        const visited=new Set(),removedDash=new Set(),addedLines=[];
        for(const [startPi] of cands){
          if(visited.has(startPi))continue;
          const nbs=adj.get(startPi);
          if(!nbs||nbs.length!==1)continue;
          const order=[startPi],gaps=[];
          visited.add(startPi);
          let cur=startPi,prevEnd=nbs[0][1];
          // Determine outer start point of first segment (opposite to connected end)
          const firstEndOut=1-prevEnd;
          let lastEndOut=nbs[0][1];
          while(true){
            const curNbs=(adj.get(cur)||[]).filter(nb=>!visited.has(nb[0]));
            if(curNbs.length!==1)break;
            const [nj,_eCur,eNxt,dist]=curNbs[0];
            visited.add(nj);
            order.push(nj);
            gaps.push(dist);
            cur=nj;
            lastEndOut=1-eNxt;
            if((adj.get(cur)||[]).length>2)break;
          }
          const m=order.length;
          if(m<3)continue;
          // Verify global line straightness of all segment endpoints
          const cFirst=cands.get(order[0]),cLast=cands.get(order[m-1]);
          const startPt=firstEndOut===0?cFirst.s.p0:cFirst.s.p1;
          const endPt=lastEndOut===0?cLast.s.p0:cLast.s.p1;
          const totLen=Math.hypot(endPt[0]-startPt[0],endPt[1]-startPt[1]);
          if(totLen<10.0)continue;
          const gux=(endPt[0]-startPt[0])/totLen,guy=(endPt[1]-startPt[1])/totLen;
          let maxDev=0;
          for(const idx of order){
            const seg=cands.get(idx).s;
            maxDev=Math.max(
              maxDev,
              Math.abs((seg.p0[0]-startPt[0])*guy-(seg.p0[1]-startPt[1])*gux),
              Math.abs((seg.p1[0]-startPt[0])*guy-(seg.p1[1]-startPt[1])*gux),
            );
          }
          if(maxDev>0.45)continue;
          // Gap regularity check
          const sg=gaps.slice().sort((a,b)=>a-b);
          const minG=sg[0],maxG=sg[sg.length-1],medG=sg[Math.floor(sg.length/2)];
          const p10G=sg[Math.floor(sg.length*0.1)],p90G=sg[Math.min(sg.length-1,Math.floor(sg.length*0.9))];
          if(medG>32.0||minG<1.0)continue;
          if(sg.length>=4?(p90G/p10G>1.55||maxG/minG>1.9):(maxG/minG>1.55))continue;

          const lens=order.map(idx=>cands.get(idx).ln);
          const minL=Math.min(...lens),maxL=Math.max(...lens);
          let detectedStyle=null;

          // Pattern A: Alternating long/short -> dashdot (centerline / phantom line)
          if(maxL>=minL*2.2){
            const split=Math.sqrt(Math.max(1e-4,minL*maxL));
            const longs=lens.filter(v=>v>=split),shorts=lens.filter(v=>v<split);
            if(longs.length>=1&&shorts.length>=1){
              const minLong=Math.min(...longs),maxLong=Math.max(...longs);
              const minShort=Math.min(...shorts),maxShort=Math.max(...shorts);
              const medLong=longs.slice().sort((a,b)=>a-b)[Math.floor(longs.length/2)];
              const medShort=shorts.slice().sort((a,b)=>a-b)[Math.floor(shorts.length/2)];
              // Check strict rhythm: no 2 consecutive longs (allow at most 2 consecutive shorts for 2-dot phantom)
              const cls=lens.map(v=>v>=split?1:0);
              let rhythmOk=true,consecL=0,consecS=0;
              for(const c of cls){
                if(c===1){consecL++;consecS=0;if(consecL>=2){rhythmOk=false;break;}}
                else{consecS++;consecL=0;if(consecS>=3){rhythmOk=false;break;}}
              }
              // For minimal 3-segment chain, require strict symmetric L-S-L with tight gap match
              if(m===3&&!(cls[0]===1&&cls[1]===0&&cls[2]===1&&maxG/minG<=1.35))rhythmOk=false;
              // Allow slightly clipped outer ends when m >= 5
              const innerLongs=m>=5?lens.slice(1,-1).filter(v=>v>=split):longs;
              const longUniform=innerLongs.length<=1||(Math.max(...innerLongs)/Math.min(...innerLongs)<=1.65);
              if(
                rhythmOk&&
                minLong>=maxShort*2.1&&
                maxShort<=24.0&&
                longUniform&&
                maxShort/Math.max(0.4,minShort)<=2.2&&
                medG<=medLong*1.05&&
                medG>=Math.max(1.0,medShort*0.30)
              ){
                detectedStyle='dashdot';
              }
            }
          }

          // Pattern B: Uniform short dashes (>=4 segments) -> dashed (hidden line)
          if(!detectedStyle&&m>=4){
            const inner=lens.slice(1,-1);
            const sIn=inner.slice().sort((a,b)=>a-b);
            const minIn=sIn[0],maxIn=sIn[sIn.length-1],medIn=sIn[Math.floor(sIn.length/2)];
            if(
              medIn>=2.0&&medIn<=42.0&&
              maxIn/minIn<=1.45&&
              lens[0]<=maxIn*1.35&&lens[m-1]<=maxIn*1.35&&
              lens[0]>=minIn*0.35&&lens[m-1]>=minIn*0.35&&
              medG>=medIn*0.15&&medG<=medIn*1.65
            ){
              detectedStyle='dashed';
            }
          }

          if(detectedStyle){
            const mergedLine={type:'line',p0:startPt.slice(),p1:endPt.slice()};
            if(insideClip(mergedLine)){
              for(const idx of order)removedDash.add(idx);
              addedLines.push({closed:false,line_style:detectedStyle,segments:[mergedLine]});
              if(detectedStyle==='dashdot')stats.dashdotLines++;
              else stats.dashedLines++;
            }
          }
        }
        if(removedDash.size){
          work=work.filter((_,pi)=>!removedDash.has(pi)).concat(addedLines);
        }
      }
    }

    for(const p of work)for(const s of p.segments)if('_fromFlatten' in s)delete s._fromFlatten;
    return {paths:work,stats};
  },
  extract(list,OPS,viewport,pageSize=null){
    let matrix=viewport.slice(),clipBox=pageSize?[0,0,...pageSize]:null,nonRectClip=false,fillLight=false,strokeLight=false,lineStyle='solid',pendingClip=false,stack=[],paths=[],pathBounds=[],nativeOps=[],unsafeOverpaint=false,curves=0,images=0,text=0,fills=0,clipped=false,unsupported=false,dashes=0,total=0;
    const strokes=new Set(['stroke','closeStroke','fillStroke','eoFillStroke','closeFillStroke','closeEOFillStroke'].map(k=>OPS[k]));
    const inside=p=>!clipBox||p[0]>=clipBox[0]-1e-7&&p[1]>=clipBox[1]-1e-7&&p[0]<=clipBox[2]+1e-7&&p[1]<=clipBox[3]+1e-7;
    const boxesOverlap=(a,b)=>a[0]<=b[2]+1&&b[0]<=a[2]+1&&a[1]<=b[3]+1&&b[1]<=a[3]+1;
    const overlapsExisting=box=>pathBounds.some(b=>boxesOverlap(b,box));
    const clipLine=s=>{
      if(!clipBox)return s;if(clipBox[0]>clipBox[2]||clipBox[1]>clipBox[3])return null;let lo=0,hi=1;const a=s.p0,d=s.p1.map((v,i)=>v-a[i]);
      for(let k=0;k<2;k++){if(Math.abs(d[k])<1e-12){if(a[k]<clipBox[k]||a[k]>clipBox[k+2])return null;}else{let x=(clipBox[k]-a[k])/d[k],y=(clipBox[k+2]-a[k])/d[k];if(x>y)[x,y]=[y,x];lo=Math.max(lo,x);hi=Math.min(hi,y);if(lo>hi)return null;}}
      if(hi-lo<1e-10)return null;const r={type:'line',p0:a.map((v,k)=>v+lo*d[k]),p1:a.map((v,k)=>v+hi*d[k])};if(s._fromFlatten)r._fromFlatten=true;return r;
    };
    const clipArc=s=>{
      if(!clipBox)return [s];
      const b=DraftGeometry.bounds(s);
      if(inside([b[0],b[1]])&&inside([b[2],b[3]]))return [s];
      if(b[2]<clipBox[0]||b[0]>clipBox[2]||b[3]<clipBox[1]||b[1]>clipBox[3])return [];
      const edges=[
        {type:'line',p0:[clipBox[0],clipBox[1]],p1:[clipBox[2],clipBox[1]]},
        {type:'line',p0:[clipBox[2],clipBox[1]],p1:[clipBox[2],clipBox[3]]},
        {type:'line',p0:[clipBox[2],clipBox[3]],p1:[clipBox[0],clipBox[3]]},
        {type:'line',p0:[clipBox[0],clipBox[3]],p1:[clipBox[0],clipBox[1]]},
      ];
      const ts=[0,1];
      for(const edge of edges){
        for(const hit of DraftGeometry.intersections(s,edge)){
          const t=DraftGeometry.nearest(s,hit).t;
          if(t>1e-7&&t<1-1e-7)ts.push(t);
        }
      }
      ts.sort((u,v)=>u-v);
      const uniqueTs=[ts[0]];for(const t of ts)if(t-uniqueTs.at(-1)>1e-6)uniqueTs.push(t);
      const kept=[];
      for(let k=0;k<uniqueTs.length-1;k++){
        const t0=uniqueTs[k],t1=uniqueTs[k+1],mid=DraftGeometry.point(s,(t0+t1)/2);
        if(inside(mid)&&t1-t0>1e-6){
          kept.push({type:'arc',center:s.center.slice(),radius:s.radius,start_deg:s.start_deg+t0*s.extent_deg,extent_deg:(t1-t0)*s.extent_deg});
        }
      }
      return kept;
    };
    const clipEllipse=s=>{
      if(!clipBox)return [s];
      const b=DraftGeometry.bounds(s);
      if(inside([b[0],b[1]])&&inside([b[2],b[3]]))return [s];
      if(b[2]<clipBox[0]||b[0]>clipBox[2]||b[3]<clipBox[1]||b[1]>clipBox[3])return [];
      // Partially clipped ellipse -> dense chord approximation clipped cleanly to clipBox
      const nSeg=Math.min(180,Math.max(36,Math.ceil(DraftGeometry.length(s)/4)));
      const kept=[];
      let prev=DraftGeometry.point(s,0);
      for(let k=1;k<=nSeg;k++){
        const cur=DraftGeometry.point(s,k/nSeg);
        const cl=clipLine({type:'line',p0:prev,p1:cur});
        if(cl)kept.push(cl);
        prev=cur;
      }
      return kept;
    };
    const add=path=>{
      if(strokeLight)return;
      if(clipBox){
        path.closed=path.closed&&path.segments.every(s=>{const b=DraftGeometry.bounds(s);return inside([b[0],b[1]])&&inside([b[2],b[3]]);});
        const next=[];
        for(const s of path.segments){
          if(s.type==='line'){const c=clipLine(s);if(c)next.push(c);}
          else if(s.type==='arc'){next.push(...clipArc(s));}
          else if(s.type==='ellipse'){next.push(...clipEllipse(s));}
          else next.push(s);
        }
        path.segments=next;
      }
      // Enforce invariant: Ellipse must always be a standalone single-segment closed path
      if(path.segments.some(s=>s.type==='ellipse')&&path.segments.length>1){
        for(const s of path.segments){
          add({closed:s.type==='ellipse'||this._isFullCircle(s),segments:[s]});
        }
        return;
      }
      total+=path.segments.length;
      if(total>200000)throw Error('ベクターPDFは20万要素以下で指定してください。');
      if(path.segments.length){
        if(lineStyle!=='solid')path.line_style=lineStyle;
        paths.push(path);
        const pb=[Infinity,Infinity,-Infinity,-Infinity];
        for(const s of path.segments){const b=DraftGeometry.bounds(s);pb[0]=Math.min(pb[0],b[0]);pb[1]=Math.min(pb[1],b[1]);pb[2]=Math.max(pb[2],b[2]);pb[3]=Math.max(pb[3],b[3]);}
        pathBounds.push(pb);
      }
    };
    const point=(x,y)=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]];
    const dataBounds=data=>{
      const b=[Infinity,Infinity,-Infinity,-Infinity];
      const include=pt=>{if(pt[0]<b[0])b[0]=pt[0];if(pt[1]<b[1])b[1]=pt[1];if(pt[0]>b[2])b[2]=pt[0];if(pt[1]>b[3])b[3]=pt[1];};
      for(let j=0;j<data.length;){
        const cmd=data[j++];
        if(cmd===0||cmd===1)include(point(data[j++],data[j++]));
        else if(cmd===2){include(point(data[j++],data[j++]));include(point(data[j++],data[j++]));include(point(data[j++],data[j++]));}
        else if(cmd===3){include(point(data[j++],data[j++]));include(point(data[j++],data[j++]));}
        else if(cmd===4){}
        else break;
      }
      return b[0]<=b[2]?b:null;
    };
    const rectangleClip=data=>{
      const points=[];let closed=false;
      for(let j=0;j<data.length;){const command=data[j++];if(command===0&&points.length===0||command===1)points.push(point(data[j++],data[j++]));else if(command===4)closed=true;else return false;}
      if(points.length===5&&Math.hypot(points[0][0]-points[4][0],points[0][1]-points[4][1])<1e-5){points.pop();closed=true;}
      if(!closed||points.length!==4||!points.every((p,i)=>Math.abs(p[0]-points[(i+1)%4][0])<1e-4||Math.abs(p[1]-points[(i+1)%4][1])<1e-4))return false;
      const box=[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1])),Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
      if(box[2]-box[0]<1e-7||box[3]-box[1]<1e-7)return false;
      clipBox=clipBox?[Math.max(box[0],clipBox[0]),Math.max(box[1],clipBox[1]),Math.min(box[2],clipBox[2]),Math.min(box[3],clipBox[3])]:box;return true;
    };
    // Deterministic second-derivative-bounded cubic Bezier flattening.
    const flatten=(a,b,c,d,out)=>{
      const d1x=a[0]-2*b[0]+c[0],d1y=a[1]-2*b[1]+c[1],d2x=b[0]-2*c[0]+d[0],d2y=b[1]-2*c[1]+d[1];
      const maxD2=Math.max(Math.hypot(d1x,d1y),Math.hypot(d2x,d2y));
      const tol=0.15;
      const steps=Math.max(1,Math.ceil(Math.sqrt(0.75*maxD2/tol)));
      if(!Number.isFinite(steps)||steps>4096)throw Error('PDFの曲線精度を保証できません。画像から抽出してください。');
      for(let s=1;s<=steps;s++){
        const t=s/steps,mt=1-t,mt2=mt*mt,t2=t*t;
        const x=mt2*mt*a[0]+3*mt2*t*b[0]+3*mt*t2*c[0]+t2*t*d[0];
        const y=mt2*mt*a[1]+3*mt2*t*b[1]+3*mt*t2*c[1]+t2*t*d[1];
        out.push([x,y]);
      }
      if(out.length>200000)throw Error('PDFの曲線が複雑すぎます。');
    };
    for(let i=0;i<list.fnArray.length;i++){
      const op=list.fnArray[i],args=list.argsArray[i]||[];
      if(pendingClip&&op===OPS.constructPath&&args[1]?.[0]){
        if(!rectangleClip(args[1][0]))nonRectClip=true;
        if(strokes.has(args[0]))unsafeOverpaint=true;
        pendingClip=false;
      }
      if(op===OPS.save)stack.push({matrix:matrix.slice(),clipBox:clipBox?.slice(),nonRectClip,fillLight,strokeLight,lineStyle});
      else if(op===OPS.restore){if(stack.length)({matrix,clipBox,nonRectClip,fillLight,strokeLight,lineStyle}=stack.pop());}
      else if(op===OPS.transform)matrix=this.multiply(matrix,args);
      else if(op===OPS.paintFormXObjectBegin){
        if(nonRectClip)clipped=true;
        stack.push({matrix:matrix.slice(),clipBox:clipBox?.slice(),nonRectClip,fillLight,strokeLight,lineStyle});
        if(args[0])matrix=this.multiply(matrix,args[0]);
        if(args[1]){const b=args[1],corners=[point(b[0],b[1]),point(b[2],b[1]),point(b[2],b[3]),point(b[0],b[3])];
          if(!corners.every((p,j)=>Math.abs(p[0]-corners[(j+1)%4][0])<1e-4||Math.abs(p[1]-corners[(j+1)%4][1])<1e-4))nonRectClip=true;
          else{const box=[Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];clipBox=clipBox?[Math.max(box[0],clipBox[0]),Math.max(box[1],clipBox[1]),Math.min(box[2],clipBox[2]),Math.min(box[3],clipBox[3])]:box;}
        }
      }
      else if(op===OPS.paintFormXObjectEnd){if(stack.length)({matrix,clipBox,nonRectClip,fillLight,strokeLight,lineStyle}=stack.pop());}
      else if(op===OPS.setFillRGBColor)fillLight=this.isLightColor(args);
      else if(op===OPS.setFillGray)fillLight=this.isLightColor(args);
      else if(op===OPS.setStrokeRGBColor)strokeLight=this.isLightColor(args);
      else if(op===OPS.setStrokeGray)strokeLight=this.isLightColor(args);
      else if(op===OPS.clip||op===OPS.eoClip)pendingClip=true;
      else if(op===OPS.beginMarkedContentProps&&args[0]==='OC'){
        // OC properties are IDs/expressions, not a reliable `visible` flag.
        // Until evaluated with PDF.js optionalContentConfig, preserve visibility by rendering.
        unsupported=true;
      }
      else if(op===OPS.setGState){for(const [key,value] of args[0]||[])if(key==='SMask'&&value||['CA','ca'].includes(key)&&value<1||key==='BM'&&value!=='source-over')unsupported=true;}
      else if(op===OPS.setDash){lineStyle=this.classifyDash(args[0]);if(args[0]?.length)dashes++;}
      else if([OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject,OPS.paintImageXObjectRepeat,OPS.paintImageMaskXObjectRepeat,OPS.paintImageMaskXObjectGroup,OPS.paintInlineImageXObjectGroup,OPS.paintSolidColorImageMask,OPS.shadingFill].includes(op)){
        images++;
        if(paths.length){
          const complex=[OPS.paintImageXObjectRepeat,OPS.paintImageMaskXObjectRepeat,OPS.paintImageMaskXObjectGroup,OPS.paintInlineImageXObjectGroup,OPS.shadingFill].includes(op);
          if(complex)unsafeOverpaint=true;
          const corners=[point(0,0),point(1,0),point(1,1),point(0,1)];
          const imgBox=[Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
          if(overlapsExisting(imgBox))unsafeOverpaint=true;
        }
      }
      else if([OPS.showText,OPS.showSpacedText,OPS.nextLineShowText,OPS.nextLineSetSpacingShowText].includes(op)){text++;if(fillLight&&paths.length)unsafeOverpaint=true;}
      else if(op===OPS.constructPath&&!strokes.has(args[0])){
        if([OPS.fill,OPS.eoFill].includes(args[0])){
          fills++;
          if(paths.length){
            const fb=args[1]?.[0]?dataBounds(args[1][0]):null;
            const tinyDarkArrow=!fillLight&&fb&&(fb[2]-fb[0])<=42&&(fb[3]-fb[1])<=42;
            if(!tinyDarkArrow&&(!fb||overlapsExisting(fb)))unsafeOverpaint=true;
          }
        }
      }
      else if(op===OPS.constructPath&&strokes.has(args[0])){
        if(nonRectClip)clipped=true;
        if([OPS.stroke,OPS.closeStroke].includes(args[0]))nativeOps.push(i);
        else{
          fills++;
          // The residual render retains this combined fill+stroke operation;
          // do not also retain its stroke as native geometry (double tracing).
          unsafeOverpaint=true;
        }
        const data=args[1]?.[0];if(!data)continue;
        let runs=[],curRun=null,subStart=null,curPt=null,closed=false;
        const pushLine=(a,b)=>{if(Math.hypot(b[0]-a[0],b[1]-a[1])>1e-7){if(curRun?.kind==='curve'){runs.push(curRun);curRun=null;}runs.push({kind:'line',p0:a.slice(),p1:b.slice()});}};
        const pushCurveChunk=(startPt,pts)=>{
          if(!curRun||curRun.kind!=='curve'){curRun={kind:'curve',chunks:[]};}
          curRun.chunks.push([startPt.slice(),...pts]);
        };
        const closeCurveOrLine=()=>{
          if(!subStart||!curPt)return;
          const gap=Math.hypot(subStart[0]-curPt[0],subStart[1]-curPt[1]);
          if(gap<=1e-7)return;
          // Absorb tiny closing gap on a curve loop so 360° Bezier circles stay single-segment
          if(curRun?.kind==='curve'&&!runs.length&&gap<=1.5){
            curRun.chunks[curRun.chunks.length-1].push(subStart.slice());
            return;
          }
          pushLine(curPt,subStart);
        };
        const flush=()=>{
          if(curRun){runs.push(curRun);curRun=null;}
          if(!runs.length){subStart=null;curPt=null;closed=false;return;}
          const onlyCurveRun=runs.length===1&&runs[0].kind==='curve';
          const segments=[];
          for(const run of runs){
            if(run.kind==='line'){
              segments.push({type:'line',p0:run.p0,p1:run.p1});
            }else{
              segments.push(...this._fitCurveChunks(run.chunks,onlyCurveRun));
            }
          }
          const isClosed=closed||(segments.length===1&&this._isClosedSeg(segments[0]));
          add({closed:isClosed,segments});
          runs=[];subStart=null;curPt=null;closed=false;
        };
        for(let j=0;j<data.length;){
          const cmd=data[j++];
          if(cmd===0){flush();subStart=curPt=point(data[j++],data[j++]);}
          else if(cmd===1){const next=point(data[j++],data[j++]);if(curPt)pushLine(curPt,next);else subStart=next;curPt=next;}
          else if(cmd===2){
            const b=point(data[j++],data[j++]),c=point(data[j++],data[j++]),d=point(data[j++],data[j++]);
            if(!curPt)throw Error('PDF曲線の始点がありません。');
            const out=[];flatten(curPt,b,c,d,out);pushCurveChunk(curPt,out);curPt=d;curves++;
          }
          else if(cmd===3){
            const b=point(data[j++],data[j++]),d=point(data[j++],data[j++]);
            if(!curPt)throw Error('PDF曲線の始点がありません。');
            const a=curPt,out=[];
            flatten(a,a.map((v,k)=>v+2/3*(b[k]-v)),d.map((v,k)=>v+2/3*(b[k]-v)),d,out);
            pushCurveChunk(curPt,out);curPt=d;curves++;
          }
          else if(cmd===4){
            closeCurveOrLine();
            closed=true;flush();
          }
          else throw Error('このPDFの描画命令は直接読込に対応していません。画像から抽出してください。');
        }
        if([OPS.closeStroke,OPS.closeFillStroke,OPS.closeEOFillStroke].includes(args[0])&&subStart&&curPt){
          closeCurveOrLine();
          closed=true;
        }
        flush();
      }
    }
    if(clipped||pendingClip){const error=Error('表示範囲の切り抜きを含むため、PDFの見た目どおりに画像から線を抽出します。');error.code='PDF_VECTOR_CLIPPING';throw error;}
    if(unsupported)throw Error('このPDFは透明効果・非表示レイヤ等を含みます。「画像から抽出」で読み込んでください。');
    if(!paths.length)throw Error('直接利用できるベクター線がありません。「画像から抽出」を選択してください。');
    const rawTotal=total;
    const consolidated=this._consolidateVectorPaths(paths,pageSize?[0,0,...pageSize]:null);
    paths=consolidated.paths;
    const finalTotal=paths.reduce((n,p)=>n+p.segments.length,0);
    if(finalTotal>200000)throw Error('ベクターPDFは20万要素以下で指定してください。');
    if(pageSize&&paths.some(p=>p.segments.some(s=>{const b=DraftGeometry.bounds(s);return b[0]<-.01||b[1]<-.01||b[2]>pageSize[0]+.01||b[3]>pageSize[1]+.01;})))throw Error('用紙外へ伸びる線を含むPDFです。「画像から抽出」で用紙範囲を維持してください。');
    let nCircles=0,nArcs=0,nEllipses=0;
    for(const p of paths)for(const s of p.segments){
      if(s.type==='ellipse')nEllipses++;
      else if(s.type==='arc'){if(this._isFullCircle(s))nCircles++;else nArcs++;}
    }
    const reducedNote=finalTotal<rawTotal?`（統合 ${rawTotal}→${finalTotal}要素）`:'';
    const shapeNote=`円 ${nCircles}・円弧 ${nArcs}`+(nEllipses?`・楕円 ${nEllipses}`:'');
    const recoveredDashes=consolidated.stats.dashedLines+consolidated.stats.dashdotLines+consolidated.stats.dashedCircles;
    const dashNote=`破線設定 ${dashes}命令`+(recoveredDashes?`・分解破線/鎖線 ${recoveredDashes}本復元`:'');
    return {
      paths,images,text,fills,nativeOps,unsafeOverpaint,
      vectorStats:{rawTotal,finalTotal,circles:nCircles,arcs:nArcs,ellipses:nEllipses,...consolidated.stats},
      summary:`PDFベクター線を直接読込：${finalTotal}要素${reducedNote} ／ ${shapeNote}復元（曲線 ${curves}命令・折線円/分割円弧統合） ／ 線種反映（${dashNote}） ／ 併存：画像 ${images}命令・文字 ${text}命令・塗り図形 ${fills}命令。`
    };
  }
};
