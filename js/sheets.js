/* ==========================================================================
   GOOGLE SHEETS LIVE SYNC + PARSER + ANALYTICS AGGREGATOR
   ========================================================================== */

(function (global) {
  'use strict';

  const SPREADSHEET_ID = '1Fb0ooGlDMJuxW8knkT4Cdohst0EyavSxG1tZFDlTSMU';

  // Kapal yang dikecualikan dari kategori "3 Terbawah" (tetap dihitung di total & grafik)
  const BOTTOM3_EXCLUDED_PATTERNS = ['1001', '1002', '1006', '1011', '2008', '2009'];

  function isExcludedFromBottom3(entityName, scope) {
    if (scope !== 'direktorat') return false;
    const upper = String(entityName || '').toUpperCase();
    return BOTTOM3_EXCLUDED_PATTERNS.some(code => upper.includes(code));
  }

  const SHEET_MAP = {
    direktorat: {
      nov2026: 'DIT NOV 2026',
      des2026: 'DIT DES 2026',
      unitSingular: 'kapal',
      unitPlural: 'kapal',
      unitTitle: 'Kapal',
      heroTitle: 'REKAP KEGIATAN KAPAL DITPOLAIRUD',
      subtitle: 'Rekap kegiatan kapal patroli Direktorat Polairud, terhubung langsung ke Google Sheets'
    },
    satres: {
      nov2026: 'SATRES NOV 2026',
      des2026: 'SATRES DES 2026',
      unitSingular: 'satuan',
      unitPlural: 'satuan',
      unitTitle: 'Satuan',
      heroTitle: 'REKAP KEGIATAN SATUAN SATPOLAIRUD',
      subtitle: 'Rekap kegiatan satuan Satpolairud Polres/Polresta jajaran, terhubung langsung ke Google Sheets'
    }
  };

  // Canonical 9 Quick Wins activities with display names & refined maritime-gold palette
  const ACTIVITY_META = [
    { key: 'PATROLI POLISI PERAIRAN', label: 'Patroli Polisi Perairan', short: 'Patroli Perairan', color: '#3a2718', darkColor: '#b58458' },
    { key: 'GATUR PAGI', label: 'Gatur Pagi', short: 'Gatur Pagi', color: '#c9a227', darkColor: '#e2bc42' },
    { key: 'GREEN POLICING', label: 'Green Policing', short: 'Green Policing', color: '#2f7d4a', darkColor: '#48b56e' },
    { key: 'SUBUH KELILING', label: 'Subuh Keliling', short: 'Subuh Keliling', color: '#dfbe5c', darkColor: '#f0d37a' },
    { key: "JUM'AT KELILING", label: "Jum'at Keliling", short: "Jum'at Keliling", color: '#7a4f2b', darkColor: '#c98850' },
    { key: 'POLISI PEDULI PENDIDIKAN', label: 'Polisi Peduli Pendidikan', short: 'Peduli Pendidikan', color: '#a87d43', darkColor: '#d4a666' },
    { key: 'KUMPUL BERSAMA MASYARAKAT', label: 'Kumpul Bersama Masyarakat', short: 'Kumpul Masyarakat', color: '#e8d494', darkColor: '#f3e2ab' },
    { key: 'PENCEGAHAN EKSTRIMISME PADA ANAK', label: 'Pencegahan Ekstrimisme Pada Anak', short: 'Cegah Ekstrimisme', color: '#5c3c24', darkColor: '#a36f49' },
    { key: 'MINGGU KASIH', label: 'Minggu Kasih', short: 'Minggu Kasih', color: '#b85a3a', darkColor: '#e07a58' }
  ];

  const ACTIVITY_BY_KEY = Object.fromEntries(ACTIVITY_META.map(a => [a.key, a]));

  function getActivityMeta(rawKey) {
    const k = String(rawKey || '').trim().toUpperCase();
    if (ACTIVITY_BY_KEY[k]) return ACTIVITY_BY_KEY[k];
    return {
      key: k,
      label: toTitleCase(k),
      short: toTitleCase(k),
      color: '#8c6d46',
      darkColor: '#c9a26b'
    };
  }

  function toTitleCase(str) {
    return str.toLowerCase().replace(/(^|\s|')\S/g, t => t.toUpperCase());
  }

  function formatNumber(n) {
    return new Intl.NumberFormat('id-ID').format(Math.round(n || 0));
  }

  function formatDecimal(n) {
    return new Intl.NumberFormat('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n || 0);
  }

  function shortenEntityName(name) {
    return String(name || '').replace(/^KP\s+/i, '').trim();
  }

  /**
   * Parse a 2D array of rows from one sheet tab into normalized activity blocks.
   */
  function parseSheetRows(rows, monthCode, monthLabel) {
    const activities = [];
    const entityOrder = [];
    const entitySet = new Set();
    let curAct = null;
    let dayCols = [];
    let maxHeaderDay = 30;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || [];
      const c0 = String(r[0] ?? '').trim();
      const c1 = String(r[1] ?? '').trim();
      const c2 = String(r[2] ?? '').trim();

      if (c0.toUpperCase().startsWith('ABSENSI KEGIATAN')) {
        const next = rows[i + 1] || [];
        const rawName = String(next[0] ?? '').trim();
        const key = rawName.replace(/^GIAT\s+/i, '').trim().toUpperCase();
        const meta = getActivityMeta(key);
        curAct = {
          key: meta.key,
          label: meta.label,
          short: meta.short,
          color: meta.color,
          darkColor: meta.darkColor,
          entries: {} // entity -> { dayNum: count }
        };
        activities.push(curAct);
        continue;
      }

      if (c0 === '' && c2 === '1') {
        dayCols = [];
        for (let c = 2; c < r.length; c++) {
          const d = parseInt(String(r[c] ?? '').trim(), 10);
          if (!isNaN(d) && d >= 1 && d <= 31) {
            dayCols.push([c, d]);
            if (d > maxHeaderDay) maxHeaderDay = d;
          }
        }
        continue;
      }

      if (/^\d+$/.test(c0) && c1 && curAct) {
        if (!entitySet.has(c1)) {
          entitySet.add(c1);
          entityOrder.push(c1);
        }
        if (!curAct.entries[c1]) curAct.entries[c1] = {};
        for (const [colIdx, dayNum] of dayCols) {
          const rawVal = String(r[colIdx] ?? '').trim();
          if (rawVal !== '') {
            const num = parseInt(rawVal, 10);
            if (!isNaN(num) && num > 0) {
              curAct.entries[c1][dayNum] = (curAct.entries[c1][dayNum] || 0) + num;
            }
          }
        }
      }
    }

    return {
      monthCode,
      monthLabel,
      maxHeaderDay,
      entities: entityOrder,
      activities
    };
  }

  // GID setiap tab di Google Sheets (untuk export?format=csv yang mempertahankan teks Kolom A)
  const SHEET_GIDS = {
    'DIT DES 2026': '1714514385',
    'SATRES DES 2026': '936438633',
    'DIT NOV 2026': '0',
    'SATRES NOV 2026': '1152906543'
  };

  /**
   * RFC-4180 CSV parser -> 2D array of strings.
   */
  function parseCsvToRows(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  /**
   * Fetch via Vercel /api/sheets proxy (server-side, no CORS, no-store cache).
   */
  async function fetchViaVercelApi(timeoutMs = 8000) {
    if (location.protocol === 'file:') throw new Error('file:// protocol');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(`/api/sheets?_ts=${Date.now()}`, {
        cache: 'no-store',
        signal: ctrl.signal
      });
      if (!resp.ok) throw new Error('API HTTP ' + resp.status);
      const json = await resp.json();
      if (!json || !json.ok || !json.sheets) throw new Error('Invalid API payload');
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Fetch a single tab directly from Google Sheets CSV export (ACAO: *, preserves all Column A strings).
   */
  async function fetchSheetCsvDirect(sheetName, timeoutMs = 8000) {
    const gid = SHEET_GIDS[sheetName];
    if (gid === undefined) throw new Error('Unknown GID for ' + sheetName);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const url = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/export?format=csv&gid=${gid}&_ts=${Date.now()}`;
      const resp = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${sheetName}`);
      const text = await resp.text();
      if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
        throw new Error('Sheet returned HTML login page');
      }
      return parseCsvToRows(text);
    } finally {
      clearTimeout(timer);
    }
  }

  function validateRawSheets(candidateSheets, fallbackSheets) {
    const sheetNames = Object.keys(SHEET_GIDS);
    const rawSheets = {};
    let liveCount = 0;

    for (const name of sheetNames) {
      const rows = candidateSheets && candidateSheets[name];
      if (Array.isArray(rows) && rows.length) {
        const parsed = parseSheetRows(rows, name.includes('DES') ? 'des2026' : 'nov2026', name.includes('DES') ? 'Des' : 'Nov');
        if (parsed.activities.length && parsed.entities.length) {
          rawSheets[name] = rows;
          liveCount++;
          continue;
        }
      }
      rawSheets[name] = (fallbackSheets && fallbackSheets[name]) || [];
    }

    return { rawSheets, liveCount };
  }

  /**
   * Load all 4 sheets with 3-layer live sync:
   * 1) Vercel /api/sheets proxy -> 2) Direct Google Sheets CSV export -> 3) Embedded snapshot fallback.
   */
  async function loadAllSheets(preferLive = true) {
    const snap = global.INITIAL_SHEETS_SNAPSHOT || { sheets: {} };
    const sheetNames = Object.keys(SHEET_GIDS);

    if (!preferLive) {
      return {
        source: 'snapshot',
        updatedAt: new Date(snap.capturedAt || Date.now()),
        rawSheets: snap.sheets
      };
    }

    // Layer 1: Vercel serverless /api/sheets (fastest, zero CORS/redirect issues)
    try {
      const apiData = await fetchViaVercelApi();
      const { rawSheets, liveCount } = validateRawSheets(apiData.sheets, snap.sheets);
      if (liveCount > 0) {
        return {
          source: 'live',
          updatedAt: new Date(apiData.fetchedAt || Date.now()),
          rawSheets
        };
      }
    } catch (_) {
      // Fall through to Layer 2 (Direct CSV)
    }

    // Layer 2: Direct browser fetch to Google Sheets CSV export (ACAO: *)
    try {
      const settled = await Promise.allSettled(sheetNames.map(name => fetchSheetCsvDirect(name)));
      const directSheets = {};
      sheetNames.forEach((name, idx) => {
        if (settled[idx].status === 'fulfilled') directSheets[name] = settled[idx].value;
      });
      const { rawSheets, liveCount } = validateRawSheets(directSheets, snap.sheets);
      if (liveCount > 0) {
        return {
          source: 'live',
          updatedAt: new Date(),
          rawSheets
        };
      }
    } catch (_) {
      // Fall through to Layer 3 (Snapshot)
    }

    // Layer 3: Verified embedded snapshot fallback
    return {
      source: 'snapshot',
      updatedAt: new Date(snap.capturedAt || Date.now()),
      rawSheets: snap.sheets
    };
  }

  /**
   * Build unified dataset for a given scope ('direktorat' | 'satres') and period ('nov2026' | 'des2026' | 'all').
   */
  function buildScopeDataset(rawSheets, scope, period) {
    const cfg = SHEET_MAP[scope];
    const parts = [];
    if (period === 'nov2026' || period === 'all') {
      parts.push(parseSheetRows(rawSheets[cfg.nov2026] || [], 'nov2026', 'Nov'));
    }
    if (period === 'des2026' || period === 'all') {
      parts.push(parseSheetRows(rawSheets[cfg.des2026] || [], 'des2026', 'Des'));
    }

    const entities = [];
    const entitySet = new Set();
    const actMap = new Map();

    // Ensure canonical activity order
    for (const meta of ACTIVITY_META) {
      actMap.set(meta.key, {
        ...meta,
        entries: {} // entity -> { dayId: count }
      });
    }

    // Day slots registry: ordered list of { id, dayNum, monthCode, monthLabel, label, shortLabel, weekNum }
    const daySlotsMap = new Map();

    for (const part of parts) {
      for (const e of part.entities) {
        if (!entitySet.has(e)) {
          entitySet.add(e);
          entities.push(e);
        }
      }
      for (const act of part.activities) {
        if (!actMap.has(act.key)) {
          actMap.set(act.key, {
            key: act.key,
            label: act.label,
            short: act.short,
            color: act.color,
            darkColor: act.darkColor,
            entries: {}
          });
        }
        const target = actMap.get(act.key);
        for (const [ent, dayObj] of Object.entries(act.entries)) {
          if (!target.entries[ent]) target.entries[ent] = {};
          for (const [dStr, val] of Object.entries(dayObj)) {
            const dayNum = parseInt(dStr, 10);
            const dayId = `${part.monthCode}-${String(dayNum).padStart(2, '0')}`;
            target.entries[ent][dayId] = (target.entries[ent][dayId] || 0) + val;
            if (!daySlotsMap.has(dayId)) {
              const weekNum = Math.min(5, Math.floor((dayNum - 1) / 7) + 1);
              daySlotsMap.set(dayId, {
                id: dayId,
                dayNum,
                monthCode: part.monthCode,
                monthLabel: part.monthLabel,
                label: period === 'all' ? `${dayNum} ${part.monthLabel}` : `Tgl ${dayNum}`,
                shortLabel: period === 'all' ? `${dayNum}/${part.monthCode === 'nov2026' ? '11' : '12'}` : String(dayNum),
                weekNum,
                sortOrder: (part.monthCode === 'nov2026' ? 0 : 100) + dayNum
              });
            }
          }
        }
      }
    }

    // Build contiguous active day slots per month included
    const observedSlots = Array.from(daySlotsMap.values()).sort((a, b) => a.sortOrder - b.sortOrder);
    let daySlots = [];
    if (observedSlots.length) {
      for (const part of parts) {
        const partSlots = observedSlots.filter(s => s.monthCode === part.monthCode);
        if (!partSlots.length) continue;
        const minD = partSlots[0].dayNum;
        const maxD = partSlots[partSlots.length - 1].dayNum;
        for (let d = minD; d <= maxD; d++) {
          const dayId = `${part.monthCode}-${String(d).padStart(2, '0')}`;
          const weekNum = Math.min(5, Math.floor((d - 1) / 7) + 1);
          daySlots.push({
            id: dayId,
            dayNum: d,
            monthCode: part.monthCode,
            monthLabel: part.monthLabel,
            label: period === 'all' ? `${d} ${part.monthLabel}` : `Tanggal ${d} ${part.monthLabel}`,
            shortLabel: period === 'all' ? `${d} ${part.monthLabel}` : String(d),
            weekNum,
            sortOrder: (part.monthCode === 'nov2026' ? 0 : 100) + d
          });
        }
      }
    }

    const activities = Array.from(actMap.values());
    const sheetNamesUsed = period === 'all'
      ? `${cfg.nov2026} + ${cfg.des2026}`
      : (period === 'nov2026' ? cfg.nov2026 : cfg.des2026);

    return {
      scope,
      period,
      config: cfg,
      sheetNamesUsed,
      entities,
      activities,
      daySlots
    };
  }

  /**
   * Compute full view model for current filters (activityFilter, weekFilter, searchQuery, sortBy).
   */
  function computeAnalytics(dataset, filters) {
    const {
      activityKey = 'ALL',
      weekFilter = 'all',
      searchQuery = '',
      sortBy = 'desc'
    } = filters || {};

    const allDays = dataset.daySlots;
    const activeDays = weekFilter === 'all'
      ? allDays
      : allDays.filter(d => String(d.weekNum) === String(weekFilter));
    const activeDayIds = new Set(activeDays.map(d => d.id));

    // Global entity totals (across all activities in the current weekFilter) for tie-breaking & KPIs
    const globalEntityStats = {};
    for (const ent of dataset.entities) {
      globalEntityStats[ent] = {
        entity: ent,
        totalAll: 0,
        activeDaySetAll: new Set(),
        byActivity: {},
        byDayAll: {}
      };
    }

    // Activity totals (within current weekFilter)
    const activityTotals = dataset.activities.map(act => {
      let sum = 0;
      const entTotals = {};
      for (const ent of dataset.entities) {
        let eSum = 0;
        const dayMap = act.entries[ent] || {};
        for (const [dayId, val] of Object.entries(dayMap)) {
          if (!activeDayIds.has(dayId)) continue;
          eSum += val;
          globalEntityStats[ent].totalAll += val;
          globalEntityStats[ent].activeDaySetAll.add(dayId);
          globalEntityStats[ent].byDayAll[dayId] = (globalEntityStats[ent].byDayAll[dayId] || 0) + val;
        }
        entTotals[ent] = eSum;
        globalEntityStats[ent].byActivity[act.key] = eSum;
        sum += eSum;
      }
      return {
        ...act,
        total: sum,
        entTotals
      };
    });

    // Global totals across ALL days (for top 5 KPI cards so they remain stable like reference when switching activity)
    const kpiData = computeGlobalKpis(dataset);

    // Selected activity filter
    const selectedActs = activityKey === 'ALL'
      ? dataset.activities
      : dataset.activities.filter(a => a.key === activityKey);

    // Build entity records for current activity & week filter
    const entityRecords = dataset.entities.map(ent => {
      let total = 0;
      const byActivity = {};
      const byDay = {};
      const activeDaySet = new Set();

      for (const act of selectedActs) {
        let aSum = 0;
        const dayMap = act.entries[ent] || {};
        for (const [dayId, val] of Object.entries(dayMap)) {
          if (!activeDayIds.has(dayId)) continue;
          aSum += val;
          total += val;
          byDay[dayId] = (byDay[dayId] || 0) + val;
          activeDaySet.add(dayId);
        }
        byActivity[act.key] = aSum;
      }

      // Dominant activity for this entity
      let topAct = null;
      let topActVal = -1;
      for (const act of selectedActs) {
        const v = byActivity[act.key] || 0;
        if (v > topActVal) {
          topActVal = v;
          topAct = act;
        }
      }

      return {
        entity: ent,
        shortName: shortenEntityName(ent),
        total,
        activeDays: activeDaySet.size,
        avgPerActiveDay: activeDaySet.size > 0 ? total / activeDaySet.size : 0,
        totalAllActivities: globalEntityStats[ent].totalAll,
        activeDaysAll: globalEntityStats[ent].activeDaySetAll.size,
        byActivity,
        byDay,
        topAct: topActVal > 0 ? topAct : null,
        topActVal: topActVal > 0 ? topActVal : 0
      };
    });

    // Canonical ranking order (matches reference tie-breakers)
    const rankedDesc = [...entityRecords].sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      if (activityKey === 'ALL') {
        if (b.activeDays !== a.activeDays) return b.activeDays - a.activeDays;
      } else {
        if (b.totalAllActivities !== a.totalAllActivities) return b.totalAllActivities - a.totalAllActivities;
      }
      return a.entity.localeCompare(b.entity, 'id');
    });

    // Assign standard competition ranks (1, 2, 3, ..., tie-aware) & tie flags
    const totalFreq = {};
    rankedDesc.forEach(r => {
      totalFreq[r.total] = (totalFreq[r.total] || 0) + 1;
    });

    let prevTotal = null;
    let currentRank = 0;
    rankedDesc.forEach((rec, idx) => {
      if (rec.total !== prevTotal) {
        currentRank = idx + 1;
        prevTotal = rec.total;
      }
      rec.rank = currentRank;
      rec.orderIndex = idx;
      rec.isTied = totalFreq[rec.total] > 1;
      rec.excludedFromBottom3 = isExcludedFromBottom3(rec.entity, dataset.scope);
    });

    // Top 3 — include ALL entities tied with the 3rd-place score
    let top3 = [];
    if (rankedDesc.length <= 3) {
      top3 = [...rankedDesc];
    } else {
      const topCutoff = rankedDesc[2].total;
      top3 = rankedDesc.filter(r => r.total >= topCutoff);
    }

    // Bottom 3 — exclude specified Direktorat ships, and include ALL entities tied with the 3rd-lowest score
    const eligibleForBottom = rankedDesc.filter(r => !r.excludedFromBottom3);
    let bottom3 = [];
    if (eligibleForBottom.length <= 3) {
      bottom3 = [...eligibleForBottom];
    } else {
      const bottomCutoff = eligibleForBottom[eligibleForBottom.length - 3].total;
      bottom3 = eligibleForBottom.filter(r => r.total <= bottomCutoff);
    }

    const excludedBottomEntities = rankedDesc
      .filter(r => r.excludedFromBottom3)
      .map(r => shortenEntityName(r.entity));

    const top3Set = new Set(top3.map(r => r.entity));
    const bottom3Set = new Set(bottom3.map(r => r.entity));
    rankedDesc.forEach(r => {
      if (top3Set.has(r.entity)) r.tier = 'top';
      else if (bottom3Set.has(r.entity)) r.tier = 'low';
      else r.tier = 'mid';
    });

    // Apply search & user sort for display list
    const q = searchQuery.trim().toLowerCase();
    let displayedEntities = rankedDesc.filter(r => !q || r.entity.toLowerCase().includes(q));

    if (sortBy === 'asc') {
      displayedEntities = [...displayedEntities].reverse();
    } else if (sortBy === 'days') {
      displayedEntities = [...displayedEntities].sort((a, b) => (b.activeDays - a.activeDays) || (b.total - a.total));
    } else if (sortBy === 'name') {
      displayedEntities = [...displayedEntities].sort((a, b) => a.entity.localeCompare(b.entity, 'id'));
    }

    // Daily series for current activity + weekFilter
    const dailySeries = activeDays.map(slot => {
      let total = 0;
      let activeUnits = 0;
      let topUnit = null;
      let topUnitVal = 0;
      const breakdown = [];

      for (const rec of entityRecords) {
        const v = rec.byDay[slot.id] || 0;
        if (v > 0) {
          total += v;
          activeUnits++;
          breakdown.push({ entity: rec.entity, val: v });
          if (v > topUnitVal) {
            topUnitVal = v;
            topUnit = rec.entity;
          }
        }
      }
      breakdown.sort((a, b) => b.val - a.val);

      return {
        ...slot,
        total,
        activeUnits,
        topUnit,
        topUnitVal,
        breakdown
      };
    });

    // Weekly breakdown (1..5) for current activity (always across all days in the selected period so weeks compare cleanly)
    const weeklySeries = computeWeeklyBreakdown(dataset, selectedActs);

    // Mini cards per activity (Top 3 & Bottom 3 with exclusions + full ties + (=) flags)
    const miniRankings = activityTotals.map(act => {
      const list = dataset.entities.map(ent => ({
        entity: ent,
        shortName: shortenEntityName(ent),
        val: act.entTotals[ent] || 0,
        totalAll: globalEntityStats[ent].totalAll,
        excludedFromBottom3: isExcludedFromBottom3(ent, dataset.scope)
      }));
      list.sort((a, b) => (b.val - a.val) || (b.totalAll - a.totalAll) || a.entity.localeCompare(b.entity, 'id'));

      const freq = {};
      list.forEach(item => { freq[item.val] = (freq[item.val] || 0) + 1; });
      list.forEach(item => { item.isTied = freq[item.val] > 1; });

      const topList = list.length <= 3
        ? [...list]
        : list.filter(x => x.val >= list[2].val);

      const eligBot = list.filter(x => !x.excludedFromBottom3);
      const botList = eligBot.length <= 3
        ? [...eligBot]
        : eligBot.filter(x => x.val <= eligBot[eligBot.length - 3].val);

      return {
        ...act,
        top3: topList,
        bottom3: botList
      };
    });

    const filteredTotal = entityRecords.reduce((s, r) => s + r.total, 0);
    const activeEntitiesCount = entityRecords.filter(r => r.total > 0).length;

    return {
      dataset,
      filters: { activityKey, weekFilter, searchQuery, sortBy },
      kpiData,
      activityTotals,
      selectedActivityMeta: activityKey === 'ALL' ? null : getActivityMeta(activityKey),
      filteredTotal,
      activeEntitiesCount,
      rankedDesc,
      displayedEntities,
      top3,
      bottom3,
      excludedBottomEntities,
      activeDays,
      dailySeries,
      weeklySeries,
      miniRankings
    };
  }

  function computeWeeklyBreakdown(dataset, selectedActs) {
    const weekRanges = [
      { week: 1, label: 'Minggu ke-1', rangeText: 'tgl 1–7', min: 1, max: 7 },
      { week: 2, label: 'Minggu ke-2', rangeText: 'tgl 8–14', min: 8, max: 14 },
      { week: 3, label: 'Minggu ke-3', rangeText: 'tgl 15–21', min: 15, max: 21 },
      { week: 4, label: 'Minggu ke-4', rangeText: 'tgl 22–28', min: 22, max: 28 },
      { week: 5, label: 'Minggu ke-5', rangeText: 'tgl 29–31', min: 29, max: 31 }
    ];

    // Refine week 5 range label based on max day present
    const maxDayNum = dataset.daySlots.reduce((m, d) => Math.max(m, d.dayNum), 30);
    weekRanges[4].rangeText = maxDayNum <= 30 ? 'tgl 29–30' : 'tgl 29–31';

    let bestSingleEntity = { entity: '–', count: 0, week: 1, rangeText: '' };

    const rows = weekRanges.map(w => {
      const slots = dataset.daySlots.filter(d => d.weekNum === w.week);
      const slotIds = new Set(slots.map(s => s.id));
      let total = 0;
      let champEntity = null;
      let champCount = 0;

      for (const ent of dataset.entities) {
        let eSum = 0;
        for (const act of selectedActs) {
          const dayMap = act.entries[ent] || {};
          for (const [dayId, val] of Object.entries(dayMap)) {
            if (slotIds.has(dayId)) eSum += val;
          }
        }
        total += eSum;
        if (eSum > champCount) {
          champCount = eSum;
          champEntity = ent;
        }
        if (eSum > bestSingleEntity.count) {
          bestSingleEntity = {
            entity: ent,
            count: eSum,
            week: w.week,
            label: w.label,
            rangeText: w.rangeText
          };
        }
      }

      return {
        ...w,
        hasData: slots.length > 0 && total > 0,
        total,
        champEntity,
        champCount
      };
    });

    const busiestWeek = rows.reduce((best, r) => (r.total > best.total ? r : best), rows[0]);

    return {
      rows,
      bestSingleEntity,
      busiestWeek
    };
  }

  function computeGlobalKpis(dataset) {
    let total = 0;
    const perEntity = {};
    const perDay = {};

    for (const ent of dataset.entities) perEntity[ent] = 0;
    for (const d of dataset.daySlots) perDay[d.id] = 0;

    for (const act of dataset.activities) {
      for (const ent of dataset.entities) {
        const dayMap = act.entries[ent] || {};
        for (const [dayId, val] of Object.entries(dayMap)) {
          total += val;
          perEntity[ent] = (perEntity[ent] || 0) + val;
          if (perDay[dayId] !== undefined) perDay[dayId] += val;
        }
      }
    }

    const reportedCount = Object.values(perEntity).filter(v => v > 0).length;
    let topEntity = '–';
    let topEntityVal = 0;
    for (const [ent, v] of Object.entries(perEntity)) {
      if (v > topEntityVal) {
        topEntityVal = v;
        topEntity = ent;
      }
    }

    const weekly = computeWeeklyBreakdown(dataset, dataset.activities);
    const sparkline = dataset.daySlots.map(d => perDay[d.id] || 0);
    const dayCount = dataset.daySlots.length || 1;

    let dateSpanText = 'belum ada data';
    if (dataset.daySlots.length) {
      const first = dataset.daySlots[0];
      const last = dataset.daySlots[dataset.daySlots.length - 1];
      if (dataset.period === 'all') {
        dateSpanText = `${first.dayNum} ${first.monthLabel} – ${last.dayNum} ${last.monthLabel} 2026`;
      } else {
        const fullMonth = first.monthCode === 'des2026' ? 'Desember 2026' : 'November 2026';
        dateSpanText = `tanggal ${first.dayNum}–${last.dayNum} ${fullMonth}`;
      }
    }

    return {
      total,
      avgPerDay: total / dayCount,
      activityCount: dataset.activities.length,
      entityCount: dataset.entities.length,
      reportedCount,
      participationPct: dataset.entities.length ? Math.round((reportedCount / dataset.entities.length) * 100) : 0,
      topEntity,
      topEntityVal,
      topEntityShare: total ? (topEntityVal / total) * 100 : 0,
      peakWeekEntity: weekly.bestSingleEntity,
      dateSpanText,
      sparkline
    };
  }

  /**
   * Quick summary totals for badges across both scopes and all periods.
   */
  function computeQuickBadges(rawSheets) {
    const out = {};
    for (const scope of ['direktorat', 'satres']) {
      out[scope] = {};
      for (const period of ['nov2026', 'des2026', 'all']) {
        const ds = buildScopeDataset(rawSheets, scope, period);
        const k = computeGlobalKpis(ds);
        out[scope][period] = { total: k.total, entities: k.entityCount };
      }
    }
    return out;
  }

  global.QuickWinsData = {
    SPREADSHEET_ID,
    SHEET_MAP,
    ACTIVITY_META,
    getActivityMeta,
    formatNumber,
    formatDecimal,
    shortenEntityName,
    loadAllSheets,
    buildScopeDataset,
    computeAnalytics,
    computeQuickBadges
  };
})(window);
