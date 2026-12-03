(() => {
  'use strict';

  const EVAL_STORAGE_KEY = 'childcenter_eval_2026_state_v1';
  const ORG_STORAGE_KEY = 'welfarego.childcenter.org.v1';
  const FONT_STORAGE_KEY = 'welfarego.daycare.font.v1';
  const THEME_STORAGE_KEY = 'welfarego.daycare.theme.v1';
  const RATIO_STORAGE_KEY = 'welfarego.childcenter.ratio.v1';
  const RECORD_STORAGE_KEY = 'welfarego.childcenter.records.v1';
  const MEALS_STORAGE_KEY = 'welfarego.childcenter.meals.v1';
  const SHUTTLE_STORAGE_KEY = 'welfarego.childcenter.shuttle.v1';

  const DOMAINS = [
    { code: '01', name: '아동권리', max: 15, color: '#0f766e' },
    { code: '02', name: '프로그램', max: 30, color: '#0284c7' },
    { code: '03', name: '개별아동지원', max: 30, color: '#15803d' },
    { code: '04', name: '운영 기반', max: 25, color: '#d9770a' },
  ];

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtNum(n) {
    return String(Math.round(n * 100) / 100);
  }

  function fmtWon(n) {
    return Math.round(n).toLocaleString('ko-KR') + '원';
  }

  function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(window.__govToastTimer);
    window.__govToastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return fallback;
  }

  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  function readSavedOrgSuffix() {
    const saved = readJson(ORG_STORAGE_KEY, {});
    const qs = new URLSearchParams();
    if (saved.org && String(saved.org).trim()) qs.set('org', String(saved.org).trim());
    if (saved.code && String(saved.code).trim()) qs.set('code', String(saved.code).trim());
    return qs.toString() ? `?${qs.toString()}` : '';
  }

  function applySavedOrgToStaticLinks(scope) {
    const suffix = readSavedOrgSuffix();
    if (!suffix) return;
    (scope || document).querySelectorAll('a[href^="/childcenter/forms/"]').forEach(a => {
      if (a.classList.contains('cc-form-dl') || a.id === 'ccBundleZipBtn') return;
      const raw = a.getAttribute('href') || '';
      const base = raw.split('?')[0];
      if (base === '/childcenter/forms/bundle.zip' || /\.(hwpx|docx|xlsx)$/.test(base) || /\/print$/.test(base)) {
        a.setAttribute('href', base + suffix);
      }
    });
  }

  function centerActiveSubtab(navEl) {
    const subtabs = navEl || document.querySelector('.gov-subtabs');
    const active = subtabs?.querySelector('.gov-subtab-btn.active');
    if (subtabs && active) {
      subtabs.scrollLeft = Math.max(0, active.offsetLeft - (subtabs.clientWidth - active.offsetWidth) / 2);
    }
  }

  function evalCriterionResult(ind, crit, scores) {
    const optIdx = scores[`${ind.id}_${crit.no}`] ?? 0;
    const opt = crit.options[optIdx] || crit.options[0];
    return { score: opt.score, optIdx };
  }

  function computeEvalSummary(indicators, scores, docChecks, abuseFlag = false) {
    let totalObtained = 0;
    let totalMax = 0;
    const domainStats = {};
    DOMAINS.forEach(d => {
      domainStats[d.name] = { obtained: 0, validMax: 0, pct: 0, indTotal: 0, indReady: 0 };
    });

    let totalDocs = 0;
    let checkedDocs = 0;
    let readyIndicators = 0;

    indicators.forEach(ind => {
      const ds = domainStats[ind.domain];
      if (ds) ds.indTotal++;
      ind.criteria.forEach(c => {
        const res = evalCriterionResult(ind, c, scores);
        totalObtained = Math.round((totalObtained + res.score) * 100) / 100;
        totalMax = Math.round((totalMax + c.maxScore) * 100) / 100;
        if (ds) {
          ds.obtained = Math.round((ds.obtained + res.score) * 100) / 100;
          ds.validMax = Math.round((ds.validMax + c.maxScore) * 100) / 100;
        }
      });
      const dCount = ind.docs ? ind.docs.length : (ind.docsCount || 0);
      let indChecked = 0;
      for (let i = 0; i < dCount; i++) {
        totalDocs++;
        if (docChecks[`${ind.id}_${i}`]) {
          checkedDocs++;
          indChecked++;
        }
      }
      if (dCount > 0 && indChecked === dCount) {
        readyIndicators++;
        if (ds) ds.indReady++;
      }
    });

    DOMAINS.forEach(d => {
      const st = domainStats[d.name];
      st.pct = st.validMax > 0 ? (st.obtained / st.validMax) * 100 : 100;
    });

    let statusCode = 'A';
    let statusShort = '통과';
    let statusLabel = '통과 (70점 이상)';
    if (abuseFlag) {
      statusCode = 'E';
      statusShort = '수시평가';
      statusLabel = '아동학대 확정 · 즉시 수시평가';
    } else if (totalObtained >= 70) {
      statusCode = 'A';
      statusShort = '통과';
      statusLabel = '통과 (70점 이상)';
    } else if (totalObtained >= 60) {
      statusCode = 'C';
      statusShort = '컨설팅 의무';
      statusLabel = '통과 (컨설팅 의무 · 60~69점)';
    } else {
      statusCode = 'E';
      statusShort = '미통과';
      statusLabel = '미통과 (60점 미만 · 재평가)';
    }

    const docPct = totalDocs > 0 ? Math.round((checkedDocs / totalDocs) * 100) : 0;
    return {
      totalObtained,
      totalMax,
      domainStats,
      statusCode,
      statusShort,
      statusLabel,
      totalDocs,
      checkedDocs,
      docPct,
      readyIndicators,
    };
  }

  function paintHeaderStatus(ev) {
    const scoreEl = document.getElementById('hdrScore');
    const gradeEl = document.getElementById('hdrGradeBadge');
    const checkEl = document.getElementById('hdrCheckProgress');
    if (scoreEl) scoreEl.textContent = ev.totalObtained.toFixed(1);
    if (gradeEl) {
      gradeEl.textContent = ev.statusShort;
      gradeEl.className = `grade-badge grade-${ev.statusCode}`;
    }
    if (checkEl) checkEl.textContent = `${ev.docPct}% (${ev.checkedDocs}/${ev.totalDocs})`;
  }

  /* =========================================================
     0. GLOBAL CHROME (Drawer · Theme · Font · Home Widgets)
     ========================================================= */
  function initDrawer() {
    const drawer = document.getElementById('drawer');
    const openBtn = document.getElementById('btnMenu');
    if (!drawer || !openBtn) return;
    const closeBtn = document.getElementById('btnMenuClose');

    function setOpen(open, restoreFocus = true) {
      drawer.hidden = !open;
      openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      document.body.classList.toggle('drawer-open', open);
      if (open) closeBtn?.focus();
      else if (restoreFocus) openBtn.focus();
    }

    function showPanel(key) {
      drawer.querySelectorAll('[data-dmenu]').forEach(b => b.classList.toggle('is-on', b.getAttribute('data-dmenu') === key));
      drawer.querySelectorAll('[data-dpanel]').forEach(p => { p.hidden = p.getAttribute('data-dpanel') !== key; });
    }

    openBtn.addEventListener('click', () => setOpen(true));
    closeBtn?.addEventListener('click', () => setOpen(false));
    drawer.querySelectorAll('[data-dmenu]').forEach(b => b.addEventListener('click', () => showPanel(b.getAttribute('data-dmenu'))));
    drawer.querySelectorAll('a[href]').forEach(a => a.addEventListener('click', () => setOpen(false, false)));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) setOpen(false); });
    window.matchMedia('(min-width: 901px)').addEventListener?.('change', e => { if (e.matches && !drawer.hidden) setOpen(false, false); });

    const path = location.pathname;
    if (path.startsWith('/childcenter/operations')) showPanel('ops');
    else if (path.startsWith('/childcenter/tools')) showPanel('tools');
    else if (path.startsWith('/childcenter/forms')) showPanel('forms');
    else showPanel('eval');
  }

  function initTheme() {
    const btn = document.getElementById('btnTheme');
    function paint() {
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (btn) {
        btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
        const label = dark ? '밝은 화면으로 바꾸기' : '어두운 화면으로 바꾸기';
        btn.setAttribute('aria-label', label);
        btn.title = label;
      }
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#121418' : '#0F766E');
    }
    paint();
    btn?.addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (_) {}
      paint();
    });
  }

  function initHomeSearch() {
    const form = document.getElementById('ccHomeSearchForm');
    const kind = document.getElementById('ccHomeSearchKind');
    const qInput = document.getElementById('ccHomeSearchQ');
    document.querySelectorAll('a[href="/childcenter#search"]').forEach(link => {
      link.addEventListener('click', e => {
        if (location.pathname === '/childcenter') {
          e.preventDefault();
          document.getElementById('search')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          qInput?.focus();
        }
      });
    });
    if (!form) return;
    const syncAction = () => { if (kind && kind.value) form.setAttribute('action', kind.value); };
    kind?.addEventListener('change', syncAction);
    form.addEventListener('submit', syncAction);
    if (location.hash === '#search') setTimeout(() => qInput?.focus(), 50);
  }

  function initGlobalChrome() {
    function applyFont(size) {
      const root = document.documentElement;
      root.classList.remove('font-sm', 'font-lg');
      if (size === 'sm') root.classList.add('font-sm');
      if (size === 'lg') root.classList.add('font-lg');
      ['btnFontSm', 'btnFontMd', 'btnFontLg'].forEach(id => document.getElementById(id)?.classList.remove('active'));
      const activeId = size === 'sm' ? 'btnFontSm' : (size === 'lg' ? 'btnFontLg' : 'btnFontMd');
      document.getElementById(activeId)?.classList.add('active');
      try { localStorage.setItem(FONT_STORAGE_KEY, size); } catch (_) {}
    }

    initDrawer();
    initHomeSearch();
    initTheme();
    applySavedOrgToStaticLinks(document);

    document.getElementById('btnFontSm')?.addEventListener('click', () => applyFont('sm'));
    document.getElementById('btnFontMd')?.addEventListener('click', () => applyFont('md'));
    document.getElementById('btnFontLg')?.addEventListener('click', () => applyFont('lg'));
    try {
      const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
      if (savedFont === 'sm' || savedFont === 'lg') applyFont(savedFont);
    } catch (_) {}

    const globalEl = document.getElementById('cc-global-eval-summary');
    if (globalEl) {
      try {
        const inds = JSON.parse(globalEl.textContent);
        const saved = readJson(EVAL_STORAGE_KEY, {});
        const ev = computeEvalSummary(inds, saved.scores || {}, saved.docChecks || {}, !!saved.abuseFlag);
        paintHeaderStatus(ev);

        const homeChkBar = document.getElementById('ccHomeChecklistBanner');
        if (homeChkBar) {
          homeChkBar.innerHTML = `
            <div class="prog-wrap">
              <div class="prog-meta">
                <span>제5기 지표별 준비완료 <strong>${ev.readyIndicators} / ${inds.length}개</strong></span>
                <span style="color:var(--gov-navy);">필수서류 ${ev.checkedDocs} / ${ev.totalDocs}건 (${ev.docPct}%) · 모의 ${ev.totalObtained.toFixed(1)}점 (${esc(ev.statusShort)})</span>
              </div>
              <div class="chk-prog-track"><div class="chk-prog-fill" style="width:${ev.docPct}%;"></div></div>
            </div>
            <a class="btn btn-sm btn-primary" href="/childcenter/evaluation#checklist">자가점검 이어하기 &rsaquo;</a>
          `;
        }

        const homeStrip = document.getElementById('ccHomeDomainStrip');
        if (homeStrip) {
          homeStrip.innerHTML = DOMAINS.map(d => {
            const st = ev.domainStats[d.name];
            const ok = st.pct >= 70;
            return `
              <a href="/childcenter/evaluation" class="dom-card">
                <div class="dom-top">
                  <span class="dom-name"><span style="color:var(--gov-slate-500);margin-right:4px;">${d.code}</span>${esc(d.name)}</span>
                  <span class="dom-pct ${ok ? '' : 'fail'}">${st.pct.toFixed(0)}%</span>
                </div>
                <div class="dom-score-row">
                  <strong>${fmtNum(st.obtained)}<small> / ${fmtNum(st.validMax)}점</small></strong>
                  <small>준비 ${st.indReady}/${st.indTotal}개</small>
                </div>
                <div class="dom-bar">
                  <div class="dom-bar-fill ${ok ? '' : 'fail'}" style="width:${Math.min(100, st.pct)}%;background:${ok ? d.color : '#b91c1c'};"></div>
                </div>
              </a>
            `;
          }).join('');
        }
      } catch (_) {}
    }
  }

  /* =========================================================
     1. EVALUATION PORTAL (/childcenter/evaluation)
     ========================================================= */
  function initCcEvaluation() {
    const root = document.getElementById('ccEvalApp');
    const dataEl = document.getElementById('cc-eval-data');
    if (!root || !dataEl) return;

    const bundle = JSON.parse(dataEl.textContent);
    const INDICATORS = bundle.indicators || [];
    const CALENDAR_TASKS = bundle.calendar_tasks || [];
    const INTERVIEW_CARDS = bundle.interview_cards || [];
    const formsLiteEl = document.getElementById('cc-forms-lite');
    const FORMS_MAP = {};
    if (formsLiteEl) {
      JSON.parse(formsLiteEl.textContent).forEach(f => { FORMS_MAP[f.slug] = f; });
    }

    const saved = readJson(EVAL_STORAGE_KEY, {});
    const state = {
      scores: saved.scores || {},
      docChecks: saved.docChecks || {},
      calChecks: saved.calChecks || {},
      intChecks: saved.intChecks || {},
      abuseFlag: !!saved.abuseFlag,
      activeTab: 'explorer',
      search: '',
      domainFilter: 'ALL',
      methodFilter: 'ALL',
      quickChip: 'ALL',
      chkDomain: 'ALL',
      chkOnlyPending: false,
      chkSearch: '',
      simDomain: 'ALL',
      simOnlyLost: false,
      calCycle: 'ALL',
      intType: 'ALL',
      currentModalId: null,
    };

    INDICATORS.forEach(ind => {
      ind.criteria.forEach(c => {
        const k = `${ind.id}_${c.no}`;
        if (state.scores[k] === undefined) state.scores[k] = 0;
      });
    });

    function saveState() {
      writeJson(EVAL_STORAGE_KEY, {
        scores: state.scores,
        docChecks: state.docChecks,
        calChecks: state.calChecks,
        intChecks: state.intChecks,
        abuseFlag: state.abuseFlag,
      });
    }

    function updateSummary() {
      const ev = computeEvalSummary(INDICATORS, state.scores, state.docChecks, state.abuseFlag);
      paintHeaderStatus(ev);

      const grid = document.getElementById('ccDomainSummaryGrid');
      if (!grid) return;
      grid.innerHTML = DOMAINS.map(d => {
        const st = ev.domainStats[d.name];
        const ok = st.pct >= 70;
        const selected = state.domainFilter === d.name;
        return `
          <button type="button" data-pick-dom="${esc(d.name)}" class="dom-card ${selected ? 'selected' : ''}">
            <div class="dom-top">
              <span class="dom-name"><span style="color:var(--gov-slate-500);margin-right:4px;">${d.code}</span>${esc(d.name)}</span>
              <span class="dom-pct ${ok ? '' : 'fail'}">${st.pct.toFixed(0)}%</span>
            </div>
            <div class="dom-score-row">
              <strong>${fmtNum(st.obtained)}<small> / ${fmtNum(st.validMax)}점</small></strong>
              <small>${st.indTotal}개 지표</small>
            </div>
            <div class="dom-bar">
              <div class="dom-bar-fill ${ok ? '' : 'fail'}" style="width:${Math.min(100, st.pct)}%;background:${ok ? d.color : '#b91c1c'};"></div>
            </div>
          </button>
        `;
      }).join('');

      grid.querySelectorAll('[data-pick-dom]').forEach(btn => {
        btn.addEventListener('click', () => {
          const dom = btn.getAttribute('data-pick-dom');
          state.domainFilter = state.domainFilter === dom ? 'ALL' : dom;
          const sel = document.getElementById('ccDomainFilter');
          if (sel) sel.value = state.domainFilter;
          updateSummary();
          renderExplorer();
        });
      });
    }

    function renderExplorer() {
      const q = state.search.trim().toLowerCase();
      const filtered = INDICATORS.filter(ind => {
        if (state.domainFilter !== 'ALL' && ind.domain !== state.domainFilter) return false;
        if (state.methodFilter !== 'ALL' && !ind.methods.includes(state.methodFilter)) return false;
        if (state.quickChip === 'NEW' && !ind.isNew) return false;
        if (state.quickChip === 'GOV' && !ind.isGovCheck) return false;
        if (state.quickChip === 'SAMPLE' && !ind.hasSample) return false;
        if (state.quickChip === 'HIGH' && ind.maxScore < 6) return false;
        if (q) {
          const hay = [
            ind.code, ind.name, ind.domain, ind.summary, ind.new5th, ind.direction, ind.law,
            ...ind.criteria.map(c => c.text),
            ...ind.verification,
            ...ind.docs,
            ...ind.pitfalls.map(p => `${p.bad} ${p.good} ${p.why}`),
          ].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const cntEl = document.getElementById('ccResultCount');
      if (cntEl) cntEl.textContent = `검색결과 총 ${filtered.length}건`;
      const container = document.getElementById('ccIndicatorGrid');
      if (!container) return;

      if (!filtered.length) {
        container.innerHTML = `<div class="gov-card plain" style="grid-column:1/-1;text-align:center;color:var(--gov-slate-600);padding:36px;">조건에 해당하는 평가지표가 없습니다. 검색어 또는 분류 조건을 초기화해 주십시오.</div>`;
        return;
      }

      container.innerHTML = filtered.map(ind => {
        let indObtained = 0;
        ind.criteria.forEach(c => {
          indObtained = Math.round((indObtained + evalCriterionResult(ind, c, state.scores).score) * 100) / 100;
        });
        const isFull = Math.abs(indObtained - ind.maxScore) < 1e-6;
        const checkedCnt = ind.docs.filter((_, idx) => state.docChecks[`${ind.id}_${idx}`]).length;
        return `
          <article data-open-ind="${ind.id}" tabindex="0" class="ind-card ${isFull ? '' : 'is-lost'}">
            <div class="ind-card-body">
              <div class="ind-card-top">
                <div class="ind-card-idwrap">
                  <span class="ind-no">${esc(ind.code)}</span>
                  <div>
                    <div class="ind-meta">${esc(ind.domain)} · 제5기 지표</div>
                    <h3 class="ind-name">${esc(ind.name)}</h3>
                  </div>
                </div>
                <span class="ind-pts ${ind.maxScore >= 6 ? 'high' : ''}">${ind.maxScore}점</span>
              </div>
              <div class="tag-row" style="margin-top:9px;">
                ${ind.isNew ? '<span class="tag tag-danger">5기 신설</span>' : ''}
                ${ind.isGovCheck ? '<span class="tag tag-warn">지자체 점검</span>' : ''}
                ${ind.hasSample ? '<span class="tag tag-ok">표본 3명</span>' : ''}
                ${ind.methods.map(m => `<span class="tag tag-slate">${esc(m)}</span>`).join('')}
              </div>
              <p class="ind-summary">${esc(ind.summary)}</p>
              <div class="ind-change"><strong>제5기 · 2026 핵심:</strong> ${esc(ind.new5th)}</div>
            </div>
            <div class="ind-card-foot">
              <span style="font-weight:700;color:${isFull ? 'var(--gov-ok)' : 'var(--gov-danger)'};">모의 ${fmtNum(indObtained)}/${fmtNum(ind.maxScore)}점</span>
              <span style="color:var(--gov-slate-600);">서류점검 ${checkedCnt}/${ind.docs.length}</span>
              <span style="color:var(--gov-navy);font-weight:700;">상세보기 &rsaquo;</span>
            </div>
          </article>
        `;
      }).join('');

      container.querySelectorAll('[data-open-ind]').forEach(el => {
        const handler = () => openModal(Number(el.getAttribute('data-open-ind')));
        el.addEventListener('click', handler);
        el.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); }
        });
      });
    }

    function openModal(indId, preserveScroll = false) {
      const ind = INDICATORS.find(x => x.id === indId);
      if (!ind) return;
      state.currentModalId = indId;

      document.getElementById('mBadges').innerHTML = `
        <span class="tag" style="background:rgba(255,255,255,0.16);color:#fff;">${esc(ind.domain)}</span>
        <span class="tag" style="background:var(--gov-paper);color:var(--gov-navy);">배점 ${ind.maxScore}점</span>
        ${ind.isNew ? '<span class="tag" style="background:#dc2626;color:#fff;">제5기 신설지표</span>' : ''}
        ${ind.isGovCheck ? '<span class="tag" style="background:#d97706;color:#fff;">지자체 지도점검 반영</span>' : ''}
        ${ind.hasSample ? '<span class="tag" style="background:#15803d;color:#fff;">표본아동 3명(시설2+위원1)</span>' : ''}
      `;
      document.getElementById('mTitle').textContent = `지표 ${ind.code}. ${ind.name}`;
      document.getElementById('mPageInfo').textContent = `지표 ${ind.id} / ${INDICATORS.length}`;
      document.getElementById('mPrevBtn').disabled = ind.id === 1;
      document.getElementById('mNextBtn').disabled = ind.id === INDICATORS.length;

      const orgSfx = readSavedOrgSuffix();
      const slugs = ind.formSlugs || ind.form_slugs || [];
      const linkedForms = slugs.map(s => FORMS_MAP[s]).filter(Boolean);
      const linkedFormsHtml = linkedForms.length ? `
        <div class="modal-sec no-print">
          <h3 class="modal-sec-title">연계 2026 지역아동센터 표준서식 바로 내려받기</h3>
          <div class="stack-sm">
            ${linkedForms.map(f => `
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--gov-tint-line);border-radius:6px;background:var(--gov-tint);">
                <span style="font-size:0.84rem;font-weight:700;color:var(--gov-navy-dark);">[${esc(f.code_badge)}] ${esc(f.no)}. ${esc(f.title)}</span>
                <span style="display:flex;gap:6px;flex-wrap:wrap;">
                  <a class="btn btn-xs btn-primary" href="/childcenter/forms/${encodeURIComponent(f.slug)}.hwpx${orgSfx}">한글(HWPX)</a>
                  <a class="btn btn-xs btn-soft" href="/childcenter/forms/${encodeURIComponent(f.slug)}.docx${orgSfx}">DOCX</a>
                  <a class="btn btn-xs btn-soft" href="/childcenter/forms/${encodeURIComponent(f.slug)}.xlsx${orgSfx}">XLSX</a>
                  <a class="btn btn-xs" href="/childcenter/forms/${encodeURIComponent(f.slug)}/print${orgSfx}" target="_blank" rel="noopener noreferrer">인쇄</a>
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      ` : '';

      const body = document.getElementById('mBody');
      const prevScroll = body.scrollTop;
      body.innerHTML = `
        <div class="modal-sec">
          <div class="gov-table-wrap">
            <table class="gov-table">
              <tbody>
                <tr><th style="width:116px;">평가대상기간</th><td>${esc(ind.period)}</td></tr>
                <tr><th>평가방법</th><td>${esc(ind.methods.join(', '))}</td></tr>
                <tr><th>제5기·2026 핵심</th><td style="font-weight:700;color:var(--gov-navy);">${esc(ind.new5th)}</td></tr>
                <tr><th>평가방향</th><td>${esc(ind.direction)}</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="modal-sec" style="background:var(--gov-tint-soft);border:1px solid var(--gov-tint-line);border-radius:6px;padding:14px 16px;font-size:0.88rem;line-height:1.68;">
          <div style="font-size:0.78rem;font-weight:800;color:var(--gov-navy);margin-bottom:4px;">실무 핵심 요약</div>
          ${esc(ind.summary)}
        </div>

        <div class="modal-sec">
          <h3 class="modal-sec-title">1. 세부 평가기준 및 모의 채점</h3>
          ${ind.criteria.map(c => {
            const res = evalCriterionResult(ind, c, state.scores);
            return `
              <div class="crit-box" style="flex-direction:column;align-items:stretch;">
                <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;">
                  <div class="tag-row">
                    <span class="tag tag-solid">기준 ${c.no}</span>
                    <span class="tag tag-slate">대상: ${esc(c.target)}</span>
                    <span class="tag tag-navy">${esc(c.method)}</span>
                  </div>
                  <strong style="font-size:0.82rem;color:var(--gov-navy);">배점 ${c.maxScore}점</strong>
                </div>
                <div style="font-size:0.88rem;font-weight:700;color:var(--gov-ink);margin:4px 0;">${esc(c.text)}</div>
                <div class="opt-group no-print">
                  ${c.options.map((opt, oIdx) => {
                    const cls = res.optIdx === oIdx ? (opt.score === c.maxScore ? 'is-full' : 'is-lost') : '';
                    return `<button type="button" data-ms-i="${ind.id}" data-ms-c="${c.no}" data-ms-o="${oIdx}" class="opt-btn ${cls}">${esc(opt.label)}</button>`;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="modal-sec">
          <h3 class="modal-sec-title">2. 현장 확인방법 및 평가 유의사항</h3>
          <div style="background:var(--gov-surface);border:1px solid var(--gov-line);border-radius:6px;padding:14px 18px;">
            <ul style="margin:0;padding-left:18px;font-size:0.84rem;line-height:1.72;color:var(--gov-ink);">
              ${ind.verification.map(v => `<li>${esc(v)}</li>`).join('')}
            </ul>
          </div>
        </div>

        <div class="modal-sec">
          <h3 class="modal-sec-title">3. 필수 준비 서류 및 현장 점검표</h3>
          <div style="border:1px solid var(--gov-line);border-radius:6px;background:var(--gov-paper);overflow:hidden;">
            ${ind.docs.map((doc, idx) => {
              const checked = !!state.docChecks[`${ind.id}_${idx}`];
              return `
                <label class="doc-chk-row ${checked ? 'checked' : ''}">
                  <input type="checkbox" data-doc-key="${ind.id}_${idx}" ${checked ? 'checked' : ''}>
                  <span>${esc(doc)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>

        ${linkedFormsHtml}

        <div class="modal-sec">
          <h3 class="modal-sec-title danger">4. 주요 감점(불인정) 사례 및 예방 기준</h3>
          <div class="gov-table-wrap">
            <table class="gov-table">
              <thead><tr><th style="width:33%;">주요 감점 사례 (불인정)</th><th style="width:33%;">올바른 실무 준비</th><th style="width:34%;">판정 사유</th></tr></thead>
              <tbody>
                ${ind.pitfalls.map(p => `
                  <tr>
                    <td style="color:var(--gov-danger-text);">${esc(p.bad)}</td>
                    <td style="color:var(--gov-ok-text);font-weight:600;">${esc(p.good)}</td>
                    <td>${esc(p.why)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div style="font-size:11.5px;color:var(--gov-slate-600);padding-top:10px;border-top:1px solid var(--gov-line);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <span><strong>관련 법령 및 근거:</strong> ${esc(ind.law)}</span>
          <a class="btn btn-xs no-print" href="https://icarevalue.or.kr" target="_blank" rel="noopener noreferrer">아동권리보장원 평가포털 바로가기 &rsaquo;</a>
        </div>
      `;

      body.scrollTop = preserveScroll ? prevScroll : 0;

      body.querySelectorAll('[data-ms-i]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.scores[`${btn.getAttribute('data-ms-i')}_${btn.getAttribute('data-ms-c')}`] = Number(btn.getAttribute('data-ms-o'));
          saveState();
          updateSummary();
          renderExplorer();
          if (state.activeTab === 'simulator') renderSimulator();
          openModal(indId, true);
        });
      });

      body.querySelectorAll('[data-doc-key]').forEach(chk => {
        chk.addEventListener('change', () => {
          state.docChecks[chk.getAttribute('data-doc-key')] = chk.checked;
          saveState();
          updateSummary();
          renderExplorer();
          if (state.activeTab === 'checklist') renderChecklist();
          openModal(indId, true);
        });
      });

      document.getElementById('detailModal').hidden = false;
      try { history.replaceState(null, '', '#indicator-' + ind.id); } catch (_) {}
    }

    function closeModal() {
      document.getElementById('detailModal').hidden = true;
      state.currentModalId = null;
      try { history.replaceState(null, '', '#' + state.activeTab); } catch (_) {}
    }

    function renderChecklist() {
      const ev = computeEvalSummary(INDICATORS, state.scores, state.docChecks, state.abuseFlag);
      const indCntEl = document.getElementById('ccChkReadyIndCount');
      if (!indCntEl) return;
      indCntEl.textContent = String(ev.readyIndicators);
      document.getElementById('ccChkReadyDocCount').textContent = String(ev.checkedDocs);
      document.getElementById('ccChkTotalDocCount').textContent = String(ev.totalDocs);
      document.getElementById('ccChkReadyPct').textContent = String(ev.docPct);
      document.getElementById('ccChkProgressBar').style.width = `${ev.docPct}%`;

      document.getElementById('ccChkDomainSummary').innerHTML = DOMAINS.map(d => {
        const st = ev.domainStats[d.name];
        const doneAll = st.indReady === st.indTotal;
        return `
          <div style="padding:10px 12px;border:1px solid var(--gov-line);border-radius:6px;background:var(--gov-surface);">
            <div style="display:flex;justify-content:space-between;font-size:0.78rem;font-weight:700;color:var(--gov-slate-700);">
              <span>${d.code} ${esc(d.name)}</span>
              <span style="color:${doneAll ? 'var(--gov-ok)' : 'var(--gov-navy)'};">${st.indReady}/${st.indTotal}개 완료</span>
            </div>
          </div>
        `;
      }).join('');

      const q = state.chkSearch.trim().toLowerCase();
      const orgSfx = readSavedOrgSuffix();
      const items = INDICATORS.filter(ind => {
        if (state.chkDomain !== 'ALL' && ind.domain !== state.chkDomain) return false;
        const doneCnt = ind.docs.filter((_, idx) => state.docChecks[`${ind.id}_${idx}`]).length;
        const isDone = ind.docs.length > 0 && doneCnt === ind.docs.length;
        if (state.chkOnlyPending && isDone) return false;
        if (q) {
          const hay = [ind.code, ind.name, ind.domain, ind.summary, ...ind.docs].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      document.getElementById('ccChkResultCount').textContent = `표시 중 ${items.length}개 지표`;
      const board = document.getElementById('ccChecklistBoard');
      if (!items.length) {
        board.innerHTML = `<div class="gov-card plain" style="text-align:center;color:var(--gov-slate-600);padding:32px;">${state.chkOnlyPending ? '모든 평가지표 서류 점검이 완료되었습니다!' : '검색 조건에 맞는 지표가 없습니다.'}</div>`;
        return;
      }

      board.innerHTML = items.map(ind => {
        const doneCnt = ind.docs.filter((_, idx) => state.docChecks[`${ind.id}_${idx}`]).length;
        const totalCnt = ind.docs.length;
        const isDone = totalCnt > 0 && doneCnt === totalCnt;
        const statusTag = isDone
          ? `<span class="tag tag-ok">준비완료 (${doneCnt}/${totalCnt})</span>`
          : (doneCnt > 0 ? `<span class="tag tag-warn">진행중 (${doneCnt}/${totalCnt})</span>` : `<span class="tag tag-slate">미점검 (0/${totalCnt})</span>`);
        const firstForm = (ind.formSlugs || []).map(s => FORMS_MAP[s]).find(Boolean);
        return `
          <article class="chk-card ${isDone ? 'is-done' : ''}">
            <div class="chk-card-head">
              <label class="chk-master-lbl">
                <input type="checkbox" data-chk-master="${ind.id}" ${isDone ? 'checked' : ''}>
                <span>[${esc(ind.code)}] ${esc(ind.name)}</span>
              </label>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
                <span class="tag tag-slate">${esc(ind.domain)}</span>
                <span class="tag tag-navy">${ind.maxScore}점</span>
                ${ind.isGovCheck ? '<span class="tag tag-warn">지자체 점검</span>' : ''}
                ${statusTag}
                ${firstForm ? `<a class="btn btn-xs btn-soft no-print" href="/childcenter/forms/${encodeURIComponent(firstForm.slug)}.hwpx${orgSfx}">서식(한글)</a>` : ''}
                <button type="button" data-chk-open="${ind.id}" class="btn btn-xs no-print">기준 상세</button>
              </div>
            </div>
            <div class="chk-docs-list">
              ${ind.docs.map((doc, idx) => {
                const checked = !!state.docChecks[`${ind.id}_${idx}`];
                return `
                  <label class="doc-chk-row ${checked ? 'checked' : ''}">
                    <input type="checkbox" data-chk-doc="${ind.id}_${idx}" ${checked ? 'checked' : ''}>
                    <span>${esc(doc)}</span>
                  </label>
                `;
              }).join('')}
            </div>
          </article>
        `;
      }).join('');

      board.querySelectorAll('[data-chk-master]').forEach(master => {
        master.addEventListener('change', () => {
          const ind = INDICATORS.find(x => x.id === Number(master.getAttribute('data-chk-master')));
          if (!ind) return;
          ind.docs.forEach((_, idx) => { state.docChecks[`${ind.id}_${idx}`] = master.checked; });
          saveState();
          updateSummary();
          renderExplorer();
          renderChecklist();
        });
      });
      board.querySelectorAll('[data-chk-doc]').forEach(chk => {
        chk.addEventListener('change', () => {
          state.docChecks[chk.getAttribute('data-chk-doc')] = chk.checked;
          saveState();
          updateSummary();
          renderExplorer();
          renderChecklist();
        });
      });
      board.querySelectorAll('[data-chk-open]').forEach(btn => {
        btn.addEventListener('click', () => openModal(Number(btn.getAttribute('data-chk-open'))));
      });
    }

    function renderSimulator() {
      const ev = computeEvalSummary(INDICATORS, state.scores, state.docChecks, state.abuseFlag);
      document.getElementById('ccSimTotalScore').textContent = ev.totalObtained.toFixed(1);
      const sb = document.getElementById('ccSimGradeBadge');
      sb.textContent = ev.statusLabel;
      sb.className = `grade-badge grade-${ev.statusCode}`;
      const abuseChk = document.getElementById('ccSimAbuseFlag');
      if (abuseChk) abuseChk.checked = state.abuseFlag;

      const diag = document.getElementById('ccSimDiagnosis');
      if (state.abuseFlag) {
        diag.innerHTML = `<strong style="color:var(--gov-danger);">[2026 수시평가 자동 확정]</strong> 아동학대 판단 확정(전담공무원 판단·판결 확정) 시 중앙평가위원회 별도 심의 없이 즉시 수시평가 대상으로 확정되며 감점·강등 및 보조금 제재 위험이 발생합니다.`;
      } else if (ev.totalObtained >= 70) {
        diag.innerHTML = `<strong style="color:var(--gov-ok);">[통과 충족]</strong> 제5기 정기평가 통과 기준(70점 이상)을 충족합니다. 시·도별 최상위 10% 이내 우수시설에 해당하면 차기 평가 시 프로그램·개별아동지원 대상기간이 3년에서 1년으로 단축됩니다.`;
      } else if (ev.totalObtained >= 60) {
        diag.innerHTML = `<strong style="color:var(--gov-warn-text);">[통과 · 컨설팅 의무]</strong> 70점까지 ${(70 - ev.totalObtained).toFixed(1)}점 부족합니다. 6개월 의무컨설팅(자부담 45만원) 대상이며, 미참여 시 24개월 보조금 10% 감액이 적용됩니다.`;
      } else {
        diag.innerHTML = `<strong style="color:var(--gov-danger);">[미통과 위험]</strong> 통과 기준(70점)까지 ${(70 - ev.totalObtained).toFixed(1)}점 부족합니다. 60점 미만은 12개월 의무컨설팅(자부담 90만원) 후 재평가 대상이며, 2회 연속 미통과 시 즉시 24개월 자부담 시설로 전환됩니다.`;
      }

      document.getElementById('ccDomainChartBars').innerHTML = DOMAINS.map(d => {
        const st = ev.domainStats[d.name];
        const ok = st.pct >= 70;
        return `
          <div class="chart-row">
            <div class="chart-lbl">${esc(d.name)}<small>${fmtNum(st.obtained)} / ${fmtNum(st.validMax)}점</small></div>
            <div class="chart-track">
              <div class="chart-threshold" title="참고 기준선 (70%)"></div>
              <div class="chart-fill ${ok ? '' : 'fail'}" style="width:${Math.min(100, st.pct)}%;background:${ok ? d.color : '#b91c1c'};"></div>
            </div>
            <div class="chart-pct" style="color:${ok ? 'var(--gov-navy)' : 'var(--gov-danger)'};">${st.pct.toFixed(1)}%</div>
          </div>
        `;
      }).join('');

      const list = document.getElementById('ccSimulatorList');
      const items = INDICATORS.filter(ind => {
        if (state.simDomain !== 'ALL' && ind.domain !== state.simDomain) return false;
        if (state.simOnlyLost) {
          const lost = ind.criteria.some(c => evalCriterionResult(ind, c, state.scores).score < c.maxScore);
          if (!lost) return false;
        }
        return true;
      });

      if (!items.length) {
        list.innerHTML = `<div class="gov-card plain" style="text-align:center;color:var(--gov-slate-600);padding:32px;">감점된 항목이 없습니다. 모든 17개 지표가 만점 상태입니다.</div>`;
        return;
      }

      list.innerHTML = items.map(ind => `
        <div class="gov-card plain">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid var(--gov-line);">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="ind-no" style="width:32px;height:24px;font-size:11px;">${esc(ind.code)}</span>
              <span style="font-size:11.5px;color:var(--gov-slate-500);">${esc(ind.domain)}</span>
              <strong style="font-size:0.88rem;">${esc(ind.name)}</strong>
              <span class="tag tag-navy">${ind.maxScore}점</span>
              ${ind.isGovCheck ? '<span class="tag tag-warn">지자체 점검</span>' : ''}
            </div>
            <button type="button" data-sim-open="${ind.id}" class="btn btn-xs btn-soft">상세 해설</button>
          </div>
          ${ind.criteria.map(c => {
            const res = evalCriterionResult(ind, c, state.scores);
            return `
              <div class="crit-box">
                <div style="font-size:0.78rem;flex:1;min-width:220px;">
                  <strong style="color:var(--gov-navy);">${'①②③④⑤⑥'[c.no - 1]} [${esc(c.target)}/${c.maxScore}점]</strong> ${esc(c.text)}
                </div>
                <div class="opt-group">
                  ${c.options.map((opt, oIdx) => {
                    const cls = res.optIdx === oIdx ? (opt.score === c.maxScore ? 'is-full' : 'is-lost') : '';
                    return `<button type="button" data-sc-i="${ind.id}" data-sc-c="${c.no}" data-sc-o="${oIdx}" class="opt-btn ${cls}">${esc(opt.label)}</button>`;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `).join('');

      list.querySelectorAll('[data-sc-i]').forEach(btn => {
        btn.addEventListener('click', () => {
          state.scores[`${btn.getAttribute('data-sc-i')}_${btn.getAttribute('data-sc-c')}`] = Number(btn.getAttribute('data-sc-o'));
          saveState();
          updateSummary();
          renderSimulator();
          renderExplorer();
        });
      });
      list.querySelectorAll('[data-sim-open]').forEach(btn => {
        btn.addEventListener('click', () => openModal(Number(btn.getAttribute('data-sim-open'))));
      });
    }

    function renderCalendar() {
      const filtered = CALENDAR_TASKS.filter(t => state.calCycle === 'ALL' || t.cycle === state.calCycle);
      const doneAll = CALENDAR_TASKS.filter(t => state.calChecks[t.id]).length;
      document.getElementById('ccCalProgressText').textContent = `점검 완료: ${doneAll} / ${CALENDAR_TASKS.length}`;

      const list = document.getElementById('ccCalendarList');
      list.innerHTML = filtered.map(t => {
        const checked = !!state.calChecks[t.id];
        const ind = INDICATORS.find(x => x.id === t.indId);
        return `
          <div class="cal-card ${checked ? 'done' : ''}">
            <input type="checkbox" data-cal-id="${esc(t.id)}" ${checked ? 'checked' : ''} aria-label="${esc(t.title)} 완료">
            <div style="flex:1;min-width:0;">
              <div class="tag-row" style="margin-bottom:5px;">
                <span class="tag tag-navy">${esc(t.cycle)}</span>
                <button type="button" data-cal-ind="${t.indId}" class="btn btn-xs">지표 ${esc(ind ? ind.code : t.indId)} 상세 &rsaquo;</button>
              </div>
              <h4 style="font-size:0.86rem;margin-bottom:4px;">${esc(t.title)}</h4>
              <p style="font-size:0.76rem;color:var(--gov-slate-600);line-height:1.55;">${esc(t.detail)}</p>
            </div>
          </div>
        `;
      }).join('');

      list.querySelectorAll('[data-cal-id]').forEach(chk => {
        chk.addEventListener('change', () => {
          state.calChecks[chk.getAttribute('data-cal-id')] = chk.checked;
          saveState();
          renderCalendar();
        });
      });
      list.querySelectorAll('[data-cal-ind]').forEach(btn => {
        btn.addEventListener('click', () => openModal(Number(btn.getAttribute('data-cal-ind'))));
      });
    }

    function renderInterview() {
      const filtered = INTERVIEW_CARDS.filter(c => state.intType === 'ALL' || c.type === state.intType);
      const list = document.getElementById('ccInterviewList');
      list.innerHTML = filtered.map(c => {
        const checked = !!state.intChecks[c.id];
        const ind = INDICATORS.find(x => x.id === c.indId);
        const cls = c.type === '현장 안전·환경 확인' ? 'tag-danger' : (c.type === '아동 표본 점검' ? 'tag-warn' : (c.type === '생활복지사 면담' ? 'tag-ok' : 'tag-navy'));
        return `
          <article class="int-card">
            <div class="int-head">
              <div style="display:flex;gap:10px;align-items:flex-start;flex:1;">
                <input type="checkbox" data-int-id="${esc(c.id)}" ${checked ? 'checked' : ''} style="width:16px;height:16px;margin-top:3px;accent-color:var(--gov-navy);" title="숙지 완료">
                <div>
                  <div class="tag-row" style="margin-bottom:5px;">
                    <span class="tag ${cls}">${esc(c.type)}</span>
                    <button type="button" data-int-ind="${c.indId}" class="btn btn-xs">지표 ${esc(ind ? ind.code : c.indId)} 상세 &rsaquo;</button>
                  </div>
                  <h4 style="font-size:0.88rem;color:var(--gov-ink);">${esc(c.title)}</h4>
                  <p style="font-size:0.78rem;color:var(--gov-slate-700);margin-top:3px;"><strong>질문:</strong> ${esc(c.q)}</p>
                </div>
              </div>
              <button type="button" data-toggle-ans="${esc(c.id)}" class="btn btn-sm btn-soft">기준답안 열기</button>
            </div>
            <div id="cc_ans_${esc(c.id)}" class="int-ans" hidden>${esc(c.a)}</div>
          </article>
        `;
      }).join('');

      list.querySelectorAll('[data-toggle-ans]').forEach(btn => {
        btn.addEventListener('click', () => {
          const box = document.getElementById('cc_ans_' + btn.getAttribute('data-toggle-ans'));
          box.hidden = !box.hidden;
          btn.textContent = box.hidden ? '기준답안 열기' : '기준답안 닫기';
        });
      });
      list.querySelectorAll('[data-int-id]').forEach(chk => {
        chk.addEventListener('change', () => {
          state.intChecks[chk.getAttribute('data-int-id')] = chk.checked;
          saveState();
        });
      });
      list.querySelectorAll('[data-int-ind]').forEach(btn => {
        btn.addEventListener('click', () => openModal(Number(btn.getAttribute('data-int-ind'))));
      });
    }

    function updateSampleCalc() {
      const out = document.getElementById('ccSampleCalcOutput');
      if (!out) return;
      const type = document.getElementById('ccCalcType')?.value || 'regular';
      const total = Math.max(1, parseInt(document.getElementById('ccCalcTotal')?.value || '27', 10));
      const disabled = Math.max(0, Math.min(total, parseInt(document.getElementById('ccCalcDisabled')?.value || '0', 10)));
      const bonus = Math.min(disabled, 5);
      const weighted = total + bonus;
      const periodText = type === 'new'
        ? '최근 1년 (신규 평가 기준)'
        : (type === 'top10' ? '프로그램·개별아동지원 직전 1년 단축 (그 외 3년)' : '최근 3년 실적 + 현장평가 시점 현행 기준');
      const reqWorkers = weighted >= 30 ? (weighted > 50 ? 4 : 3) : (weighted >= 25 ? 2 : (weighted >= 10 ? 1 : 0));

      out.innerHTML = `
        <div>
          <div class="out-line"><span>평가 대상 기간</span><strong>${periodText}</strong></div>
          <div class="out-line"><span>개별아동지원 표본 (지표 3-1~3-4)</span><strong>총 3명 (시설 선정 2명 + 평가위원 현장 선정 1명)</strong></div>
          <div class="out-line"><span>장애아동 가중 현원 (최대 5명 → +5명)</span><strong>실인원 ${total}명 → 가중현원 ${weighted}명 (+${bonus}명)</strong></div>
          <div class="out-line"><span>가중현원 기준 법정 생활복지사</span><strong>시설장 1명 + 생활복지사 ${reqWorkers}명 (총 ${1 + reqWorkers}명)</strong></div>
        </div>
        <p style="font-size:0.75rem;color:var(--gov-slate-700);line-height:1.6;">
          • 평가위원 현장 선정 1명은 당일 무작위 지목되므로 <strong>전 아동 개인파일을 동일한 목차 순서로 정비</strong>해 두어야 합니다.<br>
          • 장애아동은 1인을 2인으로 가중 산정하며 최대 5명(10명 인정)까지 적용됩니다.
        </p>
      `;
    }

    function switchTab(tabName) {
      state.activeTab = tabName;
      document.querySelectorAll('.eval-tab-panel').forEach(p => { p.hidden = true; });
      const target = document.getElementById('tab-' + tabName);
      if (target) target.hidden = false;
      const nav = document.getElementById('ccEvalNav');
      document.querySelectorAll('#ccEvalNav [data-tab]').forEach(btn => {
        const active = btn.getAttribute('data-tab') === tabName;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
      });
      centerActiveSubtab(nav);
      if (state.currentModalId === null) {
        try { history.replaceState(null, '', '#' + tabName); } catch (_) {}
      }
      if (tabName === 'checklist') renderChecklist();
      if (tabName === 'simulator') renderSimulator();
      if (tabName === 'calendar') renderCalendar();
      if (tabName === 'interview') renderInterview();
      if (tabName === 'guide') updateSampleCalc();
    }

    // Event bindings
    document.querySelectorAll('#ccEvalNav [data-tab]').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    const searchInput = document.getElementById('ccSearchInput');
    const clearBtn = document.getElementById('ccClearSearchBtn');
    searchInput?.addEventListener('input', e => {
      state.search = e.target.value || '';
      if (clearBtn) clearBtn.hidden = !state.search;
      renderExplorer();
    });
    clearBtn?.addEventListener('click', () => {
      state.search = '';
      if (searchInput) searchInput.value = '';
      clearBtn.hidden = true;
      renderExplorer();
    });
    document.getElementById('ccDomainFilter')?.addEventListener('change', e => {
      state.domainFilter = e.target.value;
      updateSummary();
      renderExplorer();
    });
    document.getElementById('ccMethodFilter')?.addEventListener('change', e => {
      state.methodFilter = e.target.value;
      renderExplorer();
    });
    document.querySelectorAll('#ccQuickChips [data-chip]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.quickChip = btn.getAttribute('data-chip');
        document.querySelectorAll('#ccQuickChips [data-chip]').forEach(b => b.classList.toggle('active', b === btn));
        renderExplorer();
      });
    });

    // Checklist controls
    document.getElementById('ccChkSearchInput')?.addEventListener('input', e => {
      state.chkSearch = e.target.value || '';
      renderChecklist();
    });
    document.querySelectorAll('#ccChkDomainTabs [data-cdom]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.chkDomain = btn.getAttribute('data-cdom');
        document.querySelectorAll('#ccChkDomainTabs [data-cdom]').forEach(b => b.classList.toggle('active', b === btn));
        renderChecklist();
      });
    });
    document.getElementById('ccBtnChkOnlyPending')?.addEventListener('click', e => {
      state.chkOnlyPending = !state.chkOnlyPending;
      e.currentTarget.textContent = state.chkOnlyPending ? '전체 지표 보기' : '미완료 지표만 보기';
      renderChecklist();
    });
    document.getElementById('ccBtnChkFillAll')?.addEventListener('click', () => {
      INDICATORS.forEach(ind => ind.docs.forEach((_, idx) => { state.docChecks[`${ind.id}_${idx}`] = true; }));
      saveState();
      updateSummary();
      renderExplorer();
      renderChecklist();
      showToast('17개 지표 모든 준비 서류를 완료 체크했습니다.');
    });
    document.getElementById('ccBtnChkReset')?.addEventListener('click', () => {
      state.docChecks = {};
      saveState();
      updateSummary();
      renderExplorer();
      renderChecklist();
      showToast('서류 점검 체크를 초기화했습니다.');
    });
    document.getElementById('ccBtnChkPrint')?.addEventListener('click', () => window.print());

    // Simulator controls
    document.getElementById('ccSimAbuseFlag')?.addEventListener('change', e => {
      state.abuseFlag = e.target.checked;
      saveState();
      updateSummary();
      renderSimulator();
    });
    document.getElementById('ccBtnFillAll')?.addEventListener('click', () => {
      INDICATORS.forEach(ind => ind.criteria.forEach(c => { state.scores[`${ind.id}_${c.no}`] = 0; }));
      state.abuseFlag = false;
      saveState();
      updateSummary();
      renderSimulator();
      renderExplorer();
      showToast('전 항목을 만점으로 설정했습니다.');
    });
    document.getElementById('ccBtnResetSim')?.addEventListener('click', () => {
      INDICATORS.forEach(ind => ind.criteria.forEach(c => { state.scores[`${ind.id}_${c.no}`] = c.options.length - 1; }));
      saveState();
      updateSummary();
      renderSimulator();
      renderExplorer();
      showToast('전 항목을 0점으로 초기화했습니다.');
    });
    document.getElementById('ccBtnOnlyLost')?.addEventListener('click', e => {
      state.simOnlyLost = !state.simOnlyLost;
      e.currentTarget.textContent = state.simOnlyLost ? '전체 지표 보기' : '감점 항목만 보기';
      renderSimulator();
    });
    document.querySelectorAll('#ccSimDomainTabs [data-sdom]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.simDomain = btn.getAttribute('data-sdom');
        document.querySelectorAll('#ccSimDomainTabs [data-sdom]').forEach(b => b.classList.toggle('active', b === btn));
        renderSimulator();
      });
    });
    document.getElementById('ccBtnExportJson')?.addEventListener('click', () => {
      const payload = JSON.stringify({
        exportedAt: new Date().toISOString(),
        portal: 'welfarego-childcenter-5th',
        scores: state.scores,
        docChecks: state.docChecks,
        calChecks: state.calChecks,
        intChecks: state.intChecks,
        abuseFlag: state.abuseFlag,
      }, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `지역아동센터_제5기평가_자가진단_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      showToast('자가진단 결과를 JSON 파일로 저장했습니다.');
    });
    document.getElementById('ccInputImportJson')?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || '{}'));
          if (parsed.scores) state.scores = parsed.scores;
          if (parsed.docChecks) state.docChecks = parsed.docChecks;
          if (parsed.calChecks) state.calChecks = parsed.calChecks;
          if (parsed.intChecks) state.intChecks = parsed.intChecks;
          state.abuseFlag = !!parsed.abuseFlag;
          saveState();
          updateSummary();
          renderExplorer();
          renderSimulator();
          showToast('저장된 자가진단 JSON을 불러왔습니다.');
        } catch (_) {
          showToast('올바른 자가진단 JSON 파일이 아닙니다.');
        }
      };
      reader.readAsText(file);
    });

    // Calendar & Interview & Guide controls
    document.querySelectorAll('#ccCycleTabs [data-cycle]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.calCycle = btn.getAttribute('data-cycle');
        document.querySelectorAll('#ccCycleTabs [data-cycle]').forEach(b => b.classList.toggle('active', b === btn));
        renderCalendar();
      });
    });
    document.querySelectorAll('#ccInterviewTypeTabs [data-itype]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.intType = btn.getAttribute('data-itype');
        document.querySelectorAll('#ccInterviewTypeTabs [data-itype]').forEach(b => b.classList.toggle('active', b === btn));
        renderInterview();
      });
    });
    ['ccCalcType', 'ccCalcTotal', 'ccCalcDisabled'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateSampleCalc);
      document.getElementById(id)?.addEventListener('change', updateSampleCalc);
    });

    // Modal controls
    document.getElementById('mCloseBtn')?.addEventListener('click', closeModal);
    document.getElementById('mPrintBtn')?.addEventListener('click', () => window.print());
    document.getElementById('mPrevBtn')?.addEventListener('click', () => {
      if (state.currentModalId > 1) openModal(state.currentModalId - 1);
    });
    document.getElementById('mNextBtn')?.addEventListener('click', () => {
      if (state.currentModalId < INDICATORS.length) openModal(state.currentModalId + 1);
    });
    document.getElementById('detailModal')?.addEventListener('click', e => {
      if (e.target.id === 'detailModal') closeModal();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.currentModalId !== null) closeModal();
    });

    // Init + hash/query
    const qParam = new URLSearchParams(location.search).get('q');
    if (qParam && searchInput) {
      searchInput.value = qParam.slice(0, 60);
      state.search = searchInput.value;
      if (clearBtn) clearBtn.hidden = false;
    }
    updateSummary();
    renderExplorer();

    const h = location.hash.replace(/^#/, '');
    if (h.startsWith('indicator-')) {
      const id = Number(h.replace('indicator-', ''));
      if (id >= 1 && id <= INDICATORS.length) openModal(id);
    } else if (['explorer', 'checklist', 'simulator', 'calendar', 'interview', 'guide'].includes(h)) {
      switchTab(h);
    }
  }

  /* =========================================================
     2. OPERATIONS MANUAL (/childcenter/operations)
     ========================================================= */
  function initCcOperations() {
    const root = document.getElementById('ccOpsApp');
    if (!root) return;

    const bandsEl = document.getElementById('cc-ops-grants-json');
    const BANDS = bandsEl ? JSON.parse(bandsEl.textContent) : [];
    const BAND_MAP = {};
    BANDS.forEach(b => { BAND_MAP[b.code] = b; });

    function switchOpsTab(tab) {
      document.querySelectorAll('.ops-tab-panel').forEach(p => { p.hidden = true; });
      const panel = document.getElementById('opstab-' + tab);
      if (panel) panel.hidden = false;
      const nav = document.getElementById('ccOpsNav');
      document.querySelectorAll('#ccOpsNav [data-opstab]').forEach(b => {
        const active = b.getAttribute('data-opstab') === tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      centerActiveSubtab(nav);
      try { history.replaceState(null, '', '#' + tab); } catch (_) {}
    }

    document.querySelectorAll('#ccOpsNav [data-opstab]').forEach(btn => {
      btn.addEventListener('click', () => switchOpsTab(btn.getAttribute('data-opstab')));
    });

    // Calc 1: Grants & Meals
    function calcGrants() {
      const out = document.getElementById('ccGrantOutput');
      if (!out) return;
      const band = BAND_MAP[document.getElementById('ccGrantBand')?.value] || BANDS[3] || BANDS[0];
      if (!band) return;
      const region = document.getElementById('ccGrantRegion')?.value || 'dong';
      const kids = Math.max(0, Number(document.getElementById('ccGrantMealKids')?.value || 0));
      const unit = Math.max(0, Number(document.getElementById('ccGrantMealUnit')?.value || 10000));
      const meals = Math.max(0, Number(document.getElementById('ccGrantMealDays')?.value || 21));
      const special = document.getElementById('ccGrantSpecial')?.checked ? 700000 : 0;
      const sat = document.getElementById('ccGrantSat')?.checked ? 300000 : 0;

      const labor = band.labor_monthly;
      const baseOp = region === 'eup' ? band.op_eup : band.op_dong;
      const mealMonthly = kids * unit * meals;
      const totalMonthly = labor + baseOp + special + sat + mealMonthly;

      out.innerHTML = `
        <div>
          <div class="out-line"><span>2026 월 인건비 기준 (법정 ${band.statutory_staff}명)</span><strong>${fmtWon(labor)}</strong></div>
          <div class="out-line"><span>월 기본운영비 (${region === 'eup' ? '읍·면 참고' : '동 지역 참고'})</span><strong>${fmtWon(baseOp)}</strong></div>
          ${special ? `<div class="out-line"><span>특수목적형 추가운영비 (장애·다문화·야간연장)</span><strong>+${fmtWon(special)}</strong></div>` : ''}
          ${sat ? `<div class="out-line"><span>토요운영 추가운영비</span><strong>+${fmtWon(sat)}</strong></div>` : ''}
          <div class="out-line"><span>월 아동급식비 (${kids}명 × ${meals}식 × ${unit.toLocaleString('ko-KR')}원)</span><strong>${fmtWon(mealMonthly)}</strong></div>
        </div>
        <div class="out-total">
          <div><strong style="font-size:0.86rem;">월 예상 지원 합계 (보조금+급식)</strong><div style="font-size:0.74rem;color:var(--gov-slate-600);">연간 환산 약 ${fmtWon(totalMonthly * 12)}</div></div>
          <span class="big">${fmtWon(totalMonthly)}</span>
        </div>
        <p style="font-size:0.74rem;color:var(--gov-slate-600);line-height:1.55;">
          ※ 인건비는 2026년 3% 인상 기준액(시설장 3,222천원 / 생활복지사 2,826천원)이며, 지자체별 호봉제·처우개선수당·급식단가 추가분은 별도 확인하세요.
        </p>
      `;
    }

    ['ccGrantBand', 'ccGrantRegion', 'ccGrantMealKids', 'ccGrantMealUnit', 'ccGrantMealDays', 'ccGrantSpecial', 'ccGrantSat'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', calcGrants);
      document.getElementById(id)?.addEventListener('change', calcGrants);
    });

    // Calc 2: Staffing · Area · Priority Ratio
    function calcStaffing() {
      const out = document.getElementById('ccOpsStfOutput');
      if (!out) return;
      const cap = Math.max(1, parseInt(document.getElementById('ccOpsCap')?.value || '29', 10));
      const genRule = Number(document.getElementById('ccOpsGenRule')?.value || '0.5');
      const pri = Math.max(0, parseInt(document.getElementById('ccOpsPriority')?.value || '0', 10));
      const gen = Math.max(0, parseInt(document.getElementById('ccOpsGeneral')?.value || '0', 10));
      const dis = Math.max(0, parseInt(document.getElementById('ccOpsDisabled')?.value || '0', 10));
      const area = Math.max(0, Number(document.getElementById('ccOpsArea')?.value || '0'));
      const rooms = Math.max(0, parseInt(document.getElementById('ccOpsRooms')?.value || '0', 10));
      const workers = Math.max(0, parseInt(document.getElementById('ccOpsWorkers')?.value || '0', 10));

      const totalKids = pri + gen;
      const disBonus = Math.min(dis, 5);
      const weightedKids = totalKids + disBonus;
      const maxGenAllowed = Math.ceil(cap * genRule);
      const priPct = totalKids > 0 ? (pri / totalKids) * 100 : 0;

      const reqWorkers = cap >= 30 ? (cap > 50 ? 4 : 3) : (cap >= 25 ? 2 : (cap >= 10 ? 1 : 0));
      const minArea = Math.max(82.5, Math.round(cap * 3.3 * 10) / 10);

      const okStaff = workers >= reqWorkers;
      const okGen = gen <= maxGenAllowed && weightedKids <= cap;
      const okArea = area >= minArea && rooms >= 2;
      const allOk = okStaff && okGen && okArea;

      out.innerHTML = `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:0.88rem;color:var(--gov-navy-dark);">종합 적정성 판정</strong>
            <span class="tag ${allOk ? 'tag-ok' : 'tag-danger'}">${allOk ? '전 항목 충족' : '보완 필요 항목 있음'}</span>
          </div>
          <div class="out-line">
            <span>법정 생활복지사 (정원 ${cap}인 기준 ${reqWorkers}명)</span>
            <strong style="color:${okStaff ? 'var(--gov-ok)' : 'var(--gov-danger)'};">현재 ${workers}명 (${okStaff ? '충족' : `${reqWorkers - workers}명 부족`})</strong>
          </div>
          <div class="out-line">
            <span>이용아동 · 장애가중현원 (정원 ${cap}명 한도)</span>
            <strong style="color:${weightedKids <= cap ? 'var(--gov-ok)' : 'var(--gov-danger)'};">실인원 ${totalKids}명 · 가중 ${weightedKids}명 (${weightedKids <= cap ? '적정' : '정원 초과'})</strong>
          </div>
          <div class="out-line">
            <span>일반아동 상한 (${Math.round(genRule * 100)}% 올림 = 최대 ${maxGenAllowed}명)</span>
            <strong style="color:${gen <= maxGenAllowed ? 'var(--gov-ok)' : 'var(--gov-danger)'};">현재 ${gen}명 (${gen <= maxGenAllowed ? `여유 ${maxGenAllowed - gen}명` : `${gen - maxGenAllowed}명 초과`})</strong>
          </div>
          <div class="out-line">
            <span>우선돌봄아동 비율 (실인원 기준)</span>
            <strong>${pri}명 (${priPct.toFixed(1)}%)</strong>
          </div>
          <div class="out-line">
            <span>전용면적 · 집단지도실 (최소 ${minArea}㎡ · 2실+)</span>
            <strong style="color:${okArea ? 'var(--gov-ok)' : 'var(--gov-danger)'};">${area}㎡ · ${rooms}실 (${okArea ? '충족' : '기준 미달'})</strong>
          </div>
        </div>
        <p style="font-size:0.74rem;color:var(--gov-slate-600);line-height:1.55;">
          • 일반아동 허용 상한은 <strong>신고정원 × ${Math.round(genRule * 100)}%의 소수점 이하 올림</strong>으로 산정합니다.<br>
          • 2025.12.25.부터 집단지도실은 어린이활동공간 환경유해인자 검사 및 전 센터 석면조사 의무 대상입니다.
        </p>
      `;
    }

    ['ccOpsCap', 'ccOpsGenRule', 'ccOpsPriority', 'ccOpsGeneral', 'ccOpsDisabled', 'ccOpsArea', 'ccOpsRooms', 'ccOpsWorkers'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', calcStaffing);
      document.getElementById(id)?.addEventListener('change', calcStaffing);
    });

    document.querySelectorAll('#ccStfPresetBar [data-cc-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cap = Number(btn.getAttribute('data-cc-preset'));
        document.getElementById('ccOpsCap').value = cap;
        document.getElementById('ccOpsPriority').value = Math.ceil(cap * 0.55);
        document.getElementById('ccOpsGeneral').value = Math.floor(cap * 0.4);
        document.getElementById('ccOpsDisabled').value = cap >= 25 ? 1 : 0;
        document.getElementById('ccOpsArea').value = Math.max(85, Math.ceil(cap * 3.5));
        document.getElementById('ccOpsRooms').value = cap >= 30 ? 3 : 2;
        document.getElementById('ccOpsWorkers').value = cap >= 30 ? 3 : (cap >= 25 ? 2 : 1);
        calcStaffing();
      });
    });

    // Tab 4 training filter
    document.querySelectorAll('#ccTrFilterTabs [data-trgrp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const grp = btn.getAttribute('data-trgrp');
        document.querySelectorAll('#ccTrFilterTabs [data-trgrp]').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('#ccTrainingTable tbody tr').forEach(tr => {
          tr.hidden = grp !== 'ALL' && tr.getAttribute('data-trgrp') !== grp;
        });
      });
    });

    calcGrants();
    calcStaffing();
    const h = location.hash.replace(/^#/, '');
    if (['grants', 'staffing', 'revisions', 'training', 'audit'].includes(h)) switchOpsTab(h);
  }

  /* =========================================================
     3. PRACTICAL TOOLS (/childcenter/tools)
     ========================================================= */
  function initCcTools() {
    const root = document.getElementById('ccToolsApp');
    const dataEl = document.getElementById('cc-tools-data');
    if (!root || !dataEl) return;
    const TDATA = JSON.parse(dataEl.textContent);

    // Org name / tel sync
    const orgNameEl = document.getElementById('ccToolsOrgName');
    const orgTelEl = document.getElementById('ccToolsOrgTel');
    const savedOrg = readJson(ORG_STORAGE_KEY, {});
    if (orgNameEl && savedOrg.org) orgNameEl.value = savedOrg.org;
    if (orgTelEl && savedOrg.tel) orgTelEl.value = savedOrg.tel;

    function saveOrgBar() {
      const cur = readJson(ORG_STORAGE_KEY, {});
      cur.org = (orgNameEl?.value || '').trim();
      cur.tel = (orgTelEl?.value || '').trim();
      writeJson(ORG_STORAGE_KEY, cur);
    }
    orgNameEl?.addEventListener('input', saveOrgBar);
    orgTelEl?.addEventListener('input', saveOrgBar);

    function currentOrgLabel() {
      const o = (orgNameEl?.value || '').trim() || '○○지역아동센터';
      const t = (orgTelEl?.value || '').trim();
      return t ? `${o} (문의: ${t})` : o;
    }

    function switchToolTab(tab) {
      document.querySelectorAll('.tool-tab-panel').forEach(p => { p.hidden = true; });
      const panel = document.getElementById('tooltab-' + tab);
      if (panel) panel.hidden = false;
      const nav = document.getElementById('ccToolsNav');
      document.querySelectorAll('#ccToolsNav [data-tooltab]').forEach(b => {
        const active = b.getAttribute('data-tooltab') === tab;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      centerActiveSubtab(nav);
      try { history.replaceState(null, '', '#' + tab); } catch (_) {}
    }
    document.querySelectorAll('#ccToolsNav [data-tooltab]').forEach(btn => {
      btn.addEventListener('click', () => switchToolTab(btn.getAttribute('data-tooltab')));
    });

    function runPrint(cls) {
      document.body.classList.add(cls);
      const cleanup = () => document.body.classList.remove(cls);
      window.addEventListener('afterprint', cleanup, { once: true });
      window.print();
      setTimeout(cleanup, 1200);
    }

    /* ----- TOOL 1: 우선돌봄 · 법정인력 · 면적 판정기 ----- */
    const ratioStore = readJson(RATIO_STORAGE_KEY, { current: null, history: [] });
    const rtIds = ['rtCap', 'rtRule', 'rtArea', 'rtRooms', 'rtDirector', 'rtWorkers', 'rtBasic', 'rtSingle', 'rtMulti', 'rtDisabled', 'rtSpecial', 'rtGeneral'];
    if (ratioStore.current) {
      rtIds.forEach(id => {
        const el = document.getElementById(id);
        if (el && ratioStore.current[id] !== undefined) el.value = ratioStore.current[id];
      });
    }

    function readRatioInputs() {
      const obj = {};
      rtIds.forEach(id => { obj[id] = document.getElementById(id)?.value ?? ''; });
      return obj;
    }

    function renderRatio() {
      const v = readRatioInputs();
      ratioStore.current = v;
      writeJson(RATIO_STORAGE_KEY, ratioStore);

      const cap = Math.max(1, parseInt(v.rtCap || '29', 10));
      const rule = Number(v.rtRule || '0.5');
      const area = Math.max(0, Number(v.rtArea || '0'));
      const rooms = Math.max(0, parseInt(v.rtRooms || '0', 10));
      const dir = Math.max(0, parseInt(v.rtDirector || '0', 10));
      const wrk = Math.max(0, parseInt(v.rtWorkers || '0', 10));

      const basic = Math.max(0, parseInt(v.rtBasic || '0', 10));
      const single = Math.max(0, parseInt(v.rtSingle || '0', 10));
      const multi = Math.max(0, parseInt(v.rtMulti || '0', 10));
      const dis = Math.max(0, parseInt(v.rtDisabled || '0', 10));
      const spec = Math.max(0, parseInt(v.rtSpecial || '0', 10));
      const gen = Math.max(0, parseInt(v.rtGeneral || '0', 10));

      const priTotal = basic + single + multi + dis + spec;
      const realTotal = priTotal + gen;
      const disBonus = Math.min(dis, 5);
      const weighted = realTotal + disBonus;
      const maxGen = Math.ceil(cap * rule);
      const priPct = realTotal > 0 ? (priTotal / realTotal) * 100 : 0;

      const reqWrk = cap >= 30 ? (cap > 50 ? 4 : 3) : (cap >= 25 ? 2 : (cap >= 10 ? 1 : 0));
      const laborBase = 3222000 + reqWrk * 2826000;
      const minArea = Math.max(82.5, Math.round(cap * 3.3 * 10) / 10);

      const okPri = gen <= maxGen && weighted <= cap;
      const okStaff = dir >= 1 && wrk >= reqWrk;
      const okArea = area >= minArea && rooms >= 2;
      const allOk = okPri && okStaff && okArea;

      document.getElementById('ccRatioPrintMeta').textContent = `${currentOrgLabel()} · 점검일 ${TDATA.todayIso} · 신고정원 ${cap}명`;
      document.getElementById('ccRatioOutput').innerHTML = `
        <div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:0.9rem;color:var(--gov-navy-dark);">2026 기준 종합 판정 결과</strong>
            <span class="tag ${allOk ? 'tag-ok' : 'tag-danger'}">${allOk ? '전 항목 기준 충족' : '보완 필요'}</span>
          </div>
          <div class="out-line"><span>우선돌봄아동 합계 (특례 ${spec}명 포함)</span><strong>${priTotal}명 (${priPct.toFixed(1)}%)</strong></div>
          <div class="out-line"><span>일반아동 현원 / 허용 상한(${Math.round(rule * 100)}% 올림)</span><strong style="color:${gen <= maxGen ? 'var(--gov-ok)' : 'var(--gov-danger)'};">${gen}명 / 최대 ${maxGen}명 (${gen <= maxGen ? `추가 ${maxGen - gen}명 가능` : `${gen - maxGen}명 초과`})</strong></div>
          <div class="out-line"><span>실인원 · 장애아동 가중현원(+${disBonus}명)</span><strong style="color:${weighted <= cap ? 'var(--gov-ok)' : 'var(--gov-danger)'};">실 ${realTotal}명 · 가중 ${weighted}명 / 정원 ${cap}명</strong></div>
          <div class="out-line"><span>법정종사자 (시설장 1 + 생복 ${reqWrk}명 필요)</span><strong style="color:${okStaff ? 'var(--gov-ok)' : 'var(--gov-danger)'};">시설장 ${dir} + 생복 ${wrk}명 (${okStaff ? '충족' : '부족'})</strong></div>
          <div class="out-line"><span>전용면적 · 집단지도실 (최소 ${minArea}㎡ · 2실+)</span><strong style="color:${okArea ? 'var(--gov-ok)' : 'var(--gov-danger)'};">${area}㎡ · ${rooms}실 (${okArea ? '충족' : '보완 필요'})</strong></div>
        </div>
        <div class="out-total">
          <div><strong style="font-size:0.84rem;">2026 월 인건비 기준액</strong><div style="font-size:0.74rem;color:var(--gov-slate-600);">시설장 3,222천원 + 생복 ${reqWrk}명×2,826천원</div></div>
          <span class="big">${fmtWon(laborBase)}</span>
        </div>
      `;
    }

    function renderRatioHist() {
      const list = document.getElementById('ccRatioHistList');
      const cnt = document.getElementById('ccRatioHistCount');
      const hist = ratioStore.history || [];
      if (cnt) cnt.textContent = `(${hist.length}건)`;
      if (!list) return;
      if (!hist.length) {
        list.innerHTML = `<div class="tool-history-empty">저장된 현황 점검 내역이 없습니다. 상단 [현재 현황 저장]을 눌러 월별 기록을 보관하세요.</div>`;
        return;
      }
      list.innerHTML = hist.map((item, idx) => `
        <div class="rec-saved-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:0.82rem;">${esc(item.savedAt)} · 정원 ${esc(item.data.rtCap)}명 (우선 ${item.priTotal} / 일반 ${esc(item.data.rtGeneral)})</strong>
            <div style="display:flex;gap:5px;">
              <button type="button" class="btn btn-xs btn-soft" data-rt-load="${idx}">불러오기</button>
              <button type="button" class="btn btn-xs" data-rt-del="${idx}">삭제</button>
            </div>
          </div>
        </div>
      `).join('');
      list.querySelectorAll('[data-rt-load]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = ratioStore.history[Number(btn.getAttribute('data-rt-load'))];
          if (!item) return;
          rtIds.forEach(id => { const el = document.getElementById(id); if (el) el.value = item.data[id]; });
          renderRatio();
          showToast('저장된 현황 점검표를 불러왔습니다.');
        });
      });
      list.querySelectorAll('[data-rt-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          ratioStore.history.splice(Number(btn.getAttribute('data-rt-del')), 1);
          writeJson(RATIO_STORAGE_KEY, ratioStore);
          renderRatioHist();
        });
      });
    }

    rtIds.forEach(id => {
      document.getElementById(id)?.addEventListener('input', renderRatio);
      document.getElementById(id)?.addEventListener('change', renderRatio);
    });
    document.getElementById('btnCcRatioSave')?.addEventListener('click', () => {
      const data = readRatioInputs();
      const priTotal = ['rtBasic', 'rtSingle', 'rtMulti', 'rtDisabled', 'rtSpecial'].reduce((s, k) => s + (parseInt(data[k] || '0', 10) || 0), 0);
      ratioStore.history = [{ savedAt: new Date().toLocaleString('ko-KR'), priTotal, data }, ...(ratioStore.history || [])].slice(0, 30);
      writeJson(RATIO_STORAGE_KEY, ratioStore);
      renderRatioHist();
      showToast('현재 우선돌봄·인력·면적 점검 현황을 저장했습니다.');
    });
    document.getElementById('btnCcRatioClearHist')?.addEventListener('click', () => {
      ratioStore.history = [];
      writeJson(RATIO_STORAGE_KEY, ratioStore);
      renderRatioHist();
    });
    document.getElementById('btnCcRatioPrint')?.addEventListener('click', () => {
      renderRatio();
      runPrint('print-cc-ratio');
    });
    renderRatio();
    renderRatioHist();

    /* ----- TOOL 2: 아동 관찰 · 상담 · 프로그램 문구 생성기 ----- */
    const REC_SCHEMAS = {
      obs: {
        title: '아동 일상·정서 관찰일지',
        groups: [
          { label: '등원·정서 상태', chips: ['밝은 표정으로 스스로 인사하며 등원함', '다소 피곤한 기색으로 조용히 착석함', '학교에서 있었던 즐거운 일을 먼저 이야기함', '작은 일에 예민해져 잠시 감정이 격해짐'] },
          { label: '학습·생활 습관', chips: ['학교 숙제와 기초 학습지를 집중해 끝까지 완수함', '어려운 수학 문제를 질문하며 도움을 요청함', '급식 전 손씻기·정리정돈을 스스로 실천함', '편식하던 채소 반찬을 조금씩 시도함'] },
          { label: '또래관계·참여', chips: ['동생 아동의 보드게임 규칙을 친절히 알려줌', '모둠 활동에서 자기 의견을 차분히 발표함', '또래와 사소한 의견 충돌 후 대화를 통해 화해함', '혼자 놀기를 선호해 소그룹 놀이로 자연스럽게 초대함'] },
          { label: '종사자 지지·귀가', chips: ['노력한 과정을 구체적으로 칭찬해 자존감을 지지함', '1:1 경청 대화를 통해 감정 조절 방법을 함께 연습함', '보호자 도착 확인 후 오늘의 긍정 변화를 직접 인계함', '안전귀가 동의 기준에 따라 귀가 및 도착 확인 완료'] },
        ],
      },
      counsel: {
        title: '아동·보호자 정기 상담일지',
        groups: [
          { label: '상담 유형·방법', chips: ['상반기 정기 개별상담(센터 상담실 대면)', '하반기 정기 개별상담(센터 상담실 대면)', '보호자 유선 정기 상담 및 성장 공유', '학습·또래 고민 수시 개별상담'] },
          { label: '아동·보호자 호소 및 강점', chips: ['교과 학습 중 읽기·연산 보충에 대한 욕구를 표현함', '미술·만들기 활동에서 높은 몰입도와 창의성을 보임', '가정 내 맞벌이 일정으로 방과 후 저녁 돌봄과 급식에 높은 만족을 표함', '또래 친구들과 어울리고 싶으나 먼저 다가가기를 어려워함'] },
          { label: '종사자 소견 및 지원계획', chips: ['기초학습 멘토링(주 2회) 연계 및 칭찬 스티커로 학습 흥미 강화 예정', '소그룹 협동·문화체험 역할 부여를 통해 또래관계 자신감 향상 지원', '보호자와 월 1회 이상 알림장·유선으로 학습·정서 변화 지속 공유', '필요 시 지역 Wee센터·청소년상담복지센터 전문검사 연계 검토'] },
        ],
      },
      program: {
        title: '문화·교육·특화 프로그램 진행·평가 기록',
        groups: [
          { label: '프로그램 영역·참여', chips: ['아동자치회 사전 투표를 반영한 문화체험 프로그램 진행', '수준별 맞춤 기초학습·독서논술 교육프로그램 운영', '지역 자원을 연계한 특화(진로·생태·예술) 프로그램 실시', '참여 아동 전원이 안전수칙 안내 후 적극적으로 활동에 몰입함'] },
          { label: '아동 반응·성과', chips: ['직접 작품을 완성하며 높은 성취감과 자기표현력을 보임', '고학년이 저학년을 돕는 협동 분위기가 자연스럽게 형성됨', '활동 종료 후 소감 나누기에서 다음 회기 희망 주제를 직접 제안함'] },
          { label: '평가 및 차기 환류', chips: ['도입부 안내 시간을 5분 단축하고 체험 시간을 늘려 집중도 개선 예정', '아동 만족도 및 의견수렴 결과를 차기 월간·연간 사업계획에 반영함', '완성 작품은 센터 복도 전시 및 보호자 가정통신문으로 공유 예정'] },
        ],
      },
    };

    const recState = {
      mode: 'obs',
      style: 0,
      selected: new Set(),
      saved: readJson(RECORD_STORAGE_KEY, []),
    };

    function renderRecChips() {
      const schema = REC_SCHEMAS[recState.mode];
      const box = document.getElementById('ccRecChipGroups');
      if (!box || !schema) return;
      box.innerHTML = schema.groups.map((g, gIdx) => `
        <div class="rec-group">
          <div style="font-size:0.78rem;font-weight:800;color:var(--gov-navy);margin-bottom:6px;">${gIdx + 1}. ${esc(g.label)}</div>
          <div class="rec-chips">
            ${g.chips.map(ch => {
              const on = recState.selected.has(ch);
              return `<button type="button" class="rec-chip ${on ? 'on' : ''}" data-rchip="${esc(ch)}">${esc(ch)}</button>`;
            }).join('')}
          </div>
        </div>
      `).join('');

      box.querySelectorAll('[data-rchip]').forEach(btn => {
        btn.addEventListener('click', () => {
          const val = btn.getAttribute('data-rchip');
          if (recState.selected.has(val)) recState.selected.delete(val);
          else recState.selected.add(val);
          renderRecChips();
          buildRecText();
        });
      });
    }

    function buildRecText() {
      const date = document.getElementById('ccRecDate')?.value || TDATA.todayIso;
      const child = (document.getElementById('ccRecChild')?.value || '○○ 아동').trim();
      const writer = (document.getElementById('ccRecWriter')?.value || '담당 종사자').trim();
      const schema = REC_SCHEMAS[recState.mode];
      const picks = [];
      schema.groups.forEach(g => {
        const chosen = g.chips.filter(c => recState.selected.has(c));
        if (chosen.length) picks.push({ label: g.label, items: chosen });
      });

      const ta = document.getElementById('ccRecResultText');
      if (!ta) return;
      if (!picks.length) {
        ta.value = `[${date}] ${child} — 왼쪽에서 관찰·상담·활동 항목을 2개 이상 선택하면 육하원칙 기록 문안이 자동 생성됩니다.`;
        auditRecText();
        return;
      }

      const flat = picks.flatMap(p => p.items);
      let text = '';
      if (recState.style === 0) {
        text = `[${date} / ${schema.title}] 대상: ${child} (작성: ${writer})\n` +
          `${child}은(는) ${flat.join('. ')}. 향후에도 아동의 개별 욕구와 정서 변화를 세심히 관찰하여 개별아동지원계획 및 보호자 소통에 지속 반영할 예정임.`;
      } else if (recState.style === 1) {
        text = `[${date} · ${schema.title}] 대상: ${child} / 작성: ${writer}\n` +
          picks.map(p => `• ${p.label}: ${p.items.join(', ')}`).join('\n');
      } else {
        text = `[${date}] ${child} ${schema.title}\n` +
          `1) 주요 관찰·논의 내용: ${flat.slice(0, Math.max(1, flat.length - 1)).join('. ')}.\n` +
          `2) 종사자 지원·후속 조치: ${flat[flat.length - 1]}.\n` +
          `3) 작성자: ${writer}`;
      }
      ta.value = text;
      auditRecText();
    }

    function auditRecText() {
      const box = document.getElementById('ccRecAuditFeedback');
      const txt = (document.getElementById('ccRecResultText')?.value || '').trim();
      if (!box) return;
      const badWords = ['특이사항 없음', '잘 지냄', '무난함', '이상 없음', '즐겁게 참여함'];
      const hit = badWords.find(w => txt.includes(w));
      if (hit) {
        box.innerHTML = `<div class="audit-trap" style="padding:8px 12px;font-size:0.78rem;"><strong>평가 감점 주의:</strong> ‘${esc(hit)}’ 같은 단답 표현은 개별성 부족으로 감점될 수 있습니다. 구체적 행동·발화·조치를 보완하세요.</div>`;
      } else if (txt.length >= 60) {
        box.innerHTML = `<div class="audit-fix" style="padding:8px 12px;font-size:0.78rem;"><strong>기록 품질 양호:</strong> 구체적 상황·반응·종사자 지원이 포함된 기록입니다 (${txt.length}자).</div>`;
      } else {
        box.innerHTML = `<div style="font-size:0.76rem;color:var(--gov-slate-600);">항목을 2~4개 이상 선택해 구체적인 문안을 완성해 보세요.</div>`;
      }
    }

    function renderRecSaved() {
      const list = document.getElementById('ccRecSavedList');
      if (!list) return;
      if (!recState.saved.length) {
        list.innerHTML = `<div class="tool-history-empty">저장된 기록이 없습니다. 문안 작성 후 [보관함에 저장]을 눌러 누적 관리하세요.</div>`;
        return;
      }
      list.innerHTML = recState.saved.map((item, idx) => `
        <div class="rec-saved-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
            <strong style="font-size:0.8rem;">[${esc(item.date)}] ${esc(item.child)} · ${esc(item.title)}</strong>
            <div style="display:flex;gap:4px;">
              <button type="button" class="btn btn-xs btn-soft" data-rs-load="${idx}">편집창 열기</button>
              <button type="button" class="btn btn-xs" data-rs-del="${idx}">삭제</button>
            </div>
          </div>
          <div class="tool-history-sub">${esc(item.text.slice(0, 110))}${item.text.length > 110 ? '…' : ''}</div>
        </div>
      `).join('');

      list.querySelectorAll('[data-rs-load]').forEach(btn => {
        btn.addEventListener('click', () => {
          const it = recState.saved[Number(btn.getAttribute('data-rs-load'))];
          if (!it) return;
          document.getElementById('ccRecDate').value = it.date;
          document.getElementById('ccRecChild').value = it.child;
          document.getElementById('ccRecWriter').value = it.writer;
          document.getElementById('ccRecResultText').value = it.text;
          auditRecText();
          showToast('저장된 기록을 편집창에 불러왔습니다.');
        });
      });
      list.querySelectorAll('[data-rs-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          recState.saved.splice(Number(btn.getAttribute('data-rs-del')), 1);
          writeJson(RECORD_STORAGE_KEY, recState.saved);
          renderRecSaved();
        });
      });
    }

    document.querySelectorAll('#ccRecModeBar [data-recmode]').forEach(btn => {
      btn.addEventListener('click', () => {
        recState.mode = btn.getAttribute('data-recmode');
        recState.selected.clear();
        document.querySelectorAll('#ccRecModeBar [data-recmode]').forEach(b => b.classList.toggle('active', b === btn));
        // preselect first chip of first two groups
        const g = REC_SCHEMAS[recState.mode].groups;
        if (g[0]) recState.selected.add(g[0].chips[0]);
        if (g[1]) recState.selected.add(g[1].chips[0]);
        renderRecChips();
        buildRecText();
      });
    });
    document.querySelectorAll('#ccRecStyleBar [data-recstyle]').forEach(btn => {
      btn.addEventListener('click', () => {
        recState.style = Number(btn.getAttribute('data-recstyle'));
        document.querySelectorAll('#ccRecStyleBar [data-recstyle]').forEach(b => b.classList.toggle('active', b === btn));
        buildRecText();
      });
    });
    ['ccRecDate', 'ccRecChild', 'ccRecWriter'].forEach(id => document.getElementById(id)?.addEventListener('input', buildRecText));
    document.getElementById('ccRecResultText')?.addEventListener('input', auditRecText);
    document.getElementById('btnCcRecCopy')?.addEventListener('click', async () => {
      const txt = document.getElementById('ccRecResultText')?.value || '';
      try { await navigator.clipboard.writeText(txt); showToast('기록 문안을 클립보드에 복사했습니다.'); }
      catch (_) { showToast('복사 권한을 확인해 주세요.'); }
    });
    document.getElementById('btnCcRecSave')?.addEventListener('click', () => {
      const text = (document.getElementById('ccRecResultText')?.value || '').trim();
      if (!text) return;
      recState.saved.unshift({
        date: document.getElementById('ccRecDate')?.value || TDATA.todayIso,
        child: (document.getElementById('ccRecChild')?.value || '').trim() || '아동',
        writer: (document.getElementById('ccRecWriter')?.value || '').trim(),
        title: REC_SCHEMAS[recState.mode].title,
        text,
      });
      recState.saved = recState.saved.slice(0, 60);
      writeJson(RECORD_STORAGE_KEY, recState.saved);
      renderRecSaved();
      showToast('보관함에 저장했습니다.');
    });
    document.getElementById('btnCcRecReset')?.addEventListener('click', () => {
      recState.selected.clear();
      renderRecChips();
      buildRecText();
    });
    document.getElementById('btnCcRecClear')?.addEventListener('click', () => {
      recState.saved = [];
      writeJson(RECORD_STORAGE_KEY, recState.saved);
      renderRecSaved();
    });
    document.getElementById('btnCcRecCsv')?.addEventListener('click', () => {
      if (!recState.saved.length) { showToast('내보낼 저장 기록이 없습니다.'); return; }
      const rows = [['일자', '구분', '대상', '작성자', '기록내용'], ...recState.saved.map(r => [r.date, r.title, r.child, r.writer, r.text])];
      const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `지역아동센터_관찰상담기록_${TDATA.todayIso}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    document.getElementById('btnCcRecPrint')?.addEventListener('click', () => {
      document.getElementById('ccRecPrintTitle').textContent = `${REC_SCHEMAS[recState.mode].title}`;
      document.getElementById('ccRecPrintMeta').textContent = `${currentOrgLabel()} · 일자: ${document.getElementById('ccRecDate')?.value || TDATA.todayIso} · 대상: ${document.getElementById('ccRecChild')?.value || ''} · 작성: ${document.getElementById('ccRecWriter')?.value || ''}`;
      document.getElementById('ccRecPrintBody').textContent = document.getElementById('ccRecResultText')?.value || '';
      runPrint('print-cc-record');
    });

    // default preselect
    recState.selected.add(REC_SCHEMAS.obs.groups[0].chips[0]);
    recState.selected.add(REC_SCHEMAS.obs.groups[1].chips[0]);
    recState.selected.add(REC_SCHEMAS.obs.groups[3].chips[0]);
    renderRecChips();
    buildRecText();
    renderRecSaved();

    /* ----- TOOL 3: 2026 월간 급식일수 · 급식비 정산 달력 ----- */
    const mealsStore = readJson(MEALS_STORAGE_KEY, { month: TDATA.defaultMonth, kids: 25, unit: 10000, attRate: 92, memo: '', days: {}, history: [] });
    const mlMonthEl = document.getElementById('mlMonth');
    const mlKidsEl = document.getElementById('mlKids');
    const mlUnitEl = document.getElementById('mlUnit');
    const mlAttEl = document.getElementById('mlAttRate');
    const mlMemoEl = document.getElementById('mlMemo');

    if (mlMonthEl) mlMonthEl.value = String(mealsStore.month || TDATA.defaultMonth);
    if (mlKidsEl) mlKidsEl.value = String(mealsStore.kids || 25);
    if (mlUnitEl) mlUnitEl.value = String(mealsStore.unit || 10000);
    if (mlAttEl) mlAttEl.value = String(mealsStore.attRate || 92);
    if (mlMemoEl && mealsStore.memo) mlMemoEl.value = mealsStore.memo;

    function getMonthKey(m) { return `2026-${String(m).padStart(2, '0')}`; }

    function ensureMonthDays(m, preset = 'term') {
      const key = getMonthKey(m);
      if (!mealsStore.days[key]) {
        applyMealPreset(m, preset, false);
      }
      return mealsStore.days[key];
    }

    function applyMealPreset(m, preset, save = true) {
      const key = getMonthKey(m);
      const lastDay = new Date(2026, m, 0).getDate();
      const map = {};
      for (let d = 1; d <= lastDay; d++) {
        const iso = `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dow = new Date(2026, m - 1, d).getDay();
        const isHol = !!TDATA.holidaysMap[iso];
        if (preset === 'clear') {
          map[d] = 0;
        } else if (preset === 'term') {
          map[d] = (dow >= 1 && dow <= 5 && !isHol) ? 1 : 0;
        } else if (preset === 'vacation') {
          map[d] = (dow >= 1 && dow <= 5 && !isHol) ? 2 : 0;
        } else if (preset === 'term_sat') {
          if (dow >= 1 && dow <= 5 && !isHol) map[d] = 1;
          else if (dow === 6 && !isHol) map[d] = 2;
          else map[d] = 0;
        }
      }
      mealsStore.days[key] = map;
      if (save) writeJson(MEALS_STORAGE_KEY, mealsStore);
    }

    function renderMealCalendar() {
      const m = parseInt(mlMonthEl?.value || String(TDATA.defaultMonth), 10);
      const kids = Math.max(1, parseInt(mlKidsEl?.value || '25', 10));
      const unit = Math.max(0, parseInt(mlUnitEl?.value || '10000', 10));
      const attRate = Math.max(50, Math.min(100, parseInt(mlAttEl?.value || '92', 10)));
      const memo = mlMemoEl?.value || '';

      mealsStore.month = m;
      mealsStore.kids = kids;
      mealsStore.unit = unit;
      mealsStore.attRate = attRate;
      mealsStore.memo = memo;

      const dayMap = ensureMonthDays(m, (m === 1 || m === 2 || m === 8) ? 'vacation' : 'term');
      writeJson(MEALS_STORAGE_KEY, mealsStore);

      const firstDow = new Date(2026, m - 1, 1).getDay();
      const lastDay = new Date(2026, m, 0).getDate();
      const grid = document.getElementById('ccMealCalGrid');
      if (!grid) return;

      let html = '';
      for (let i = 0; i < firstDow; i++) html += `<div class="cal-cell is-empty"></div>`;

      let termDays = 0, vacDays = 0, spDays = 0;
      for (let d = 1; d <= lastDay; d++) {
        const iso = `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dow = new Date(2026, m - 1, d).getDay();
        const holRaw = TDATA.holidaysMap[iso];
        const holName = holRaw ? (typeof holRaw === 'string' ? holRaw : (holRaw.name || '')) : '';
        const st = Number(dayMap[d] || 0);
        if (st === 1) termDays++;
        else if (st === 2) vacDays++;
        else if (st === 3) spDays++;

        const cellCls = st === 1 ? 'st-use' : (st === 2 ? 'st-hol' : (st === 3 ? 'st-unused' : ''));
        const badge = st === 1 ? `<span class="cal-st-badge b-use">학기 1식</span>`
          : (st === 2 ? `<span class="cal-st-badge b-hol">종일 2식</span>`
            : (st === 3 ? `<span class="cal-st-badge b-un">체험·특식</span>` : ''));
        const numCls = holName || dow === 0 ? 'sun' : (dow === 6 ? 'sat' : '');

        html += `
          <button type="button" class="cal-cell ${cellCls}" data-mlday="${d}">
            <div class="cal-day-top">
              <span class="cal-day-num ${numCls}">${d}</span>
              ${holName ? `<span class="cal-hol-lbl">${esc(holName)}</span>` : ''}
            </div>
            ${badge}
          </button>
        `;
      }
      grid.innerHTML = html;

      grid.querySelectorAll('[data-mlday]').forEach(cell => {
        cell.addEventListener('click', () => {
          const d = Number(cell.getAttribute('data-mlday'));
          dayMap[d] = ((Number(dayMap[d] || 0)) + 1) % 4;
          renderMealCalendar();
        });
      });

      const opDays = termDays + vacDays + spDays;
      const totalMealsPerChild = termDays * 1 + vacDays * 2 + spDays * 1;
      const maxBudget = totalMealsPerChild * kids * unit;
      const estAttMeals = Math.round(totalMealsPerChild * kids * (attRate / 100));
      const estBudget = estAttMeals * unit;

      document.getElementById('ccMealsPrintTitle').textContent = `2026년 ${m}월 지역아동센터 급식 운영일정 및 급식비 정산표`;
      document.getElementById('ccMealsPrintMeta').textContent = `${currentOrgLabel()} · 대상아동 ${kids}명 · 1식 ${unit.toLocaleString('ko-KR')}원`;

      document.getElementById('ccMealOutput').innerHTML = `
        <div>
          <div class="out-line"><span>2026년 ${m}월 총 운영일수</span><strong>${opDays}일 (학기 ${termDays} · 종일 ${vacDays} · 체험 ${spDays})</strong></div>
          <div class="out-line"><span>아동 1인당 월 총 급식 끼니수</span><strong>${totalMealsPerChild}식</strong></div>
          <div class="out-line"><span>전원 출석(100%) 기준 월 급식 예산</span><strong>${fmtWon(maxBudget)}</strong></div>
          <div class="out-line"><span>예상 출석률(${attRate}%) 반영 실급식 연인원</span><strong>${estAttMeals.toLocaleString('ko-KR')}식</strong></div>
        </div>
        <div class="out-total">
          <div><strong style="font-size:0.86rem;">예상 실집행 급식비 (${attRate}%)</strong><div style="font-size:0.74rem;color:var(--gov-slate-600);">1식 ${unit.toLocaleString('ko-KR')}원 기준</div></div>
          <span class="big">${fmtWon(estBudget)}</span>
        </div>
        <p style="font-size:0.74rem;color:var(--gov-slate-600);line-height:1.55;">
          • <strong>위생 필수:</strong> 매일 검식일지 작성, 보존식 100g 이상(-18℃ 144시간) 보관, 급식종사자 보건증(연 1회) 유효기간 준수.<br>
          ${memo ? `• <strong>안내 메모:</strong> ${esc(memo)}` : ''}
        </p>
      `;
    }

    function renderMealHist() {
      const list = document.getElementById('ccMealHistList');
      const cnt = document.getElementById('ccMealHistCount');
      const hist = mealsStore.history || [];
      if (cnt) cnt.textContent = `(${hist.length}건)`;
      if (!list) return;
      if (!hist.length) {
        list.innerHTML = `<div class="tool-history-empty">저장된 월간 급식 정산 내역이 없습니다.</div>`;
        return;
      }
      list.innerHTML = hist.map((h, idx) => `
        <div class="rec-saved-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:0.82rem;">2026년 ${h.month}월 · ${h.kids}명 · ${h.unit.toLocaleString('ko-KR')}원 (${esc(h.savedAt)})</strong>
            <div style="display:flex;gap:5px;">
              <button type="button" class="btn btn-xs btn-soft" data-ml-load="${idx}">불러오기</button>
              <button type="button" class="btn btn-xs" data-ml-del="${idx}">삭제</button>
            </div>
          </div>
        </div>
      `).join('');
      list.querySelectorAll('[data-ml-load]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = mealsStore.history[Number(btn.getAttribute('data-ml-load'))];
          if (!item) return;
          mlMonthEl.value = String(item.month);
          mlKidsEl.value = String(item.kids);
          mlUnitEl.value = String(item.unit);
          mlAttEl.value = String(item.attRate);
          if (mlMemoEl) mlMemoEl.value = item.memo || '';
          mealsStore.days[getMonthKey(item.month)] = { ...item.dayMap };
          renderMealCalendar();
          showToast(`2026년 ${item.month}월 급식 달력을 불러왔습니다.`);
        });
      });
      list.querySelectorAll('[data-ml-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          mealsStore.history.splice(Number(btn.getAttribute('data-ml-del')), 1);
          writeJson(MEALS_STORAGE_KEY, mealsStore);
          renderMealHist();
        });
      });
    }

    [mlMonthEl, mlKidsEl, mlUnitEl, mlAttEl, mlMemoEl].forEach(el => {
      el?.addEventListener('input', renderMealCalendar);
      el?.addEventListener('change', renderMealCalendar);
    });
    document.querySelectorAll('[data-ml-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = parseInt(mlMonthEl?.value || String(TDATA.defaultMonth), 10);
        applyMealPreset(m, btn.getAttribute('data-ml-preset'));
        renderMealCalendar();
      });
    });
    document.getElementById('btnCcMealSave')?.addEventListener('click', () => {
      const m = parseInt(mlMonthEl?.value || String(TDATA.defaultMonth), 10);
      mealsStore.history = [{
        savedAt: new Date().toLocaleString('ko-KR'),
        month: m,
        kids: parseInt(mlKidsEl.value || '25', 10),
        unit: parseInt(mlUnitEl.value || '10000', 10),
        attRate: parseInt(mlAttEl.value || '92', 10),
        memo: mlMemoEl?.value || '',
        dayMap: { ...ensureMonthDays(m) },
      }, ...(mealsStore.history || [])].slice(0, 24);
      writeJson(MEALS_STORAGE_KEY, mealsStore);
      renderMealHist();
      showToast(`2026년 ${m}월 급식 정산 달력을 저장했습니다.`);
    });
    document.getElementById('btnCcMealClearHist')?.addEventListener('click', () => {
      mealsStore.history = [];
      writeJson(MEALS_STORAGE_KEY, mealsStore);
      renderMealHist();
    });
    document.getElementById('btnCcMealPrint')?.addEventListener('click', () => {
      renderMealCalendar();
      runPrint('print-cc-meals');
    });
    renderMealCalendar();
    renderMealHist();

    /* ----- TOOL 4: 안전한 귀가 · 통학버스 일지 ----- */
    function defaultShuttleGroups() {
      return [
        {
          car: '1호차 통학버스 (70어 1234)', driver: '박운전', escort: '이돌봄 생활복지사',
          rows: [
            { name: '김○○', grade: '초2', type: '통학버스', place: '행복아파트 정문', dep: '18:30', arr: '18:40', handoff: '모(김○○)', note: '안전띠·직접 인계 완료' },
            { name: '이○○', grade: '초3', type: '통학버스', place: '중앙초 앞 횡단보도', dep: '18:30', arr: '18:47', handoff: '조모', note: '동승자 하차 지도 완료' },
            { name: '박○○', grade: '초1', type: '통학버스', place: '푸른빌라 입구', dep: '18:30', arr: '18:55', handoff: '부(박○○)', note: '잔류아동 확인 벨 점검' },
          ],
        },
        {
          car: '2호차 통학버스 (71어 5678)', driver: '최운전', escort: '김복지 생활복지사',
          rows: [
            { name: '정○○', grade: '초4', type: '통학버스', place: '남부시장 사거리', dep: '19:00', arr: '19:12', handoff: '모', note: '안전 인계' },
          ],
        },
        {
          car: '보호자 인계 · 자력귀가 명단', driver: '이돌봄 생활복지사', escort: '시설장 확인',
          rows: [
            { name: '최○○', grade: '초5', type: '자력귀가(동의)', place: '도보 5분 자택', dep: '18:50', arr: '18:56', handoff: '도착 문자 확인', note: '자력귀가 동의서 비치' },
            { name: '강○○', grade: '초2', type: '보호자 직접인계', place: '센터 현관', dep: '19:10', arr: '19:10', handoff: '부(강○○)', note: '보호자 직접 방문 인계' },
          ],
        },
      ];
    }

    const shStore = readJson(SHUTTLE_STORAGE_KEY, {
      date: TDATA.todayIso,
      activeGrp: 0,
      checks: { r1: true, r2: true, r3: true, r4: true, r5: true },
      groups: defaultShuttleGroups(),
      history: [],
    });
    if (!shStore.groups || shStore.groups.length < 3) shStore.groups = defaultShuttleGroups();

    const shDateEl = document.getElementById('ccShDate');
    const shCarEl = document.getElementById('ccShCar');
    const shDriverEl = document.getElementById('ccShDriver');
    const shEscortEl = document.getElementById('ccShEscort');

    function renderShuttle() {
      const grp = shStore.groups[shStore.activeGrp] || shStore.groups[0];
      if (shDateEl) shDateEl.value = shStore.date || TDATA.todayIso;
      if (shCarEl) shCarEl.value = grp.car || '';
      if (shDriverEl) shDriverEl.value = grp.driver || '';
      if (shEscortEl) shEscortEl.value = grp.escort || '';

      document.querySelectorAll('#ccShModeTabs [data-sh-grp]').forEach(b => {
        b.classList.toggle('active', Number(b.getAttribute('data-sh-grp')) === shStore.activeGrp);
      });
      document.querySelectorAll('#ccShSafetyChecks [data-sh-chk]').forEach(chk => {
        chk.checked = !!shStore.checks[chk.getAttribute('data-sh-chk')];
      });

      const tbody = document.getElementById('ccShTbody');
      if (!tbody) return;
      tbody.innerHTML = grp.rows.map((r, i) => `
        <tr>
          <td style="text-align:center;font-weight:700;">${i + 1}</td>
          <td><input class="tbl-in" data-sh-f="name" data-sh-i="${i}" value="${esc(r.name)}"></td>
          <td><input class="tbl-in" data-sh-f="grade" data-sh-i="${i}" value="${esc(r.grade)}"></td>
          <td>
            <select class="tbl-in" data-sh-f="type" data-sh-i="${i}">
              <option value="통학버스"${r.type === '통학버스' ? ' selected' : ''}>통학버스</option>
              <option value="보호자 직접인계"${r.type === '보호자 직접인계' ? ' selected' : ''}>보호자 직접인계</option>
              <option value="자력귀가(동의)"${r.type === '자력귀가(동의)' ? ' selected' : ''}>자력귀가(동의)</option>
              <option value="대리인 인계"${r.type === '대리인 인계' ? ' selected' : ''}>대리인 인계</option>
            </select>
          </td>
          <td><input class="tbl-in" data-sh-f="place" data-sh-i="${i}" value="${esc(r.place)}"></td>
          <td><input class="tbl-in" type="time" data-sh-f="dep" data-sh-i="${i}" value="${esc(r.dep)}"></td>
          <td><input class="tbl-in" type="time" data-sh-f="arr" data-sh-i="${i}" value="${esc(r.arr)}"></td>
          <td><input class="tbl-in" data-sh-f="handoff" data-sh-i="${i}" value="${esc(r.handoff)}"></td>
          <td><input class="tbl-in" data-sh-f="note" data-sh-i="${i}" value="${esc(r.note)}"></td>
          <td class="no-print" style="text-align:center;"><button type="button" class="btn btn-xs" data-sh-del="${i}">삭제</button></td>
        </tr>
      `).join('');

      tbody.querySelectorAll('[data-sh-f]').forEach(el => {
        const handler = () => {
          const idx = Number(el.getAttribute('data-sh-i'));
          const f = el.getAttribute('data-sh-f');
          grp.rows[idx][f] = el.value;
          writeJson(SHUTTLE_STORAGE_KEY, shStore);
          updateShSummary();
        };
        el.addEventListener('input', handler);
        el.addEventListener('change', handler);
      });
      tbody.querySelectorAll('[data-sh-del]').forEach(btn => {
        btn.addEventListener('click', () => {
          grp.rows.splice(Number(btn.getAttribute('data-sh-del')), 1);
          writeJson(SHUTTLE_STORAGE_KEY, shStore);
          renderShuttle();
        });
      });

      updateShSummary();
    }

    function updateShSummary() {
      const grp = shStore.groups[shStore.activeGrp] || shStore.groups[0];
      const chkDone = Object.values(shStore.checks).filter(Boolean).length;
      document.getElementById('ccShPrintMeta').textContent = `${currentOrgLabel()} · 운행일 ${shStore.date} · ${grp.car} · 운전자/담당 ${grp.driver} · 동승 ${grp.escort}`;
      const bar = document.getElementById('ccShSummaryBar');
      if (bar) {
        bar.innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:0.82rem;">
          <span class="tag tag-navy">총 귀가·탑승 아동: ${grp.rows.length}명</span>
          <span class="tag ${chkDone === 5 ? 'tag-ok' : 'tag-warn'}">안전수칙 점검: ${chkDone} / 5항목 완료</span>
        </div>`;
      }
    }

    function renderShHist() {
      const list = document.getElementById('ccShHistList');
      const cnt = document.getElementById('ccShHistCount');
      const hist = shStore.history || [];
      if (cnt) cnt.textContent = `(${hist.length}건)`;
      if (!list) return;
      if (!hist.length) {
        list.innerHTML = `<div class="tool-history-empty">저장된 일지가 없습니다. 상단 [현재 날짜 일지 저장]으로 날짜별 기록을 누적 보관하세요.</div>`;
        return;
      }
      list.innerHTML = hist.map((h, idx) => `
        <div class="rec-saved-item">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong style="font-size:0.82rem;">${esc(h.date)} · ${esc(h.car)} (${h.count}명)</strong>
            <div style="display:flex;gap:5px;">
              <button type="button" class="btn btn-xs btn-soft" data-sh-load="${idx}">불러오기</button>
              <button type="button" class="btn btn-xs" data-sh-hdel="${idx}">삭제</button>
            </div>
          </div>
        </div>
      `).join('');
      list.querySelectorAll('[data-sh-load]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = shStore.history[Number(btn.getAttribute('data-sh-load'))];
          if (!item) return;
          shStore.date = item.date;
          shStore.activeGrp = item.activeGrp || 0;
          shStore.groups[shStore.activeGrp] = JSON.parse(JSON.stringify(item.group));
          if (item.checks) shStore.checks = { ...item.checks };
          writeJson(SHUTTLE_STORAGE_KEY, shStore);
          renderShuttle();
          showToast(`${item.date} 귀가·운행일지를 불러왔습니다.`);
        });
      });
      list.querySelectorAll('[data-sh-hdel]').forEach(btn => {
        btn.addEventListener('click', () => {
          shStore.history.splice(Number(btn.getAttribute('data-sh-hdel')), 1);
          writeJson(SHUTTLE_STORAGE_KEY, shStore);
          renderShHist();
        });
      });
    }

    document.querySelectorAll('#ccShModeTabs [data-sh-grp]').forEach(btn => {
      btn.addEventListener('click', () => {
        shStore.activeGrp = Number(btn.getAttribute('data-sh-grp'));
        writeJson(SHUTTLE_STORAGE_KEY, shStore);
        renderShuttle();
      });
    });
    shDateEl?.addEventListener('change', () => { shStore.date = shDateEl.value; writeJson(SHUTTLE_STORAGE_KEY, shStore); updateShSummary(); });
    shCarEl?.addEventListener('input', () => { shStore.groups[shStore.activeGrp].car = shCarEl.value; writeJson(SHUTTLE_STORAGE_KEY, shStore); updateShSummary(); });
    shDriverEl?.addEventListener('input', () => { shStore.groups[shStore.activeGrp].driver = shDriverEl.value; writeJson(SHUTTLE_STORAGE_KEY, shStore); updateShSummary(); });
    shEscortEl?.addEventListener('input', () => { shStore.groups[shStore.activeGrp].escort = shEscortEl.value; writeJson(SHUTTLE_STORAGE_KEY, shStore); updateShSummary(); });
    document.querySelectorAll('#ccShSafetyChecks [data-sh-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        shStore.checks[chk.getAttribute('data-sh-chk')] = chk.checked;
        writeJson(SHUTTLE_STORAGE_KEY, shStore);
        updateShSummary();
      });
    });
    document.getElementById('btnCcShAddRow')?.addEventListener('click', () => {
      const grp = shStore.groups[shStore.activeGrp];
      grp.rows.push({
        name: '', grade: '초3',
        type: shStore.activeGrp === 2 ? '보호자 직접인계' : '통학버스',
        place: '', dep: '18:30', arr: '18:45', handoff: '', note: '',
      });
      writeJson(SHUTTLE_STORAGE_KEY, shStore);
      renderShuttle();
    });
    document.getElementById('btnCcShSave')?.addEventListener('click', () => {
      const grp = shStore.groups[shStore.activeGrp];
      shStore.history = [{
        date: shStore.date,
        activeGrp: shStore.activeGrp,
        car: grp.car,
        count: grp.rows.length,
        checks: { ...shStore.checks },
        group: JSON.parse(JSON.stringify(grp)),
      }, ...(shStore.history || [])].slice(0, 40);
      writeJson(SHUTTLE_STORAGE_KEY, shStore);
      renderShHist();
      showToast(`${shStore.date} 귀가·통학버스 일지를 저장했습니다.`);
    });
    document.getElementById('btnCcShClearHist')?.addEventListener('click', () => {
      shStore.history = [];
      writeJson(SHUTTLE_STORAGE_KEY, shStore);
      renderShHist();
    });
    document.getElementById('btnCcShCsv')?.addEventListener('click', () => {
      const grp = shStore.groups[shStore.activeGrp];
      const rows = [
        ['운행일자', '구분/차량', '운전자/담당', '동승보호자', '아동호칭', '학년', '귀가유형', '장소', '출발', '하차/인계', '인계자', '비고'],
        ...grp.rows.map(r => [shStore.date, grp.car, grp.driver, grp.escort, r.name, r.grade, r.type, r.place, r.dep, r.arr, r.handoff, r.note]),
      ];
      const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `지역아동센터_귀가통학버스일지_${shStore.date}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    document.getElementById('btnCcShPrint')?.addEventListener('click', () => {
      updateShSummary();
      runPrint('print-cc-shuttle');
    });

    renderShuttle();
    renderShHist();

    const h = location.hash.replace(/^#/, '');
    if (['ratio', 'record', 'meals', 'shuttle'].includes(h)) switchToolTab(h);
  }

  /* =========================================================
     4. FORMS LIBRARY (/childcenter/forms)
     ========================================================= */
  function initCcForms() {
    const root = document.getElementById('ccFormsApp');
    if (!root) return;

    const orgIn = document.getElementById('ccFormsOrgName');
    const codeIn = document.getElementById('ccFormsOrgCode');
    const searchIn = document.getElementById('ccFormsSearch');
    const bundleBtn = document.getElementById('ccBundleZipBtn');
    const saved = readJson(ORG_STORAGE_KEY, {});
    if (orgIn && saved.org) orgIn.value = saved.org;
    if (codeIn && saved.code) codeIn.value = saved.code;

    function syncOrgLinks(showMsg = false) {
      const org = (orgIn?.value || '').trim();
      const code = (codeIn?.value || '').trim();
      const cur = readJson(ORG_STORAGE_KEY, {});
      cur.org = org;
      cur.code = code;
      writeJson(ORG_STORAGE_KEY, cur);

      const qs = new URLSearchParams();
      if (org) qs.set('org', org);
      if (code) qs.set('code', code);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';

      document.querySelectorAll('.cc-form-dl').forEach(a => {
        const base = a.getAttribute('data-base') || '';
        a.setAttribute('href', base + suffix);
      });
      if (bundleBtn) bundleBtn.setAttribute('href', '/childcenter/forms/bundle.zip' + suffix);
      if (showMsg) showToast(org ? `‘${org}’ 센터명이 20종 모든 서식 링크에 자동 반영되었습니다.` : '센터명 설정을 초기화했습니다.');
    }

    document.getElementById('btnCcApplyOrg')?.addEventListener('click', () => syncOrgLinks(true));
    document.getElementById('btnCcClearOrg')?.addEventListener('click', () => {
      if (orgIn) orgIn.value = '';
      if (codeIn) codeIn.value = '';
      syncOrgLinks(true);
    });
    syncOrgLinks(false);

    let activeCat = 'ALL';
    function filterForms() {
      const q = (searchIn?.value || '').trim().toLowerCase();
      let shown = 0;
      document.querySelectorAll('#ccFormsGrid .form-card').forEach(card => {
        const catOk = activeCat === 'ALL' || card.getAttribute('data-fcat') === activeCat;
        const qOk = !q || (card.getAttribute('data-fsearch') || '').includes(q);
        const vis = catOk && qOk;
        card.hidden = !vis;
        if (vis) shown++;
      });
      const cnt = document.getElementById('ccFormsResultCount');
      if (cnt) cnt.textContent = `표시 중 ${shown}종`;
    }

    searchIn?.addEventListener('input', filterForms);
    document.querySelectorAll('#ccFormsCatTabs [data-fcat]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-fcat');
        document.querySelectorAll('#ccFormsCatTabs [data-fcat]').forEach(b => b.classList.toggle('active', b === btn));
        filterForms();
      });
    });

    const qParam = new URLSearchParams(location.search).get('q');
    if (qParam && searchIn) {
      searchIn.value = qParam.slice(0, 60);
      filterForms();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initGlobalChrome();
    initCcEvaluation();
    initCcOperations();
    initCcTools();
    initCcForms();
  });
})();
