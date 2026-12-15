// Move existing controls into a precision desktop workspace, keeping IDs and handlers intact.
(() => {
  // Moving into a detached layout temporarily removes controls from getElementById.
  const controls=new Map([...document.querySelectorAll('[id]')].map(n=>[n.id,n]));
  const el=id=>document.getElementById(id)||controls.get(id);
  const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
  const iconPaths={
    brand:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h5',
    sidebar:'M4 4h16v16H4z M9 4v16',
    select:'m5 3 14 10-7 1-3 7z',
    drawLine:'M5 19 19 5 M3 17h4v4H3z M17 3h4v4h-4z',
    drawCircle:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M10 12h4 M12 10v4',
    drawArc:'M4 18a8 12 0 0 1 16 0 M2 16h4v4H2z M18 16h4v4h-4z',
    endpoint:'M4 18 17 5 M2 16h4v4H2z M15 3h4v4h-4z M16 15h6 M19 12v6',
    trimLine:'M3 12h6 M15 12h6 M9 8v8 M15 8v8 M10 10l4 4 M14 10l-4 4',
    extend:'M3 12h14 M12 7l5 5-5 5 M20 3v18',
    measure:'m3 15 12-12 6 6-12 12z M8 10l3 3 M12 6l3 3 M4 14l3 3',
    horizontal:'M3 12h18 M3 8v8 M21 8v8',
    vertical:'M12 3v18 M8 3h8 M8 21h8',
    merge:'M3 6h6l3 6h9 M3 18h6l3-6',
    mergeArcs:'M12 3a9 9 0 0 1 9 9 M12 21a9 9 0 0 1-9-9 M8 3h4v4 M12 17v4h4 M9 12h6 M12 9v6',
    mergeEllipse:'M12 5c5 0 9 3.1 9 7s-4 7-9 7-9-3.1-9-7 4-7 9-7z M9 12h6',
    corner:'M5 3v16h16 M9 15h4v4',
    linearize:'M3 18Q12 0 21 18 M3 18h18',
    delete:'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
    undo:'M9 5 4 10l5 5 M4 10h10a6 6 0 0 1 6 6v3',
    redo:'m15 5 5 5-5 5 M20 10H10a6 6 0 0 0-6 6v3',
    saveProject:'M4 3h13l3 3v15H4z M8 3v6h8V3 M8 21v-7h8v7',
    input:'M3 7h7l2 3h9l-3 10H3z M3 7V4h8l2 3',
    edit:'m4 17 10-10 3 3L7 20H4z M14 7l3-3 3 3-3 3',
    repair:'M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1z',
    check:'M9 4h6v3H9z M9 5H5v16h14V5h-4 M8 14l3 3 5-6',
    exportDxf:'M5 3h9l5 5v13H5z M14 3v6h5 M8 17l3-4 2 2 3-4',
    exportPdf:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h6',
    upload:'M12 16V4 M7 9l5-5 5 5 M4 16v4h16v-4',
    restore:'M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5'
  };
  function icon(key){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.65');
    svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    svg.classList.add('ui-icon');
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',iconPaths[key]||iconPaths.select);
    svg.append(path);
    return svg;
  }

  const inputSection=el('input').closest('section'),editSection=el('preview').closest('section');
  const notes=[...document.querySelectorAll('p.note')].map(p=>p.textContent);

  // Compact single-row top header with integrated status pill and clear primary DXF CTA.
  const header=make('header','app-header');
  const toggleSidebar=make('button','sidebar-toggle');
  toggleSidebar.id='toggleSidebar';toggleSidebar.type='button';
  toggleSidebar.setAttribute('aria-expanded','true');
  toggleSidebar.setAttribute('aria-label','作業パネルの開閉');
  toggleSidebar.title='作業パネルを折りたたむ / 表示';
  toggleSidebar.append(icon('sidebar'));

  const brand=make('div','app-brand'),mark=make('span','brand-mark'),brandText=make('div','brand-text'),heading=document.querySelector('h1');
  const caption=make('span','brand-caption','図面トレース・編集');
  caption.append(make('span','author-signature','Makoto Nagata'));
  heading.textContent='Draft to DXF';
  mark.append(icon('brand'));
  brandText.append(heading,caption);
  brand.append(toggleSidebar,mark,brandText);

  // Keep .app-status as the direct parent of #status so session.js attaches progress/cancel/restart cleanly.
  const status=make('div','app-status');
  status.setAttribute('role','status');
  const statusDot=make('span','status-caption','');
  statusDot.setAttribute('aria-hidden','true');
  status.append(statusDot,el('status'));

  const actions=make('div','app-actions');
  for(const id of ['undo','redo','saveProject','exportDxf','exportPdf']){
    el(id).prepend(icon(id));
    actions.append(el(id));
  }
  el('saveProject').lastChild.textContent='この図面を保存';
  el('saveProject').title='下絵と編集内容を保存して、後から作業を再開できます（Ctrl＋S）';
  el('exportDxf').classList.add('primary-action');
  el('exportDxf').title='編集した図面をDXFファイルとして保存';
  el('exportPdf').title='編集した図面をベクターPDFとして保存';
  el('undo').title='直前の図形編集を元に戻す（Ctrl＋Z）。縮尺も共通履歴で戻せます';
  el('redo').title='元に戻した図形編集をやり直す（Ctrl＋Y）';
  header.append(brand,status,actions,el('savedState'));

  const workspace=make('main','workspace'),sidebar=make('aside','tool-panel'),stage=make('div','drawing-stage');
  sidebar.id='workSidebar';toggleSidebar.setAttribute('aria-controls',sidebar.id);
  sidebar.setAttribute('aria-label','変換と編集ツール');
  const nav=make('nav','tool-nav');
  nav.setAttribute('aria-label','作業の切替');
  nav.setAttribute('role','tablist');
  sidebar.append(nav);

  const groups=new Map();
  const panes=new Map();
  let activePane='input';
  let revealedArcRevision=-1;

  const paneFor=key=>{
    if(['input','pages','project','help'].includes(key))return 'input';
    if(['partialRepair','batchRepair','mlBridge'].includes(key))return 'repair';
    if(['check','text','measure','output'].includes(key))return 'check';
    return 'edit';
  };

  function setSidebarCollapsed(collapsed){
    if(collapsed&&sidebar.contains(document.activeElement))toggleSidebar.focus({preventScroll:true});
    sidebar.inert=collapsed;
    workspace.classList.toggle('is-sidebar-collapsed',collapsed);
    toggleSidebar.setAttribute('aria-expanded',String(!collapsed));
    toggleSidebar.title=collapsed?'作業パネルを表示':'作業パネルを折りたたむ';
    requestAnimationFrame(()=>window.draftEditor?.draw());
  }
  toggleSidebar.onclick=()=>setSidebarCollapsed(!workspace.classList.contains('is-sidebar-collapsed'));
  matchMedia('(max-width:850px)').addEventListener('change',event=>{
    if(event.matches&&sidebar.inert)setSidebarCollapsed(false);
  });

  function switchPane(key,focusTab=false){
    if(!panes.has(key))return;
    if(workspace.classList.contains('is-sidebar-collapsed'))setSidebarCollapsed(false);
    const changed=activePane!==key;activePane=key;
    for(const [id,pane] of panes){
      pane.hidden=id!==key;
      const b=nav.querySelector('[data-tool-section="'+id+'"]');
      b.setAttribute('aria-selected',String(id===key));
      b.setAttribute('aria-current',String(id===key));
      b.tabIndex=id===key?0:-1;
      if(focusTab&&id===key)b.focus();
    }
    if(changed)sidebar.scrollTop=0;
  }

  function compactHelp(box){
    const body=box.querySelector('.tool-body');if(!body)return;
    const notes=[...body.querySelectorAll('p.note:not([id])')];
    if(!notes.length)return;
    let detail=body.querySelector(':scope > .inline-help');
    if(!detail){detail=make('details','inline-help');detail.append(make('summary','','使い方'));}
    for(const note of notes)detail.append(note);
    body.append(detail);
  }

  function register(key,box){
    groups.set(key,box);
    box.dataset.panelGroup=key;
    const pane=panes.get(paneFor(key));
    if(box.parentElement!==pane)pane.append(box);
    compactHelp(box);
    refreshPanels(window.draftEditor);
  }

  let lastToolMode='select';
  function refreshPanels(e){
    const selected=!!e?.selected?.size;
    const hasArc=!!(e?.doc&&window.DraftWorkflow?.selectedArc?.(e));
    const arcForced=e&&revealedArcRevision===e.revision&&hasArc;
    const mode=e?.mode||'select';
    const activeToolKey=mode.startsWith('draw')?'draw':mode==='endpoint'?'endpoint':mode==='extend'?'extend':mode==='trimLine'?'cut':null;
    const toolChanged=mode!==lastToolMode;
    lastToolMode=mode;

    for(const [key,box] of groups){
      if(key==='region'){box.hidden=true;continue;}
      if(key==='properties'||key==='productivity'){box.hidden=!selected;continue;}
      if(key==='arc'){box.hidden=!hasArc&&!arcForced;continue;}
      box.hidden=false;
      const isToolGroup=['draw','endpoint','extend','cut'].includes(key);
      if(isToolGroup){
        const active=key===activeToolKey;
        box.classList.toggle('is-active-tool-group',active);
        if(toolChanged){
          if(active)box.open=true;
          else if(activeToolKey)box.open=false;
        }
      }
    }
    if(e){
      const note=el('repairRiskNote');
      if(note)note.hidden=!['maximum','custom'].includes(el('repairStrength').value);
      const emptyHint=el('editSelectionHint');
      if(emptyHint)emptyHint.hidden=selected||!e.doc;
    }
  }

  function reveal(key,focusSummary=false){
    if(key==='region')return;
    const box=groups.get(key);if(!box)return;
    if(key==='arc'&&window.draftEditor)revealedArcRevision=window.draftEditor.revision;
    switchPane(paneFor(key));
    refreshPanels(window.draftEditor);
    if(box.hidden&&key!=='arc')return;
    if(key==='arc')box.hidden=false;
    box.open=true;
    if(innerWidth<=850)box.scrollIntoView({block:'nearest'});
    else sidebar.scrollTop=Math.max(0,box.offsetTop-nav.offsetHeight-4);
    if(focusSummary)box.querySelector('summary')?.focus({preventScroll:true});
  }

  function group(key,title,nodes,{open=false}={}){
    const box=make('details','tool-group');
    box.id='tools-'+key;box.open=open;
    const summary=make('summary','');
    summary.append(make('span','section-title',title));
    box.append(summary);
    const body=make('div','tool-body');
    nodes.forEach(n=>body.append(n));
    box.append(body);
    register(key,box);
    return body;
  }

  for(const [key,label] of [['input','開く'],['edit','編集'],['repair','修復'],['check','点検・出力']]){
    const b=make('button','nav-button');
    b.append(icon(key),make('span','',label));
    b.type='button';b.id='tab-'+key;b.dataset.toolSection=key;
    b.setAttribute('role','tab');b.setAttribute('aria-controls','pane-'+key);
    b.onclick=()=>switchPane(key);
    nav.append(b);
    const pane=make('div','tool-pane');
    pane.id='pane-'+key;pane.setAttribute('role','tabpanel');pane.setAttribute('aria-labelledby',b.id);
    pane.hidden=key!=='input';
    panes.set(key,pane);
    sidebar.append(pane);
  }
  nav.addEventListener('keydown',event=>{
    const keys=[...panes.keys()],i=keys.indexOf(activePane);
    let next;
    if(event.key==='ArrowRight')next=(i+1)%keys.length;
    else if(event.key==='ArrowLeft')next=(i+keys.length-1)%keys.length;
    else if(event.key==='Home')next=0;
    else if(event.key==='End')next=keys.length-1;
    else return;
    event.preventDefault();
    switchPane(keys[next],true);
  });
  switchPane('input');

  const toolbar=id=>el(id).closest('.toolbar');

  // --- Tab 1: 開く (input, pages, project, help) ---
  group('input','図面を開く・変換',[inputSection],{open:true});
  const inputAdvanced=make('details','inline-help input-advanced');
  inputAdvanced.id='inputAdvanced';
  inputAdvanced.append(make('summary','','読込の詳細設定'));
  for(const id of ['textMode','pdfDpi','pdfInputMode'])inputAdvanced.append(el(id).closest('label'));
  inputSection.append(inputAdvanced);
  const project=make('div','project-open');
  project.append(el('openProject').closest('label'));
  el('openProject').closest('label').firstChild.textContent='この図面の編集データを開く';
  group('project','作業を再開・バックアップ',[project,el('backupTools')],{open:true});

  // --- Tab 2: 編集 (properties, arc, productivity, edit, draw, endpoint, extend, cut) ---
  group('arc','円・円弧の数値編集',[el('arcProperties')],{open:false});
  const editSelectionHint=make('p','selection-empty-hint','図面の線をクリック、またはドラッグで選択すると、寸法編集や複写・変形ツールが上部に表示されます。');
  editSelectionHint.id='editSelectionHint';
  group('edit','選択と整列',[editSelectionHint,el('selectionTools'),toolbar('delete'),el('axisTools'),toolbar('linearize')],{open:true});
  el('boxSelection').add(new Option('方向で自動（左→右：内包 / 右→左：交差）','auto'));
  el('selectionTools').querySelector('span').textContent='直線をダブルクリックで延長上の途切れを選択。Altでなぞり追加（Shift併用で解除）。Ctrl＋Shift＋ドラッグで枠除外。重なり順送りはCtrl＋Alt＋クリック。';
  const connectedButton=make('button','','つながり選択');
  connectedButton.id='selectConnected';connectedButton.type='button';connectedButton.disabled=true;
  connectedButton.title='選択した線から端点のつながりをたどります。分岐では停止。図形は変更しません。';
  el('selectionTools').append(connectedButton);
  el('align').hidden=false;
  el('selectionTools').append(el('align'));

  group('draw','作図の設定（直線・円・円弧）',[toolbar('drawLine'),el('drawPrecision'),el('snapTools')],{open:false});
  group('endpoint','端点移動の設定',[toolbar('moveEndpoint')],{open:false});
  group('extend','延長・短縮のガイド',[toolbar('extendTo')],{open:false});
  group('cut','区間削除の設定',[toolbar('trimLine')],{open:false});
  group('region','範囲を再変換・保護',[el('regionTools')],{open:false});
  const retiredRegion=sidebar.querySelector('#tools-region');
  retiredRegion.hidden=true;retiredRegion.inert=true;

  // --- Tab 3: 修復 (partialRepair, batchRepair, mlBridge) ---
  group('partialRepair','部分修復・描き直し',[el('partialRepairTools')],{open:true});

  const repair=make('div','toolbar');
  window.DraftRepairPresets={weak:[8,1,2],normal:[20,3,6],strong:[60,12,18],maximum:[200,50,45]};
  const strengthLabel=make('label','','修復の強さ'),strength=document.createElement('select');
  strength.id='repairStrength';
  for(const [id,label] of [['weak','弱'],['normal','標準'],['strong','強'],['maximum','最強（大きなずれ）'],['custom','カスタム']])strength.add(new Option(label,id));
  strength.value='normal';
  strengthLabel.append(strength);
  const repairButton=make('button','','途切れを一括修復');
  repairButton.id='repairLines';repairButton.type='button';repairButton.disabled=true;
  const repairRisk=make('p','risk-note','大きなずれを許容します。別の線の誤統合に注意し、範囲を絞って結果を確認してください。');
  repairRisk.id='repairRiskNote';repairRisk.hidden=true;
  repair.append(strengthLabel,repairButton,repairRisk,make('p','note','①範囲を囲む、または直線をダブルクリックで延長上の候補を選択 → ②一括修復。選択した直線のみを接続し、交点付近は残します。破線の範囲は避けてください。元に戻す1回で取り消せます。'));
  // Settings inputs harvested by settings.js into the Settings dialog.
  for(const [id,label,value,max] of [['repairGap','一括修復：隙間 px',20,1000],['repairOffset','一括修復：横ずれ px',3,100],['repairAngle','一括修復：角度差 °',6,60]]){
    const l=make('label','',label),n=document.createElement('input');
    n.id=id;n.type='number';n.min='0.01';n.max=String(max);n.step='0.1';n.value=String(value);
    l.append(n);repair.append(l);
  }
  for(const [id,label,value,max] of [['doubleClickGap','線と線の隙間 px',20,1000],['doubleClickWidth','許容幅（横ずれ）px',3,100],['doubleClickAngle','方向の許容角度 °',6,60]]){
    const l=make('label','',label),n=document.createElement('input');
    n.id=id;n.type='number';n.min='0.01';n.max=String(max);n.step='0.1';n.value=String(value);
    l.append(n);repair.append(l);
  }
  const connectLabel=make('label','','つながり選択：隙間 px'),connectGap=document.createElement('input');
  connectGap.id='connectedGap';connectGap.type='number';connectGap.min='0';connectGap.max='100';connectGap.step='0.1';connectGap.value='3';
  connectLabel.append(connectGap);repair.append(connectLabel);
  const batchRepairBody=group('batchRepair','途切れを一括修復（選択線）',[repair],{open:true});
  const batchSettingsRow=make('div','toolbar settings-link'),batchSettingsBtn=make('button','','一括修復・ダブルクリック選択の設定');
  batchSettingsBtn.type='button';batchSettingsBtn.onclick=()=>window.DraftSettings?.open('editing');
  batchSettingsRow.append(batchSettingsBtn);batchRepairBody.append(batchSettingsRow);

  // --- Tab 4: 点検・出力 (check, measure, text [registered by text-tools.js], output) ---
  // Reorder #tools-check so Scan button is right at the top; tuck post-scan controls cleanly inside #inspectionResults.
  const inspectionPanel=el('inspectionPanel'),gapControls=el('gapControls'),inspectionAdvanced=el('inspectionAdvanced');
  const cadScan=make('button','','穴列・交差部の復元案');
  cadScan.type='button';cadScan.id='scanCadReview';cadScan.disabled=true;
  cadScan.title='原図と照合して、欠けた円と太い交差部の整理案を表示します。図面は変更しません。';
  el('scanCandidates').after(cadScan);
  const localScan=make('button','','範囲を囲んで主線・枝を点検');
  localScan.id='scanLocalCad';localScan.type='button';localScan.disabled=true;
  localScan.title='図面上をドラッグして、途切れた主線と太線の枝を原図と照合します。';
  cadScan.after(localScan);
  el('mode').add(new Option('範囲点検','cadScope'));
  const filterLabel=el('candidateFilter').closest('label');
  const filterRow=make('div','toolbar inspection-filter-row');
  filterRow.append(filterLabel);
  const candidateActions=make('div','toolbar candidate-fix-actions');
  candidateActions.append(el('moveGapEndpoint'),el('trimOverlap'),el('editCandidateArc'));
  const inspectionResults=make('div','inspection-results');
  inspectionResults.id='inspectionResults';inspectionResults.hidden=true;
  const batchBar=el('selectCandidateBatch').closest('.toolbar');
  for(const n of [filterRow,batchBar,el('candidateBatchHint'),candidateActions])n.classList.add('standard-inspection');
  const navBar=el('previousCandidate').closest('.toolbar');
  inspectionResults.append(filterRow,batchBar,el('candidateBatchHint'),el('candidateList'),navBar,el('candidateDetail'),candidateActions);
  const applyCad=make('button','','この復元案を適用');
  applyCad.id='applyCadProposal';applyCad.type='button';applyCad.hidden=true;applyCad.disabled=true;
  inspectionResults.append(applyCad);
  el('candidateSummary').after(inspectionResults);
  const advNote=inspectionAdvanced.querySelector(':scope > span');
  if(advNote){const p=make('p','note',advNote.textContent);advNote.remove();inspectionPanel.append(p);}
  group('check','気になる線を点検',[el('diffInspectPanel'),inspectionPanel,gapControls,inspectionAdvanced],{open:true});
  group('measure','距離測定・実寸合わせ',[toolbar('measureMode'),toolbar('applyScale'),el('verifyScaleRow')],{open:false});
  group('output','PDF・DXFの出力設定',[toolbar('dpi')],{open:true});

  // Help in tab 1 (開く)
  const help=make('details','tool-group');help.id='tools-help';
  help.append(make('summary','','使い方・変換情報'));
  const helpBody=make('div','tool-body');
  helpBody.append(make('p','note','ショートカットは上部の「設定」で確認・変更できます。入力欄の編集中はツールを切り替えません。Ctrlを含む保存キーは入力欄からも編集データを保存します。'));
  helpBody.append(make('p','note','右ドラッグ、ホイール押し込み、Shift＋ドラッグ、またはスペース＋ドラッグで一時的に移動。Escは作成途中の点を中止、もう一度で選択モードへ戻ります。修正は即反映され、「元に戻す」で取り消せます。'));
  helpBody.append(make('p','note','選択モードで直線をダブルクリックすると、同じ方向・線種の途切れた直線を両側にたどって選択します。隙間・許容幅・角度差は「設定 → ダブルクリック選択」で変更・自動保存。Ctrl併用で今の選択へ追加します。'));
  helpBody.append(make('p','note','選択モードでAltを押しながらなぞると線・円弧を追加選択します。重なった要素はCtrl＋Alt＋クリックで順送り。「延長/短縮」は動かす側の端点、相手の線の順にクリックし、接触位置まで長さを変更します。'));
  for(const text of notes)helpBody.append(make('p','note',text));
  helpBody.append(el('summary').closest('details'),el('log').closest('details'));
  help.append(helpBody);
  register('help',help);

  // Keep repeated action sources in DOM for shortcuts, with one visible entry.
  for(const id of ['horizontal','vertical','merge','align','mergeArcs','mergeEllipse','corner','linearize','delete','drawLine','drawCircle','drawArc','moveEndpoint','extendTo','trimLine','measureMode'])el(id).hidden=true;
  el('align').hidden=false;
  const editHelp=make('details','inline-help');
  editHelp.append(make('summary','','選択・修正の使い方'));
  for(const node of [el('selectionTools').querySelector('span'),el('axisTools').querySelector('span'),toolbar('linearize').querySelector('span')])if(node)editHelp.append(node);
  groups.get('edit').querySelector('.tool-body').append(editHelp);
  for(const id of ['delete','linearize','horizontal'])toolbar(id).hidden=true;

  // Line style controls inside the mode strip.
  const styleTools=make('div','line-style-tools'),styleLabel=make('label','','線種'),styleSelect=document.createElement('select');
  styleSelect.id='lineStyle';
  styleTools.setAttribute('role','group');styleTools.setAttribute('aria-label','線種変更');
  styleTools.title='選択した直線・円・円弧・楕円の線種を変更します。新しく描く線にも選んだ線種を使用します。';
  for(const [value,label] of [['solid','実線 · 紫'],['dashed','破線 · 緑'],['dashdot','一点鎖線 · 橙']])styleSelect.add(new Option(label,value));
  styleLabel.append(styleSelect);
  const applyStyle=make('button','','適用');
  applyStyle.id='applyLineStyle';applyStyle.type='button';
  applyStyle.title='選択した線の線種を変更（元に戻すで取り消し）';applyStyle.disabled=true;
  const styleState=make('span','','');styleState.id='selectedLineStyle';styleState.setAttribute('aria-live','polite');
  styleTools.append(styleLabel,applyStyle,styleState);

  // CAD Mode Strip (exact 8 CAD direct manipulation buttons preserved!)
  const toolStrip=make('div','mode-strip');
  toolStrip.setAttribute('role','toolbar');toolStrip.setAttribute('aria-label','図面の操作');
  const proxies=[];
  const modes=[
    ['select','選択','V'],['drawLine','直線','L'],['drawCircle','円','C'],['drawArc','円弧','A'],
    ['endpoint','端点','E'],['extend','延長/短縮',''],['trimLine','区間削除','T'],['measure','測定','M']
  ];
  for(const [mode,label,key] of modes){
    const b=make('button','mode-button',label);
    b.type='button';b.id='tool-'+mode;b.dataset.mode=mode;
    b.title=label+(key?'（'+key+'）':'');
    if(key)b.setAttribute('aria-keyshortcuts',key);
    b.prepend(icon(mode));
    b.onclick=()=>{
      const e=window.draftEditor;if(!e||e.busy||!e.doc)return;
      const source={endpoint:'moveEndpoint',extend:'extendTo',measure:'measureMode'}[mode]||mode;
      if(el(source))el(source).click();else e.setMode(mode);
      e.canvas.focus({preventScroll:true});
    };
    toolStrip.append(b);
  }
  toolStrip.append(styleTools);

  // Floating glass view toolbar HUD mounted inside .canvas-wrap.
  const view=el('mode').closest('.toolbar');
  view.classList.add('view-toolbar');
  el('mode').closest('label').classList.add('mode-picker','sr-only');
  const fitSelected=make('button','','選択拡大');
  fitSelected.id='fitSelected';fitSelected.type='button';
  fitSelected.title='選択した線を画面いっぱいに表示（Shift＋F）';
  fitSelected.onclick=()=>window.draftEditor?.fitSelection();
  el('fit').textContent='全体';
  el('fit').title='図面全体を表示（F）';
  el('fit').after(fitSelected);
  const overlayLabel=make('label','hud-check'),overlayCheck=document.createElement('input');
  overlayCheck.id='overlayBaseline';overlayCheck.type='checkbox';
  overlayCheck.onchange=()=>{if(window.draftEditor){window.draftEditor.overlayBaseline=overlayCheck.checked;window.draftEditor.draw();}};
  overlayLabel.append(overlayCheck,'重ね表示');
  overlayLabel.title='修正前の線をうっすら重ねて表示';
  el('opacity').closest('label').after(overlayLabel);
  el('zoomLevel').title='画面上の表示倍率です。DXFの実寸縮尺や出力サイズは変わりません。';
  el('dpi').closest('label').firstChild.textContent='用紙換算DPI';
  el('dpi').closest('label').title='画像のpxを用紙上のmmへ換算します。PDFの用紙サイズと、実寸未設定時のDXFサイズに使用します。線の精度を上げる設定ではありません。';
  const rotations=make('span','rotation-buttons');
  rotations.append(el('rotateCCW'),el('rotateCW'),el('levelDrawing'));
  view.append(rotations);
  el('rotateCCW').textContent='左90°';el('rotateCW').textContent='右90°';

  // Quick-actions strip (8 CAD precision editing actions preserved!)
  const quick=make('div','quick-actions');
  quick.setAttribute('role','toolbar');quick.setAttribute('aria-label','選択した線の修正');
  const selectionInfo=make('span','selection-info','線を選ぶと修正できます');
  selectionInfo.id='selectionInfo';quick.append(selectionInfo);
  for(const [id,label,tip] of [
    ['horizontal','水平','直線の中心と長さを保って水平に。接続先は動かしません'],
    ['vertical','垂直','直線の中心と長さを保って垂直に。接続先は動かしません'],
    ['merge','統合','円弧は両端を結ぶ直線へ変えてから、選択した線を1本に統合。許容ずれは「設定」で変更。一周の円は対象外'],
    ['mergeArcs','円・円弧統合','選択した線と円弧から円周を復元。許容ずれの数値制限は使いません。3/4周以上なら閉じた円に補完'],
    ['mergeEllipse','楕円統合','選択した直線・円弧から1つの楕円を復元。内側の線は含めず、全周に近い輪郭を選択'],
    ['corner','角を作る','残したい側をCtrl＋クリックで2本選択し、交点でつなぐ'],
    ['linearize','直線化','選択した円弧を直線に変更。一周の円は対象外'],
    ['delete','削除','選択した線を削除']
  ]){
    const b=make('button',id==='delete'?'danger-action':'',label);
    b.type='button';b.id='quick-'+id;b.title=tip;
    b.onclick=()=>{el(id).click();window.draftEditor?.canvas.focus({preventScroll:true});};
    quick.append(b);
    proxies.push([b,id,tip]);
    b.prepend(icon(id));
  }

  // Canvas wrapper with empty drop-zone onboarding + active drag overlay + floating view HUD.
  const canvas=el('preview');
  const canvasWrap=make('div','canvas-wrap');
  canvasWrap.id='canvasWrap';

  const emptyZone=make('div','empty-dropzone');
  emptyZone.id='emptyDropZone';
  const emptyCard=make('div','empty-card');
  const emptyIcon=make('div','empty-icon');emptyIcon.append(icon('upload'));
  const emptyTitle=make('h2','empty-title','図面をドロップ');
  const emptyDesc=make('p','empty-desc','図面ファイルと図面タイプを選んでから「変換」を押してください。');
  const formatChips=make('div','empty-formats');
  for(const fmt of ['PDF','PNG','JPEG','TIFF','.d2d.json','.d2dw.json'])formatChips.append(make('span','format-chip',fmt));
  const emptyActions=make('div','empty-actions');
  const emptyOpenBtn=make('button','empty-primary-btn','図面ファイルを選択');
  emptyOpenBtn.id='emptyOpenFile';emptyOpenBtn.type='button';
  emptyOpenBtn.prepend(icon('input'));
  emptyOpenBtn.onclick=()=>{if(!el('input').disabled)el('input').click();};
  const emptyProjBtn=make('button','empty-secondary-btn','編集データを開く');
  emptyProjBtn.id='emptyOpenProject';emptyProjBtn.type='button';
  emptyProjBtn.onclick=()=>{if(!el('openProject').disabled)el('openProject').click();};
  emptyActions.append(emptyOpenBtn,emptyProjBtn);

  const emptyModeRow=make('div','empty-mode-row');
  const emptyTypeWrap=make('div','empty-mode-field');
  emptyTypeWrap.append(make('span','empty-mode-heading','図面タイプ'));
  const emptyTypeButtons=make('div','drawing-mode-group');
  emptyTypeButtons.id='emptyDrawingModeButtons';
  emptyTypeButtons.setAttribute('role','group');
  emptyTypeButtons.setAttribute('aria-label','図面タイプ');
  const drawingModeSpecs=[
    ['standard','標準','CAD印刷・きれいなPDF図面向け（高精度AI変換）'],
    ['handdrawn','手書き・古い図面','手書き・コピー劣化・古いスキャン図面向け（専用AIモデル＋400dpi高精細読込）']
  ];
  for(const [val,label,tip] of drawingModeSpecs){
    const b=make('button','drawing-mode-btn',label);
    b.type='button';b.id='emptyDrawingMode-'+val;b.dataset.drawingMode=val;b.title=tip;
    emptyTypeButtons.append(b);
  }
  emptyTypeWrap.append(emptyTypeButtons);
  emptyModeRow.append(emptyTypeWrap,make('span','empty-privacy','高精度AI変換・完全オフライン処理'));

  const emptyConversion=make('div','empty-conversion');
  emptyConversion.hidden=true;
  const emptyFileName=make('span','empty-filename');
  emptyFileName.id='emptyFileName';emptyFileName.setAttribute('aria-live','polite');
  const emptyConvertBtn=make('button','empty-primary-btn','変換');
  emptyConvertBtn.id='emptyConvert';emptyConvertBtn.type='button';emptyConvertBtn.disabled=true;
  emptyConvertBtn.setAttribute('aria-describedby',emptyFileName.id);
  emptyConvertBtn.onclick=()=>el('convert').click();
  emptyConversion.append(emptyFileName,emptyConvertBtn);

  const allDrawingModeButtons=()=>[...document.querySelectorAll('.drawing-mode-btn[data-drawing-mode]')];
  function syncDrawingModeButtons(disabled){
    const src=el('drawingMode');if(!src)return;
    const val=src.value==='handdrawn'?'handdrawn':'standard';
    const isDisabled=typeof disabled==='boolean'?disabled:!!src.disabled;
    for(const b of allDrawingModeButtons()){
      const active=b.dataset.drawingMode===val;
      b.classList.toggle('is-active',active);
      b.setAttribute('aria-pressed',String(active));
      b.disabled=isDisabled;
    }
  }
  function setDrawingMode(val){
    const src=el('drawingMode');if(!src||src.disabled)return;
    const next=val==='handdrawn'?'handdrawn':'standard';
    if(src.value!==next){
      src.value=next;
      src.dispatchEvent(new Event('change',{bubbles:true}));
    }else{
      syncDrawingModeButtons();
    }
  }
  for(const container of [el('drawingModeButtons'),emptyTypeButtons]){
    if(!container)continue;
    container.addEventListener('click',event=>{
      const btn=event.target.closest('button[data-drawing-mode]');
      if(btn&&!btn.disabled)setDrawingMode(btn.dataset.drawingMode);
    });
  }
  el('drawingMode').addEventListener('change',()=>syncDrawingModeButtons());
  syncDrawingModeButtons(false);

  const emptyRestoreBtn=make('button','empty-restore-btn','前回の自動バックアップから再開');
  emptyRestoreBtn.id='emptyRestoreBackup';emptyRestoreBtn.type='button';emptyRestoreBtn.hidden=true;
  emptyRestoreBtn.prepend(icon('restore'));
  emptyRestoreBtn.onclick=()=>{if(!el('restoreBackup').disabled)el('restoreBackup').click();};

  emptyCard.append(emptyIcon,emptyTitle,emptyDesc,formatChips,emptyActions,emptyModeRow,emptyConversion,emptyRestoreBtn);
  emptyZone.append(emptyCard);

  const dropOverlay=make('div','drop-overlay');
  dropOverlay.id='dropOverlay';dropOverlay.hidden=true;
  const dropInner=make('div','drop-overlay-inner');
  dropInner.append(icon('upload'),make('strong','','ここにドロップして開く'),make('span','','PDF / PNG / JPEG / TIFF / .d2d.json / .d2dw.json'));
  dropOverlay.append(dropInner);

  canvasWrap.append(canvas,emptyZone,view,dropOverlay);

  // Compact bottom 2-row status strip: Row 1 = Stage guide (instruction + snap controls), Row 2 = Document footer.
  const stageGuide=make('div','stage-guide');
  stageGuide.id='stageGuide';
  const instruction=make('div','active-instruction');
  instruction.id='activeInstruction';instruction.setAttribute('aria-live','polite');
  const modeBadge=make('span','mode-badge');modeBadge.id='activeMode';
  const hint=make('span','instruction-text');hint.id='instructionText';
  instruction.append(modeBadge,hint);
  stageGuide.append(instruction);

  const footer=make('div','drawing-footer');
  const name=make('span','document-name');name.id='documentName';
  el('selection').classList.add('sr-only');
  const drawingScale=make('button','drawing-scale'),scaleText=make('span','');
  drawingScale.id='drawingScale';drawingScale.type='button';
  drawingScale.append(icon('measure'),scaleText);
  drawingScale.onclick=()=>reveal('measure');
  footer.append(name,el('selection'),el('elementCount'),drawingScale,el('compareBefore'),el('comparisonState'));

  const previewBar=el('previewActions');previewBar.classList.add('preview-actions');
  for(const box of groups.values())compactHelp(box);
  stage.append(toolStrip,quick,previewBar,canvasWrap,stageGuide,footer);
  workspace.append(sidebar,stage);
  editSection.remove();
  document.querySelectorAll('body > p.note').forEach(p=>p.remove());
  document.body.prepend(header,workspace);

  window.DraftLayout={
    reveal,
    register,
    refreshPanels,
    switchPane,
    setSidebarCollapsed,
    updateDrag(e){
      const moving=e.drag?.move?.started;
      canvas.classList.toggle('is-moving',!!moving);
      if(moving){
        const mm=DraftWorkflow.scale(e),[dx,dy]=e.drag.move.delta;
        const snapNote=e.moveSnap?` [${e.moveSnap.kind}]`:'';
        modeBadge.textContent='線の移動';
        hint.textContent=`横 ${(dx*mm).toFixed(2)} mm / 縦 ${(-dy*mm).toFixed(2)} mm（${e.calibration?'実寸':'用紙上'}、右・上が正）${snapNote} / Shiftで水平・垂直 / 離すと反映 / Escで中止`;
        hint.title=hint.textContent;
      }
    },
    update(e){
      const mode=e.mode;
      const hasDoc=!!e.doc;
      emptyZone.hidden=hasDoc;
      view.hidden=!hasDoc;
      emptyOpenBtn.disabled=e.busy||!window.probeState?.ready;
      emptyProjBtn.disabled=e.busy;
      const pickedName=!hasDoc?(el('input').files[0]?.name||''):'';
      emptyConversion.hidden=!pickedName;
      if(emptyFileName.textContent!==pickedName){emptyFileName.textContent=pickedName;emptyFileName.title=pickedName;}
      emptyConvertBtn.disabled=!pickedName||e.busy||!window.probeState?.ready;
      emptyConvertBtn.textContent=e.busy?'変換中…':'変換';
      emptyOpenBtn.classList.toggle('empty-primary-btn',!pickedName);
      emptyOpenBtn.classList.toggle('empty-secondary-btn',!!pickedName);
      syncDrawingModeButtons(e.busy||!window.probeState?.ready);
      const restoreBtn=el('restoreBackup');
      if(restoreBtn){
        const canRestore=!restoreBtn.disabled&&!e.busy;
        emptyRestoreBtn.hidden=!canRestore;
        if(canRestore&&window.DraftBackup?.latest?.project?.name){
          emptyRestoreBtn.lastChild.textContent=`前回の作業を再開（${window.DraftBackup.latest.project.name}）`;
        }
      }

      for(const [value,label] of modes){
        const b=el('tool-'+value),active=value===mode;
        b.disabled=e.busy||!hasDoc;
        b.classList.toggle('active-tool',active);
        b.setAttribute('aria-pressed',String(active));
        if(active)modeBadge.textContent=label;
      }
      for(const id of ['drawLine','drawCircle','drawArc','moveEndpoint','extendTo','trimLine','measureMode']){
        const active=({moveEndpoint:'endpoint',extendTo:'extend',measureMode:'measure'}[id]||id)===mode;
        el(id).classList.toggle('active-tool',active);
        el(id).setAttribute('aria-pressed',String(active));
      }
      fitSelected.disabled=e.busy||!e.selected.size;
      for(const id of ['zoomIn','zoomOut','fit','showOriginal','opacity','overlayBaseline'])if(el(id))el(id).disabled=!hasDoc;
      canvas.dataset.mode=mode;
      canvas.classList.toggle('is-panning',!!e.drag?.pan||!!e.spacePan);

      const refs=[...e.selected];let lines=0,arcs=0,ellipses=0;
      if(hasDoc)for(const ref of refs){
        const [pi,si]=ref.split(':').map(Number);
        const s=e.doc.paths[pi]?.segments[si];
        if(s?.type==='line')lines++;else if(s?.type==='arc')arcs++;else if(s?.type==='ellipse')ellipses++;
      }
      for(const [b,id,tip] of proxies){
        const needsLines=['horizontal','vertical','corner'].includes(id);
        b.disabled=el(id).disabled||(needsLines&&(arcs>0||ellipses>0));
        const key=window.DraftSettings?.key(id),suffix=key?'（'+key+'）':'';
        b.title=(b.disabled?(e.busy?'現在は編集できません。':ellipses&&id!=='delete'?'選択に楕円が含まれています。':needsLines&&arcs?'直線だけを選択してください。':id==='corner'?'直線を2本選択してください。':id==='mergeArcs'?'円周の線・円弧を2つ以上選択してください。':id==='mergeEllipse'?'輪郭の直線を5本以上、円弧を含むなら3要素以上選択してください。':id==='linearize'?'円弧を選択してください。':'線を選択してください。')+' '+tip:tip)+suffix;
      }
      const cycleNote=e.cyclePick?.total>1?` · 重なり ${e.cyclePick.index}/${e.cyclePick.total}`:'';
      selectionInfo.textContent=refs.length?`${refs.length}個選択 · 直線${lines} / 円弧${arcs}${ellipses?' / 楕円'+ellipses:''}${cycleNote}`:'線を選ぶと修正できます';
      if(mode==='partialRepair')modeBadge.textContent='部分修復';
      if(mode==='drawTrace')modeBadge.textContent='下絵から直線';
      const source=mode==='partialRepair'?'partialRepairHint':mode==='endpoint'?'endpointHint':mode==='extend'?'extendHint':mode==='trimLine'?'cutHint':mode.startsWith('draw')?'drawHint':mode==='measure'?'measureResult':null;
      const undoKey=window.DraftSettings?.key('undo');
      hint.textContent=source?el(source).textContent:'Altでなぞり選択 / ドラッグで吸着移動（Shiftで直交） / Ctrlで追加 / Ctrl＋Altで重なり順送り / '+(undoKey?undoKey+'で元に戻す':'元に戻すで取消');
      if(mode==='cadScope'){
        modeBadge.textContent='範囲点検';
        hint.textContent='点検する場所をドラッグで囲む / Escで中止';
      }
      if(e.altPainting&&mode==='select'){
        modeBadge.textContent=e.altSubtract?'なぞり解除':'なぞり選択';
        hint.textContent=e.altSubtract?'Alt＋Shiftを押したまま線をなぞると選択解除 / 離すと終了':'Altを押したまま線をなぞると追加選択 / Shift併用で解除 / 離すと終了';
      }
      if(e.comparing){
        modeBadge.textContent='比較';
        hint.textContent=`${e.baselineLabel}の形状を表示中（閲覧のみ）。下の「編集後に戻る」またはEscで編集を再開。`;
      }
      if(e.processing){
        modeBadge.textContent='処理中';
        hint.textContent='処理が終わるまでお待ちください。';
      }
      hint.title=hint.textContent;
      name.textContent=hasDoc?e.name:'図面を開いてください';
      name.title=name.textContent;
      drawingScale.disabled=!hasDoc;
      const dpi=Number(el('dpi').value),cal=e.calibration,validDpi=Number.isFinite(dpi)&&dpi>=1&&dpi<=9600;
      scaleText.textContent=cal?'DXF：実寸設定済み':validDpi?'DXF：用紙寸法':'DXF：DPIを確認';
      drawingScale.dataset.calibrated=String(!!cal);
      drawingScale.dataset.invalid=String(!cal&&!validDpi);
      drawingScale.title=cal?`DXFは指定した実寸で出力します（1 px = ${cal.mmPerPixel.toPrecision(7)} mm）。クリックして既知寸法で再確認。PDFは用紙換算DPIによる用紙サイズです。`:validDpi?'実寸は未設定です。DXFは用紙上のmmで出力します。クリックして既知寸法から実寸を合わせられます。':'用紙換算DPIを1〜9600の数値で指定してください。';
      el('savedState').classList.toggle('is-dirty',!!e.dirty);
      el('savedState').title=e.dirty?'作業に未保存の変更があります。編集データを保存してください。':e.saveRequested?'保存操作を行いました。ブラウザからファイルの保存完了は確認できないため、ダウンロード先を確認してください。':'図面の読込後に変更はありません。';
      quick.classList.toggle('has-selection',refs.length>0);
      const statusText=el('status').textContent||'';
      el('status').title=statusText;
      status.dataset.state=e.processing?'busy':statusText.startsWith('エラー')?'error':'ready';
      stage.setAttribute('aria-busy',String(!!e.processing));
      refreshPanels(e);
      this.updateDrag(e);
    }
  };

  const observer=new MutationObserver(()=>{if(window.draftEditor)DraftLayout.update(window.draftEditor);});
  for(const id of ['drawHint','endpointHint','extendHint','cutHint','measureResult','regionHint','partialRepairHint','status'])observer.observe(el(id),{childList:true,characterData:true,subtree:true});
})();
