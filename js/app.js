/* ==========================================================================
   MAIN INTERACTIVE DASHBOARD CONTROLLER
   State, Live Google Sheets Polling, Filters, Drawer, Comparison, CSV Export
   ========================================================================== */

(function () {
  'use strict';

  const Data = window.QuickWinsData;
  const Charts = window.QuickWinsCharts;
  const { formatNumber, formatDecimal, ACTIVITY_META } = Data;
  const { escHtml, actColor } = Charts;

  // Determine initial scope from path or hash (supports /satpolairud, #satres, #direktorat)
  function getInitialScope() {
    const path = (location.pathname + ' ' + location.hash).toLowerCase();
    if (path.includes('satres') || path.includes('satpolairud')) return 'satres';
    return 'direktorat';
  }

  // Automatically pick the current running month (e.g. December 2026 -> 'des2026')
  function getInitialPeriod() {
    const now = new Date();
    const month = now.getMonth() + 1; // 1..12
    const year = now.getFullYear();
    if (year === 2026 && month === 11) return 'nov2026';
    return 'des2026';
  }

  const state = {
    rawSheets: null,
    dataSource: 'snapshot',
    updatedAt: new Date(),
    scope: getInitialScope(),      // 'direktorat' | 'satres'
    period: getInitialPeriod(),    // auto-detect current month ('des2026' in Dec 2026)
    activityKey: 'ALL',            // 'ALL' | activity key
    weekFilter: 'all',             // 'all' | '1'..'5'
    searchQuery: '',
    sortBy: 'desc',                // 'desc' | 'asc' | 'days' | 'name'
    viewMode: 'bars',              // 'bars' | 'heatmap' | 'table'
    dailyMode: 'bar',              // 'bar' | 'area'
    showAvgLine: true,
    highlightedActivity: null,
    selectedDayId: null,
    drawerEntity: null,
    compareEntity: '',
    autoRefresh: true,
    refreshTimerId: null
  };

  let currentModel = null;

  // DOM references
  const $ = id => document.getElementById(id);

  /* ========================================================================
     TOOLTIP ENGINE
     ======================================================================== */
  const tooltipEl = $('floatingTooltip');

  function showTooltip(e, title, bodyHtml) {
    if (!title && !bodyHtml) return;
    tooltipEl.innerHTML = `${title ? `<div class="tt-title">${title}</div>` : ''}<div>${bodyHtml || ''}</div>`;
    tooltipEl.hidden = false;
    moveTooltip(e);
  }

  function moveTooltip(e) {
    if (tooltipEl.hidden) return;
    const pad = 14;
    const rect = tooltipEl.getBoundingClientRect();
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + rect.width > window.innerWidth - 10) x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = e.clientY - rect.height - pad;
    tooltipEl.style.left = Math.max(8, x) + 'px';
    tooltipEl.style.top = Math.max(8, y) + 'px';
  }

  function hideTooltip() {
    tooltipEl.hidden = true;
  }

  function bindTooltips(root) {
    root.querySelectorAll('[data-tt-title], [data-tt-body]').forEach(el => {
      el.addEventListener('mouseenter', e => showTooltip(e, el.dataset.ttTitle, el.dataset.ttBody));
      el.addEventListener('mousemove', moveTooltip);
      el.addEventListener('mouseleave', hideTooltip);
    });
  }

  /* ========================================================================
     FORMAT TIME & STATUS PILL
     ======================================================================== */
  function formatTimeId(date) {
    const h = String(date.getHours()).padStart(2, '0');
    const m = String(date.getMinutes()).padStart(2, '0');
    return `${h}.${m}`;
  }

  function formatFullDateId(date) {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(date);
  }

  function setStatus(mode, text) {
    const pill = $('statusPill');
    if (!pill) return;
    pill.className = 'status-lamp-btn ' + mode;
    pill.title = text + ' (klik untuk muat ulang)';
    pill.setAttribute('aria-label', text);
    const txt = $('statusText');
    if (txt) txt.textContent = text;
  }

  /* ========================================================================
     DATA LOADING & SYNC
     ======================================================================== */
  async function syncData(preferLive = true, isManual = false) {
    const btn = $('refreshBtn');
    const pill = $('statusPill');
    if (isManual && btn) btn.classList.add('spinning');
    if (isManual && pill) pill.classList.add('loading');
    if (!state.rawSheets) {
      setStatus('loading', 'Menghubungkan ke Google Sheets…');
    }

    const res = await Data.loadAllSheets(preferLive);
    state.rawSheets = res.rawSheets;
    state.dataSource = res.source;
    state.updatedAt = res.updatedAt || new Date();

    if (btn) btn.classList.remove('spinning');
    if (pill) pill.classList.remove('loading');
    if (res.source === 'live') {
      setStatus('ok', `Tersambung · diperbarui ${formatTimeId(state.updatedAt)}`);
    } else {
      setStatus('local', `Data terverifikasi · ${formatTimeId(state.updatedAt)}`);
    }

    renderAll();
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    if (!state.autoRefresh) return;
    state.refreshTimerId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncData(true, false);
      }
    }, 20000);
  }

  function stopAutoRefresh() {
    if (state.refreshTimerId) {
      clearInterval(state.refreshTimerId);
      state.refreshTimerId = null;
    }
  }

  /* ========================================================================
     MAIN RENDER PIPELINE
     ======================================================================== */
  function renderAll() {
    if (!state.rawSheets) return;

    // 1. Update top nav badges & period counts
    const badges = Data.computeQuickBadges(state.rawSheets);
    $('badgeDirektorat').textContent = formatNumber(badges.direktorat[state.period].total);
    $('badgeSatres').textContent = formatNumber(badges.satres[state.period].total);

    $('periodCountNov').textContent = formatNumber(badges[state.scope].nov2026.total);
    $('periodCountDes').textContent = formatNumber(badges[state.scope].des2026.total);
    $('periodCountAll').textContent = formatNumber(badges[state.scope].all.total);

    // Sync active tab visuals
    $('tabDirektorat').classList.toggle('active', state.scope === 'direktorat');
    $('tabDirektorat').setAttribute('aria-selected', String(state.scope === 'direktorat'));
    $('tabSatres').classList.toggle('active', state.scope === 'satres');
    $('tabSatres').setAttribute('aria-selected', String(state.scope === 'satres'));

    document.querySelectorAll('#periodSegmented .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.period === state.period);
    });

    // 2. Build dataset & analytics model
    const dataset = Data.buildScopeDataset(state.rawSheets, state.scope, state.period);
    const model = Data.computeAnalytics(dataset, {
      activityKey: state.activityKey,
      weekFilter: state.weekFilter,
      searchQuery: state.searchQuery,
      sortBy: state.sortBy
    });
    currentModel = model;

    // 3. Render Hero Banner & KPIs
    renderHeroAndKpis(model);

    // 4. Render Activity Filter Tabs & Toolbar State
    renderActivityTabs(model);
    renderFilterState(model);

    // 5. Render Top 3 & Bottom 3 Podiums
    renderPodiums(model);

    // 6. Render Main Entity Viz (Bars / Heatmap / Table) + Legend
    renderEntityModule(model);

    // 7. Render Daily Trend Chart & Selected Day Detail
    Charts.renderDailyChart($('dailyChartWrap'), model, state, {
      onSelectDay: dayId => {
        state.selectedDayId = state.selectedDayId === dayId ? null : dayId;
        renderAll();
      },
      bindTooltips
    });
    renderSelectedDayBanner(model);

    // 8. Render Weekly Breakdown
    Charts.renderWeeklyBreakdown($('weeklyHighlights'), $('weeklyBars'), model, state, {
      onSelectWeek: wk => {
        state.weekFilter = wk;
        state.selectedDayId = null;
        renderAll();
      },
      bindTooltips
    });

    // 9. Render Activity Comparison + Donut + 9 Mini Cards (only when activityKey === 'ALL')
    const showAllOverview = state.activityKey === 'ALL';
    $('activityComparisonSection').hidden = !showAllOverview;
    $('allActivitiesGridSection').hidden = !showAllOverview;

    if (showAllOverview) {
      Charts.renderActivityComparison($('activityComparisonBars'), $('activityDonutWrap'), model, {
        onSelectActivity: key => {
          state.activityKey = key;
          state.highlightedActivity = null;
          renderAll();
          $('activeViewTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      Charts.renderMiniCards($('miniCardsGrid'), model, {
        onSelectActivity: key => {
          state.activityKey = key;
          state.highlightedActivity = null;
          renderAll();
          $('activeViewTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    // 10. Footer info
    $('footerSourceInfo').textContent =
      `Workbook: ABSENSI QUICK WINS 2026 · Tab: ${dataset.sheetNamesUsed} · ${state.dataSource === 'live' ? 'Live Google Sheets' : 'Snapshot Terverifikasi'}`;

    // 11. Refresh Drawer if open
    if (state.drawerEntity) {
      renderDrawerContent(state.drawerEntity);
    }
  }

  function renderHeroAndKpis(model) {
    const cfg = model.dataset.config;
    const kpi = model.kpiData;

    $('headerSubtitle').textContent = cfg.subtitle;
    if ($('heroSheetBadge')) $('heroSheetBadge').textContent = `SHEET: ${model.dataset.sheetNamesUsed}`;
    if ($('heroRangeBadge')) $('heroRangeBadge').textContent = `Rentang ${kpi.dateSpanText}`;
    $('heroTitle').textContent = cfg.heroTitle;
    $('heroMeta').textContent = formatFullDateId(new Date());

    $('kpiTotalVal').textContent = formatNumber(kpi.total);
    $('kpiAvgDay').textContent = `${formatDecimal(kpi.avgPerDay)} / hari`;
    $('kpiTotalSub').textContent = kpi.dateSpanText;
    Charts.renderSparkline($('kpiSparkline'), kpi.sparkline);

    $('kpiActivitiesVal').textContent = formatNumber(kpi.activityCount);
    const topAct = [...model.activityTotals].sort((a, b) => b.total - a.total)[0];
    $('kpiActivitiesSub').textContent = topAct && topAct.total > 0
      ? `Dominan: ${topAct.short}`
      : 'terpantau di sheet';

    $('kpiEntitiesLabel').textContent = `JUMLAH ${cfg.unitTitle.toUpperCase()}`;
    $('kpiEntitiesVal').textContent = formatNumber(kpi.entityCount);
    $('kpiParticipationPct').textContent = `${kpi.participationPct}% aktif`;
    $('kpiEntitiesSub').textContent = `${kpi.reportedCount} ${cfg.unitSingular} sudah melapor`;

    const pw = kpi.peakWeekEntity;
    $('kpiPeakWeekName').textContent = pw.entity || '–';
    $('kpiPeakWeekNum').textContent = `${formatNumber(pw.count)} giat`;
    $('kpiPeakWeekSub').textContent = pw.count > 0 ? `${pw.label} (${pw.rangeText})` : 'Belum ada data';
    $('kpiPeakWeekCard').onclick = () => pw.entity && pw.entity !== '–' && openDrawer(pw.entity);

    $('kpiTopEntityLabel').textContent = `${cfg.unitTitle.toUpperCase()} TERAKTIF`;
    $('kpiTopEntityName').textContent = kpi.topEntity || '–';
    $('kpiTopEntityShare').textContent = `${kpi.topEntityShare.toFixed(1)}%`;
    $('kpiTopEntitySub').textContent = `${formatNumber(kpi.topEntityVal)} kegiatan total`;
    $('kpiTopEntityCard').onclick = () => kpi.topEntity && kpi.topEntity !== '–' && openDrawer(kpi.topEntity);

    $('searchInput').placeholder = `Cari nama ${cfg.unitSingular}…`;
  }

  function renderActivityTabs(model) {
    const allTotal = model.activityTotals.reduce((s, a) => s + a.total, 0);
    const tabsHtml = [
      `<button type="button" role="tab" class="act-pill${state.activityKey === 'ALL' ? ' active' : ''}" data-act="ALL" aria-selected="${state.activityKey === 'ALL'}">
        <span>Total keseluruhan</span>
        <span class="act-count">${formatNumber(allTotal)}</span>
      </button>`,
      ...model.activityTotals.map(act => `
        <button type="button" role="tab" class="act-pill${state.activityKey === act.key ? ' active' : ''}" data-act="${escHtml(act.key)}" aria-selected="${state.activityKey === act.key}">
          <span class="act-dot" style="background:${actColor(act)}"></span>
          <span>${escHtml(act.label)}</span>
          <span class="act-count">${formatNumber(act.total)}</span>
        </button>
      `)
    ].join('');

    const container = $('activityTabs');
    container.innerHTML = tabsHtml;
    container.querySelectorAll('.act-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activityKey = btn.dataset.act;
        state.highlightedActivity = null;
        renderAll();
      });
    });
  }

  function renderFilterState(model) {
    const cfg = model.dataset.config;
    const isAll = state.activityKey === 'ALL';

    $('activeViewTitle').textContent = isAll
      ? 'Total keseluruhan kegiatan'
      : model.selectedActivityMeta.label;
    $('activeViewSubtitle').textContent =
      `${formatNumber(model.filteredTotal)} kegiatan dari ${model.activeEntitiesCount} ${cfg.unitSingular} aktif (total ${model.dataset.entities.length} ${cfg.unitSingular})`;

    // Week pills active state
    document.querySelectorAll('#weekFilterPills .wk-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.week === String(state.weekFilter));
    });

    $('clearSearchBtn').hidden = !state.searchQuery;

    // Active filter chips + reset button
    const chips = [];
    if (!isAll) {
      chips.push({ label: `Giat: ${model.selectedActivityMeta.short}`, clear: () => { state.activityKey = 'ALL'; } });
    }
    if (state.weekFilter !== 'all') {
      chips.push({ label: `Minggu ke-${state.weekFilter}`, clear: () => { state.weekFilter = 'all'; } });
    }
    if (state.searchQuery.trim()) {
      chips.push({ label: `Cari: "${state.searchQuery.trim()}"`, clear: () => { state.searchQuery = ''; $('searchInput').value = ''; } });
    }
    if (state.highlightedActivity) {
      const m = Data.getActivityMeta(state.highlightedActivity);
      chips.push({ label: `Sorot: ${m.short}`, clear: () => { state.highlightedActivity = null; } });
    }

    $('resetFiltersBtn').hidden = chips.length === 0;
    const chipsEl = $('activeFilterChips');
    chipsEl.innerHTML = chips.map((c, idx) =>
      `<span class="filter-chip">${escHtml(c.label)}<button type="button" data-chip-idx="${idx}" aria-label="Hapus filter">&times;</button></span>`
    ).join('');
    chipsEl.querySelectorAll('[data-chip-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        chips[Number(btn.dataset.chipIdx)].clear();
        renderAll();
      });
    });
  }

  function renderPodiums(model) {
    const cfg = model.dataset.config;
    $('top3Subtitle').textContent = `${cfg.unitTitle} dengan kegiatan paling banyak`;
    $('bottom3Subtitle').textContent = `${cfg.unitTitle} dengan kegiatan paling sedikit`;

    // Frequency inside displayed Top 3 and Bottom 3 so (=) accurately marks tied scores
    const topFreq = {};
    model.top3.forEach(r => { topFreq[r.total] = (topFreq[r.total] || 0) + 1; });
    const botFreq = {};
    model.bottom3.forEach(r => { botFreq[r.total] = (botFreq[r.total] || 0) + 1; });

    const hasTopTies = Object.values(topFreq).some(c => c > 1);
    const hasBotTies = Object.values(botFreq).some(c => c > 1);

    const topHtml = model.top3.map(r => {
      const isRank1 = r.rank === 1 && r.total > 0;
      const isTied = topFreq[r.total] > 1;
      const medalCls = r.rank === 1 ? 'r1' : (r.rank === 2 ? 'r2' : 'r3');
      return `
        <div class="rank-item${isRank1 ? ' is-rank-1' : ''}" data-entity="${escHtml(r.entity)}" tabindex="0" role="button">
          <div class="rank-item-left">
            <div class="rank-medal ${medalCls}">${isRank1 ? '<span class="crown-star" aria-hidden="true">★</span>' : r.rank}</div>
            <div style="min-width:0">
              <div class="rank-name-row">
                <span class="rank-name">${escHtml(r.entity)}</span>
                ${isRank1 ? '<span class="rank1-badge">PERINGKAT 1</span>' : ''}
              </div>
              <div class="rank-sub">${r.activeDays} hari melapor · rata ${formatDecimal(r.avgPerActiveDay)}/hari</div>
            </div>
          </div>
          <div class="rank-val-wrap">
            ${isTied ? '<span class="tie-mark" title="Poin sama">(=)</span>' : ''}
            <span class="rank-val">${formatNumber(r.total)}</span>
            <span class="rank-unit">giat</span>
          </div>
        </div>
      `;
    }).join('');

    const botHtml = model.bottom3.map(r => {
      const isTied = botFreq[r.total] > 1;
      return `
        <div class="rank-item" data-entity="${escHtml(r.entity)}" tabindex="0" role="button">
          <div class="rank-item-left">
            <div class="rank-medal low">${r.rank}</div>
            <div style="min-width:0">
              <div class="rank-name">${escHtml(r.entity)}</div>
              <div class="rank-sub">${r.activeDays} hari melapor${r.topAct ? ` · dominan ${escHtml(r.topAct.short)}` : ''}</div>
            </div>
          </div>
          <div class="rank-val-wrap">
            ${isTied ? '<span class="tie-mark" title="Poin sama">(=)</span>' : ''}
            <span class="rank-val">${formatNumber(r.total)}</span>
            <span class="rank-unit">giat</span>
          </div>
        </div>
      `;
    }).join('');

    $('top3List').innerHTML = topHtml || '<div class="empty-state">Belum ada data</div>';
    $('bottom3List').innerHTML = botHtml || '<div class="empty-state">Belum ada data</div>';

    $('top3TieNote').innerHTML = hasTopTies
      ? `<span class="tie-mark inline">(=)</span> menandakan jumlah poin sama (ditampilkan seluruhnya).`
      : '';

    const botNotes = [];
    if (hasBotTies) {
      botNotes.push(`<span class="tie-mark inline">(=)</span> menandakan jumlah poin sama (ditampilkan seluruhnya).`);
    }
    if (model.excludedBottomEntities && model.excludedBottomEntities.length) {
      botNotes.push(`Dikecualikan dari 3 terbawah: KP XIII-1001, 1002, 1006, 1011, 2008, 2009.`);
    }
    $('bottom3TieNote').innerHTML = botNotes.join('<br>');

    document.querySelectorAll('.rank-item[data-entity]').forEach(el => {
      el.addEventListener('click', () => openDrawer(el.dataset.entity));
    });
  }

  function renderEntityModule(model) {
    const cfg = model.dataset.config;
    const isAll = state.activityKey === 'ALL';

    $('entityChartTitle').textContent = `Jumlah kegiatan per ${cfg.unitSingular}`;
    $('entityChartSubtitle').textContent = state.viewMode === 'bars'
      ? (isAll
        ? `Warna menunjukkan jenis kegiatan. Klik legenda untuk menyorot, atau klik ${cfg.unitSingular} untuk detail.`
        : `Emas = 3 teratas, cokelat kemerahan = 3 terbawah. Klik ${cfg.unitSingular} untuk melihat profil lengkap.`)
      : (state.viewMode === 'heatmap'
        ? `Matriks intensitas laporan harian per ${cfg.unitSingular} dan tanggal. Klik sel atau nama untuk detail.`
        : `Ringkasan metrik lengkap seluruh ${cfg.unitSingular}. Klik baris untuk membandingkan & melihat rincian.`);

    // Sync view mode buttons
    document.querySelectorAll('.view-mode-switch [data-view]').forEach(btn => {
      const active = btn.dataset.view === state.viewMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    // Legend (shown only in bar mode)
    const legendEl = $('entityChartLegend');
    if (state.viewMode !== 'bars') {
      legendEl.innerHTML = '';
      legendEl.style.display = 'none';
    } else {
      legendEl.style.display = 'flex';
      if (isAll) {
        legendEl.innerHTML = ACTIVITY_META.map(act => {
          const isHl = state.highlightedActivity === act.key;
          const isDim = state.highlightedActivity && !isHl;
          return `
            <button type="button" class="legend-item${isHl ? ' highlighted' : ''}${isDim ? ' dimmed' : ''}" data-leg-act="${escHtml(act.key)}">
              <span class="legend-swatch" style="background:${actColor(act)}"></span>
              <span>${escHtml(act.label)}</span>
            </button>
          `;
        }).join('');
        legendEl.querySelectorAll('[data-leg-act]').forEach(btn => {
          btn.addEventListener('click', () => {
            const k = btn.dataset.legAct;
            state.highlightedActivity = state.highlightedActivity === k ? null : k;
            renderAll();
          });
        });
      } else {
        legendEl.innerHTML = `
          <span class="legend-item" style="cursor:default"><span class="legend-swatch" style="background:var(--gold-500)"></span>3 Teratas</span>
          <span class="legend-item" style="cursor:default"><span class="legend-swatch" style="background:var(--brown-400)"></span>Lainnya</span>
          <span class="legend-item" style="cursor:default"><span class="legend-swatch" style="background:var(--clay)"></span>3 Terbawah</span>
        `;
      }
    }

    const body = $('entityVizBody');
    const cbs = {
      onSelectEntity: openDrawer,
      bindTooltips
    };

    if (state.viewMode === 'bars') {
      Charts.renderEntityBars(body, model, state, cbs);
    } else if (state.viewMode === 'heatmap') {
      Charts.renderEntityHeatmap(body, model, state, cbs);
    } else {
      Charts.renderEntityTable(body, model, state, cbs);
    }

    $('entityChartFootnote').textContent = isAll
      ? `Jika jumlahnya sama, urutan ditentukan oleh jumlah hari ${cfg.unitSingular} melapor, lalu nama ${cfg.unitSingular}.`
      : `Jika jumlahnya sama, urutan ditentukan oleh total kegiatan di semua jenis kegiatan, lalu nama ${cfg.unitSingular}.`;
  }

  function renderSelectedDayBanner(model) {
    const banner = $('selectedDayBanner');
    if (!state.selectedDayId) {
      banner.hidden = true;
      return;
    }
    const day = model.dailySeries.find(d => d.id === state.selectedDayId);
    if (!day) {
      banner.hidden = true;
      return;
    }
    const topList = day.breakdown.slice(0, 5)
      .map(b => `<strong>${escHtml(Data.shortenEntityName(b.entity))}</strong> (${b.val})`)
      .join(' · ');

    banner.hidden = false;
    banner.innerHTML = `
      <div>
        <strong>${escHtml(day.label)}</strong> — Total <strong>${formatNumber(day.total)} kegiatan</strong> dari ${day.activeUnits} ${model.dataset.config.unitSingular} aktif.
        ${topList ? `<div style="margin-top:3px;font-size:12px;color:var(--muted);">Teratas hari ini: ${topList}</div>` : ''}
      </div>
      <button type="button" class="table-action-pill" id="closeDayBannerBtn">Tutup</button>
    `;
    $('closeDayBannerBtn').addEventListener('click', () => {
      state.selectedDayId = null;
      renderAll();
    });
  }

  /* ========================================================================
     INTERACTIVE SLIDE-OVER DETAIL DRAWER (+ SIDE-BY-SIDE COMPARISON)
     ======================================================================== */
  function openDrawer(entityName) {
    state.drawerEntity = entityName;
    if (state.compareEntity === entityName) state.compareEntity = '';
    renderDrawerContent(entityName);

    const backdrop = $('drawerBackdrop');
    const drawer = $('detailDrawer');
    backdrop.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => {
      backdrop.classList.add('open');
      drawer.classList.add('open');
    });
  }

  function closeDrawer() {
    state.drawerEntity = null;
    const backdrop = $('drawerBackdrop');
    const drawer = $('detailDrawer');
    backdrop.classList.remove('open');
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      if (!state.drawerEntity) backdrop.hidden = true;
    }, 240);
  }

  function renderDrawerContent(entityName) {
    if (!currentModel) return;
    const rec = currentModel.rankedDesc.find(r => r.entity === entityName);
    if (!rec) return;

    const cfg = currentModel.dataset.config;
    const totalScope = currentModel.filteredTotal || 1;
    const sharePct = ((rec.total / totalScope) * 100).toFixed(1);

    $('drawerKicker').textContent = `PROFIL ${cfg.unitTitle.toUpperCase()} · PERINGKAT #${rec.rank} DARI ${currentModel.rankedDesc.length}`;
    $('drawerTitle').textContent = rec.entity;

    // Full 9-activity totals for this entity in current weekFilter
    const compRec = state.compareEntity
      ? currentModel.rankedDesc.find(r => r.entity === state.compareEntity)
      : null;

    const compareOptions = [
      `<option value="">— Bandingkan dengan ${cfg.unitSingular} lain —</option>`,
      ...currentModel.rankedDesc
        .filter(r => r.entity !== entityName)
        .map(r => `<option value="${escHtml(r.entity)}"${state.compareEntity === r.entity ? ' selected' : ''}>#${r.rank} ${escHtml(r.entity)} (${formatNumber(r.total)})</option>`)
    ].join('');

    // Build per-activity breakdown (always from current weekFilter across all 9 activities)
    const actRows = currentModel.activityTotals.map(act => {
      const v1 = act.entTotals[entityName] || 0;
      const v2 = compRec ? (act.entTotals[compRec.entity] || 0) : null;
      return { act, v1, v2 };
    }).sort((a, b) => b.v1 - a.v1);

    const maxActVal = Math.max(...actRows.map(r => Math.max(r.v1, r.v2 || 0)), 1);

    const actListHtml = actRows.map(r => {
      const w1 = (r.v1 / maxActVal) * 100;
      const w2 = r.v2 !== null ? (r.v2 / maxActVal) * 100 : 0;
      return `
        <div class="drawer-act-row">
          <div class="drawer-act-top">
            <span>${escHtml(r.act.label)}</span>
            <span style="font-family:var(--font-mono);font-size:12px;">
              <strong>${formatNumber(r.v1)}</strong>
              ${r.v2 !== null ? `<span style="color:var(--muted);"> vs ${formatNumber(r.v2)}</span>` : ''}
            </span>
          </div>
          <div class="drawer-act-track">
            <div class="drawer-act-fill" style="width:${w1.toFixed(1)}%;background:${actColor(r.act)}"></div>
          </div>
          ${r.v2 !== null ? `
            <div class="drawer-act-track" style="height:6px;opacity:0.7;">
              <div class="drawer-act-fill" style="width:${w2.toFixed(1)}%;background:var(--muted)"></div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    // Build mini daily SVG bar chart for this entity
    const days = currentModel.activeDays;
    const maxD = Math.max(...days.map(d => rec.byDay[d.id] || 0), 1);
    const dw = 440, dh = 115, pL = 6, pR = 6, pT = 16, pB = 22;
    const bw = Math.max(5, ((dw - pL - pR) / Math.max(days.length, 1)) * 0.72);
    const stepW = (dw - pL - pR) / Math.max(days.length, 1);

    const barsSvg = days.map((d, i) => {
      const v = rec.byDay[d.id] || 0;
      const h = (v / maxD) * (dh - pT - pB);
      const x = pL + i * stepW + (stepW - bw) / 2;
      const y = dh - pB - h;
      const showLbl = days.length <= 16 || i % 3 === 0 || i === days.length - 1;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, v > 0 ? 2 : 0).toFixed(1)}" rx="2.5" fill="${v === maxD && v > 0 ? 'var(--brown-800)' : 'var(--gold-500)'}"
          data-tt-title="${escHtml(d.label)}" data-tt-body="${escHtml(rec.entity)}: <strong>${v}</strong> giat" />
        ${showLbl ? `<text x="${(x + bw / 2).toFixed(1)}" y="${dh - 6}" text-anchor="middle" fill="var(--muted)" font-size="9.5" font-family="var(--font-mono)">${escHtml(d.shortLabel)}</text>` : ''}
      `;
    }).join('');

    $('drawerBody').innerHTML = `
      <div class="drawer-stats">
        <div class="dstat">
          <div class="dstat-val">${formatNumber(rec.total)}</div>
          <div class="dstat-lbl">Total Giat</div>
        </div>
        <div class="dstat">
          <div class="dstat-val">#${rec.rank}</div>
          <div class="dstat-lbl">Peringkat</div>
        </div>
        <div class="dstat">
          <div class="dstat-val">${rec.activeDays}</div>
          <div class="dstat-lbl">Hari Aktif</div>
        </div>
        <div class="dstat">
          <div class="dstat-val">${sharePct}%</div>
          <div class="dstat-lbl">Kontribusi</div>
        </div>
      </div>

      ${compRec ? `
        <div class="wk-hl-card" style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <div class="wk-hl-label">Perbandingan Langsung</div>
            <div style="font-size:13px;margin-top:3px;">
              <strong>${escHtml(rec.shortName)}</strong> (${formatNumber(rec.total)}) vs <strong>${escHtml(compRec.shortName)}</strong> (${formatNumber(compRec.total)})
            </div>
          </div>
          <div style="font-family:var(--font-head);font-size:22px;font-weight:700;color:${rec.total >= compRec.total ? 'var(--green)' : 'var(--clay)'};">
            ${rec.total >= compRec.total ? '+' : ''}${formatNumber(rec.total - compRec.total)}
          </div>
        </div>
      ` : ''}

      <div>
        <div class="drawer-section-title">
          <span>Rincian 9 Jenis Kegiatan</span>
          <select class="compare-select" id="drawerCompareSelect">${compareOptions}</select>
        </div>
        <div class="drawer-act-list">${actListHtml}</div>
      </div>

      <div>
        <div class="drawer-section-title">
          <span>Aktivitas Harian (${days.length} hari)</span>
          <span style="font-size:12px;color:var(--muted);font-weight:500;">Maks: ${formatNumber(maxD)} / hari</span>
        </div>
        <div class="card" style="padding:10px 12px;">
          <svg viewBox="0 0 ${dw} ${dh}" style="width:100%;height:auto;display:block;">
            ${barsSvg}
          </svg>
        </div>
      </div>
    `;

    $('drawerCompareSelect').addEventListener('change', e => {
      state.compareEntity = e.target.value;
      renderDrawerContent(entityName);
    });
    bindTooltips($('drawerBody'));
  }

  /* ========================================================================
     CSV EXPORT
     ======================================================================== */
  function exportCurrentCsv() {
    if (!currentModel) return;
    const headers = [
      'Rank',
      currentModel.dataset.config.unitTitle,
      'Total Giat',
      'Hari Aktif',
      'Rata-rata per Hari Aktif',
      ...ACTIVITY_META.map(a => a.label)
    ];

    const rows = currentModel.displayedEntities.map(r => [
      r.rank,
      `"${r.entity.replace(/"/g, '""')}"`,
      r.total,
      r.activeDays,
      r.avgPerActiveDay.toFixed(2),
      ...ACTIVITY_META.map(a => r.byActivity[a.key] || 0)
    ]);

    const csv = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quick-wins-${state.scope}-${state.period}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  /* ========================================================================
     THEME TOGGLE (LIGHT EDITORIAL <-> DARK TACTICAL)
     ======================================================================== */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('qw_theme', theme);
    const dark = theme === 'dark';
    if ($('themeIconSun')) $('themeIconSun').style.display = dark ? 'none' : 'block';
    if ($('themeIconMoon')) $('themeIconMoon').style.display = dark ? 'block' : 'none';
    if (state.rawSheets) renderAll();
  }

  /* ========================================================================
     EVENT WIRING & INITIALIZATION
     ======================================================================== */
  function bindEvents() {
    // Primary 2 Tabs: Direktorat & Satres
    ['tabDirektorat', 'tabSatres'].forEach(id => {
      $(id).addEventListener('click', () => {
        const nextScope = $(id).dataset.scope;
        if (state.scope === nextScope) return;
        state.scope = nextScope;
        state.selectedDayId = null;
        state.highlightedActivity = null;
        state.drawerEntity = null;
        closeDrawer();
        history.replaceState(null, '', '#' + nextScope);
        renderAll();
      });
    });

    // Period Switcher
    document.querySelectorAll('#periodSegmented .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.period = btn.dataset.period;
        state.weekFilter = 'all';
        state.selectedDayId = null;
        renderAll();
      });
    });

    // Search input
    $('searchInput').addEventListener('input', e => {
      state.searchQuery = e.target.value;
      renderAll();
    });
    $('clearSearchBtn').addEventListener('click', () => {
      state.searchQuery = '';
      $('searchInput').value = '';
      renderAll();
    });

    // Week filter pills
    document.querySelectorAll('#weekFilterPills .wk-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        state.weekFilter = btn.dataset.week;
        state.selectedDayId = null;
        renderAll();
      });
    });

    // Sort select
    $('sortSelect').addEventListener('change', e => {
      state.sortBy = e.target.value;
      renderAll();
    });

    // Reset all filters
    $('resetFiltersBtn').addEventListener('click', () => {
      state.activityKey = 'ALL';
      state.weekFilter = 'all';
      state.searchQuery = '';
      state.highlightedActivity = null;
      state.selectedDayId = null;
      $('searchInput').value = '';
      renderAll();
    });

    // Main entity view mode (bars | heatmap | table)
    document.querySelectorAll('.view-mode-switch [data-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.viewMode = btn.dataset.view;
        renderAll();
      });
    });

    // Daily chart mode (bar | area) & avg line toggle
    document.querySelectorAll('[data-daily-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.dailyMode = btn.dataset.dailyMode;
        document.querySelectorAll('[data-daily-mode]').forEach(b => b.classList.toggle('active', b === btn));
        renderAll();
      });
    });
    $('showAvgLineCheck').addEventListener('change', e => {
      state.showAvgLine = e.target.checked;
      renderAll();
    });

    // Status lamp click -> manual refresh; optional controls guarded safely
    if ($('statusPill')) $('statusPill').addEventListener('click', () => syncData(true, true));
    if ($('refreshBtn')) $('refreshBtn').addEventListener('click', () => syncData(true, true));
    if ($('exportCsvBtn')) $('exportCsvBtn').addEventListener('click', exportCurrentCsv);
    if ($('autoRefreshCheck')) {
      $('autoRefreshCheck').addEventListener('change', e => {
        state.autoRefresh = e.target.checked;
        if (state.autoRefresh) startAutoRefresh();
        else stopAutoRefresh();
      });
    }
    if ($('themeToggleBtn')) {
      $('themeToggleBtn').addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') || 'light';
        applyTheme(cur === 'light' ? 'dark' : 'light');
      });
    }

    // Drawer close
    $('drawerCloseBtn').addEventListener('click', closeDrawer);
    $('drawerBackdrop').addEventListener('click', closeDrawer);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && state.drawerEntity) closeDrawer();
    });
  }

  // Boot
  const savedTheme = localStorage.getItem('qw_theme') || 'light';
  applyTheme(savedTheme);
  bindEvents();

  // Instant initial paint from verified snapshot, then live sync from Google Sheets
  syncData(false, false).then(() => {
    syncData(true, false);
    startAutoRefresh();
  });
})();
