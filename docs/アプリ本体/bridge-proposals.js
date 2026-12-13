// Interactive human-in-the-loop ML line-bridge (V6 64-feat / V5 56-feat / V4 / V3)
// + co-circular broken-arc proposals. Never auto-applies without user approval.
window.DraftBridgeProposals = (() => {
  const V3_LOG_INDICES = [0, 1, 4, 5, 7, 20, 21, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 36, 37];
  const V4_LOG_INDICES = [...V3_LOG_INDICES, 42, 43, 44];
  const V5_LOG_INDICES = [...V4_LOG_INDICES, 53, 54];
  const V6_LOG_INDICES = [...V5_LOG_INDICES];
  const PRESETS = {
    strict: { threshold: 0.95, label: '厳格 (0.95・要確認)' },
    balanced: { threshold: 0.90, label: '標準 (0.90)' },
    broad: { threshold: 0.82, label: '広め (0.82・要確認)' }
  };

  let modelPromise = null;

  function ensureModel() {
    if (window.DraftBridgeMlModel) return Promise.resolve(window.DraftBridgeMlModel);
    if (modelPromise) return modelPromise;
    const src = window.draftBridgeMlModelSrc || document.querySelector('meta[name="draft-bridge-ml-model"]')?.content || 'bridge-ml-model.js';
    modelPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => window.DraftBridgeMlModel ? resolve(window.DraftBridgeMlModel) : reject(Error('線切れMLモデルを読み込めません。'));
      s.onerror = () => reject(Error('線切れMLモデルの読み込みに失敗しました。'));
      document.head.appendChild(s);
    }).catch(err => { modelPromise = null; throw err; });
    return modelPromise;
  }

  function predictCommittee(model, rows) {
    const version = model.version;
    if (model.format !== 'draft-to-dxf-experimental-bridge-committee' || ![3, 4, 5, 6].includes(version)) {
      throw Error('未対応のMLモデル形式です。');
    }
    const nFeat = version === 6 ? 64 : (version === 5 ? 56 : (version === 4 ? 48 : 39));
    const expectedLog = version === 6 ? V6_LOG_INDICES : (version === 5 ? V5_LOG_INDICES : (version === 4 ? V4_LOG_INDICES : V3_LOG_INDICES));
    const kinds = version === 6
      ? ['raw64', 'log64', 'sqrt64', 'raw64_fp', 'log64_fp']
      : (version === 5
        ? ['raw56', 'log56', 'sqrt56', 'raw56_fp', 'log56_fp']
        : (version === 4 ? ['raw48', 'log48', 'sqrt48'] : ['raw21', 'raw39', 'log39']));
    const nExp = kinds.length;
    const hidden = version === 6
      ? (model.hidden_sizes || [40, 20])
      : (version === 5
        ? (model.hidden_sizes || [48, 24])
        : (version === 4 ? (model.hidden_sizes || [40, 20]) : [32, 16]));
    if (
      model.input_clip !== 12 ||
      model.activation !== 'relu' ||
      model.periodic_guard !== null ||
      JSON.stringify(model.log_indices) !== JSON.stringify(expectedLog) ||
      model.features?.length !== nFeat
    ) throw Error('未対応のMLモデル形式です。');
    if (
      model.experts?.length !== nExp ||
      model.weights?.length !== nExp ||
      model.weights.some(v => !Number.isFinite(v) || v < 0) ||
      Math.abs(model.weights.reduce((a, b) => a + b, 0) - 1) > 1e-6
    ) throw Error('MLモデル設定が不正です。');
    for (let e = 0; e < nExp; e++) {
      const m = model.experts[e], n = (version === 3 && e === 0) ? 21 : nFeat, sizes = [n, hidden[0], hidden[1], 1];
      if (m.kind !== kinds[e] || m.mean?.length !== n || m.scale?.length !== n || m.mean.some(v => !Number.isFinite(v)) || m.scale.some(v => !Number.isFinite(v) || v <= 0)) {
        throw Error('MLエキスパート定義が不正です。');
      }
      for (let l = 0; l < 3; l++) {
        if (m.weights[l]?.length !== sizes[l] || m.weights[l].some(r => r.length !== sizes[l + 1] || r.some(v => !Number.isFinite(v))) || m.biases[l]?.length !== sizes[l + 1] || m.biases[l].some(v => !Number.isFinite(v))) {
          throw Error('ML重み配列が不正です。');
        }
      }
    }
    return rows.map(row => {
      const featRow = row.length >= nFeat ? row.slice(0, nFeat) : row;
      if (featRow.length !== nFeat || featRow.some(v => !Number.isFinite(v))) throw Error('特徴量入力が不正です。');
      let score = 0;
      for (let e = 0; e < nExp; e++) {
        if (model.weights[e] === 0) continue;
        const m = model.experts[e];
        const input = (version === 3 && e === 0) ? featRow.slice(0, 21) : featRow.slice();
        if (m.kind === 'log39' || m.kind === 'log48' || m.kind === 'log56' || m.kind === 'log56_fp' || m.kind === 'log64' || m.kind === 'log64_fp') {
          for (const idx of expectedLog) input[idx] = Math.log1p(Math.max(0, input[idx]));
        } else if (m.kind === 'sqrt48' || m.kind === 'sqrt56' || m.kind === 'sqrt64') {
          for (const idx of expectedLog) input[idx] = Math.sqrt(Math.max(0, input[idx]));
        }
        let values = input.map((v, i) => Math.max(-12, Math.min(12, (v - m.mean[i]) / m.scale[i])));
        for (let l = 0; l < 3; l++) {
          const next = m.biases[l].slice();
          for (let i = 0; i < values.length; i++) {
            const vi = values[i], wRow = m.weights[l][i];
            for (let j = 0; j < next.length; j++) next[j] += vi * wRow[j];
          }
          values = l < 2 ? next.map(v => Math.max(0, v)) : next;
        }
        score += model.weights[e] / (1 + Math.exp(-Math.max(-50, Math.min(50, values[0]))));
      }
      return score;
    });
  }

  function chooseBridges(candidates, scores, threshold, requireInk, arcCandidates = []) {
    const order = scores.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    const used = new Set();
    const chosen = [];
    for (const [score, i] of order) {
      if (score < threshold) break;
      const c = candidates[i];
      const inkMean = c.features[8];
      const centralEmpty = c.features[38];
      if (requireInk && inkMean < 0.05 && centralEmpty >= 0.85) continue;
      const keyA = c.a.join(':'), keyB = c.b.join(':');
      if (used.has(keyA) || used.has(keyB)) continue;
      used.add(keyA);
      used.add(keyB);
      chosen.push({
        id: chosen.length,
        kind: 'line',
        candidateIndex: i,
        p: c.p,
        q: c.q,
        line_style: c.line_style || 'solid',
        score,
        gap_px: c.features[0],
        angle_deg: c.features[2],
        ink_mean: inkMean,
        central_empty: centralEmpty,
        accepted: true
      });
    }
    // Also select co-circular broken-arc gap proposals using same preset threshold
    const arcOrder = (arcCandidates || []).slice().sort((a, b) => b.score - a.score);
    const arcThr = Math.max(0.80, threshold - 0.04);
    for (const ac of arcOrder) {
      if (ac.score < arcThr) break;
      if (requireInk && ac.ink_mean < 0.05 && ac.central_empty >= 0.85) continue;
      const keyA = 'A:' + ac.a.join(':'), keyB = 'A:' + ac.b.join(':');
      if (used.has(keyA) || used.has(keyB)) continue;
      used.add(keyA);
      used.add(keyB);
      chosen.push({
        id: chosen.length,
        kind: 'arc',
        p: ac.p,
        q: ac.q,
        center: ac.center,
        radius: ac.radius,
        start_deg: ac.start_deg,
        extent_deg: ac.extent_deg,
        line_style: ac.line_style || 'solid',
        score: ac.score,
        gap_px: ac.gap_px,
        angle_deg: 0,
        ink_mean: ac.ink_mean,
        central_empty: ac.central_empty,
        accepted: true
      });
    }
    return chosen;
  }

  // Group competing gaps by midpoint. A half-open cell owns each gap once;
  // 28px context includes both endpoints of a <=48px gap and its sample offsets.
  function localBridgeRegions(doc, candidates, maxRegions = 32) {
    const cell = 160, pad = 28, groups = new Map();
    candidates.forEach((c, index) => {
      if (c.features?.length !== 64 || c.features[56] !== 0) return;
      // Do not use predicted ink to promote a gap that looks empty in the original.
      if (c.features[8] < 0.05 && c.features[38] >= 0.85) return;
      const x = (c.p[0] + c.q[0]) / 2, y = (c.p[1] + c.q[1]) / 2;
      if (![x,y].every(Number.isFinite) || x < 0 || x >= doc.width || y < 0 || y >= doc.height) return;
      const left = Math.floor(x / cell) * cell, top = Math.floor(y / cell) * cell;
      const key = left + ':' + top;
      if (!groups.has(key)) groups.set(key, {
        left, top, indices: [],
        box: [Math.max(0,left-pad),Math.max(0,top-pad),Math.min(doc.width,left+cell+pad),Math.min(doc.height,top+cell+pad)]
      });
      groups.get(key).indices.push(index);
    });
    const ordered = [...groups.values()].filter(g => g.box[2]-g.box[0] >= 3 && g.box[3]-g.box[1] >= 3);
    ordered.sort((a,b) => b.indices.length-a.indices.length || a.top-b.top || a.left-b.left);
    return {regions:ordered.slice(0,maxRegions),totalRegions:ordered.length};
  }

  // Bilinear sampling in the cropped map, following extract_candidates'
  // eight V6 inputs without replacing any of the observed-image features.
  function localBridgeFeatures(candidate, patch) {
    const dx = candidate.q[0]-candidate.p[0], dy = candidate.q[1]-candidate.p[1], length = Math.hypot(dx,dy);
    if (!(length > 0) || !patch.aiInkBytes || !patch.aiJunctionBytes || !patch.aiCurveBytes) return null;
    const fields = [patch.aiInkBytes,patch.aiJunctionBytes,patch.aiCurveBytes];
    if (fields.some(f => f.length !== patch.w*patch.h)) return null;
    for (const [x,y] of [candidate.p,candidate.q]) {
      if (x < patch.ox || x >= patch.ox+patch.w || y < patch.oy || y >= patch.oy+patch.h) return null;
    }
    const roundEven = value => {
      const floor = Math.floor(value), fraction = value-floor;
      return floor + (fraction > .5 || (fraction === .5 && floor % 2 !== 0) ? 1 : 0);
    };
    const sample = (field,x,y) => {
      const fx=Math.fround(Math.fround(x)-patch.ox), fy=Math.fround(Math.fround(y)-patch.oy);
      const xi=Math.floor(fx), yi=Math.floor(fy), u=fx-xi, v=fy-yi;
      const val=(a,b)=>a>=0&&a<patch.w&&b>=0&&b<patch.h?field[b*patch.w+a]:0;
      return Math.fround(((1-u)*((1-v)*val(xi,yi)+v*val(xi,yi+1))+u*((1-v)*val(xi+1,yi)+v*val(xi+1,yi+1)))/255);
    };
    const n=Math.max(7,Math.min(25,roundEven(candidate.features[0])+1));
    const ink=[], normal=[-dy/length,dx/length];
    let junction=0, curve=0;
    for(let i=0;i<n;i++){
      const t=.08+.84*i/(n-1), x=candidate.p[0]+t*dx, y=candidate.p[1]+t*dy;
      const ridge=field=>Math.max(...[-1,0,1].map(k=>sample(field,x+k*normal[0],y+k*normal[1])));
      ink.push(ridge(fields[0]));
      junction=Math.max(junction,ridge(fields[1]));curve+=ridge(fields[2]);
    }
    ink.sort((a,b)=>a-b);
    const q=.25*(n-1), lo=Math.floor(q), hi=Math.ceil(q);
    const extra=[1,ink.reduce((a,b)=>a+b,0)/n,ink[0],ink[lo]+(ink[hi]-ink[lo])*(q-lo),ink.filter(v=>v>=.30).length/n,junction,curve/n,candidate.features[63]];
    return [...candidate.features.slice(0,56),...extra.map(Math.fround)];
  }

  function distToSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
    const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }

  function distToArcProposal(pt, item) {
    const cx = item.center[0], cy = item.center[1], r = item.radius;
    const a0 = item.start_deg * Math.PI / 180;
    const ext = item.extent_deg * Math.PI / 180;
    let best = Math.min(Math.hypot(pt[0] - item.p[0], pt[1] - item.p[1]), Math.hypot(pt[0] - item.q[0], pt[1] - item.q[1]));
    const steps = 12;
    for (let k = 1; k < steps; k++) {
      const a = a0 + ext * (k / steps);
      const d = Math.hypot(pt[0] - (cx + r * Math.cos(a)), pt[1] - (cy + r * Math.sin(a)));
      if (d < best) best = d;
    }
    return best;
  }

  function strokeProposal(c, item) {
    c.beginPath();
    if (item.kind === 'arc') {
      const a0 = item.start_deg * Math.PI / 180;
      const a1 = (item.start_deg + item.extent_deg) * Math.PI / 180;
      c.arc(item.center[0], item.center[1], item.radius, a0, a1, item.extent_deg < 0);
    } else {
      c.moveTo(item.p[0], item.p[1]);
      c.lineTo(item.q[0], item.q[1]);
    }
    c.stroke();
  }

  return {
    state: null,
    pendingId: 0,
    predictCommittee,
    chooseBridges,
    localBridgeRegions,
    localBridgeFeatures,

    init(e) {
      const style = document.createElement('style');
      style.textContent = [
        '#mlBridgePanel{display:grid;gap:8px}',
        '#mlBridgePanel .ml-bridge-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}',
        '#mlBridgePanel .ml-bridge-row[hidden]{display:none!important}',
        '#mlBridgePanel .ml-bridge-check{display:flex;flex-wrap:nowrap!important;align-items:flex-start;gap:7px;font-size:12px;line-height:1.45;cursor:pointer}',
        '#mlBridgePanel .ml-bridge-check input{margin-top:2px;flex:0 0 auto}',
        '#mlBridgePanel .ml-bridge-summary{font-size:12px;color:#39524c;margin:0;line-height:1.5}'
      ].join('');
      document.head.append(style);

      const make = (tag, id, text) => {
        const n = document.createElement(tag);
        if (id) n.id = id;
        if (text) n.textContent = text;
        return n;
      };

      const panel = make('div', 'mlBridgePanel');

      const topRow = make('div'); topRow.className = 'ml-bridge-row';
      const scanBtn = make('button', 'scanBridgeProposals', '線切れ候補を提案（ML）');
      scanBtn.type = 'button';
      scanBtn.onclick = () => this.scan(e);

      const presetLabel = make('label', null, '基準');
      const preset = make('select', 'bridgePreset');
      for (const [val, info] of Object.entries(PRESETS)) preset.add(new Option(info.label, val));
      preset.value = 'balanced';
      preset.onchange = () => this.refilter(e);
      presetLabel.append(preset);
      topRow.append(scanBtn, presetLabel);

      const inkLabel = make('label', null, '下絵に線跡がある候補のみ（空白の切り欠き誤接続を防止）');
      inkLabel.className = 'ml-bridge-check';
      const inkCheck = make('input', 'bridgeRequireInk');
      inkCheck.type = 'checkbox';
      inkCheck.checked = true;
      inkCheck.onchange = () => this.refilter(e);
      inkLabel.prepend(inkCheck);

      const summary = make('p', 'bridgeSummary', '候補は未検出です。スコアは正解確率ではありません。緑の線/円弧を確認して採用してください。');
      summary.className = 'ml-bridge-summary';

      const navRow = make('div', 'bridgeNavRow'); navRow.className = 'ml-bridge-row'; navRow.hidden = true;
      const prevBtn = make('button', 'prevBridgeProposal', '前の候補'); prevBtn.type = 'button'; prevBtn.onclick = () => this.stepFocus(e, -1);
      const nextBtn = make('button', 'nextBridgeProposal', '次の候補'); nextBtn.type = 'button'; nextBtn.onclick = () => this.stepFocus(e, 1);
      const allBtn = make('button', 'acceptAllBridges', '全採用'); allBtn.type = 'button'; allBtn.onclick = () => this.setAll(e, true);
      const noneBtn = make('button', 'rejectAllBridges', '全除外'); noneBtn.type = 'button'; noneBtn.onclick = () => this.setAll(e, false);
      navRow.append(prevBtn, nextBtn, allBtn, noneBtn);

      const actRow = make('div', 'bridgeActRow'); actRow.className = 'ml-bridge-row'; actRow.hidden = true;
      const applyBtn = make('button', 'applyBridgeProposals', '採用候補を反映'); applyBtn.type = 'button'; applyBtn.onclick = () => this.apply(e);
      const clearBtn = make('button', 'clearBridgeProposals', '候補を閉じる'); clearBtn.type = 'button'; clearBtn.onclick = () => { this.reset(e); e.update(); e.draw(); };
      actRow.append(applyBtn, clearBtn);

      panel.append(topRow, inkLabel, summary, navRow, actRow);
      if (window.DraftLayout?.register) {
        const group = make('details', 'tools-mlBridge');
        group.className = 'tool-group';
        group.open = true;
        const sum = make('summary');
        const st = make('span', null, 'AI線切れ候補（ML）');
        st.className = 'section-title';
        sum.append(st);
        const body = make('div');
        body.className = 'tool-body';
        body.append(panel);
        group.append(sum, body);
        DraftLayout.register('mlBridge', group);
      } else {
        const editBody = document.querySelector('#tools-edit .tool-body');
        if (editBody) editBody.append(panel);
      }
      this.update(e);
    },

    active() {
      return !!(this.state && this.state.items.length);
    },

    reset(e, message = null) {
      this.pendingId++;
      this._tileJob = null;
      this.state = null;
      const summary = document.getElementById('bridgeSummary');
      if (summary) {
        summary.textContent = message || '候補は未検出です。全自動変更せず、緑の線/円弧をクリックで確認・切替できます。';
      }
      if (e) this.update(e);
    },

    _buildTiles(doc) {
      const pad = 264;
      const maxCropSide = 8192;
      const maxCropPixels = 12000000;
      const ownW = Math.max(512, Math.min(doc.width, maxCropSide - 2 * pad));
      const cropWMax = Math.min(doc.width, ownW + 2 * pad);
      const ownH = Math.max(512, Math.min(doc.height, Math.floor(maxCropPixels / Math.max(1, cropWMax)) - 2 * pad, maxCropSide - 2 * pad));
      const endpoints = [];
      for (const path of doc.paths || []) {
        for (const s of path.segments || []) {
          if (s.type === 'line') {
            endpoints.push(s.p0, s.p1);
          } else if (s.type === 'arc' && Math.abs(s.extent_deg) < 352) {
            const a0 = s.start_deg * Math.PI / 180, a1 = (s.start_deg + s.extent_deg) * Math.PI / 180;
            endpoints.push(
              [s.center[0] + s.radius * Math.cos(a0), s.center[1] + s.radius * Math.sin(a0)],
              [s.center[0] + s.radius * Math.cos(a1), s.center[1] + s.radius * Math.sin(a1)]
            );
          }
        }
      }
      const tiles = [];
      for (let y0 = 0; y0 < doc.height; y0 += ownH) {
        const y1 = Math.min(doc.height, y0 + ownH);
        for (let x0 = 0; x0 < doc.width; x0 += ownW) {
          const x1 = Math.min(doc.width, x0 + ownW);
          const margin = 48;
          const hasEnd = endpoints.some(p => p[0] >= x0 - margin && p[0] <= x1 + margin && p[1] >= y0 - margin && p[1] <= y1 + margin);
          if (!hasEnd) continue;
          const cropX0 = Math.max(0, x0 - pad);
          const cropY0 = Math.max(0, y0 - pad);
          const cropX1 = Math.min(doc.width, x1 + pad);
          const cropY1 = Math.min(doc.height, y1 + pad);
          tiles.push({ ownBox: [x0, y0, x1, y1], cropX0, cropY0, cropW: cropX1 - cropX0, cropH: cropY1 - cropY0 });
        }
      }
      return tiles;
    },

    _dispatchNextTile(e) {
      const job = this._tileJob;
      if (!job || job.requestId !== this.pendingId || e.doc !== job.doc || e.revision !== job.revision) {
        this._tileJob = null;
        return;
      }
      const status = document.getElementById('status');
      const t = job.tiles[job.index];
      if (status) status.textContent = `ML線切れ候補を解析しています（${job.index + 1}/${job.tiles.length}）…`;
      const canvas = document.createElement('canvas');
      canvas.width = t.cropW;
      canvas.height = t.cropH;
      let grayBuffer;
      try {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = job.paperColor;
        ctx.fillRect(0, 0, t.cropW, t.cropH);
        ctx.translate(-t.cropX0, -t.cropY0);
        DraftRotation.drawBackground(e, ctx);
        const rgba = ctx.getImageData(0, 0, t.cropW, t.cropH).data;
        const gray = new Uint8Array(t.cropW * t.cropH);
        for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
          gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
        }
        grayBuffer = gray.buffer;
      } finally {
        canvas.width = canvas.height = 0;
      }
      window.requestDraftBridgeProposals({
        requestId: job.requestId,
        width: t.cropW,
        height: t.cropH,
        channels: 1,
        pixels: grayBuffer,
        offset: [t.cropX0, t.cropY0],
        ownBox: t.ownBox,
        fullSize: [job.doc.width, job.doc.height],
        model: job.model
      });
    },

    async scan(e) {
      if (e.busy || !e.doc || !e.background) return;
      const requestId = ++this.pendingId;
      this._tileJob = null;
      const revision = e.revision;
      const doc = e.doc;
      e.setBusy(true);
      const status = document.getElementById('status');
      if (status) status.textContent = 'MLモデルと線切れ候補を準備しています…';
      try {
        const model = await ensureModel();
        if (requestId !== this.pendingId || e.doc !== doc || e.revision !== revision) return;
        const needsTiling = doc.width > 20000 || doc.height > 20000 || doc.width * doc.height > 16000000;
        if (needsTiling) {
          const tiles = this._buildTiles(doc);
          if (!tiles.length) {
            this._finalize(e, { candidates: [], arc_candidates: [], truncated: false }, model);
            return;
          }
          this._tileJob = {
            requestId, doc, revision, model, tiles, index: 0,
            paperColor: DraftRotation.paperColor(e),
            candidates: [], arcCandidates: [],
            seenLine: new Set(), seenArc: new Set(),
            truncated: false
          };
          this._dispatchNextTile(e);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = doc.width;
        canvas.height = doc.height;
        let pixels;
        try {
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = DraftRotation.paperColor(e);
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          DraftRotation.drawBackground(e, ctx);
          pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer;
        } finally {
          canvas.width = canvas.height = 0;
        }
        if (status) status.textContent = 'ML線切れ候補（直線＋円弧）を解析しています…';
        window.requestDraftBridgeProposals({
          requestId,
          width: doc.width,
          height: doc.height,
          channels: 4,
          pixels,
          model
        });
      } catch (error) {
        if (requestId === this.pendingId) {
          this._tileJob = null;
          e.setBusy(false);
          if (status) status.textContent = 'エラー: ' + error.message;
        }
      }
    },

    _finalize(e, data, model) {
      e.setBusy(false);
      const status = document.getElementById('status');
      const candidates = data.candidates || [];
      const arcCandidates = data.arc_candidates || [];
      const scores = candidates.length ? predictCommittee(model, candidates.map(c => c.features)) : [];
      this.state = {
        revision: e.revision,
        candidates,
        arcCandidates,
        scores,
        truncated: !!data.truncated,
        localAi: data.localAi || null,
        items: [],
        focus: -1
      };
      this.refilter(e);
      if (status) {
        status.textContent = this.state.items.length
          ? `ML線切れ候補を ${this.state.items.length}件 検出しました。確認後に反映してください。`
          : '条件を満たすML線切れ候補はありませんでした。';
        const local=this.state.localAi;
        if(local?.refined)status.textContent+=` 局所AIで直線候補${local.refined}件を再判定。`;
        if(local?.fallback)status.textContent+=' 残りは元画像による判定です。';
      }
    },

    async _finalizeTiled(e,job) {
      const cancelled=()=>job.requestId!==this.pendingId||e.doc!==job.doc||e.revision!==job.revision;
      const data={candidates:job.candidates,arc_candidates:job.arcCandidates,truncated:job.truncated};
      const local={refined:0,inferredPixels:0,attemptedPixels:0,cacheHits:0,fallback:false};
      try{
        const prep=window.DraftPartialRepair;
        const plan=job.model.version===6?localBridgeRegions(job.doc,job.candidates):{regions:[],totalRegions:0};
        local.regions=plan.regions.length;local.totalRegions=plan.totalRegions;
        if(plan.regions.length&&!prep?.sampleUnderlaysWithLocalAi)local.fallback=true;
        if(plan.regions.length&&prep?.sampleUnderlaysWithLocalAi){
          const result=await prep.sampleUnderlaysWithLocalAi(e,plan.regions.map(r=>r.box),[],{
            cancelled,includeJunction:true,onProgress:(i,n)=>{
              if(!cancelled())document.getElementById('status').textContent=`線切れ候補を局所AIで再判定しています（${i}/${n}）…`;
            }
          });
          if(cancelled()||result.cancelled)return;
          const info=result.aiInfo;
          local.inferredPixels=info?.inferredPixels||0;local.attemptedPixels=info?.attemptedPixels||0;local.cacheHits=info?.cacheHits||0;
          local.fallback=!!info?.fallbackReason||plan.regions.length<plan.totalRegions;
          for(let i=0;i<plan.regions.length;i++){
            const patch=result.underlayPatches?.[i];
            if(!patch){local.fallback=true;continue;}
            for(const index of plan.regions[i].indices){
              const c=job.candidates[index],features=localBridgeFeatures(c,patch);
              if(features){c.features=features;local.refined++;}
              else local.fallback=true;
            }
          }
        }
      }catch(_){local.fallback=true;}
      if(!cancelled())this._finalize(e,{...data,localAi:local},job.model);
    },

    receive(e, data, model) {
      if (data.requestId !== this.pendingId) return;
      const status = document.getElementById('status');
      if (data.error) {
        this._tileJob = null;
        e.setBusy(false);
        if (status) status.textContent = 'エラー: ' + data.error;
        this.update(e);
        return;
      }
      if (this._tileJob && this._tileJob.requestId === data.requestId) {
        const job = this._tileJob;
        for (const c of data.candidates || []) {
          const k = `${c.a.join(':')}|${c.b.join(':')}`;
          if (!job.seenLine.has(k) && job.candidates.length < 4000) {
            job.seenLine.add(k);
            job.candidates.push(c);
          }
        }
        for (const c of data.arc_candidates || []) {
          const k = `${c.a.join(':')}|${c.b.join(':')}`;
          if (!job.seenArc.has(k) && job.arcCandidates.length < 500) {
            job.seenArc.add(k);
            job.arcCandidates.push(c);
          }
        }
        if (data.truncated || job.candidates.length >= 4000) job.truncated = true;
        job.index++;
        if (job.index < job.tiles.length && !job.truncated) {
          try {
            this._dispatchNextTile(e);
          } catch (err) {
            this._tileJob = null;
            e.setBusy(false);
            if (status) status.textContent = 'エラー: ' + err.message;
          }
          return;
        }
        this._tileJob = null;
        void this._finalizeTiled(e,job);
        return;
      }
      this._finalize(e, data, model);
    },

    refilter(e) {
      if (!this.state) return;
      const presetKey = document.getElementById('bridgePreset')?.value || 'balanced';
      const threshold = (PRESETS[presetKey] || PRESETS.balanced).threshold;
      const requireInk = !!document.getElementById('bridgeRequireInk')?.checked;
      this.state.items = chooseBridges(this.state.candidates, this.state.scores, threshold, requireInk, this.state.arcCandidates);
      this.state.focus = this.state.items.length ? 0 : -1;
      this.update(e);
      e.draw();
    },

    setAll(e, accepted) {
      if (!this.state) return;
      for (const item of this.state.items) item.accepted = accepted;
      this.update(e);
      e.draw();
    },

    stepFocus(e, delta) {
      if (!this.state || !this.state.items.length) return;
      const n = this.state.items.length;
      this.state.focus = ((this.state.focus < 0 ? 0 : this.state.focus) + delta + n) % n;
      const item = this.state.items[this.state.focus];
      const cx = (item.p[0] + item.q[0]) / 2, cy = (item.p[1] + item.q[1]) / 2;
      const span = Math.max(60, item.gap_px * 6);
      const scale = Math.max(e.view.scale, Math.min(8, Math.min(e.canvas.width, e.canvas.height) / (span * 2.5)));
      e.view.scale = scale;
      e.view.x = e.canvas.width / 2 - cx * scale;
      e.view.y = e.canvas.height / 2 - cy * scale;
      this.update(e);
      e.draw();
    },

    pick(e, worldPt) {
      if (!this.state || !this.state.items.length || e.comparing) return false;
      const tol = 10 / Math.max(0.05, e.view.scale);
      let best = -1, bestDist = tol;
      for (let i = 0; i < this.state.items.length; i++) {
        const item = this.state.items[i];
        const d = item.kind === 'arc' ? distToArcProposal(worldPt, item) : distToSegment(worldPt, item.p, item.q);
        if (d < bestDist) { bestDist = d; best = i; }
      }
      if (best < 0) return false;
      this.state.items[best].accepted = !this.state.items[best].accepted;
      this.state.focus = best;
      this.update(e);
      e.draw();
      return true;
    },

    apply(e) {
      if (e.busy || !e.doc || !this.state) return;
      const accepted = this.state.items.filter(item => item.accepted);
      if (!accepted.length) return;
      const added = accepted.map(item => ({
        segments: [
          item.kind === 'arc'
            ? { type: 'arc', center: item.center.slice(), radius: item.radius, start_deg: item.start_deg, extent_deg: item.extent_deg }
            : { type: 'line', p0: item.p.slice(), p1: item.q.slice() }
        ],
        closed: false,
        line_style: item.line_style || 'solid'
      }));
      const nextPaths = [...e.doc.paths, ...added];
      this.state = null;
      e.send({
        kind: 'edit',
        action: 'replacePaths',
        paths: nextPaths,
        label: `ML線切れ候補を反映（${accepted.length}件）`,
        selectAdded: true
      });
    },

    update(e) {
      const scanBtn = document.getElementById('scanBridgeProposals');
      if (!scanBtn) return;
      const hasDoc = !!e.doc && !!e.background;
      const items = this.state?.items || [];
      const acceptedCount = items.filter(it => it.accepted).length;
      const arcCount = items.filter(it => it.kind === 'arc').length;
      scanBtn.disabled = e.busy || !hasDoc;
      document.getElementById('bridgePreset').disabled = e.busy;
      document.getElementById('bridgeRequireInk').disabled = e.busy;
      for (const id of ['prevBridgeProposal', 'nextBridgeProposal', 'acceptAllBridges', 'rejectAllBridges']) {
        document.getElementById(id).disabled = e.busy || !items.length;
      }
      const applyBtn = document.getElementById('applyBridgeProposals');
      applyBtn.disabled = e.busy || !acceptedCount;
      applyBtn.textContent = acceptedCount ? `採用候補を反映（${acceptedCount}件）` : '採用候補を反映';
      document.getElementById('clearBridgeProposals').disabled = e.busy || !this.state;
      const navRow = document.getElementById('bridgeNavRow');
      if (navRow) navRow.hidden = !items.length;
      const actRow = document.getElementById('bridgeActRow');
      if (actRow) actRow.hidden = !this.state;

      const summary = document.getElementById('bridgeSummary');
      if (this.state) {
        const focused = this.state.focus >= 0 && items[this.state.focus];
        const kindTag = focused ? (focused.kind === 'arc' ? '円弧' : '直線') : '';
        const focusInfo = focused
          ? ` ／ 注目 #${this.state.focus + 1}[${kindTag}]: スコア ${(focused.score * 100).toFixed(1)}%・隙間 ${focused.gap_px.toFixed(1)}px・${focused.ink_mean >= 0.05 || focused.central_empty < 0.85 ? '線跡あり' : '空白'}・${focused.accepted ? '採用' : '除外'}`
          : '';
        const arcSuffix = arcCount ? `（うち円弧 ${arcCount}件）` : '';
        summary.textContent = items.length
          ? `提案 ${items.length}件${arcSuffix}（採用 ${acceptedCount} / 除外 ${items.length - acceptedCount}）。緑をクリックで切替${this.state.truncated ? '（上限4000候補まで解析）' : ''}${focusInfo}`
          : `基準を満たす候補なし（直線${this.state.candidates.length}＋円弧${(this.state.arcCandidates || []).length}ペア解析済）。基準を「広め」にすると増えます。`;
      }
    },

    draw(e, c) {
      if (!this.state || !this.state.items.length || e.comparing) return;
      const s = e.view.scale;
      c.save();
      for (let i = 0; i < this.state.items.length; i++) {
        const item = this.state.items[i];
        const focused = i === this.state.focus;
        if (focused) {
          c.strokeStyle = 'rgba(245,158,11,0.55)';
          c.lineWidth = 8 / s;
          c.setLineDash([]);
          strokeProposal(c, item);
        }
        c.strokeStyle = item.accepted ? (item.kind === 'arc' ? '#0d9488' : '#16a34a') : '#94a3b8';
        c.lineWidth = (item.accepted ? 3.2 : 1.8) / s;
        c.setLineDash(item.accepted ? [6 / s, 3 / s] : [2 / s, 4 / s]);
        strokeProposal(c, item);
        c.setLineDash([]);
        c.fillStyle = item.accepted ? (item.kind === 'arc' ? '#0f766e' : '#15803d') : '#64748b';
        for (const pt of [item.p, item.q]) {
          c.beginPath();
          c.arc(pt[0], pt[1], (item.accepted ? 3.0 : 2.0) / s, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
    }
  };
})();
