/* ==========================================================================
   INTERACTIVE VISUALIZATION RENDERERS (SVG & HTML)
   Stacked Bars, Daily Heatmap Matrix, Sortable Table, Daily Bar/Area SVG,
   Interactive Donut Chart, Weekly Breakdown, and Mini Ranking Cards
   ========================================================================== */

(function (global) {
  'use strict';

  const { formatNumber, formatDecimal, ACTIVITY_META } = global.QuickWinsData;

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function actColor(act) {
    return isDark() ? (act.darkColor || act.color) : act.color;
  }

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ========================================================================
     1. KPI SPARKLINE
     ======================================================================== */
  function renderSparkline(svgEl, values) {
    if (!svgEl) return;
    if (!values || values.length < 2) {
      svgEl.innerHTML = '';
      return;
    }
    const w = 120, h = 28, pad = 3;
    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const span = Math.max(max - min, 1);

    const pts = values.map((v, i) => {
      const x = pad + (i / (values.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [x, y];
    });

    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;

    svgEl.innerHTML = `
      <defs>
        <linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ebd178" stop-opacity="0.48" />
          <stop offset="100%" stop-color="#ebd178" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <path d="${areaD}" fill="url(#sparkGrad)" />
      <path d="${lineD}" fill="none" stroke="#ebd178" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    `;
  }

  /* ========================================================================
     2. ENTITY HORIZONTAL BAR CHART (STACKED OR SINGLE ACTIVITY)
     ======================================================================== */
  function renderEntityBars(container, model, uiState, callbacks) {
    const items = model.displayedEntities;
    if (!items.length) {
      container.innerHTML = `<div class="empty-state">Tidak ada ${model.dataset.config.unitSingular} yang cocok dengan pencarian Anda.</div>`;
      return;
    }

    const isAll = model.filters.activityKey === 'ALL';
    const maxVal = Math.max(...model.rankedDesc.map(r => r.total), 1);
    const hlKey = uiState.highlightedActivity;

    const html = items.map(rec => {
      let segsHtml = '';
      if (isAll) {
        for (const act of ACTIVITY_META) {
          const val = rec.byActivity[act.key] || 0;
          if (val <= 0) continue;
          const pct = (val / maxVal) * 100;
          const share = rec.total ? ((val / rec.total) * 100).toFixed(1) : '0.0';
          const dimCls = hlKey && hlKey !== act.key ? ' dimmed' : '';
          segsHtml += `<div class="bar-seg${dimCls}" style="width:${pct.toFixed(3)}%;background:${actColor(act)}" data-tt-title="${escHtml(rec.entity)}" data-tt-body="${escHtml(act.label)}: <strong>${formatNumber(val)}</strong> (${share}%)" ></div>`;
        }
      } else {
        const pct = (rec.total / maxVal) * 100;
        const barCol = rec.tier === 'top'
          ? 'var(--gold-500)'
          : (rec.tier === 'low' ? 'var(--clay)' : 'var(--brown-400)');
        const actLabel = model.selectedActivityMeta ? model.selectedActivityMeta.label : '';
        segsHtml = `<div class="bar-seg" style="width:${pct.toFixed(3)}%;background:${barCol}" data-tt-title="${escHtml(rec.entity)}" data-tt-body="${escHtml(actLabel)}: <strong>${formatNumber(rec.total)}</strong> · ${rec.activeDays} hari aktif"></div>`;
      }

      const isRank1 = rec.rank === 1 && rec.total > 0;
      return `
        <div class="bar-row${isRank1 ? ' is-rank-1' : ''}" data-entity="${escHtml(rec.entity)}" tabindex="0" role="button" aria-label="Lihat detail ${escHtml(rec.entity)}">
          <div class="bar-label">
            ${isRank1 ? '<span class="rank1-star-dot" title="Peringkat 1" aria-hidden="true">★</span>' : `<span class="tier-dot ${rec.tier}"></span>`}
            <span class="name-txt" title="${escHtml(rec.entity)}">${escHtml(rec.entity)}</span>
          </div>
          <div class="bar-track-wrap">${segsHtml}</div>
          <div class="bar-val">${formatNumber(rec.total)}</div>
        </div>
      `;
    }).join('');

    container.innerHTML = `<div class="bars-list">${html}</div>`;

    container.querySelectorAll('.bar-row').forEach(row => {
      const entity = row.dataset.entity;
      row.addEventListener('click', () => callbacks.onSelectEntity(entity));
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          callbacks.onSelectEntity(entity);
        }
      });
    });

    callbacks.bindTooltips(container);
  }

  /* ========================================================================
     3. DAILY HEATMAP MATRIX (UNIT x DATE)
     ======================================================================== */
  function renderEntityHeatmap(container, model, uiState, callbacks) {
    const items = model.displayedEntities;
    const days = model.activeDays;
    if (!items.length || !days.length) {
      container.innerHTML = `<div class="empty-state">Tidak ada data untuk ditampilkan pada heatmap.</div>`;
      return;
    }

    let maxCell = 1;
    for (const rec of items) {
      for (const d of days) {
        const v = rec.byDay[d.id] || 0;
        if (v > maxCell) maxCell = v;
      }
    }

    const dark = isDark();
    function cellStyle(v) {
      if (!v) {
        return dark
          ? 'background:#241c15;color:rgba(255,255,255,0.16);'
          : 'background:#f1ece2;color:rgba(42,29,18,0.22);';
      }
      const ratio = Math.min(1, v / maxCell);
      if (ratio < 0.25) return dark ? 'background:#4b3a1b;color:#f5e4b0;' : 'background:#f7e9b5;color:#4a3514;';
      if (ratio < 0.55) return dark ? 'background:#7f6221;color:#fff7d6;' : 'background:#e5c55a;color:#2c1d0c;';
      if (ratio < 0.82) return dark ? 'background:#b88d25;color:#1b120a;' : 'background:#c9a227;color:#1f140a;';
      return dark ? 'background:#efc94c;color:#1a1007;' : 'background:#3a2718;color:#fffdf7;';
    }

    const headCells = days.map(d => `<th title="${escHtml(d.label)}">${escHtml(d.shortLabel)}</th>`).join('');
    const bodyRows = items.map(rec => {
      const cells = days.map(d => {
        const v = rec.byDay[d.id] || 0;
        return `<td class="hm-cell" style="${cellStyle(v)}" data-entity="${escHtml(rec.entity)}" data-tt-title="${escHtml(rec.entity)} · ${escHtml(d.label)}" data-tt-body="Total giat: <strong>${formatNumber(v)}</strong>">${v || '·'}</td>`;
      }).join('');
      return `
        <tr>
          <td class="hm-sticky" data-entity="${escHtml(rec.entity)}">${escHtml(rec.shortName)}</td>
          ${cells}
          <td class="hm-total">${formatNumber(rec.total)}</td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="heatmap-scroll">
        <table class="heatmap-table">
          <thead>
            <tr>
              <th class="hm-sticky">${escHtml(model.dataset.config.unitTitle)}</th>
              ${headCells}
              <th style="text-align:right;padding-left:8px;">Total</th>
            </tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('[data-entity]').forEach(el => {
      el.addEventListener('click', () => callbacks.onSelectEntity(el.dataset.entity));
    });
    callbacks.bindTooltips(container);
  }

  /* ========================================================================
     4. FULL INTERACTIVE TABLE VIEW
     ======================================================================== */
  function renderEntityTable(container, model, uiState, callbacks) {
    const items = model.displayedEntities;
    if (!items.length) {
      container.innerHTML = `<div class="empty-state">Tidak ada data ditemukan.</div>`;
      return;
    }

    const totalSum = model.filteredTotal || 1;
    const rowsHtml = items.map(rec => {
      const share = ((rec.total / totalSum) * 100).toFixed(1);
      const topActLabel = rec.topAct ? rec.topAct.short : '–';
      return `
        <tr data-entity="${escHtml(rec.entity)}">
          <td class="num" style="font-family:var(--font-mono);font-weight:700;">#${rec.rank}</td>
          <td style="font-weight:700;">
            <span class="tier-dot ${rec.tier}" style="display:inline-block;margin-right:7px;vertical-align:middle;"></span>
            ${escHtml(rec.entity)}
          </td>
          <td class="num" style="font-family:var(--font-head);font-size:20px;font-weight:700;">${formatNumber(rec.total)}</td>
          <td class="num">${rec.activeDays} hari</td>
          <td class="num">${formatDecimal(rec.avgPerActiveDay)}</td>
          <td>${escHtml(topActLabel)}${rec.topActVal ? ` <span style="color:var(--muted);font-size:12px;">(${formatNumber(rec.topActVal)})</span>` : ''}</td>
          <td class="num" style="font-family:var(--font-mono);font-size:12px;">${share}%</td>
          <td style="text-align:right;"><button type="button" class="table-action-pill">Detail</button></td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th class="num">Rank</th>
              <th>Nama ${escHtml(model.dataset.config.unitTitle)}</th>
              <th class="num">Total Giat</th>
              <th class="num">Hari Aktif</th>
              <th class="num">Rata/Hari</th>
              <th>Giat Dominan</th>
              <th class="num">Kontribusi</th>
              <th></th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('tbody tr').forEach(tr => {
      tr.addEventListener('click', () => callbacks.onSelectEntity(tr.dataset.entity));
    });
  }

  /* ========================================================================
     5. DAILY TREND SVG CHART (BAR OR SMOOTH AREA + AVG LINE)
     ======================================================================== */
  function renderDailyChart(container, model, uiState, callbacks) {
    const series = model.dailySeries;
    if (!series.length) {
      container.innerHTML = `<div class="empty-state">Tidak ada data harian pada rentang terpilih.</div>`;
      return;
    }

    const W = 940, H = 262;
    const padL = 44, padR = 20, padT = 36, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxRaw = Math.max(...series.map(d => d.total), 1);
    // Nice Y max
    const stepChoices = [1, 2, 5, 10, 20, 25, 50, 100, 200];
    const roughStep = maxRaw / 5;
    const step = stepChoices.find(s => s >= roughStep) || Math.ceil(roughStep / 50) * 50;
    const yMax = Math.max(step * Math.ceil((maxRaw * 1.12) / step), step);

    const avgVal = series.reduce((s, d) => s + d.total, 0) / series.length;
    const peakVal = Math.max(...series.map(d => d.total));

    const yToPx = v => padT + plotH - (v / yMax) * plotH;
    const slotW = plotW / series.length;
    const maxBarW = series.length <= 7 ? 72 : (series.length <= 14 ? 46 : 34);
    const barW = Math.min(maxBarW, Math.max(10, slotW * 0.56));

    const gridColor = isDark() ? 'rgba(255,255,255,0.08)' : '#ebe4d8';
    const textColor = isDark() ? '#9e8e7b' : '#7c6d5d';
    const valColor = isDark() ? '#f5efe6' : '#241910';
    const peakColor = isDark() ? '#f5d05a' : '#3a2718';
    const normColor = isDark() ? '#b98f22' : '#c9a227';

    // Grid lines
    let gridSvg = '';
    for (let v = 0; v <= yMax; v += step) {
      const y = yToPx(v);
      gridSvg += `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${gridColor}" stroke-width="1" />
        <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="${textColor}" font-size="11" font-family="var(--font-mono)">${v}</text>
      `;
    }

    // Avg reference line (drawn behind bars/labels, badge placed cleanly in top-right header strip)
    let avgLineSvg = '';
    let avgBadgeSvg = '';
    if (uiState.showAvgLine && avgVal > 0) {
      const ay = yToPx(avgVal);
      avgLineSvg = `<line x1="${padL}" y1="${ay.toFixed(1)}" x2="${W - padR}" y2="${ay.toFixed(1)}" stroke="var(--clay)" stroke-width="1.5" stroke-dasharray="5 4" opacity="0.65" />`;
      avgBadgeSvg = `
        <g transform="translate(${W - padR - 122}, 6)">
          <rect x="0" y="0" width="122" height="20" rx="6" fill="var(--clay-soft)" stroke="var(--clay)" stroke-width="1" />
          <line x1="8" y1="10" x2="22" y2="10" stroke="var(--clay)" stroke-width="1.8" stroke-dasharray="3 2" />
          <text x="27" y="13.5" fill="var(--clay-ink)" font-size="10.5" font-weight="700" font-family="var(--font-mono)">Rata: ${formatDecimal(avgVal)}</text>
        </g>
      `;
    }

    let dataSvg = '';
    let labelsSvg = '';
    let xLabelsSvg = '';

    if (uiState.dailyMode === 'area') {
      const pts = series.map((d, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const cy = yToPx(d.total);
        return { x: cx, y: cy, d };
      });
      const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

      dataSvg += `
        <defs>
          <linearGradient id="dailyAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${normColor}" stop-opacity="0.42" />
            <stop offset="100%" stop-color="${normColor}" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        <path d="${areaPath}" fill="url(#dailyAreaGrad)" />
        <path d="${linePath}" fill="none" stroke="${normColor}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" />
      `;

      pts.forEach(p => {
        const isPeak = p.d.total === peakVal && peakVal > 0;
        const isSel = uiState.selectedDayId === p.d.id;
        const r = isPeak || isSel ? 5.5 : 4;
        const fill = isPeak ? peakColor : normColor;
        const ttBody = `Total: <strong>${formatNumber(p.d.total)}</strong> giat<br>${p.d.activeUnits} ${model.dataset.config.unitSingular} aktif${p.d.topUnit ? `<br>Terbanyak: ${escHtml(p.d.topUnit)} (${p.d.topUnitVal})` : ''}`;
        dataSvg += `
          <circle class="daily-bar${isSel ? ' selected' : ''}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--surface)" stroke-width="2"
            data-day-id="${escHtml(p.d.id)}" data-tt-title="${escHtml(p.d.label)}" data-tt-body="${escHtml(ttBody)}" />
        `;
        labelsSvg += `<text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" fill="${valColor}" font-size="11" font-weight="700" font-family="var(--font-head)">${p.d.total}</text>`;
      });
    } else {
      series.forEach((d, i) => {
        const cx = padL + slotW * i + slotW / 2;
        const x = cx - barW / 2;
        const y = yToPx(d.total);
        const h = Math.max(0, padT + plotH - y);
        const isPeak = d.total === peakVal && peakVal > 0;
        const isSel = uiState.selectedDayId === d.id;
        const fill = isPeak ? peakColor : normColor;
        const ttBody = `Total: <strong>${formatNumber(d.total)}</strong> giat<br>${d.activeUnits} ${model.dataset.config.unitSingular} aktif${d.topUnit ? `<br>Terbanyak: ${escHtml(d.topUnit)} (${d.topUnitVal})` : ''}`;

        dataSvg += `
          <rect class="daily-bar${isSel ? ' selected' : ''}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${fill}"
            data-day-id="${escHtml(d.id)}" data-tt-title="${escHtml(d.label)}" data-tt-body="${escHtml(ttBody)}" />
        `;
        labelsSvg += `<text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="${valColor}" font-size="11.5" font-weight="700" font-family="var(--font-head)">${d.total}</text>`;
      });
    }

    series.forEach((d, i) => {
      const cx = padL + slotW * i + slotW / 2;
      const showLbl = series.length <= 26 || i % 2 === 0 || i === series.length - 1;
      if (showLbl) {
        xLabelsSvg += `<text x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="${textColor}" font-size="11" font-family="var(--font-mono)">${escHtml(d.shortLabel)}</text>`;
      }
    });

    container.innerHTML = `
      <svg class="daily-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik jumlah kegiatan per tanggal">
        ${gridSvg}
        ${avgLineSvg}
        ${dataSvg}
        ${labelsSvg}
        ${avgBadgeSvg}
        ${xLabelsSvg}
      </svg>
    `;

    container.querySelectorAll('[data-day-id]').forEach(el => {
      el.addEventListener('click', () => callbacks.onSelectDay(el.dataset.dayId));
    });
    callbacks.bindTooltips(container);
  }

  /* ========================================================================
     6. WEEKLY BREAKDOWN (2 HIGHLIGHTS + 5 INTERACTIVE ROWS)
     ======================================================================== */
  function renderWeeklyBreakdown(hlContainer, barsContainer, model, uiState, callbacks) {
    const wk = model.weeklySeries;
    const best = wk.bestSingleEntity;
    const busy = wk.busiestWeek;
    const unitTitle = model.dataset.config.unitTitle;

    hlContainer.innerHTML = `
      <div class="wk-hl-card dark">
        <div class="wk-hl-label">Rekor ${escHtml(unitTitle)} dalam 1 Minggu</div>
        <div class="wk-hl-main">${escHtml(best.entity)}</div>
        <div class="wk-hl-sub"><strong>${formatNumber(best.count)} kegiatan</strong> · ${escHtml(best.label || '–')} (${escHtml(best.rangeText || '–')})</div>
      </div>
      <div class="wk-hl-card">
        <div class="wk-hl-label">Minggu Paling Padat</div>
        <div class="wk-hl-main">${escHtml(busy ? busy.label : '–')} <span style="font-size:15px;font-weight:500;color:var(--muted);">(${escHtml(busy ? busy.rangeText : '')})</span></div>
        <div class="wk-hl-sub"><strong>${formatNumber(busy ? busy.total : 0)} kegiatan</strong>${busy && busy.champEntity ? ` · Terbanyak: ${escHtml(busy.champEntity)} (${formatNumber(busy.champCount)})` : ''}</div>
      </div>
    `;

    const maxWk = Math.max(...wk.rows.map(r => r.total), 1);
    barsContainer.innerHTML = wk.rows.map(r => {
      const pct = (r.total / maxWk) * 100;
      const isPeak = busy && r.week === busy.week && r.total > 0;
      const isActive = String(uiState.weekFilter) === String(r.week);
      return `
        <div class="wk-row${isActive ? ' active-week' : ''}" data-week-click="${r.week}"
          data-tt-title="${escHtml(r.label)} (${escHtml(r.rangeText)})"
          data-tt-body="Total: <strong>${formatNumber(r.total)}</strong> kegiatan${r.champEntity ? `<br>Terbanyak: ${escHtml(r.champEntity)} (${formatNumber(r.champCount)})` : ''}">
          <div>
            <div class="wk-name">${escHtml(r.label)}</div>
            <div class="wk-dates">${escHtml(r.rangeText)}</div>
          </div>
          <div class="wk-track">
            <div class="wk-fill${isPeak ? ' peak' : ''}" style="width:${pct.toFixed(2)}%"></div>
          </div>
          <div class="wk-total">${formatNumber(r.total)}</div>
          <div class="wk-champ">${r.champEntity ? `Terbanyak: <strong>${escHtml(r.champEntity)}</strong> (${formatNumber(r.champCount)})` : 'Belum ada laporan'}</div>
        </div>
      `;
    }).join('');

    barsContainer.querySelectorAll('[data-week-click]').forEach(el => {
      el.addEventListener('click', () => {
        const wkVal = el.dataset.weekClick;
        callbacks.onSelectWeek(String(uiState.weekFilter) === String(wkVal) ? 'all' : wkVal);
      });
    });
    callbacks.bindTooltips(barsContainer);
  }

  /* ========================================================================
     7. ACTIVITY COMPARISON BARS + INTERACTIVE DONUT CHART
     ======================================================================== */
  function renderActivityComparison(barsContainer, donutContainer, model, callbacks) {
    const sorted = [...model.activityTotals].sort((a, b) => b.total - a.total);
    const totalAll = sorted.reduce((s, a) => s + a.total, 0) || 1;
    const maxVal = Math.max(...sorted.map(a => a.total), 1);

    barsContainer.innerHTML = sorted.map(act => {
      const pctBar = (act.total / maxVal) * 100;
      const share = ((act.total / totalAll) * 100).toFixed(1);
      return `
        <div class="comp-row" data-act-key="${escHtml(act.key)}" tabindex="0" role="button">
          <div class="comp-name" title="${escHtml(act.label)}">${escHtml(act.label)}</div>
          <div class="comp-track">
            <div class="comp-fill" style="width:${pctBar.toFixed(2)}%;background:${actColor(act)}"></div>
          </div>
          <div class="comp-val">${formatNumber(act.total)}<span class="comp-pct">${share}%</span></div>
        </div>
      `;
    }).join('');

    // Build SVG Donut
    const cx = 120, cy = 120, r = 84, strokeW = 30;
    const circ = 2 * Math.PI * r;
    let offset = 0;

    const slicesSvg = sorted.filter(a => a.total > 0).map(act => {
      const frac = act.total / totalAll;
      const len = frac * circ;
      const dashArray = `${Math.max(len - 1.5, 0.5).toFixed(2)} ${(circ - Math.max(len - 1.5, 0.5)).toFixed(2)}`;
      const dashOffset = (-offset).toFixed(2);
      offset += len;
      return `
        <circle class="donut-slice" cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${actColor(act)}" stroke-width="${strokeW}"
          stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}"
          data-act-key="${escHtml(act.key)}"
          data-act-label="${escHtml(act.short)}"
          data-act-val="${formatNumber(act.total)}"
          data-act-pct="${(frac * 100).toFixed(1)}%" />
      `;
    }).join('');

    donutContainer.innerHTML = `
      <svg class="donut-svg" viewBox="0 0 240 240" role="img" aria-label="Proporsi jenis kegiatan">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${strokeW}" />
        <g transform="rotate(-90 ${cx} ${cy})">
          ${slicesSvg}
        </g>
        <text id="donutCenterVal" x="${cx}" y="${cy - 4}" text-anchor="middle" fill="var(--ink)" font-family="var(--font-head)" font-size="34" font-weight="700">${formatNumber(totalAll)}</text>
        <text id="donutCenterLbl" x="${cx}" y="${cy + 16}" text-anchor="middle" fill="var(--muted)" font-size="11.5" font-weight="600">Total Kegiatan</text>
        <text id="donutCenterPct" x="${cx}" y="${cy + 32}" text-anchor="middle" fill="var(--gold-500)" font-family="var(--font-mono)" font-size="11" font-weight="700">9 Jenis Giat</text>
      </svg>
    `;

    const centerVal = donutContainer.querySelector('#donutCenterVal');
    const centerLbl = donutContainer.querySelector('#donutCenterLbl');
    const centerPct = donutContainer.querySelector('#donutCenterPct');

    function syncHighlight(actKey) {
      barsContainer.querySelectorAll('.comp-row').forEach(r => r.classList.toggle('synced-hover', r.dataset.actKey === actKey));
      donutContainer.querySelectorAll('.donut-slice').forEach(s => {
        const match = s.dataset.actKey === actKey;
        s.classList.toggle('synced-hover', match);
        s.style.opacity = actKey ? (match ? '1' : '0.38') : '1';
      });
      if (!actKey) {
        centerVal.textContent = formatNumber(totalAll);
        centerLbl.textContent = 'Total Kegiatan';
        centerPct.textContent = '9 Jenis Giat';
      } else {
        const found = sorted.find(a => a.key === actKey);
        if (found) {
          centerVal.textContent = formatNumber(found.total);
          centerLbl.textContent = found.short;
          centerPct.textContent = `${((found.total / totalAll) * 100).toFixed(1)}% dari total`;
        }
      }
    }

    const allInteractive = [
      ...barsContainer.querySelectorAll('.comp-row'),
      ...donutContainer.querySelectorAll('.donut-slice')
    ];

    allInteractive.forEach(el => {
      const k = el.dataset.actKey;
      el.addEventListener('mouseenter', () => syncHighlight(k));
      el.addEventListener('mouseleave', () => syncHighlight(null));
      el.addEventListener('click', () => callbacks.onSelectActivity(k));
    });
  }

  /* ========================================================================
     8. ALL 9 ACTIVITIES MINI RANKING CARDS
     ======================================================================== */
  function renderMiniCards(container, model, callbacks) {
    container.innerHTML = model.miniRankings.map(act => {
      const topFreq = {};
      act.top3.forEach(r => { topFreq[r.val] = (topFreq[r.val] || 0) + 1; });
      const botFreq = {};
      act.bottom3.forEach(r => { botFreq[r.val] = (botFreq[r.val] || 0) + 1; });
      const maxTopVal = act.top3.length ? act.top3[0].val : 0;

      const topHtml = act.top3.map(r => {
        const isFirst = r.val === maxTopVal && maxTopVal > 0;
        const isTied = topFreq[r.val] > 1;
        return `
          <div class="mini-row${isFirst ? ' is-first' : ''}">
            <span title="${escHtml(r.entity)}">${isFirst ? '<em class="mini-star">★</em> ' : ''}${escHtml(r.shortName)}</span>
            <strong>${isTied ? '<span class="mini-eq" title="Poin sama">(=)</span>' : ''}${formatNumber(r.val)}</strong>
          </div>
        `;
      }).join('');

      const botHtml = act.bottom3.map(r => {
        const isTied = botFreq[r.val] > 1;
        return `
          <div class="mini-row">
            <span title="${escHtml(r.entity)}">${escHtml(r.shortName)}</span>
            <strong>${isTied ? '<span class="mini-eq" title="Poin sama">(=)</span>' : ''}${formatNumber(r.val)}</strong>
          </div>
        `;
      }).join('');

      return `
        <button type="button" class="card mini-card" style="--mini-accent:${actColor(act)}" data-act-key="${escHtml(act.key)}">
          <div class="mini-card-head">
            <h5>${escHtml(act.label)}</h5>
            <span class="mini-card-total">${formatNumber(act.total)} giat</span>
          </div>
          <div class="mini-cols">
            <div>
              <div class="mini-col-title green">3 Teratas${act.top3.length > 3 ? ` (${act.top3.length})` : ''}</div>
              <div class="mini-list">${topHtml}</div>
            </div>
            <div>
              <div class="mini-col-title clay">3 Terbawah${act.bottom3.length > 3 ? ` (${act.bottom3.length})` : ''}</div>
              <div class="mini-list">${botHtml}</div>
            </div>
          </div>
        </button>
      `;
    }).join('');

    container.querySelectorAll('.mini-card').forEach(btn => {
      btn.addEventListener('click', () => callbacks.onSelectActivity(btn.dataset.actKey));
    });
  }

  global.QuickWinsCharts = {
    actColor,
    escHtml,
    renderSparkline,
    renderEntityBars,
    renderEntityHeatmap,
    renderEntityTable,
    renderDailyChart,
    renderWeeklyBreakdown,
    renderActivityComparison,
    renderMiniCards
  };
})(window);
