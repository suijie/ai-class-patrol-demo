(function () {
  'use strict';

  const STORAGE_KEY = 'aipc-demo-v01';
  const app = document.getElementById('app');
  const portal = document.getElementById('portal');
  const seed = window.AIPCDemoData;

  let storageNotice = '';
  let db = loadDB();
  const ui = {
    role: 'school',
    liveStage: 'all',
    schoolId: 's1',
    dashboardTab: 'pre',
    dashboardDays: 30,
    dashboardRange: { start: '', end: '' },
    dashboardCategory: 'all',
    dashboardTypeId: 'all',
    cluePage: 1,
    cluePageSize: 20,
    clueFilters: { schoolIds: [], roomIds: [], teacherIds: [], classIds: [], subjects: [], classroomTypes: [], analysisScene: 'all', category: 'all', typeIds: [], anomalyStatus: 'all', analysisStatus: 'all', completeness: 'all', days: 30, rangeStart: '', rangeEnd: '', keyword: '' },
    taskPage: 1,
    taskPageSize: 7,
    taskFilters: { schoolId: 'all', roomId: 'all', status: 'all' },
    messagePage: 1,
    messagePageSize: 7,
    messageKind: 'all',
    clueDrafts: {},
    activeAnomaly: {},
    camera: {},
    detailPlayback: {},
    playerPrimary: {},
    mediaState: {},
    mediaFailures: {},
    analysisDrawer: {},
    anomalyEditor: {},
    ruleDrafts: {},
    openDatePicker: null
  };

  function loadDB() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      loadDB.blockWrites = true;
      storageNotice = '无法读取本机记录，已保留原存储；当前为临时演示，请检查存储设置后刷新。';
    }
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || ![20,21].includes(parsed.schemaVersion) || !['sessions','clues','tasks','schools','people','classes','rooms','anomalyTypes'].every((key) => Array.isArray(parsed[key])) || !parsed.rules || typeof parsed.rules !== 'object') throw new Error('Unsupported saved data');
        const requiresBackup = parsed.schemaVersion === 20;
        seed.upgradeData(parsed);
        parsed.demoVersion = seed.DEMO_VERSION;
        reconcileExportRecords(parsed, new Date());
        if (requiresBackup) loadDB.pendingBackup = raw;
        try {
          if (loadDB.pendingBackup) {
            if (!localStorage.getItem(`${STORAGE_KEY}:before-v065`)) localStorage.setItem(`${STORAGE_KEY}:before-v065`, loadDB.pendingBackup);
            loadDB.pendingBackup = null;
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
        } catch {
          storageNotice = '本机存储受限，原有记录未被替换；当前已载入原有修改，后续保存将重试。';
        }
        return parsed;
      } catch {
        loadDB.blockWrites = true;
        storageNotice = '本机记录暂时无法读取或升级，原始记录已保留；当前临时演示不会覆盖它。';
      }
    }
    const fresh = seed.createSeedData();
    reconcileExportRecords(fresh, new Date());
    if (!loadDB.blockWrites) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)); }
      catch { storageNotice = '本机存储不可用，当前为临时演示；保存失败会明确提示。'; }
    }
    return fresh;
  }

  function saveDB() {
    const previousIssues = db.formalIssues;
    try {
      if (loadDB.blockWrites) throw new Error('Original saved data is protected');
      if (loadDB.pendingBackup) {
        if (!localStorage.getItem(`${STORAGE_KEY}:before-v065`)) localStorage.setItem(`${STORAGE_KEY}:before-v065`, loadDB.pendingBackup);
        loadDB.pendingBackup = null;
      }
      syncFormalIssues();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      storageNotice = '';
      return true;
    } catch {
      db.formalIssues = previousIssues;
      toast(loadDB.blockWrites ? '原有记录已保护，请检查存储后刷新；恢复演示数据需单独确认。' : '未能保存到本机，请检查浏览器存储设置后重试。', 'error');
      return false;
    }
  }

  function resetDB() {
    const previous = db;
    const previousProtection = { blockWrites: loadDB.blockWrites, pendingBackup: loadDB.pendingBackup };
    db = seed.createSeedData();
    reconcileExportRecords(db, new Date());
    loadDB.blockWrites = false;
    loadDB.pendingBackup = null;
    if (!saveDB()) { db = previous; Object.assign(loadDB, previousProtection); return false; }
    ui.clueDrafts = {};
    ui.ruleDrafts = {};
    ui.mediaState = {};
    ui.mediaFailures = {};
    ui.analysisDrawer = {};
    ui.anomalyEditor = {};
    ui.activeAnomaly = {};
    ui.detailPlayback = {};
    ui.liveModule?.reset();
    ui.liveStage = 'all';
    scheduleExportProgress();
    return true;
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function byId(list, id) { return list.find((item) => item.id === id); }
  function school(id) { return byId(db.schools, id); }
  function person(id) { return byId(db.people, id); }
  function currentUserId() {
    if (ui.role === 'region') return 'p90';
    return { s1: 'p10', s2: 'p20', s3: 'p30' }[ui.schoolId] || 'p10';
  }
  function currentUser() { return person(currentUserId()); }
  function personalNotifications() { return db.notifications.filter((notice) => notice.recipientId === currentUserId()); }
  function room(id) { return byId(db.rooms, id); }
  function klass(id) { return byId(db.classes, id); }
  function session(id) { return byId(db.sessions, id); }
  function task(id) { return byId(db.tasks, id); }
  function taskForSession(sessionId) { return db.tasks.find((item) => item.sessionId === sessionId); }
  function clue(id) { return byId(db.clues, id); }
  function availableNoticeRecipients(ss) {
    const classInfo = klass(ss.classId);
    const relatedIds = unique([
      ss.teacherId,
      classInfo?.homeroomId,
      ...db.people
        .filter((item) => item.schoolId === ss.schoolId && ['校长/副校长', '教导主任', '教研组长'].includes(item.position))
        .map((item) => item.id)
    ]);
    return relatedIds.map(person).filter(Boolean);
  }
  function sanitizeNoticeRecipients(recipients, ss) {
    const allowed = new Set(availableNoticeRecipients(ss).map((item) => item.id));
    return unique((recipients || []).filter((id) => allowed.has(id)));
  }
  function type(id) { return byId(db.anomalyTypes, id); }
  function categoryGroupId(category) { return category === 'teacher' ? 'teacher' : 'student'; }
  function categoryGroup(category) { return db.categoryGroups[categoryGroupId(category)]; }
  function categoryLabel(category) { return categoryGroup(category)?.label || db.categories[category] || category; }
  function categoryScene(category) { return db.categoryScenes[category] || ''; }
  function anomalyScene(typeId) {
    const anomalyType = type(typeId);
    return anomalyType?.scene === 'break' || anomalyType?.category === 'student_break' ? '课间' : '课堂';
  }
  function analysisSceneMatches(typeId, selectedScene) {
    if (!selectedScene || selectedScene === 'all') return true;
    if (!type(typeId)) return false;
    return selectedScene === 'break' ? anomalyScene(typeId) === '课间' : anomalyScene(typeId) === '课堂';
  }
  function classroomTypeOptions(selectedTypes) {
    const values = selectedValues(selectedTypes);
    const current = values.length === 1 ? values[0] : values.length > 1 ? '__multiple__' : 'all';
    const multiple = values.length > 1 ? `<option value="__multiple__" selected disabled>已选 ${values.length} 项课堂类型</option>` : '';
    return `${multiple}${option('all', '全部课堂类型', current)}${(seed.classroomTypes || ['授课', '随堂练习', '全堂考试']).map((item) => option(item, item, current)).join('')}`;
  }
  function lessonSceneBounds(ss) {
    const durationSeconds = Math.max(1, ss.duration * 60);
    const snapshot = taskForSession(ss.id)?.ruleSnapshot || {};
    const pre = Number(snapshot.preClassMinutes ?? 10) * 60;
    const post = Number(snapshot.postClassMinutes ?? 10) * 60;
    const start = new Date(ss.startAt).getTime();
    const end = start + durationSeconds * 1000;
    const adjacent = db.sessions.filter(item => item.id !== ss.id && item.schoolId === ss.schoolId && item.roomId === ss.roomId);
    const previousEnds = adjacent.map(item => new Date(item.startAt).getTime() + item.duration * 60000).filter(value => value <= start);
    const followingStarts = adjacent.map(item => new Date(item.startAt).getTime()).filter(value => value >= end);
    const previousGap = previousEnds.length ? (start - Math.max(...previousEnds)) / 1000 : pre;
    const followingGap = followingStarts.length ? (Math.min(...followingStarts) - end) / 1000 : post;
    const windowStart = Math.max(-pre, -previousGap, Number(ss.availableVideoStartSecond ?? -1200));
    const windowEnd = Math.min(durationSeconds + post, durationSeconds + followingGap, Number(ss.availableVideoEndSecond ?? durationSeconds + 1200));
    return { durationSeconds, classStart: 0, classEnd: durationSeconds, windowStart, windowEnd };
  }
  function occurrenceMatchesScene(typeId, occurredSecond, ss) {
    const { windowStart, windowEnd, classStart, classEnd } = lessonSceneBounds(ss);
    if (occurredSecond == null || typeof occurredSecond === 'boolean' || String(occurredSecond).trim() === '') return false;
    const second = Number(occurredSecond);
    if (!Number.isInteger(second) || second < windowStart || second >= windowEnd) return false;
    const isBreak = second < classStart || second >= classEnd;
    return anomalyScene(typeId) === '课间' ? isBreak : !isBreak;
  }
  function defaultOccurrenceSecond(typeId, ss) {
    const { windowStart, windowEnd, classEnd } = lessonSceneBounds(ss);
    return anomalyScene(typeId) === '课间' ? (windowStart < 0 ? Math.max(windowStart, -120) : Math.min(windowEnd, classEnd + 120)) : Math.min(classEnd - 1, 120);
  }
  function lessonClock(ss, second) {
    if (!Number.isFinite(Number(second))) return '—';
    const date = new Date(new Date(ss.startAt).getTime() + Number(second) * 1000);
    return [date.getHours(), date.getMinutes(), date.getSeconds()].map(value => String(value).padStart(2, '0')).join(':');
  }
  function clockToLessonSecond(ss, value) {
    const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(value || '');
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3]) > 59) return NaN;
    const start = new Date(ss.startAt), date = new Date(start);
    date.setHours(Number(match[1]), Number(match[2]), Number(match[3]), 0);
    const base = (date - start) / 1000;
    const bounds = lessonSceneBounds(ss);
    return [base, base - 86400, base + 86400].find(second => second >= bounds.windowStart && second <= bounds.windowEnd) ?? NaN;
  }
  function cameraAvailable(ss, camera, second) {
    if (ss.videoDeleted || ss.videoAvailability?.[camera] === false || ui.mediaFailures[ss.id]?.[camera]) return false;
    const status = taskForSession(ss.id)?.videoStatus;
    if (['waiting', 'deleted', 'unavailable'].includes(status)) return false;
    return !(ss.videoUnavailableRanges || []).some(range => range.camera === camera && second >= range.startSecond && second < range.endSecond);
  }
  function canReplayLesson(ss, second) {
    const bounds = lessonSceneBounds(ss);
    return second >= bounds.windowStart && second <= bounds.windowEnd && ['teacher','students','computer'].some(camera => cameraAvailable(ss, camera, second));
  }
  function canReplayAnyLesson(ss) {
    return ['teacher','students','computer'].some(camera => cameraAvailable(ss, camera, 0));
  }
  function categoryMatches(category, selected) { return selected === 'all' || (db.categoryGroups[selected]?.categoryIds || [selected]).includes(category); }
  function categoryFilterOptions(selected) { return Object.entries(db.categoryGroups).map(([id, meta]) => option(id, meta.label, selected)).join(''); }
  function selectedValues(values) { return Array.isArray(values) ? values : values && values !== 'all' ? [values] : []; }
  function includesSelected(values, value) { const selected = selectedValues(values); return !selected.length || selected.includes(value); }
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
  }
  function fmtDate(value, withTime) {
    if (!value) return '—';
    const d = new Date(value);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return withTime === false ? date : `${date} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  function fmtClock(seconds) {
    const total = Math.max(0, Number(seconds) || 0);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  function fmtHours(minutes) { return `${(minutes / 60).toFixed(1)} 小时`; }
  function todayDiff(value) {
    return (new Date(seed.DEMO_NOW).getTime() - new Date(value).getTime()) / 86400000;
  }
  function inDays(value, days) {
    const bounds = dateRangeBounds(days, '', '');
    const key = dateKey(value);
    return key >= bounds.start && key <= bounds.end;
  }
  function dateKey(value) { return fmtDate(value, false); }
  function dateOffset(days) { const d = new Date(seed.DEMO_NOW); d.setDate(d.getDate() - days); return dateKey(d); }
  function dateRangeBounds(days, start, end) {
    if (start && end) return { start, end };
    return { start: dateOffset(Math.max(0, Number(days) - 1)), end: dateKey(seed.DEMO_NOW) };
  }
  function inDateRange(value, days, start, end) {
    if (days === 'all') return true;
    const key = dateKey(value);
    const bounds = dateRangeBounds(days, start, end);
    return key >= bounds.start && key <= bounds.end;
  }
  function rangeLabel(days, start, end) { return start && end ? `${start} 至 ${end}` : `近 ${days} 天`; }
  function rangeSpanDays(days, start, end) {
    if (!start || !end) return days;
    return Math.max(1, Math.round((new Date(`${end}T12:00:00`).getTime() - new Date(`${start}T12:00:00`).getTime()) / 86400000) + 1);
  }
  function rangeEndDate(end) { return end ? new Date(`${end}T12:00:00`) : new Date(seed.DEMO_NOW); }
  function dateRangeControl(key, days, start, end) {
    const isOpen = ui.openDatePicker === key;
    const inputStart = start || dateOffset(Math.max(0, days - 1));
    const inputEnd = end || dateKey(seed.DEMO_NOW);
    return `<div class="date-range-control${isOpen ? ' open' : ''}"><button type="button" class="date-range-trigger" data-date-range-toggle="${key}" aria-expanded="${isOpen}"><span class="date-range-icon" aria-hidden="true"></span><span>${escapeHtml(rangeLabel(days, start, end))}</span><i class="date-range-caret" aria-hidden="true"></i></button>${isOpen ? `<div class="date-range-popover"><div class="date-range-presets"><button type="button" data-date-range-preset="${key}" data-days="7">近 7 天</button><button type="button" data-date-range-preset="${key}" data-days="30">近 30 天</button><button type="button" data-date-range-preset="${key}" data-days="90">近 90 天</button></div><div class="date-range-divider"></div><div class="date-range-custom-title">自定义时间</div><div class="date-range-inputs"><input id="date-range-start-${key}" type="date" value="${inputStart}" aria-label="开始日期"/><span>至</span><input id="date-range-end-${key}" type="date" value="${inputEnd}" aria-label="结束日期"/></div><div class="date-range-actions"><button type="button" class="btn small" data-date-range-cancel="${key}">取消</button><button type="button" class="btn small primary" data-date-range-apply="${key}">确定</button></div></div>` : ''}</div>`;
  }
  function bindDateRangeControl(key, applyRange) {
    document.querySelector(`[data-date-range-toggle="${key}"]`)?.addEventListener('click', () => { ui.openDatePicker = ui.openDatePicker === key ? null : key; renderApp(); });
    document.querySelectorAll(`[data-date-range-preset="${key}"]`).forEach((el) => el.addEventListener('click', () => { ui.openDatePicker = null; applyRange({ days: Number(el.dataset.days), start: '', end: '' }); }));
    document.querySelector(`[data-date-range-cancel="${key}"]`)?.addEventListener('click', () => { ui.openDatePicker = null; renderApp(); });
    document.querySelector(`[data-date-range-apply="${key}"]`)?.addEventListener('click', () => {
      const start = document.getElementById(`date-range-start-${key}`)?.value || '';
      const end = document.getElementById(`date-range-end-${key}`)?.value || '';
      if (!start || !end || start > end) { toast('请填写有效的起止日期', 'error'); return; }
      ui.openDatePicker = null; applyRange({ days: rangeSpanDays(0, start, end), start, end });
    });
  }
  function unique(values) { return [...new Set(values.filter(Boolean))]; }
  function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }
  function option(value, label, selected) { return `<option value="${escapeHtml(value)}" ${String(selected) === String(value) ? 'selected' : ''}>${escapeHtml(label)}</option>`; }

  function closeCustomSelects(except) {
    document.querySelectorAll('.select-control.open').forEach((control) => {
      if (control !== except) {
        control.classList.remove('open');
        control.querySelector('.select-trigger')?.setAttribute('aria-expanded', 'false');
      }
    });
  }

  function enhanceSelects() {
    document.querySelectorAll('select.control:not(.enhanced-native)').forEach((select) => {
      const options = Array.from(select.options);
      const selected = options.find((item) => item.selected) || options[0];
      const control = document.createElement('div');
      control.className = `select-control${select.disabled ? ' disabled' : ''}`;
      control.style.minWidth = `${select.getBoundingClientRect().width || 130}px`;
      control.innerHTML = `<button type="button" class="select-trigger" aria-haspopup="listbox" aria-expanded="false" ${select.disabled ? 'disabled' : ''}><span class="select-value">${escapeHtml(selected?.text || '')}</span><span class="select-arrow"></span></button><div class="select-menu" role="listbox">${options.map((item) => `<button type="button" class="select-option${item.selected ? ' selected' : ''}" role="option" aria-selected="${item.selected ? 'true' : 'false'}" data-value="${escapeHtml(item.value)}">${escapeHtml(item.text)}</button>`).join('')}</div>`;
      select.classList.add('enhanced-native');
      select.insertAdjacentElement('afterend', control);
      const trigger = control.querySelector('.select-trigger');
      if (!select.disabled) {
        trigger.addEventListener('click', (event) => {
          event.stopPropagation();
          const opening = !control.classList.contains('open');
          closeCustomSelects(control);
          control.classList.toggle('open', opening);
          trigger.setAttribute('aria-expanded', String(opening));
        });
        trigger.addEventListener('keydown', (event) => {
          if (event.key === 'Escape') { control.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); }
        });
        control.querySelectorAll('.select-option').forEach((item) => item.addEventListener('click', (event) => {
          event.stopPropagation();
          select.value = item.dataset.value;
          control.querySelector('.select-value').textContent = item.textContent;
          control.querySelectorAll('.select-option').forEach((optionItem) => {
            const active = optionItem === item;
            optionItem.classList.toggle('selected', active);
            optionItem.setAttribute('aria-selected', String(active));
          });
          control.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }));
      }
    });
  }

  const taskStatusMeta = {
    waiting: ['等待视频', 'gray'], analyzing: ['分析中', 'blue'], complete_none: ['无异常', 'green'],
    complete_issue: ['有疑似线索', 'orange'], partial: ['部分失败', 'orange'], failed: ['分析失败', 'red']
  };
  const resultMeta = {
    unprocessed: ['未处理', 'gray'], formal: ['正式问题', 'red'], false: ['误报', 'green'],
    uncertain: ['暂不确定', 'orange'], deleted: ['人工删除', 'gray']
  };
  const noticeMeta = { formal: ['正式通知', 'blue'], correction: ['更正通知', 'orange'], withdraw: ['撤回通知', 'red'] };
  function tag(meta) { return `<span class="tag ${meta[1]}">${escapeHtml(meta[0])}</span>`; }

  function currentSchoolIds() {
    if (ui.role === 'school') return [ui.schoolId];
    if (ui.dashboardSchoolId && ui.dashboardSchoolId !== 'all') return [ui.dashboardSchoolId];
    return db.schools.map((s) => s.id);
  }

  function visibleSchoolIds() {
    return ui.role === 'school' ? [ui.schoolId] : db.schools.map((item) => item.id);
  }

  function formalAnomalies(items) {
    return items.flatMap((c) => c.anomalies.map((a) => ({ ...a, clueId: c.id, sessionId: c.sessionId })))
      .filter((a) => a.result === 'formal' && !a.deleted && seed.metricSupported(a.typeId, session(a.sessionId)));
  }

  function normalizedAnomalies(items) {
    return (items || []).filter((item) => !item.deleted).map((item) => ({
      id: item.id,
      source: item.source,
      typeId: item.typeId,
      teacherId: item.teacherId || null,
      classId: item.classId || null,
      objectKind: item.objectKind || null,
      position: item.position || '',
      occurredSecond: Number(item.occurredSecond) || 0
    })).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
  }

  function resultState(clueItem, anomalies) {
    const ss = session(clueItem.sessionId);
    const current = normalizedAnomalies(anomalies || clueItem.anomalies).filter(a => seed.metricSupported(a.typeId, ss));
    const baseline = normalizedAnomalies(clueItem.aiBaseline || []).filter(a => seed.metricSupported(a.typeId, ss));
    const sourceTask = task(clueItem.taskId);
    const unavailableCount = (sourceTask?.failures || []).filter((item) => item.typeId && item.typeId !== 'all' && seed.metricSupported(item.typeId, ss)).length;
    const analysisStatus = sourceTask?.status === 'failed' ? 'failed' : unavailableCount ? 'partial' : 'success';
    return {
      anomalyStatus: current.length ? 'issue' : 'none',
      analysisStatus,
      completeness: analysisStatus === 'partial' ? 'partial' : 'complete',
      issueCount: current.length,
      unavailableCount,
      adjusted: JSON.stringify(current) !== JSON.stringify(baseline)
    };
  }

  function updateCurrentResult(clueItem) {
    clueItem.currentResult = resultState(clueItem, clueItem.anomalies);
    return clueItem.currentResult;
  }

  function resultStatusTags(clueItem, anomalies) {
    const state = resultState(clueItem, anomalies);
    return `${tag([state.anomalyStatus === 'issue' ? '有异常' : '无异常', state.anomalyStatus === 'issue' ? 'red' : 'green'])}${tag([state.analysisStatus === 'partial' ? '部分成功' : state.analysisStatus === 'failed' ? '全部失败' : '分析成功', state.analysisStatus === 'success' ? 'blue' : 'orange'])}`;
  }

  function syncFormalIssues() {
    db.formalIssues = [];
    db.clues.forEach((c) => c.anomalies.filter((a) => a.result === 'formal' && !a.deleted).forEach((a) => {
      db.formalIssues.push({
        id: `fi_${c.id}_${a.id}`, clueId: c.id, anomalyId: a.id, active: true,
        severity: a.severity, repeat: !!a.repeat, source: a.source, createdAt: c.lastUpdatedAt || c.aiCreatedAt
      });
    }));
  }

  function toast(message, kind) {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${kind || ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function resultEditFields(items) {
    return (items || []).map((item) => ({ id: item.id, typeId: item.typeId, occurredSecond: item.occurredSecond, deleted: Boolean(item.deleted) }));
  }

  function hasClueChanges(draft) {
    if (!draft) return false;
    return JSON.stringify(resultEditFields(draft.anomalies)) !== JSON.stringify(draft._baseAnomalies || resultEditFields(clue(draft.id)?.anomalies));
  }

  function hasUnsavedClueDraft(draft) {
    return hasClueChanges(draft) || Boolean(draft?._editReason?.trim()) || Object.entries(draft?._timeInputs || {}).some(([id, value]) => {
      const original = draft._baseAnomalies?.find((item) => item.id === id);
      return original && value !== lessonClock(session(draft.sessionId), original.occurredSecond);
    });
  }

  function clearClueDraft(id) {
    delete ui.clueDrafts[id];
    Object.keys(ui.anomalyEditor).filter((key) => key.startsWith(`${id}:`)).forEach((key) => delete ui.anomalyEditor[key]);
  }

  function hasUnsavedChanges() {
    return Boolean(ui.portalGuard?.isDirty?.() || ui.pendingLeaveGuard?.isDirty?.()) || Object.values(ui.clueDrafts).some(hasUnsavedClueDraft) || Object.entries(ui.ruleDrafts).some(([id, draft]) => JSON.stringify(draft) !== JSON.stringify(db.rules[id]));
  }

  function discardUnsavedChanges() {
    ui.portalGuard?.discard?.();
    ui.pendingLeaveGuard?.discard?.();
    ui.portalGuard = null;
    ui.pendingLeaveGuard = null;
    Object.keys(ui.clueDrafts).forEach(clearClueDraft);
    ui.ruleDrafts = {};
    ui.analysisDrawer = {};
  }

  function confirmDiscard(onDiscard) {
    const previousNodes = Array.from(portal.childNodes);
    const previousGuard = ui.portalGuard;
    ui.pendingLeaveGuard = previousGuard;
    const previousDrawers = { ...ui.analysisDrawer };
    const previousFocus = document.activeElement;
    showModal({ title: '有未保存修改', body: '<p>离开将放弃本次尚未保存的内容。是否放弃修改？</p>', confirmText: '放弃修改', cancelText: '继续编辑',
      onCancel: () => { portal.replaceChildren(...previousNodes); ui.portalGuard = previousGuard; ui.pendingLeaveGuard = null; ui.analysisDrawer = previousDrawers; previousFocus?.focus?.(); },
      onConfirm: () => { onDiscard(); ui.pendingLeaveGuard = null; }
    });
  }

  function requestLeave(onLeave) {
    if (!hasUnsavedChanges()) { onLeave(); return; }
    confirmDiscard(() => { discardUnsavedChanges(); onLeave(); });
  }

  function closePortal() {
    const guard = ui.portalGuard;
    const id = Object.keys(ui.analysisDrawer).find((key) => ui.analysisDrawer[key]);
    const finish = () => { portal.innerHTML = ''; ui.portalGuard = null; ui.analysisDrawer = {}; };
    if (guard?.isDirty?.() || (id && hasUnsavedClueDraft(ui.clueDrafts[id]))) {
      confirmDiscard(() => { guard?.discard?.(); if (id) clearClueDraft(id); finish(); renderApp(); });
      return;
    }
    if (id) clearClueDraft(id);
    finish();
  }

  function focusPortal(selector) {
    const target = portal.querySelector(selector);
    if (!target) return;
    const applyFocus = () => target.focus?.();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyFocus);
    else applyFocus();
  }

  function showModal({ title, body, confirmText, confirmClass, onConfirm, cancelText, onCancel }) {
    ui.portalGuard = null;
    const titleId = `modal-title-${Date.now()}`;
    portal.innerHTML = `<div class="modal-mask">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="modal-header"><div class="modal-title" id="${titleId}">${escapeHtml(title)}</div><button class="close-btn" data-modal-cancel aria-label="关闭弹窗" title="关闭">×</button></div>
        <div class="modal-body">${body}</div>
        <div class="modal-footer">
          <button class="btn" data-modal-cancel>${escapeHtml(cancelText || '取消')}</button>
          <button class="btn ${confirmClass || 'primary'}" data-modal-confirm>${escapeHtml(confirmText || '确认')}</button>
        </div>
      </div>
    </div>`;
    const cancel = () => { portal.innerHTML = ''; ui.modalCancel = null; if (onCancel) onCancel(); };
    ui.modalCancel = cancel;
    portal.querySelectorAll('[data-modal-cancel]').forEach((el) => el.addEventListener('click', cancel));
    portal.querySelector('.modal-mask').addEventListener('click', (event) => { if (event.target.classList.contains('modal-mask')) cancel(); });
    portal.querySelector('[data-modal-confirm]').addEventListener('click', () => {
      portal.innerHTML = ''; ui.modalCancel = null;
      if (onConfirm) onConfirm();
    });
    focusPortal('[data-modal-confirm]');
  }

  function showDrawer(title, body) {
    ui.portalGuard = null;
    ui.modalCancel = null;
    const titleId = `drawer-title-${Date.now()}`;
    portal.innerHTML = `<div class="drawer-mask"><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <div class="drawer-header"><div class="drawer-title" id="${titleId}">${escapeHtml(title)}</div><button class="close-btn" data-drawer-close aria-label="关闭抽屉" title="关闭">×</button></div>
      <div class="drawer-body">${body}</div>
    </aside></div>`;
    portal.querySelector('[data-drawer-close]').addEventListener('click', closePortal);
    portal.querySelector('.drawer-mask').addEventListener('click', (event) => { if (event.target.classList.contains('drawer-mask')) closePortal(); });
    focusPortal('[data-drawer-close]');
  }

  function routeInfo() {
    const clean = (location.hash || '#/dashboard').replace(/^#\/?/, '');
    const parts = clean.split('/').filter(Boolean);
    return { page: parts[0] || 'dashboard', id: parts[1] || null };
  }

  function navigate(path) {
    if (location.hash === `#/${path}`) return;
    requestLeave(() => {
      location.hash = `#/${path}`;
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    });
  }

  // 侧栏及顶部操作统一使用 24px 线性图标，颜色继承父级状态（含 active / hover）。
  function icon(name, extraClass) {
    const paths = {
      video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
      course: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M11 8h5M11 12h5"/>',
      live: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="m10 10 5 2-5 2zM6 3.5a8.5 8.5 0 0 1 0 17M18 3.5a8.5 8.5 0 0 0 0 17"/>',
      research: '<path d="M4 19V5l8-3 8 3v14l-8 3zM4 5l8 3 8-3M12 8v14"/><path d="M8 12h1M15 12h1"/>',
      interact: '<rect x="3" y="4" width="12" height="10" rx="2"/><path d="M7 18h14V8M8 8h3M18 13h1M18 16h1"/>',
      groups: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0M14 20a4.5 4.5 0 0 1 6-3.7"/>',
      patrol: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m8 12 2.5 2.5L16.5 8.5M8 17h8"/>',
      contest: '<path d="M8 3h8v5a4 4 0 0 1-8 0zM8 5H4v1a4 4 0 0 0 4 4M16 5h4v1a4 4 0 0 1-4 4M12 12v5M8 21h8M9 17h6"/>',
      feedback: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4.2A2.5 2.5 0 0 1 4 13.5z"/><path d="M8 8h8M8 11.5h5"/>',
      teacher: '<circle cx="12" cy="7" r="3"/><path d="M6.5 21v-2.5a5.5 5.5 0 0 1 11 0V21M18 5l2 2-2 2M6 5 4 7l2 2"/>',
      organization: '<path d="M5 20V5l7-3 7 3v15M3 20h18M8 9h1M8 13h1M15 9h1M15 13h1M11 20v-3h2v3"/>',
      bell: '<path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
      refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
      help: '<circle cx="12" cy="12" r="9"/><path d="M9.8 9a2.4 2.4 0 1 1 3.7 2c-.9.5-1.5 1.1-1.5 2.2M12 17h.01"/>'
    };
    return `<svg class="ui-icon${extraClass ? ` ${extraClass}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.course}</svg>`;
  }

  function shell(pageResult, activePage) {
    const supervision = activePage === 'realtime';
    const navItems = supervision ? [['realtime', '实时巡课']] : [
      ['dashboard', '巡课看板'], ['clues', '分析结果'], ['rules', '巡课规则']
    ];
    return `<div class="shell">
      <header class="topbar">
        <div class="brand-area"><div class="brand-mark">三</div><div class="brand-name">三个课堂平台</div></div>
        <nav class="global-nav" aria-label="平台模块"><span class="active">首页</span><span>数据中心</span><span>名师课堂</span><span>专递课堂</span><span>名校网络课堂</span><span>教学成果</span><span>精品课</span></nav>
        <div class="top-actions">
          <span class="demo-version-pill">演示数据 · V1.1 预览</span>
          <div class="role-switch"><button data-role="school" class="${ui.role === 'school' ? 'active' : ''}">校级管理员</button><button data-role="region" class="${ui.role === 'region' ? 'active' : ''}">区域管理员</button></div>
          <button class="icon-btn" title="打开演示指南" aria-label="打开演示指南" data-action="guide">${icon('help')}</button>
          <button class="icon-btn" title="恢复演示数据" aria-label="恢复演示数据" data-action="refresh">${icon('refresh')}</button>
          <div class="avatar">${ui.role === 'school' ? '林' : '宋'}</div>
        </div>
      </header>
      <aside class="sidebar">
        <div class="side-section-title">资源</div>
        ${[['录播视频','video'],['课程管理','course'],['直播活动','live'],['教研活动','research'],['互动课堂','interact'],['分组管理','groups']].map(([name, iconName]) => `<div class="side-item"><span class="side-icon">${icon(iconName)}</span>${name}</div>`).join('')}
        <button class="side-item ${supervision ? 'active' : ''}" data-nav="realtime" ${supervision ? 'aria-current="page"' : ''}><span class="side-icon">${icon('live')}</span>督导巡课</button>
        <button class="side-item ${supervision ? '' : 'active'}" data-nav="dashboard" ${!supervision ? 'aria-current="page"' : ''}><span class="side-icon">${icon('patrol')}</span>AI 巡课</button>
        <div class="side-item"><span class="side-icon">${icon('contest')}</span>赛课活动</div>
        <div class="side-item"><span class="side-icon">${icon('feedback')}</span>AI 课堂反馈</div>
        <hr class="side-divider" />
        <div class="side-section-title">认证</div>
        <div class="side-item"><span class="side-icon">${icon('teacher')}</span>名师认证</div>
        <div class="side-item"><span class="side-icon">${icon('organization')}</span>教研组认证</div>
      </aside>
      <main class="content"><div class="workspace">
        <nav class="module-tabs">
          ${navItems.map(([key, label]) => `<button class="module-tab ${activePage === key ? 'active' : ''}" data-nav="${key}">${label}</button>`).join('')}
          <div class="module-spacer"></div>
        </nav>
        ${pageResult.html}
      </div></main>
    </div>`;
  }

  function bindGlobal() {
    document.querySelectorAll('[data-nav]').forEach((el) => el.addEventListener('click', () => navigate(el.dataset.nav)));
    document.querySelectorAll('[data-role]').forEach((el) => el.addEventListener('click', () => {
      requestLeave(() => {
        ui.role = el.dataset.role;
        if (ui.role === 'school') ui.schoolId = ui.schoolId || 's1';
        ui.analysisDrawer = {};
        renderApp();
      });
    }));
    const refresh = document.querySelector('[data-action="refresh"]');
    if (refresh) refresh.addEventListener('click', () => requestLeave(() => { showModal({title:'恢复演示数据',body:'<div class="warning-box">将清除当前浏览器内的规则修改和结果调整，并恢复为固定演示数据。</div>',confirmText:'确认恢复',onConfirm:()=>{if(!resetDB())return;renderApp();toast('演示数据已恢复');}}); }));
    document.querySelector('[data-action="guide"]')?.addEventListener('click', () => requestLeave(showDemoGuide));
  }

  function showDemoGuide() {
    const body = `<div class="demo-guide-intro"><span class="demo-version-pill">V1.1 · 2026-11-23</span><div><strong>AI 巡课评审演示</strong><p>沿用原 V0.65 界面及课后分析能力。姓名、课堂和识别结果均为虚构演示数据。</p><p><a href="https://cvte.feishu.cn/docx/VHhVdh7LJoZ5fnxOgMbctqedn4b" target="_blank" rel="noopener noreferrer">查看对应 V1.1 PRD（评审稿）</a></p></div></div>
      <ol class="demo-story-list">
        <li><strong>实时巡视课堂</strong><span>从左侧“督导巡课”进入“实时巡课”，按学校或教室浏览视频，查看出勤率、开课至今平均抬头率与已发生异常；教师早退、学生早退仅用于课后分析。</span></li>
        <li><strong>查看总体情况</strong><span>在巡课看板查看核心数据、趋势、问题分布、排名和最新结果。</span></li>
        <li><strong>查看分析证据</strong><span>进入分析结果，按异常时间定位三画面课堂视频。</span></li>
        <li><strong>修正当前结果</strong><span>修改或删除异常项，保存后同步刷新统计。</span></li>
        <li><strong>维护学校规则</strong><span>调整指标启停、观测点阈值和课前课后分析时长。</span></li>
      </ol>
      <div class="demo-guide-note"><strong>状态边界</strong><span>实时数据为内存演示，刷新后重置；底部场景按钮仅模拟下课及报告形成。课后直接复用已有 AI 分析详情。分析异常和视频不可用不作为正常结论；视频素材非真实直播，声音非教学原声。</span></div>
      <div class="demo-guide-note"><strong>评审边界</strong><span>实时数值精度、更新频率、跨阶段高级筛选和状态字段映射仍以 PRD 待确认项为准，本页示例不是生产参数。其余督导巡课页面尚未迁入此 Demo。</span></div>
      <div class="drawer-actions"><button class="btn" data-drawer-close-action>关闭</button><button class="btn primary" id="guide-start">从看板开始</button></div>`;
    showDrawer('演示指南', body);
    portal.querySelector('[data-drawer-close-action]')?.addEventListener('click', closePortal);
    portal.querySelector('#guide-start')?.addEventListener('click', () => { closePortal(); navigate('dashboard'); });
  }

  function metricCard(label, value, unit, color, drillable) {
    return `<div class="metric-card${drillable ? ' clickable' : ''}" ${drillable ? 'data-down-clues="' + escapeHtml(typeof drillable === 'string' ? drillable : 'matching') + '" role="button" tabindex="0" aria-label="查看' + escapeHtml(label) + '明细"' : ''} style="--metric-soft:${color || '#eef4ff'}"><div class="metric-label">${label}</div><div class="metric-value">${value}<span class="metric-unit">${unit || ''}</span></div></div>`;
  }

  function lineChart(values) {
    const width = 620, height = 205, padX = 34, padY = 24;
    const max = Math.max(1, ...values.map((x) => x.value));
    const points = values.map((item, index) => {
      const x = padX + (index * (width - padX * 2)) / Math.max(1, values.length - 1);
      const y = height - padY - (item.value / max) * (height - padY * 2);
      return { ...item, x, y };
    });
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
    const area = `${path} L${points[points.length - 1].x},${height - padY} L${points[0].x},${height - padY} Z`;
    return `<svg class="line-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
      <defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f8fff"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>
      ${[0,1,2,3].map((n) => `<line class="chart-grid" x1="${padX}" x2="${width-padX}" y1="${padY+n*(height-padY*2)/3}" y2="${padY+n*(height-padY*2)/3}"/>`).join('')}
      <path class="chart-area" d="${area}"/><path class="chart-line" d="${path}"/>
      ${points.map((p) => `<circle class="chart-dot" cx="${p.x}" cy="${p.y}" r="4"><title>${p.label}：${p.value}</title></circle>`).join('')}
      ${points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 6)) === 0 || i === points.length - 1).map((p) => `<text class="axis-label" x="${p.x}" y="${height-4}" text-anchor="middle">${p.label}</text>`).join('')}
    </svg>`;
  }

  function donut(items) {
    const colors = ['#2970ff', '#67a5ff', '#8c6be8', '#ffa94d', '#29b36b'];
    const total = items.reduce((sum, item) => sum + item.value, 0) || 1;
    let acc = 0;
    const stops = items.map((item, index) => {
      const start = (acc / total) * 360;
      acc += item.value;
      const end = (acc / total) * 360;
      return `${colors[index % colors.length]} ${start}deg ${end}deg`;
    }).join(',');
    return `<div class="donut-wrap"><div class="donut" style="background:conic-gradient(${stops})"><div class="donut-center"><div>${total}<span>合计</span></div></div></div><div class="legend">
      ${items.map((item, index) => `<div class="legend-item"><span class="legend-name"><i class="legend-dot" style="background:${colors[index % colors.length]}"></i>${escapeHtml(item.label)}</span><strong>${item.value}</strong></div>`).join('')}
    </div></div>`;
  }

  function ruleSnapshotForSession(sessionId) {
    const ss = session(sessionId);
    const snapshot = taskForSession(sessionId)?.ruleSnapshot;
    return snapshot?.enabledTypes ? snapshot : db.rules[ss?.schoolId] || { enabledTypes: {}, criteria: {} };
  }

  function sessionMatchesRuleScope(ss, category, typeIds) {
    const enabledTypes = ruleSnapshotForSession(ss.id).enabledTypes || {};
    const selectedTypes = selectedValues(typeIds);
    if (selectedTypes.length) return selectedTypes.some((id) => enabledTypes[id] === true && seed.metricSupported(id, ss) && categoryMatches(type(id)?.category, category));
    if (category !== 'all') return db.anomalyTypes.some((item) => categoryMatches(item.category, category) && enabledTypes[item.id] === true && seed.metricSupported(item.id, ss));
    return true;
  }

  function sessionHasAvailableVideo(ss) {
    if (ss.videoDeleted) return false;
    const videoStatus = taskForSession(ss.id)?.videoStatus;
    if (['waiting', 'deleted', 'unavailable', 'missing', 'failed'].includes(videoStatus)) return false;
    if (ss.videoAvailability) return ['teacher', 'students', 'computer'].some((camera) => ss.videoAvailability[camera] !== false);
    return videoStatus === 'ready' || room(ss.roomId)?.hasVideo === true;
  }

  function dashboardPeriods(days, start, end) {
    const bounds = dateRangeBounds(days, start, end);
    const rangeEnd = new Date(`${bounds.end}T12:00:00`);
    const rangeStart = new Date(`${bounds.start}T12:00:00`);
    const span = rangeSpanDays(days, bounds.start, bounds.end);
    const periods = [];
    if (span <= 31) {
      const cursor = new Date(rangeStart);
      while (cursor <= rangeEnd) {
        const key = dateKey(cursor);
        periods.push({ start: key, end: key, label: `${cursor.getMonth() + 1}/${cursor.getDate()}` });
        cursor.setDate(cursor.getDate() + 1);
      }
      return periods;
    }
    const cursor = new Date(rangeStart);
    const mondayOffset = (cursor.getDay() + 6) % 7;
    cursor.setDate(cursor.getDate() - mondayOffset);
    while (cursor <= rangeEnd) {
      const weekStart = new Date(Math.max(cursor.getTime(), rangeStart.getTime()));
      const rawWeekEnd = new Date(cursor);
      rawWeekEnd.setDate(rawWeekEnd.getDate() + 6);
      const weekEnd = new Date(Math.min(rawWeekEnd.getTime(), rangeEnd.getTime()));
      periods.push({
        start: dateKey(weekStart),
        end: dateKey(weekEnd),
        label: `${weekStart.getMonth() + 1}/${weekStart.getDate()}–${weekEnd.getMonth() + 1}/${weekEnd.getDate()}`
      });
      cursor.setDate(cursor.getDate() + 7);
    }
    return periods;
  }

  function anomalyInPeriod(anomaly, period) {
    const key = dateKey(session(anomaly.sessionId)?.startAt);
    return key >= period.start && key <= period.end;
  }

  function dashboardPage() {
    const schoolIds = currentSchoolIds();
    const rangedSessions = db.sessions.filter((s) => schoolIds.includes(s.schoolId) && inDateRange(s.startAt, ui.dashboardDays, ui.dashboardRange.start, ui.dashboardRange.end));
    // 看板只按时间范围汇总；问题分类和具体指标属于分析结果页的查询条件。
    // 即使旧会话残留了看板筛选状态，也不能让看板统计悄悄变成部分指标口径。
    ui.dashboardCategory = 'all';
    ui.dashboardTypeId = 'all';
    const sessions = rangedSessions;
    const videoSessions = sessions.filter(sessionHasAvailableVideo);
    const sessionIds = new Set(sessions.map((s) => s.id));
    const clues = db.clues.filter((c) => sessionIds.has(c.sessionId));
    const allScopedAnomalies = clues.flatMap((c) => c.anomalies.filter((a) => !a.deleted && seed.metricSupported(a.typeId, session(c.sessionId))).map((a) => ({ ...a, clueId: c.id, sessionId: c.sessionId })));
    const anomalies = allScopedAnomalies;
    const abnormalSessionIds = new Set(anomalies.map((item) => item.sessionId));
    const abnormalClassrooms = clues.filter((item) => abnormalSessionIds.has(item.sessionId));
    const completed = clues;
    const isRegionSummary = ui.role === 'region' && (!ui.dashboardSchoolId || ui.dashboardSchoolId === 'all');
    const metrics = [['有视频课堂数', videoSessions.length, '节', false], ['分析课堂数', completed.length, '节', 'formed'], ['异常课堂数', abnormalClassrooms.length, '节', 'abnormal'], ['异常个数', anomalies.length, '项', 'abnormal-items']];
    const periods = dashboardPeriods(ui.dashboardDays, ui.dashboardRange.start, ui.dashboardRange.end);
    const trend = periods.map((period) => ({ label: period.label, value: anomalies.filter((item) => anomalyInPeriod(item, period)).length }));
    const classroomTrend = periods.map((period) => ({ label: period.label, value: unique(anomalies.filter((item) => anomalyInPeriod(item, period)).map((item) => item.sessionId)).length }));
    const typeCounts = {};
    const categoryCounts = {};
    anomalies.forEach((item) => {
      typeCounts[item.typeId] = (typeCounts[item.typeId] || 0) + 1;
      const groupId = categoryGroupId(type(item.typeId)?.category);
      categoryCounts[groupId] = (categoryCounts[groupId] || 0) + 1;
    });
    const typeDistribution = Object.entries(typeCounts).sort((a,b) => b[1]-a[1]).map(([id,value]) => ({ label: type(id)?.label || id, value }));
    const categoryDistribution = Object.entries(categoryCounts).sort((a,b) => b[1]-a[1]).map(([id,value]) => ({ label: db.categoryGroups[id]?.label || id, value }));
    const classroomTypeCounts = Object.fromEntries(seed.classroomTypes.map(label => [label, 0]));
    completed.forEach((item) => { const label = reportClassroomType(item); if (classroomTypeCounts[label] !== undefined) classroomTypeCounts[label] += 1; });
    const classroomTypeDistribution = Object.entries(classroomTypeCounts).map(([label, value]) => ({ label, value }));
    const teacherRanks = rankEntities(anomalies, 'teacher');
    const classRanks = rankEntities(anomalies, 'class');
    const schoolOverview = schoolIds.map((schoolId) => {
      const schoolSessions = sessions.filter((s) => s.schoolId === schoolId);
      const schoolSessionIds = new Set(schoolSessions.map((s) => s.id));
      return {
        id: schoolId,
        name: school(schoolId).name,
        videoClasses: schoolSessions.filter(sessionHasAvailableVideo).length,
        analyzedClasses: completed.filter((item) => schoolSessionIds.has(item.sessionId)).length,
        abnormalClasses: abnormalClassrooms.filter((item) => schoolSessionIds.has(item.sessionId)).length,
        anomalyCount: anomalies.filter((a) => schoolSessionIds.has(a.sessionId)).length
      };
    }).sort((a,b) => b.anomalyCount-a.anomalyCount);
    let previousSchoolValue = null;
    let currentSchoolRank = 0;
    schoolOverview.forEach((item) => { if (item.anomalyCount !== previousSchoolValue) currentSchoolRank += 1; item.rank = currentSchoolRank; previousSchoolValue = item.anomalyCount; });
    const focusClues = clues.filter((clue) => {
      return Boolean(clue);
    }).sort((a,b) => new Date(session(b.sessionId).startAt)-new Date(session(a.sessionId).startAt)).slice(0,10);
    const isSchoolDrilldown = ui.role === 'region' && ui.dashboardSchoolId && ui.dashboardSchoolId !== 'all';
    const currentLabel = ui.role === 'region' ? (isSchoolDrilldown ? school(ui.dashboardSchoolId).name : '青川区区域汇总') : school(ui.schoolId).name;
    const dashboardSubtitle = isSchoolDrilldown
      ? `学校看板 · ${rangeLabel(ui.dashboardDays, ui.dashboardRange.start, ui.dashboardRange.end)}，按课堂开始时间统计`
      : `${escapeHtml(currentLabel)} · ${rangeLabel(ui.dashboardDays, ui.dashboardRange.start, ui.dashboardRange.end)}，按课堂开始时间统计`;

    const rankCards = `<div class="grid-even"><div class="card"><div class="card-header"><div><div class="card-title">教师异常前 10</div><span class="muted">按教师课堂行为异常项总数</span></div><button class="text-link" data-view-rank="teacher">查看全部</button></div><div class="card-body">${rankList(teacherRanks.slice(0,10), isRegionSummary)}</div></div><div class="card"><div class="card-header"><div><div class="card-title">班级异常前 10</div><span class="muted">按该班课堂全部异常项总数</span></div><button class="text-link" data-view-rank="class">查看全部</button></div><div class="card-body">${rankList(classRanks.slice(0,10), isRegionSummary)}</div></div></div>`;
    const schoolOverviewCard = isRegionSummary ? `<div class="card dashboard-school-overview"><div class="card-header"><div class="card-title">学校巡课概览</div><button class="text-link" data-view-rank="school">查看全部</button></div><div class="school-overview"><div class="school-overview-head"><span></span><span>学校</span><span>有视频课堂</span><span>分析课堂数</span><span>异常课堂 / 异常个数</span></div>${schoolOverview.slice(0,10).map((item) => `<button type="button" class="school-overview-row" data-school-down="${item.id}" aria-label="查看${escapeHtml(item.name)}巡课看板"><span class="rank-no">${item.rank}</span><span class="school-overview-name">${escapeHtml(item.name)}<i>›</i></span><span>${item.videoClasses} 节</span><span>${item.analyzedClasses} 节</span><span class="rank-value">${item.abnormalClasses} / ${item.anomalyCount}</span></button>`).join('')}</div></div>` : '';
    const html = `<section class="page-body">
      <div class="page-header"><div>${isSchoolDrilldown ? `<nav class="dashboard-breadcrumb" aria-label="看板层级"><button type="button" id="return-region-summary">区域汇总</button><span>／</span><strong>${escapeHtml(currentLabel)}</strong></nav>` : ''}<h1 class="page-title">巡课看板</h1><div class="page-subtitle">${dashboardSubtitle}</div></div><div class="page-actions"><span class="muted">数据更新于 ${fmtDate(seed.DEMO_NOW)}</span></div></div>
      <div class="filter-bar">
        ${ui.role === 'region' ? `<select class="control" id="dashboard-school">${option('all','区域汇总',ui.dashboardSchoolId||'all')}${db.schools.map((s) => option(s.id,s.name,ui.dashboardSchoolId)).join('')}</select>` : ''}
        ${dateRangeControl('dashboard', ui.dashboardDays, ui.dashboardRange.start, ui.dashboardRange.end)}
      </div>
      <div class="metrics">${metrics.map((m,i) => metricCard(m[0],m[1],m[2],['#eef4ff','#effaf4','#fff6e7','#f4efff','#fff0f1','#edf7ff'][i],m[3])).join('')}</div>
      <div class="grid-2"><div class="card"><div class="card-header"><div class="card-title">异常课堂数趋势</div></div><div class="card-body chart-box">${lineChart(classroomTrend)}</div></div><div class="card"><div class="card-header"><div class="card-title">异常个数趋势</div></div><div class="card-body chart-box">${lineChart(trend)}</div></div></div>
      <div class="card dashboard-distribution-card"><div class="card-header"><div class="card-title">问题分布（一级分类与指标）</div><button class="text-link" data-down-clues>查看明细</button></div>${anomalies.length ? `<div class="card-body distribution-grid"><section><h3>一级分类</h3>${donut(categoryDistribution)}</section><section><h3>具体指标</h3>${donut(typeDistribution)}</section></div>` : '<div class="empty-state"><div>当前筛选范围内暂无异常分布</div></div>'}</div>
      <div class="card dashboard-classroom-type-card"><div class="card-header"><div><div class="card-title">课堂类型分布</div><span class="muted">按已形成结果课堂统计</span></div></div>${completed.length ? `<div class="card-body">${donut(classroomTypeDistribution)}</div>` : '<div class="empty-state"><div>当前筛选范围内暂无课堂类型数据</div></div>'}</div>
      ${schoolOverviewCard}
      ${rankCards}
      <div class="card"><div class="card-header"><div class="card-title">最新分析结果</div><button class="text-link" id="view-all-clues">查看全部</button></div>${focusClues.length ? dashboardClueTable(focusClues) : '<div class="empty-state"><div class="empty-icon">□</div><div>当前筛选范围内暂无巡课数据</div></div>'}</div>
    </section>`;
    return { html, setup: () => {
      const bindChange = (id, fn) => { const el=document.getElementById(id); if(el) el.addEventListener('change', () => { fn(el.value); renderApp(); }); };
      bindChange('dashboard-school', (v) => { ui.dashboardSchoolId=v; });
      bindDateRangeControl('dashboard', ({ days, start, end }) => { ui.dashboardDays=days; ui.dashboardRange={ start, end }; renderApp(); });
      const openDashboardClues = (scope) => { applyDashboardClueContext(scope); navigate('clues'); };
      document.querySelectorAll('[data-down-clues]').forEach((el) => {
        el.addEventListener('click', () => openDashboardClues(el.dataset.downClues));
        el.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDashboardClues(el.dataset.downClues); } });
      });
      document.querySelectorAll('[data-clue-row]').forEach((el) => el.addEventListener('click', () => navigate(`clues/${el.dataset.clueRow}`)));
      document.querySelectorAll('[data-focus-clue]').forEach((el) => el.addEventListener('click', () => navigate(`clues/${el.dataset.focusClue}`)));
      document.querySelectorAll('[data-school-down]').forEach((el) => el.addEventListener('click', () => { ui.dashboardSchoolId=el.dataset.schoolDown; renderApp(); window.scrollTo({top:0,behavior:'smooth'}); }));
      document.querySelectorAll('[data-view-rank]').forEach((el) => el.addEventListener('click', () => {
        const mode = el.dataset.viewRank;
        if (mode === 'school') showSchoolRankDrawer(schoolOverview);
        else showRankDrawer(mode, mode === 'teacher' ? teacherRanks : classRanks, isRegionSummary);
      }));
      document.getElementById('return-region-summary')?.addEventListener('click', () => { ui.dashboardSchoolId='all'; renderApp(); window.scrollTo({top:0,behavior:'smooth'}); });
      document.getElementById('view-all-clues').addEventListener('click', () => { applyDashboardClueContext(); navigate('clues'); });
    }};
  }

  function showAnalysisStatusGuide(tasks) {
    const statusOrder = ['waiting', 'analyzing', 'partial', 'failed'];
    const statusCopy = {
      waiting: ['等待视频', '课堂视频尚未就绪，不生成课堂结果；视频到达后自动进入分析。'],
      analyzing: ['分析中', '仅展示处理状态，不提前给出正常或异常结论。'],
      partial: ['部分分析异常', '已完成指标可展示；失败指标明确标记分析异常，不计入正常数量。'],
      failed: ['分析失败', '不生成课堂结论，需由内部任务监控处理，业务端不提供虚假正常结果。']
    };
    const representative = statusOrder.map((status) => tasks.find((item) => item.status === status)).filter(Boolean);
    const body = `<div class="analysis-status-intro">这些状态用于解释“课堂总数”与“已分析课堂”之间的差异，不形成额外人工核查流程。</div><div class="analysis-status-list">${representative.map((item) => {
      const ss = session(item.sessionId);
      const copy = statusCopy[item.status];
      return `<article><div><span class="tag ${item.status === 'failed' ? 'red' : item.status === 'partial' ? 'orange' : 'blue'}">${copy[0]}</span><strong>${fmtDate(ss.startAt)} · ${escapeHtml(klass(ss.classId)?.name || '课堂')}</strong></div><p>${copy[1]}</p>${item.failures?.length ? `<small>示例原因：${escapeHtml(item.failures.map((failure) => failure.reason).join('；'))}</small>` : ''}</article>`;
    }).join('')}</div><div class="demo-guide-note"><strong>视频删除</strong><span>已完成的分析结果继续保留，播放器和必要证据明确显示不可用，不影响已保存的评价。</span></div><div class="drawer-actions"><button class="btn" data-drawer-close-action>关闭</button></div>`;
    showDrawer('分析状态说明', body);
    portal.querySelector('[data-drawer-close-action]')?.addEventListener('click', closePortal);
  }

  function applyDashboardClueContext(scope = 'matching') {
    ui.clueFilters = {
      schoolIds: ui.role === 'region' && ui.dashboardSchoolId && ui.dashboardSchoolId !== 'all' ? [ui.dashboardSchoolId] : [],
      roomIds: [], teacherIds: [], classIds: [], subjects: [], classroomTypes: [], analysisScene: 'all', keyword: '',
      category: 'all',
      typeIds: [],
      anomalyStatus: scope === 'abnormal' || scope === 'abnormal-items' ? 'issue' : 'all',
      analysisStatus: 'all',
      completeness: 'all',
      days: ui.dashboardDays,
      rangeStart: ui.dashboardRange.start,
      rangeEnd: ui.dashboardRange.end,
      dashboardResultScope: scope === 'formed' ? 'formed' : scope === 'abnormal-items' ? 'abnormal-items' : ''
    };
    ui.cluePage = 1;
  }

  function rankEntities(anomalies, mode) {
    const groups = {};
    anomalies.forEach((item) => {
      const ss = session(item.sessionId);
      const id = mode === 'teacher' ? ss?.teacherId : ss?.classId;
      if (!id) return;
      if (!groups[id]) groups[id] = { sessions: new Set(), teacherIssues: 0, studentIssues: 0 };
      groups[id].sessions.add(item.sessionId);
      if (categoryMatches(type(item.typeId)?.category, 'teacher')) groups[id].teacherIssues += 1;
      else groups[id].studentIssues += 1;
    });
    return Object.entries(groups).map(([id, counts]) => {
      const entity = mode === 'teacher' ? person(id) : klass(id);
      const value = mode === 'teacher' ? counts.teacherIssues : counts.teacherIssues + counts.studentIssues;
      return { id, name: entity?.name, schoolName: entity?.schoolId ? school(entity.schoolId)?.name : '', value, abnormalClasses: counts.sessions.size, teacherIssues: counts.teacherIssues, studentIssues: counts.studentIssues };
    }).filter((item) => item.value > 0).sort((a,b)=>b.value-a.value || String(a.name).localeCompare(String(b.name), 'zh-CN'));
  }

  function rankList(items, showSchool) {
    if (!items.length) return '<div class="empty-state" style="min-height:180px"><div>暂无排名数据</div></div>';
    let previousValue=null; let currentRank=0;
    return `<div class="school-rank rank-table"><div class="rank-table-head"><span>名次</span><span>对象</span><span>异常课堂</span><span>教师异常</span><span>学生异常</span></div>${items.map((r) => { if (r.value !== previousValue) currentRank += 1; previousValue=r.value; return `<div class="rank-row ${showSchool?'rank-row-with-school':''}" data-rank-id="${r.id}"><span class="rank-no">${currentRank}</span><span class="rank-entity"><strong>${escapeHtml(r.name)}</strong>${showSchool?`<small>${escapeHtml(r.schoolName)}</small>`:''}</span><span>${r.abnormalClasses} 节</span><span>${r.teacherIssues} 项</span><span>${r.studentIssues} 项</span></div>`; }).join('')}</div>`;
  }

  function showRankDrawer(mode, items, showSchool) {
    const label = mode === 'teacher' ? '教师' : '班级';
    const body = `<div class="read-only-banner">沿用当前看板的日期、学校、分类和指标筛选。</div><div class="rank-drawer-list">${rankList(items, showSchool)}</div>`;
    showDrawer(`${label}异常排名`, body);
  }

  function showSchoolRankDrawer(items) {
    const body = `<div class="read-only-banner">按异常个数排序，常显四项课堂数据。</div><div class="school-rank-drawer"><div class="school-overview-head"><span>名次</span><span>学校</span><span>有视频课堂</span><span>分析课堂数</span><span>异常课堂 / 异常个数</span></div>${items.map((item)=>`<div class="school-overview-row static"><span class="rank-no">${item.rank}</span><span>${escapeHtml(item.name)}</span><span>${item.videoClasses} 节</span><span>${item.analyzedClasses} 节</span><span>${item.abnormalClasses} / ${item.anomalyCount}</span></div>`).join('')}</div>`;
    showDrawer('学校巡课排名', body);
  }

  function dashboardClueTable(items) {
    return `<div class="table-wrap" style="border:0;border-radius:0"><table class="analysis-result-table dashboard-result-table"><thead><tr><th>课堂时间</th>${ui.role==='region'?'<th>学校</th>':''}<th>教师 / 学科</th><th>班级 / 教室</th><th>课堂类型</th><th>异常状态</th><th>分析状态</th><th>分析结果</th><th>操作</th></tr></thead><tbody>${items.map((c) => clueRow(c)).join('')}</tbody></table></div>`;
  }

  function clueListPage() {
    const filterSchoolIds = ui.role === 'school'
      ? [ui.schoolId]
      : selectedValues(ui.clueFilters.schoolIds).length ? selectedValues(ui.clueFilters.schoolIds) : db.schools.map((s) => s.id);
    let items = db.clues.filter((c) => filterSchoolIds.includes(session(c.sessionId).schoolId));
    const f = ui.clueFilters;
    f.classroomTypes ||= [];
    f.analysisScene ||= 'all';
    const analysisStatusFilter = f.analysisStatus || (f.completeness === 'partial' ? 'partial' : f.completeness === 'complete' ? 'success' : 'all');
    items = items.filter((c) => {
      const ss = session(c.sessionId);
      const activeAnomalies = c.anomalies.filter((item) => !item.deleted && seed.metricSupported(item.typeId, ss));
      const analysisFailures = (task(c.taskId)?.failures || []).filter((item) => item.typeId && item.typeId !== 'all' && seed.metricSupported(item.typeId, ss));
      const anomalyPeople = unique(activeAnomalies.map((a) => a.teacherId));
      const anomalyTypes = unique(activeAnomalies.map((a) => a.typeId));
      const state = resultState(c);
      const keywordText = [person(ss.teacherId)?.name, klass(ss.classId)?.name, room(ss.roomId)?.name].join('');
      const selectedAnalysisScene = f.analysisScene || 'all';
      return includesSelected(f.roomIds, ss.roomId)
        && (!selectedValues(f.teacherIds).length || selectedValues(f.teacherIds).some((id) => ss.teacherId === id || anomalyPeople.includes(id)))
        && includesSelected(f.classIds, ss.classId)
        && includesSelected(f.subjects, ss.subject)
        && includesSelected(f.classroomTypes, reportClassroomType(c))
        && (selectedAnalysisScene === 'all' || activeAnomalies.some((item) => analysisSceneMatches(item.typeId, selectedAnalysisScene)) || analysisFailures.some((item) => analysisSceneMatches(item.typeId, selectedAnalysisScene)))
        && (f.dashboardResultScope === 'formed'
          ? sessionMatchesRuleScope(ss, f.category, f.typeIds)
          : (f.category === 'all' || activeAnomalies.some((item) => categoryMatches(type(item.typeId)?.category, f.category)))
            && (!selectedValues(f.typeIds).length || selectedValues(f.typeIds).some((id) => anomalyTypes.includes(id))))
        && (f.anomalyStatus === 'all' || state.anomalyStatus === f.anomalyStatus)
        && (analysisStatusFilter === 'all' || state.analysisStatus === analysisStatusFilter)
        && inDateRange(ss.startAt, f.days, f.rangeStart, f.rangeEnd)
        && (!f.keyword || keywordText.toLowerCase().includes(f.keyword.toLowerCase()));
    });
    if (window.AIPCLive) {
      if (ui.liveStage === 'live') items = [];
      items.push(...liveModule().matchedRows(f, filterSchoolIds));
    }
    items.sort((a,b) => new Date(b.live ? b.ss.startAt : session(b.sessionId).startAt) - new Date(a.live ? a.ss.startAt : session(a.sessionId).startAt));
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / ui.cluePageSize));
    if (ui.cluePage > pages) ui.cluePage = pages;
    const pageItems = items.slice((ui.cluePage - 1) * ui.cluePageSize, ui.cluePage * ui.cluePageSize);
    const scopedSchools = ui.role === 'school' ? db.schools.filter((s) => s.id === ui.schoolId) : db.schools;
    const optionSchoolIds = ui.role === 'school' ? [ui.schoolId] : db.schools.map((item)=>item.id);
    const availableRooms = db.rooms.filter((r) => optionSchoolIds.includes(r.schoolId));
    const availableClasses = db.classes.filter((c) => optionSchoolIds.includes(c.schoolId));
    const availablePeople = db.people.filter((p) => p.schoolId && optionSchoolIds.includes(p.schoolId));
    const availableSubjects = unique(db.sessions.filter((item)=>optionSchoolIds.includes(item.schoolId)).map((item)=>item.subject));
    const activeFilterCount = ['schoolIds','roomIds','teacherIds','classIds','subjects','classroomTypes','typeIds'].filter((key)=>selectedValues(f[key]).length).length + ['category','analysisScene','anomalyStatus','analysisStatus'].filter((key)=>f[key] !== 'all' && f[key] !== undefined).length + ((f.rangeStart && f.rangeEnd) || Number(f.days) !== 30 ? 1 : 0);
    const html = `<section class="page-body">
      <div class="page-header"><div class="result-title-row"><h1 class="page-title">分析结果</h1><span class="result-count-inline">${total}</span></div><div class="page-actions"><button class="btn" id="export-results">导出</button><button class="btn" id="export-records">导出记录</button></div></div>
      <div class="filter-toolbar">
        <select class="control" id="clue-stage" aria-label="课堂阶段">${option('all','全部课堂',ui.liveStage)}${option('live','实时课堂',ui.liveStage)}${option('post','课后课堂',ui.liveStage)}</select>
        ${ui.role === 'region' ? `<select class="control" id="clue-quick-school">${option('all','全部学校',selectedValues(f.schoolIds).length===1?f.schoolIds[0]:'all')}${scopedSchools.map((s)=>option(s.id,s.name,selectedValues(f.schoolIds).length===1?f.schoolIds[0]:'all')).join('')}</select>` : ''}
        ${dateRangeControl('clues', f.days, f.rangeStart, f.rangeEnd)}
        <select class="control" id="clue-classroom-type">${classroomTypeOptions(f.classroomTypes)}</select>
        <select class="control" id="clue-quick-category">${option('all','全部问题',f.category)}${categoryFilterOptions(f.category)}</select>
        <select class="control" id="clue-analysis-scene">${option('all','全部分析时段',f.analysisScene)}${option('class','课堂分析行为',f.analysisScene)}${option('break','课间分析行为',f.analysisScene)}</select>
        <select class="control" id="clue-anomaly-status">${option('all','全部异常状态',f.anomalyStatus)}${option('issue','有异常',f.anomalyStatus)}${option('none','无异常',f.anomalyStatus)}</select>
        <select class="control" id="clue-analysis-status">${option('all','全部状态',analysisStatusFilter)}${option('success','分析成功',analysisStatusFilter)}${option('partial','部分成功',analysisStatusFilter)}${option('failed','全部失败',analysisStatusFilter)}</select>
        <button class="btn" id="open-clue-filters" aria-label="打开筛选条件">筛选${activeFilterCount ? `<span class="filter-badge">${activeFilterCount}</span>` : ''}</button>
        <div class="search result-search"><input class="control" id="clue-keyword" value="${escapeHtml(f.keyword)}" placeholder="搜索教师、班级或教室" /></div>
      </div>
      ${f.dashboardResultScope === 'formed' ? '<div class="read-only-banner">来自看板“分析课堂数”：按课堂规则启用范围展示，包含无异常和部分分析异常的课堂。</div>' : f.dashboardResultScope === 'abnormal-items' ? '<div class="read-only-banner">来自看板“异常个数”：列表按课堂去重，一节课堂可能包含多项异常。</div>' : ''}
      ${pageItems.length ? `<div class="table-wrap"><table class="analysis-result-table rt-result-table"><thead><tr><th>课堂时间</th>${ui.role==='region'?'<th>学校</th>':''}<th>教师 / 学科</th><th>班级 / 教室</th><th>课堂类型</th><th>出勤率</th><th title="课中：开课至今平均值；课后：整堂平均值">抬头率</th><th>异常状态</th><th>分析状态</th><th>分析结果</th><th>操作</th></tr></thead><tbody>
        ${pageItems.map((c) => clueRow(c, true)).join('')}</tbody></table></div>` : '<div class="card empty-state"><div class="empty-icon">□</div><div>当前筛选条件下暂无分析结果</div></div>'}
      <div class="pagination"><span class="result-count">共 ${total} 条</span><select class="control" id="clue-page-size">${[20,50,100].map((size)=>option(String(size),`${size} 条/页`,String(ui.cluePageSize))).join('')}</select><button class="page-btn" aria-label="上一页" title="上一页" data-page="${ui.cluePage-1}" ${ui.cluePage===1?'disabled':''}>‹</button>${Array.from({length:pages},(_,i)=>`<button class="page-btn ${ui.cluePage===i+1?'active':''}" aria-label="第 ${i+1} 页" ${ui.cluePage===i+1?'aria-current="page"':''} data-page="${i+1}">${i+1}</button>`).join('')}<button class="page-btn" aria-label="下一页" title="下一页" data-page="${ui.cluePage+1}" ${ui.cluePage===pages?'disabled':''}>›</button></div>
    </section>`;
    return { html, setup: () => {
      const search = () => { ui.clueFilters.keyword=document.getElementById('clue-keyword').value.trim(); ui.cluePage=1; renderApp(); };
      document.getElementById('clue-keyword').addEventListener('keydown', (e) => { if(e.key==='Enter') search(); });
      const updateQuickFilter = (id, update) => { document.getElementById(id)?.addEventListener('change', (event) => { update(event.target.value); ui.cluePage=1; renderApp(); }); };
      updateQuickFilter('clue-quick-school', (value) => { ui.clueFilters.schoolIds=value==='all'?[]:[value]; ui.clueFilters.roomIds=[]; ui.clueFilters.teacherIds=[]; ui.clueFilters.classIds=[]; });
      bindDateRangeControl('clues', ({ days, start, end }) => { ui.clueFilters.days=days; ui.clueFilters.rangeStart=start; ui.clueFilters.rangeEnd=end; ui.cluePage=1; renderApp(); });
      updateQuickFilter('clue-classroom-type', (value) => { if (value !== '__multiple__') { ui.clueFilters.classroomTypes=value==='all'?[]:[value]; ui.clueFilters.dashboardResultScope=''; } });
      updateQuickFilter('clue-quick-category', (value) => { ui.clueFilters.category=value; ui.clueFilters.typeIds=[]; ui.clueFilters.dashboardResultScope=''; });
      updateQuickFilter('clue-analysis-scene', (value) => {
        ui.clueFilters.analysisScene=value;
        const compatible = selectedValues(ui.clueFilters.typeIds).filter((id) => analysisSceneMatches(id, value));
        if (compatible.length !== selectedValues(ui.clueFilters.typeIds).length) ui.clueFilters.typeIds=compatible;
        ui.clueFilters.dashboardResultScope='';
      });
      updateQuickFilter('clue-anomaly-status', (value) => { ui.clueFilters.anomalyStatus=value; });
      updateQuickFilter('clue-stage', value => { ui.liveStage = value; });
      updateQuickFilter('clue-analysis-status', (value) => { ui.clueFilters.analysisStatus=value; ui.clueFilters.completeness=value === 'success' ? 'complete' : value === 'partial' ? 'partial' : 'all'; });
      document.getElementById('clue-page-size')?.addEventListener('change',(event)=>{ui.cluePageSize=Number(event.target.value);ui.cluePage=1;renderApp();});
      document.getElementById('export-results')?.addEventListener('click',()=>{ const reports = items.filter(item => !item.live); if (!reports.length) { toast('当前筛选下没有可导出的课后结果', 'warning'); return; } createExportRecord(reports); });
      document.getElementById('export-records')?.addEventListener('click',showExportRecordsDrawer);
      document.getElementById('open-clue-filters').addEventListener('click', () => showClueFilterDrawer({ f, scopedSchools, availableRooms, availablePeople, availableClasses, availableSubjects }));
      document.querySelectorAll('[data-clue-row]').forEach((el)=>el.addEventListener('click',(event)=>{ if(!event.target.closest('button')) navigate(`clues/${el.dataset.clueRow}`); }));
      document.querySelectorAll('[data-clue-open]').forEach((el)=>el.addEventListener('click',(event)=>{ event.stopPropagation(); navigate(`clues/${el.dataset.clueOpen}`); }));
      document.querySelectorAll('[data-page]').forEach((el)=>el.addEventListener('click',()=>{ const p=Number(el.dataset.page); if(p>=1&&p<=pages){ui.cluePage=p;renderApp();} }));
      if (window.AIPCLive) liveModule().bind();
    }};
  }

  function multiFilterField(key, label, items, selected) {
    const selectedSet = new Set(selectedValues(selected));
    return `<section class="multi-filter-field" data-multi-filter="${key}"><div class="multi-filter-heading"><strong>${escapeHtml(label)}</strong><span>${selectedSet.size ? `已选 ${selectedSet.size} 项` : '全部'}</span></div><div class="search multi-filter-search"><input class="control" placeholder="搜索${escapeHtml(label)}" aria-label="搜索${escapeHtml(label)}选项" /></div><div class="multi-filter-options">${items.map((item)=>{const value=typeof item==='string'?item:item.id;const text=typeof item==='string'?item:item.name||item.label;return `<label data-option-text="${escapeHtml(String(text).toLowerCase())}"><input type="checkbox" value="${escapeHtml(value)}" ${selectedSet.has(value)?'checked':''}/><span>${escapeHtml(text)}</span></label>`;}).join('')}</div></section>`;
  }

  function showClueFilterDrawer({ f, scopedSchools, availableRooms, availablePeople, availableClasses, availableSubjects }) {
    const body = `<div class="filter-drawer-grid multi-filter-grid">
      ${ui.role==='region'?multiFilterField('schoolIds','学校',scopedSchools,f.schoolIds):''}
      ${multiFilterField('teacherIds','教师',availablePeople,f.teacherIds)}
      ${multiFilterField('classIds','班级',availableClasses,f.classIds)}
      ${multiFilterField('roomIds','教室',availableRooms,f.roomIds)}
      ${multiFilterField('subjects','学科',availableSubjects,f.subjects)}
      ${multiFilterField('classroomTypes','课堂类型',seed.classroomTypes || ['授课','随堂练习','全堂考试'],f.classroomTypes)}
      ${multiFilterField('typeIds','指标',db.anomalyTypes.filter((item)=>categoryMatches(item.category,f.category) && analysisSceneMatches(item.id, f.analysisScene)),f.typeIds)}
    </div><div class="drawer-actions filter-drawer-actions"><button class="btn" id="reset-clue-filters">重置</button><button class="btn primary" id="apply-clue-filters">应用筛选</button></div>`;
    showDrawer('筛选分析结果', body);
    portal.querySelectorAll('.multi-filter-field').forEach((field) => {
      const input = field.querySelector('.multi-filter-search input');
      input.addEventListener('input', () => {
        const keyword = input.value.trim().toLowerCase();
        field.querySelectorAll('.multi-filter-options label').forEach((item) => { item.hidden = Boolean(keyword) && !item.dataset.optionText.includes(keyword); });
      });
    });
    portal.querySelector('#apply-clue-filters').addEventListener('click', () => {
      const next = { ...ui.clueFilters };
      portal.querySelectorAll('[data-multi-filter]').forEach((field) => { next[field.dataset.multiFilter]=Array.from(field.querySelectorAll('input[type="checkbox"]:checked')).map((item)=>item.value); });
      if (JSON.stringify(selectedValues(next.typeIds)) !== JSON.stringify(selectedValues(ui.clueFilters.typeIds))) next.dashboardResultScope='';
      if (JSON.stringify(selectedValues(next.classroomTypes)) !== JSON.stringify(selectedValues(ui.clueFilters.classroomTypes))) next.dashboardResultScope='';
      ui.clueFilters = next; ui.cluePage = 1; portal.innerHTML = ''; renderApp();
    });
    portal.querySelector('#reset-clue-filters').addEventListener('click', () => {
      ui.clueFilters = { schoolIds: [], roomIds: [], teacherIds: [], classIds: [], subjects: [], classroomTypes: [], analysisScene: 'all', category: 'all', typeIds: [], anomalyStatus: 'all', analysisStatus: 'all', completeness: 'all', days: 30, rangeStart: '', rangeEnd: '', keyword: '' };
      ui.cluePage = 1; portal.innerHTML = ''; renderApp();
    });
  }

  function analysisResultData(c) {
    const ss = session(c.sessionId);
    const labels = unique(c.anomalies.filter((item)=>!item.deleted && seed.metricSupported(item.typeId, ss)).map((item)=>type(item.typeId)?.label || '异常项'));
    const failures = (task(c.taskId)?.failures || []).filter((item)=>item.typeId && item.typeId!=='all' && seed.metricSupported(item.typeId, ss));
    return { labels, failures };
  }

  function analysisResultMarkup(c) {
    const { labels, failures } = analysisResultData(c);
    const allLabels = labels.join('、');
    const direct = labels.slice(0,2);
    const issueMarkup = direct.length ? `<span class="analysis-result-issues" title="${escapeHtml(allLabels)}">${direct.map(escapeHtml).join('、')}${labels.length>2?`<em>其余 ${labels.length-2} 项</em>`:''}</span>` : '';
    const failureTitle = failures.map((item)=>`${type(item.typeId)?.label||item.typeId}：${item.reason||'分析异常'}`).join('；');
    const failureMarkup = failures.length ? `<span class="analysis-result-failure" title="${escapeHtml(failureTitle)}">分析异常</span>` : '';
    if (!issueMarkup && !failureMarkup) return '<span class="analysis-result-normal">未发现异常</span>';
    return `<div class="analysis-result-summary">${issueMarkup}${failureMarkup}</div>`;
  }

  function postLessonMetrics(source) {
    const ss = session(source.sessionId);
    const sourceTask = task(source.taskId);
    const snapshot = sourceTask?.ruleSnapshot || db.rules[ss.schoolId];
    const insight = lessonInsightData(source, source, ss);
    function result(typeId, value, title) {
      if (!seed.metricSupported(typeId, ss)) return { text: '—', title: '' };
      if (snapshot?.enabledTypes?.[typeId] === false) return { text: '—', title: '本课堂未启用该指标' };
      const failure = sourceTask?.failures?.find(f => f.typeId === typeId || f.typeId === 'all');
      if (failure || sourceTask?.status === 'failed') return { text: '分析异常', title: failure?.reason || '该指标分析失败' };
      if (['waiting','processing','analyzing'].includes(sourceTask?.status)) return { text: '分析中', title: '课后指标尚未完成，不使用实时值补位' };
      return { text: Number.isFinite(value) ? value.toFixed(1) + '%' : '—', title };
    }
    // 课后演示人数独立于实时 max，缺省正常样例沿用详情中的应到／实到人数。
    const expected = Number(klass(ss.classId)?.expected || 0);
    const attendance = source.postMetrics?.attendance;
    const maximum = attendance?.maxStudents ?? expected;
    const denominator = attendance?.expectedStudents ?? expected;
    const average = insight.participationValues.reduce((sum, n) => sum + n, 0) / insight.participationValues.length;
    return {
      attendance: result('class_count', denominator > 0 && Number.isFinite(maximum) ? Math.min(100, maximum / denominator * 100) : NaN, '课后整堂最高识别人数／应到人数 · 演示数据'),
      head: result('student_participation', Math.round(average), '课后整堂平均抬头率，与详情曲线均值一致 · 演示数据')
    };
  }

  function reportClassroomType(c) {
    const ss = session(c.sessionId);
    if (!seed.metricSupported('classroom_type', ss) || ruleSnapshotForSession(ss.id).classroomTypeEnabled === false) return '';
    return seed.classroomTypeLabel(c.classroomType);
  }

  function clueRow(c, liveColumns = false) {
    if (c.live) return liveModule().row(c);
    const ss=session(c.sessionId); const state=resultState(c);
    const postMetrics = liveColumns ? postLessonMetrics(c) : null;
    const classroomTypeLabel = reportClassroomType(c) || '—';
    return `<tr class="clickable" data-clue-row="${c.id}">
      <td class="class-time-cell" title="${fmtDate(ss.startAt)}"><span>${fmtDate(ss.startAt,false)}</span><small>${fmtDate(ss.startAt).slice(11)}</small></td>
      ${ui.role==='region'?`<td title="${escapeHtml(school(ss.schoolId).name)}">${escapeHtml(school(ss.schoolId).name)}</td>`:''}
      <td class="stacked-cell teacher-subject-cell" title="${escapeHtml(`${person(ss.teacherId)?.name||'—'} / ${ss.subject||'—'}`)}"><span>${escapeHtml(person(ss.teacherId)?.name||'—')}</span><small>${escapeHtml(ss.subject||'—')}</small></td>
      <td class="stacked-cell class-room-cell" title="${escapeHtml(`${klass(ss.classId)?.name||'—'} / ${room(ss.roomId)?.name||'—'}`)}"><span>${escapeHtml(klass(ss.classId)?.name||'—')}</span><small>${escapeHtml(room(ss.roomId)?.name||'—')}</small></td>
      <td title="${escapeHtml(classroomTypeLabel)}">${escapeHtml(classroomTypeLabel)}</td>
      ${liveColumns ? [postMetrics.attendance, postMetrics.head].map(metric => `<td title="${escapeHtml(metric.title)}">${escapeHtml(metric.text)}</td>`).join('') : ''}
      <td>${tag([state.anomalyStatus==='issue'?'有异常':'无异常',state.anomalyStatus==='issue'?'red':'green'])}</td>
      <td>${tag([state.analysisStatus==='partial'?'部分成功':state.analysisStatus==='failed'?'全部失败':'分析成功',state.analysisStatus==='success'?'blue':'orange'])}</td>
      <td>${analysisResultMarkup(c)}</td>
      <td class="table-action-cell"><button class="text-link table-action-link" data-clue-open="${c.id}">查看结果</button></td>
    </tr>`;
  }

  function exportSnapshotRows(items) {
    return items.map((c) => {
      const ss = session(c.sessionId);
      const result = analysisResultData(c);
      return {
        课堂时间: fmtDate(ss.startAt), 学校: school(ss.schoolId)?.name || '—', 教师: person(ss.teacherId)?.name || '—', 班级: klass(ss.classId)?.name || '—',
        教室: room(ss.roomId)?.name || '—', 学科: ss.subject || '—', 课堂类型: reportClassroomType(c), 异常状态: result.labels.length ? '有异常' : '无异常',
        分析状态: result.failures.length ? '部分成功' : '分析成功',
        分析结果: [...result.labels, ...result.failures.map((item)=>`分析异常：${type(item.typeId)?.label||item.typeId}`)].join('\n') || '未发现异常'
      };
    });
  }

  function reconcileExportRecords(database, now = new Date()) {
    const nowMs = new Date(now).getTime();
    if (!Number.isFinite(nowMs)) return false;
    let changed = false;
    const records = Array.isArray(database.exportRecords) ? database.exportRecords : [];
    database.exportRecords = records.filter((record) => {
      if (!Array.isArray(record.snapshot) && record.status !== 'failed') {
        record.status = 'failed';
        record.expiresAt = '';
        changed = true;
      }
      if (record.status === 'generating') {
        const createdMs = Date.parse(record.createdAt);
        const readyMs = record.readyAt ? Date.parse(record.readyAt) : createdMs + 1200;
        if (!Number.isFinite(readyMs)) {
          record.status = 'failed';
          record.expiresAt = '';
          changed = true;
        } else {
          if (!record.readyAt) { record.readyAt = new Date(readyMs).toISOString(); changed = true; }
          if (nowMs >= readyMs) {
            record.status = 'ready';
            record.completedAt = new Date(readyMs).toISOString();
            record.expiresAt = new Date(readyMs + 14 * 86400000).toISOString();
            changed = true;
          }
        }
      }
      if (record.status === 'ready') {
        const expiresMs = Date.parse(record.expiresAt);
        const completedMs = record.completedAt ? Date.parse(record.completedAt) : Number.isFinite(expiresMs) ? expiresMs - 14 * 86400000 : Date.parse(record.createdAt);
        if (!Number.isFinite(completedMs)) {
          record.status = 'failed';
          record.expiresAt = '';
          changed = true;
        } else {
          const expectedExpiry = new Date(completedMs + 14 * 86400000).toISOString();
          if (!record.completedAt || record.expiresAt !== expectedExpiry) {
            record.completedAt = new Date(completedMs).toISOString();
            record.expiresAt = expectedExpiry;
            changed = true;
          }
          if (nowMs >= completedMs + 14 * 86400000) { changed = true; return false; }
        }
      }
      return true;
    });
    return changed;
  }

  function scheduleExportProgress() {
    if (scheduleExportProgress.timer) clearTimeout(scheduleExportProgress.timer);
    scheduleExportProgress.timer = null;
    const transitionTimes = (db.exportRecords || []).flatMap((record) => {
      const at = record.status === 'generating' ? record.readyAt : record.status === 'ready' ? record.expiresAt : '';
      const time = Date.parse(at);
      return Number.isFinite(time) ? [time] : [];
    });
    if (!transitionTimes.length) return;
    const delay = Math.min(2147483647, Math.max(0, Math.min(...transitionTimes) - Date.now()));
    scheduleExportProgress.timer = setTimeout(() => {
      const pendingIds = new Set((db.exportRecords || []).filter((record) => record.userId === currentUserId() && record.status === 'generating').map((record) => record.id));
      if (!persistExportProgress()) { scheduleExportProgress.timer = null; return; }
      const completed = (db.exportRecords || []).some((record) => pendingIds.has(record.id) && record.status === 'ready');
      if (portal.querySelector('.drawer-title')?.textContent === '导出记录') showExportRecordsDrawer();
      if (completed) toast('导出文件已生成');
      scheduleExportProgress();
    }, delay);
  }

  function persistExportProgress(now = new Date()) {
    const previousRecords = clone(db.exportRecords || []);
    if (!reconcileExportRecords(db, now)) return true;
    if (saveDB() !== false) return true;
    db.exportRecords = previousRecords;
    return false;
  }

  function createExportRecord(items) {
    const now = new Date();
    const timeStamp = [now.getHours(), now.getMinutes(), now.getSeconds()].map((value) => String(value).padStart(2, '0')).join('');
    const record = {
      id: `export-${Date.now()}-${Math.random().toString(36).slice(2,8)}`, userId: currentUserId(), fileName: `${ui.role==='region'?'青川区':'AI巡课'}分析结果_${dateKey(now).replaceAll('-','')}_${timeStamp}_${String(now.getMilliseconds()).padStart(3,'0')}.xls`,
      createdAt: now.toISOString(), readyAt: new Date(now.getTime() + 1200).toISOString(), completedAt: '',
      status: 'generating', expiresAt: '', snapshot: exportSnapshotRows(items)
    };
    const previousRecords = clone(db.exportRecords || []);
    db.exportRecords = [record, ...(db.exportRecords || [])];
    reconcileExportRecords(db, now);
    if (saveDB() === false) { db.exportRecords = previousRecords; return null; }
    toast('导出任务已创建，可在导出记录中查看');
    scheduleExportProgress();
    return record;
  }

  function showExportRecordsDrawer() {
    const progressSaved = persistExportProgress();
    const records = (db.exportRecords || []).filter((item)=>item.userId===currentUserId());
    const rows = records.map((item)=>`<tr><td title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</td><td>${fmtDate(item.createdAt)}</td><td>${tag([item.status==='ready'?'可下载':item.status==='failed'?'失败':'生成中',item.status==='ready'?'green':item.status==='failed'?'red':'blue'])}</td><td>${item.expiresAt?fmtDate(item.expiresAt):'—'}</td><td>${item.status==='ready'?`<button class="text-link" data-export-download="${item.id}">下载</button>`:'—'}</td></tr>`).join('');
    const body = `<div class="read-only-banner">仅展示本人发起的任务；文件保留 14 天，到期后从列表删除。</div>${rows?`<div class="table-wrap export-record-table"><table><thead><tr><th>文件名</th><th>发起时间</th><th>状态</th><th>过期时间</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="empty-state"><div>暂无导出记录</div></div>'}`;
    showDrawer('导出记录', body);
    portal.querySelectorAll('[data-export-download]').forEach((el)=>el.addEventListener('click',()=>downloadExportRecord(el.dataset.exportDownload)));
    if (progressSaved) scheduleExportProgress();
    else if (scheduleExportProgress.timer) { clearTimeout(scheduleExportProgress.timer); scheduleExportProgress.timer = null; }
  }

  function downloadExportRecord(id) {
    if (!persistExportProgress()) return;
    const record = (db.exportRecords || []).find((item)=>item.id===id && item.userId===currentUserId() && item.status==='ready');
    if (!record) { toast('当前文件不可下载','warning'); return; }
    if (!Array.isArray(record.snapshot)) { toast('当前文件不可下载','warning'); return; }
    const rows = record.snapshot;
    const columns = ['课堂时间','学校','教师','班级','教室','学科','课堂类型','异常状态','分析状态','分析结果'];
    const html = `<html><head><meta charset="utf-8"></head><body><table><thead><tr>${columns.map((key)=>`<th>${key}</th>`).join('')}</tr></thead><tbody>${rows.map((row)=>`<tr>${columns.map((key)=>`<td>${escapeHtml(row[key]).replaceAll('\n','<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    const url = URL.createObjectURL(new Blob(['\ufeff',html],{type:'application/vnd.ms-excel;charset=utf-8'}));
    const link = document.createElement('a'); link.href=url; link.download=record.fileName; link.click(); setTimeout(()=>URL.revokeObjectURL(url),0);
  }

  function getClueDraft(id) {
    const source = clue(id);
    if (!source) return null;
    if (ui.role === 'region') return clone(source);
    if (!ui.clueDrafts[id]) {
      ui.clueDrafts[id] = clone(source);
      ui.clueDrafts[id]._baseRevision = source.revision;
      ui.clueDrafts[id]._baseAnomalies = resultEditFields(source.anomalies);
      ui.clueDrafts[id]._editReason = '';
      ui.clueDrafts[id]._timeInputs = {};
    }
    return ui.clueDrafts[id];
  }

  function configuredRecipients(schoolId, category, ss) {
    const rule = db.rules[schoolId];
    const settings = rule?.[category === 'teacher' ? 'notifyTeacher' : 'notifyStudent'] || [];
    const classInfo = klass(ss.classId);
    return unique(settings.flatMap((value) => {
      if (value === 'role:teacher') return ss.teacherId ? [ss.teacherId] : [];
      if (value === 'role:homeroom') return classInfo?.homeroomId ? [classInfo.homeroomId] : [];
      const position = {
        'role:principal': '校长/副校长',
        'role:director': '教导主任',
        'role:research_lead': '教研组长'
      }[value];
      return position ? db.people.filter((item) => item.schoolId === schoolId && item.position === position).map((item) => item.id) : [];
    }));
  }

  function enabledMetricCount(schoolId, category) {
    const enabledTypes = db.rules[schoolId]?.enabledTypes || {};
    return db.anomalyTypes.filter((item) => (!category || categoryMatches(item.category, category)) && enabledTypes[item.id] !== false).length;
  }

  function participationTrendChart(values = [58, 61, 66, 70, 74, 78, 76, 81, 79]) {
    const width = 232;
    const height = 46;
    const padX = 4;
    const padY = 5;
    const min = 50;
    const max = 90;
    const points = values.map((value, index) => {
      const x = padX + index * ((width - padX * 2) / (values.length - 1));
      const y = height - padY - ((value - min) / (max - min)) * (height - padY * 2);
      return { x, y };
    });
    const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const area = `${line} L${points[points.length - 1].x.toFixed(1)},${height - padY} L${points[0].x.toFixed(1)},${height - padY} Z`;
    return `<svg class="participation-sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><path class="participation-area" d="${area}"/><path class="participation-line" d="${line}"/><circle cx="${points[points.length - 1].x.toFixed(1)}" cy="${points[points.length - 1].y.toFixed(1)}" r="3"/></svg>`;
  }

  function normalObservationSummary(draft) {
    const studentIssues = draft.anomalies.filter((item) => !item.deleted && categoryMatches(type(item.typeId)?.category, 'student'));
    const participationNormal = !studentIssues.some((item) => item.typeId === 'student_participation');
    const cards = [];
    if (participationNormal) {
      cards.push(`<button class="normal-observation participation-observation" data-detail-action="participation" aria-label="查看学生参与度变化">
        <span class="normal-observation-name">学生参与度</span><strong>正常 <em>79</em><small>分</small></strong><span class="normal-observation-meta">课堂内整体平稳，后段保持活跃</span>${participationTrendChart()}<span class="normal-observation-link">查看变化 ›</span>
      </button>`);
    }
    if (!studentIssues.length) {
      cards.push(`<div class="normal-observation"><span class="normal-observation-name">正常行为观察</span><strong>学生行为正常</strong><span class="normal-observation-meta">纪律、到课、手机、趴桌、吃东西及课间行为均未发现异常</span></div>`);
    }
    return cards.length ? `<div class="normal-observation-grid ${cards.length === 1 ? 'single' : ''}" aria-label="正常课堂观察">${cards.join('')}</div>` : '';
  }

  function lessonInsightData(source, draft, ss) {
    const clueNo = Number(String(source.id || '').replace(/\D/g, '')) || 1;
    const participation = 76 + (clueNo * 3) % 8;
    const durationSeconds = Math.max(0, Number(ss.duration) * 60);
    const participationSeconds = Array.from({length:Math.floor(durationSeconds / 300) + 1}, (_,i) => i * 300);
    if (participationSeconds.at(-1) !== durationSeconds) participationSeconds.push(durationSeconds);
    const pattern = [58, 61, 66, 70, 74, participation - 1, participation - 3, participation + 2, participation];
    const participationValues = participationSeconds.map((_, i) => pattern[Math.min(pattern.length - 1, Math.round(i * (pattern.length - 1) / Math.max(1, participationSeconds.length - 1)))]);
    const visible = draft.anomalies.filter((item) => !item.deleted && seed.metricSupported(item.typeId, ss));
    const issueTypeIds = unique(visible.map((item) => item.typeId));
    const sourceTask = task(source.taskId);
    const snapshot = sourceTask?.ruleSnapshot?.enabledTypes ? sourceTask.ruleSnapshot : db.rules[ss.schoolId];
    const enabledTypes = db.anomalyTypes.filter((item) => snapshot?.enabledTypes?.[item.id] !== false && seed.metricSupported(item.id, ss));
    const unavailableReasons = Object.fromEntries((sourceTask?.failures || []).filter((item) => item.typeId && item.typeId !== 'all').map((item) => [item.typeId, item.reason]));
    const statusByType = Object.fromEntries(enabledTypes.map((item) => {
      if (issueTypeIds.includes(item.id)) return [item.id, { state: 'issue' }];
      if (unavailableReasons[item.id]) return [item.id, { state: 'unavailable', reason: unavailableReasons[item.id] }];
      return [item.id, { state: 'normal' }];
    }));
    const classroomTypeEnabled = snapshot?.classroomTypeEnabled !== false && seed.metricSupported('classroom_type', ss);
    const classroomTypeStatus = classroomTypeEnabled ? { state: source.classroomType ? 'normal' : 'unavailable', reason: source.classroomType ? '' : '无法判断课堂类型' } : { state: 'disabled' };
    const totalMetrics = enabledTypes.length + (classroomTypeEnabled ? 1 : 0);
    return {
      participation: Math.round(participationValues.reduce((sum, value) => sum + value, 0) / participationValues.length),
      participationValues,
      participationSeconds,
      visible,
      issueTypeIds,
      enabledTypes,
      statusByType,
      ruleSnapshot: snapshot,
      classroomTypeEnabled,
      classroomTypeStatus,
      totalMetrics,
      normalMetrics: enabledTypes.filter((item) => statusByType[item.id].state === 'normal').length + (classroomTypeStatus.state === 'normal' ? 1 : 0),
      unavailableMetrics: enabledTypes.filter((item) => statusByType[item.id].state === 'unavailable').length
        + (classroomTypeStatus.state === 'unavailable' ? 1 : 0)
    };
  }

  function behaviorPortrait(source, draft, ss) {
    const insight = lessonInsightData(source, draft, ss);
    const groupDetails = Object.entries(db.categoryGroups).map(([groupId, group]) => {
      const groupTypes = insight.enabledTypes.filter((item) => categoryMatches(item.category, groupId));
      const groupAnomalies = insight.visible.filter((item) => categoryMatches(type(item.typeId)?.category, groupId));
      const groupIssueTypes = unique(groupAnomalies.map((item) => item.typeId));
      const normalTypes = groupTypes.filter((item) => insight.statusByType[item.id]?.state === 'normal');
      const unavailableTypes = groupTypes.filter((item) => insight.statusByType[item.id]?.state === 'unavailable');
      const normalCount = normalTypes.length;
      const isTeacher = groupId === 'teacher';
      const state = groupAnomalies.length ? `${groupAnomalies.length} 项需关注` : unavailableTypes.length ? `${unavailableTypes.length} 项分析异常` : '未发现异常';
      const issueList = groupAnomalies.length
        ? `<div class="portrait-issue-list">${groupAnomalies.map((item) => `<button class="portrait-issue" data-seek-lesson="${draft.anomalies.indexOf(item)}" ${canReplayLesson(ss,item.occurredSecond)?'':'disabled'}><span>${escapeHtml(type(item.typeId)?.label || '异常项')}</span><strong>${lessonClock(ss,item.occurredSecond)}</strong></button>`).join('')}</div>`
        : '';
      const statusCopy = `<div class="portrait-normal-copy">${isTeacher ? `已配置 ${groupTypes.length} 项教师行为指标，其中 ${normalCount} 项表现正常` : `已配置 ${groupTypes.length} 项学生行为指标，其中 ${normalCount} 项表现正常`}${unavailableTypes.length ? `，${unavailableTypes.length} 项分析异常` : ''}</div>`;
      const indicatorSummary = isTeacher
        ? `<div class="portrait-indicator-line"><span>正常指标</span><strong>${normalCount} 项</strong><small>${normalTypes.slice(0, 3).map((item) => escapeHtml(item.label)).join('、') || '—'}</small></div>`
        : insight.statusByType.student_participation?.state === 'normal'
          ? '<div class="portrait-indicator-line"><span>学生参与度</span><strong>正常</strong></div>'
          : '';
      const stateClass = groupAnomalies.length ? 'has-issue' : unavailableTypes.length ? 'is-unavailable' : 'is-normal';
      return `<article class="portrait-domain ${stateClass}"><div class="portrait-domain-head"><div><span>${escapeHtml(group.label)}</span><strong>${state}</strong></div><button class="text-link" data-detail-action="behavior-insight" data-behavior-group="${groupId}">${groupAnomalies.length ? '查看异常' : '查看分析'}</button></div>${issueList}${statusCopy}${indicatorSummary}</article>`;
    }).join('');
    const eventTimeline = lessonEventTimeline(draft, ss, insight);
    const classroomTypeLabel = reportClassroomType(source) || '分析异常';
    return `<section class="indicator-overview behavior-portrait" aria-label="分析详情与异常时间轴"><div class="indicator-overview-heading"><div><h2>分析详情</h2></div></div>
      <p class="portrait-summary-line"><strong>分析概括：</strong>本课堂发现 <em class="is-issue">${insight.visible.length} 项异常</em>，<em class="is-normal">${insight.normalMetrics} 项指标正常</em>${insight.unavailableMetrics ? `，<em class="is-unavailable">${insight.unavailableMetrics} 项指标分析异常</em>` : ''}。</p>
      ${eventTimeline}
      <div class="portrait-domain-grid">${groupDetails}</div>
    </section>`;
  }

  function participationRatePanel(source, draft, ss) {
    const insight = lessonInsightData(source, draft, ss);
    if (!insight.enabledTypes.some(item => item.id === 'student_participation')) return '';
    const values = insight.participationValues;
    const width = 1040;
    const height = 214;
    const left = 48;
    const right = 22;
    const top = 30;
    const bottom = 38;
    const chartWidth = width - left - right;
    const chartHeight = height - top - bottom;
    const minScale = 40;
    const maxScale = 100;
    const points = values.map((value, index) => ({
      value,
      x: left + insight.participationSeconds[index] / Math.max(1, ss.duration * 60) * chartWidth,
      y: top + (maxScale - value) / (maxScale - minScale) * chartHeight,
      second: insight.participationSeconds[index]
    }));
    const peak = points.reduce((best, point) => point.value > best.value ? point : best, points[0]);
    const trough = points.reduce((best, point) => point.value < best.value ? point : best, points[0]);
    const average = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
    const line = points.map((point, index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const area = `${line} L${points[points.length - 1].x.toFixed(1)},${top + chartHeight} L${points[0].x.toFixed(1)},${top + chartHeight} Z`;
    const grid = [40, 60, 80, 100].map((value) => {
      const y = top + (maxScale - value) / (maxScale - minScale) * chartHeight;
      return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text x="${left - 10}" y="${y + 4}" text-anchor="end">${value}%</text>`;
    }).join('');
    const xLabels = points.map((point) => `<text x="${point.x}" y="${height - 12}" text-anchor="middle">${lessonClock(ss,point.second).slice(0,5)}</text>`).join('');
    const dots = points.map((point) => `<circle class="participation-rate-dot" cx="${point.x}" cy="${point.y}" r="3"/>`).join('');
    const marker = (point, kind, label, offset) => `<g class="participation-rate-marker ${kind}"><line x1="${point.x}" y1="${point.y}" x2="${point.x}" y2="${point.y + offset}"/><circle cx="${point.x}" cy="${point.y}" r="6"/><rect x="${point.x - 50}" y="${point.y + offset - 16}" width="100" height="24" rx="4"/><text x="${point.x}" y="${point.y + offset + 1}" text-anchor="middle">${label} ${point.value}%</text></g>`;
    return `<section class="card participation-rate-panel" aria-label="课堂抬头率曲线">
      <div class="participation-rate-heading"><div><h2>课堂抬头率曲线</h2><p>按 5 分钟展示整堂课学生抬头率变化</p></div><div class="participation-rate-stats"><span>平均抬头率<strong>${average}%</strong></span><span class="peak">峰值<strong>${peak.value}% · ${lessonClock(ss,peak.second).slice(0,5)}</strong></span><span class="trough">谷值<strong>${trough.value}% · ${lessonClock(ss,trough.second).slice(0,5)}</strong></span></div></div>
      <div class="participation-rate-chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="本课堂平均抬头率 ${average}%，峰值 ${peak.value}%，谷值 ${trough.value}%"><g class="participation-rate-grid">${grid}${xLabels}</g><path class="participation-rate-area" d="${area}"/><path class="participation-rate-line" d="${line}"/>${dots}${marker(peak,'peak','峰值',peak.y < 58 ? 34 : -24)}${marker(trough,'trough','谷值',trough.y > height - 72 ? -24 : 34)}</svg></div>
    </section>`;
  }

  function lessonEventTimeline(draft, ss, insight) {
    if (!insight.visible.length) return '';
    const { windowStart, windowEnd, classEnd } = lessonSceneBounds(ss);
    const span = Math.max(1, windowEnd - windowStart);
    const markers = insight.visible.map((item) => {
      const index = draft.anomalies.indexOf(item);
      const left = Math.max(0, Math.min(100, ((item.occurredSecond - windowStart) / span) * 100));
      const scene = anomalyScene(item.typeId);
      return `<button class="portrait-event-marker${scene === '课间' ? ' is-break' : ''}" style="left:${left}%" data-seek-lesson="${index}" ${canReplayLesson(ss,item.occurredSecond)?'':'disabled'} aria-label="回看${escapeHtml(type(item.typeId)?.label || '异常项')} ${lessonClock(ss,item.occurredSecond)}，发生于${scene}"><i></i><span>${lessonClock(ss,item.occurredSecond)} · ${scene} · ${escapeHtml(type(item.typeId)?.label || '异常项')}</span></button>`;
    }).join('');
    const prePercent = -windowStart / span * 100;
    const classPercent = classEnd / span * 100;
    const postPercent = (windowEnd - classEnd) / span * 100;
    return `<div class="portrait-event-timeline analysis-event-timeline" aria-label="异常时间轴"><div class="portrait-timeline-head"><strong>异常时间轴</strong><span>点击异常节点可回看对应画面</span></div><div class="portrait-timeline-labels" style="grid-template-columns:${prePercent}% ${classPercent}% ${postPercent}%" aria-hidden="true"><span>课前</span><span>课表课堂</span><span>课后</span></div><div class="portrait-timeline-track"><span>${lessonClock(ss,windowStart)}</span><div class="portrait-timeline-line"><span class="portrait-timeline-segment is-break" style="left:0;width:${prePercent}%"></span><span class="portrait-timeline-segment is-class" style="left:${prePercent}%;width:${classPercent}%"></span><span class="portrait-timeline-segment is-break" style="left:${prePercent + classPercent}%;width:${postPercent}%"></span>${markers}<b class="portrait-timeline-tick is-first" style="left:${prePercent}%">${lessonClock(ss,0)}</b><b class="portrait-timeline-tick is-last" style="left:${prePercent + classPercent}%">${lessonClock(ss,classEnd)}</b></div><span>${lessonClock(ss,windowEnd)}</span></div></div>`;
  }

  function analysisCategorySummary(draft, schoolId) {
    return Object.entries(db.categoryGroups).map(([groupId, group]) => {
      const issueCount = draft.anomalies.filter((item) => !item.deleted && categoryMatches(type(item.typeId)?.category, groupId)).length;
      const metricCount = enabledMetricCount(schoolId, groupId);
      const state = issueCount ? `${issueCount} 项异常` : '未发现异常';
      const sceneSummary = `已分析 ${metricCount} 项指标`;
      return `<button class="indicator-dimension ${issueCount ? 'has-issue' : ''}" data-detail-action="management" aria-label="查看${escapeHtml(group.label)}结果"><span>${escapeHtml(group.label)}</span><strong>${state}</strong><small>${escapeHtml(sceneSummary)}</small></button>`;
    }).join('');
  }

  function anomalyObjectLabel(anomaly) {
    if (anomaly.teacherId) return person(anomaly.teacherId)?.name || '任课教师';
    if (anomaly.classId) return klass(anomaly.classId)?.name || '相关班级';
    return anomaly.position || '视频画面中的位置';
  }

  function anomalyEvidenceMeta(anomaly) {
    const evidence = anomaly.evidence?.[0];
    const cameraNames = { 1: '教师全景', 2: '学生全景', 3: '电脑画面' };
    if (!evidence) return { camera: '未保留必要证据', range: '—' };
    return { camera: cameraNames[evidence.camera] || '课堂画面', range: `${fmtClock(evidence.start)}–${fmtClock(evidence.end)}` };
  }

  function anomalyRuleLabel(anomaly, rule) {
    const anomalyType = type(anomaly.typeId);
    if (!anomalyType) return '按学校巡课规则识别';
    return `判定定义：${ruleCriteriaSummary(anomalyType, rule)}`;
  }

  function ruleCriteriaValues(anomalyType, rule) {
    const saved = rule?.criteria?.[anomalyType.id] || {};
    return Object.fromEntries((anomalyType.criteria || []).map((criterion) => [criterion.id, saved[criterion.id] ?? criterion.defaultValue]));
  }

  function ruleCriteriaSummary(anomalyType, rule, limit) {
    const values = ruleCriteriaValues(anomalyType, rule);
    const parts = (anomalyType.criteria || []).map((criterion) => `${criterion.label}${criterion.operatorLabel}${values[criterion.id]}${criterion.unit}`);
    if (limit && parts.length > limit) return `${parts.slice(0, limit).join('；')}；另 ${parts.length - limit} 项`;
    return parts.join('；') || '按学校当前判定规则执行';
  }

  function clueDetailPage(id, presentation = {}) {
    const source = clue(id);
    if (!source) return notFoundPage('未找到该分析结果');
    const draft = source;
    const ss = session(source.sessionId);
    if (ui.role === 'school' && ss.schoolId !== ui.schoolId) return noPermissionPage();
    const visibleAnomalies = draft.anomalies.filter((a)=>!a.deleted && seed.metricSupported(a.typeId, ss));
    const requestedIndex = Math.min(ui.activeAnomaly[id] || 0, Math.max(0, draft.anomalies.length - 1));
    let activeIndex = requestedIndex;
    let anomaly = draft.anomalies[activeIndex];
    if (!anomaly || anomaly.deleted || !seed.metricSupported(anomaly.typeId, ss)) {
      anomaly = visibleAnomalies[0];
      activeIndex = anomaly ? draft.anomalies.indexOf(anomaly) : -1;
    }
    ui.activeAnomaly[id] = Math.max(0, activeIndex);
    const insight = lessonInsightData(source, draft, ss);
    const state = resultState(source, draft.anomalies);
    const cameraSources = [
      { id:'teacher', label:'教师全景', src:'./assets/videos/classroom-teacher-timeline.mp4' },
      { id:'students', label:'学生全景', src:'./assets/videos/classroom-students-timeline.mp4' },
      { id:'computer', label:'电脑画面', src:'./assets/videos/teaching-screen-timeline.mp4' }
    ];
    const media = ui.mediaState[id] ||= { second: anomaly?.occurredSecond || 0, primary: 'teacher', playing: false, muted: true, volume: 0.3 };
    if (ui.detailPlayback[id] != null) { media.second = ui.detailPlayback[id]; media.playing = true; delete ui.detailPlayback[id]; }
    const bounds = lessonSceneBounds(ss);
    media.second = Math.max(bounds.windowStart, Math.min(bounds.windowEnd, media.second));
    const playbackSecond = media.second;
    const scopeLine = ui.role==='region' ? `${escapeHtml(school(ss.schoolId).name)} · ` : '';
    const primaryCamera = cameraSources.find((camera) => camera.id === media.primary) || cameraSources[0];
    const playerMarkup = `<div class="classroom-multi-grid synchronized-grid">${cameraSources.map((camera, index) => `<div class="video-pane ${camera.id === media.primary ? 'primary-pane' : ''} ${cameraAvailable(ss,camera.id,playbackSecond)?'':'is-unavailable'}" data-camera-pane="${camera.id}">${!ss.videoDeleted && ss.videoAvailability?.[camera.id] !== false ? `<video class="evidence-video" data-camera="${camera.id}" src="${camera.src}" muted playsinline preload="auto"></video>` : ''}<div class="camera-unavailable"><strong>该画面不可用</strong><span>${ss.videoDeleted?'视频已删除，文字结果继续保留':'当前时段无可用画面'}</span></div><button class="pane-label camera-switch" data-player-primary="${camera.id}" data-player-source="${camera.src}" aria-label="切换${camera.label}为主画面">${camera.label}</button></div>`).join('')}</div>`;
    const classroomTypeLabel = reportClassroomType(source) || '分析异常';
    const classroomTypeTop = insight.classroomTypeEnabled
      ? `<span class="detail-classroom-type"><span>课堂类型</span><strong>${classroomTypeLabel}</strong></span>`
      : seed.metricSupported('classroom_type', ss) ? '<span class="detail-classroom-type is-disabled"><span>课堂类型</span><strong>未启用</strong></span>' : '';
    const readOnly = ui.role === 'region';
    const html = `<section class="page-body analysis-result-page">
      ${presentation.heading ? presentation.heading : `
      <div class="analysis-detail-heading"><div class="detail-top"><button class="back-link" id="back-clues">← 返回分析结果</button><span class="detail-separator">/</span><strong>${fmtDate(ss.startAt,false)} ${lessonClock(ss,0)}–${lessonClock(ss,ss.duration*60)} · ${escapeHtml(ss.subject)}</strong>${readOnly ? '<span class="tag blue">区域只读</span>' : ''}</div><div class="analysis-detail-actions"><button class="btn" data-detail-action="remote-shout">远程喊话</button><button class="btn" data-detail-action="invite-review">邀请点评</button><button class="btn" data-detail-action="text-review">文字点评</button><button class="btn" data-detail-action="rubric-review">评课表</button><button class="btn ${readOnly ? '' : 'primary'}" data-detail-action="management">${readOnly ? '查看分析结果' : '修正分析结果'}${visibleAnomalies.length ? `（${visibleAnomalies.length}）` : ''}</button></div></div>
      <div class="page-header result-detail-header"><div><div class="result-title-line"><h1 class="page-title">课堂分析结果</h1>${classroomTypeTop}</div><div class="page-subtitle">${scopeLine}${escapeHtml(room(ss.roomId).name)} · ${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)}</div></div></div>
      `}
      <div class="card video-panel analysis-video-panel"><div class="video-stage classroom-multi-stage">${playerMarkup}</div>
        <video class="native-master-player" data-master-player data-player-primary-source="${primaryCamera.id}" src="${primaryCamera.src}" controls playsinline preload="metadata" aria-label="课堂视频播放控制"></video>
      </div>
      ${behaviorPortrait(source, draft, ss)}
      ${participationRatePanel(source, draft, ss)}
    </section>`;
    return { html, setup: () => bindClueDetail(source, draft, ss, anomaly, activeIndex) };
  }

  function anomalyForm(draft, a, index, ss, availablePeople, readOnly) {
    const original = draft._baseAnomalies?.find((item) => item.id === a.id) || a;
    const isTeacher = categoryGroupId(original.category || type(original.typeId)?.category) === 'teacher';
    const editorKey=`${draft.id}:${a.id}`;
    const isEditing=!readOnly&&Boolean(ui.anomalyEditor[editorKey]);
    const snapshot = task(draft.taskId)?.ruleSnapshot?.enabledTypes ? task(draft.taskId).ruleSnapshot : db.rules[ss.schoolId];
    const editableTypes = db.anomalyTypes.filter((item) => categoryGroupId(item.category) === (isTeacher ? 'teacher' : 'student') && snapshot?.enabledTypes?.[item.id] === true && seed.metricSupported(item.id, ss));
    const shownTime = draft._timeInputs?.[a.id] ?? lessonClock(ss, a.occurredSecond);
    const fieldError = draft._validationError?.id === a.id ? draft._validationError.message : '';
    const editFields=`<div class="form-grid anomaly-edit-fields">
      <div class="field wide"><label for="anomaly-type-${index}">异常指标 *</label><select id="anomaly-type-${index}" class="control anomaly-input" data-field="typeId">${editableTypes.map((t)=>option(t.id,t.label,a.typeId)).join('')}</select></div>
      <div class="field"><label for="anomaly-time-${index}">发生时间 *</label><input id="anomaly-time-${index}" class="control anomaly-input" data-field="occurredSecond" type="text" inputmode="numeric" placeholder="HH:mm:ss" value="${escapeHtml(shownTime)}" ${fieldError ? 'aria-invalid="true" aria-describedby="anomaly-field-error"' : ''}/><small>请输入精确到秒的实际时钟时间</small></div>
      <div class="field"><label for="anomaly-object-${index}">问题对象</label><input id="anomaly-object-${index}" class="control" value="${escapeHtml(isTeacher ? person(ss.teacherId)?.name : klass(ss.classId)?.name)}" disabled /></div>
      ${fieldError ? `<p id="anomaly-field-error" class="error-text" role="alert">${escapeHtml(fieldError)}</p>` : ''}
    </div>`;
    const anomalyType = type(a.typeId) || {};
    const corrected = a.corrected || original.typeId !== a.typeId || original.occurredSecond !== a.occurredSecond;
    const canReplay = canReplayLesson(ss, a.occurredSecond);
    const videoButton = `<button class="evidence-time-link" data-seek-evidence="${index}" ${canReplay ? '' : 'disabled title="该时间的视频不可用"'}>${lessonClock(ss, a.occurredSecond)}${canReplay ? ' 回看' : ' · 视频不可用'}</button>`;
    const evidence = a.evidence?.[0];
    const aiDetails = corrected ? '' : `<div class="anomaly-reading-lead">${escapeHtml(anomalyRuleLabel(a, snapshot))}</div>${evidence ? `<p class="muted">证据时间：${lessonClock(ss, evidence.start)}–${lessonClock(ss, evidence.end)}</p>` : ''}`;
    const readOnlyDetail = `<div class="anomaly-reading-detail">${aiDetails}<dl class="anomaly-reading-grid"><dt>异常指标</dt><dd>${escapeHtml(anomalyType.label || '异常项')}</dd><dt>问题对象</dt><dd>${escapeHtml(isTeacher ? person(ss.teacherId)?.name : klass(ss.classId)?.name)}</dd><dt>发生时间</dt><dd>${lessonClock(ss, a.occurredSecond)}</dd><dt>视频回看</dt><dd>${videoButton}</dd></dl></div>`;
    return `<div class="anomaly-form" data-anomaly-form="${index}">
      <div class="source-line"><div>${tag(['业务异常','orange'])}</div>${readOnly?'':`<button class="text-link danger-text" id="delete-anomaly">删除异常项</button>${isEditing?'':'<button class="text-link" id="edit-anomaly">修改异常</button>'}`}</div>
      ${isEditing?editFields:readOnlyDetail}
    </div>`;
  }

  function bindClueDetail(source, draft, ss, anomaly, activeIndex) {
    document.getElementById('back-clues').addEventListener('click', () => navigate('clues'));
    bindPatrolActions(source, ss);
    window.AIPCMedia.attach({ root: document.querySelector('.analysis-video-panel'), state: ui.mediaState[source.id], bounds: lessonSceneBounds(ss), clock: second => lessonClock(ss,second), available: (camera,second) => cameraAvailable(ss,camera,second), onFailure: camera => { (ui.mediaFailures[ss.id] ||= {})[camera] = true; } });
    document.querySelectorAll('[data-seek-lesson]').forEach((el)=>el.addEventListener('click',()=>{const index=Number(el.dataset.seekLesson);ui.activeAnomaly[source.id]=index;ui.detailPlayback[source.id]=draft.anomalies[index]?.occurredSecond||0;renderApp();}));
    if(ui.analysisDrawer[source.id]) showAnalysisDrawer(source,getClueDraft(source.id),ss,ui.role==='region');
  }

  function bindPatrolActions(source, ss) {
    document.querySelector('[data-detail-action="remote-shout"]')?.addEventListener('click', () => showRemoteShoutDrawer(source, ss, ui.role === 'region'));
    document.querySelector('[data-detail-action="invite-review"]')?.addEventListener('click', () => showInviteReviewDrawer(source, ss, ui.role === 'region'));
    document.querySelector('[data-detail-action="text-review"]')?.addEventListener('click', () => showTextReviewDrawer(source, ss, ui.role === 'region'));
    document.querySelector('[data-detail-action="rubric-review"]')?.addEventListener('click', () => showRubricReviewDrawer(source, ss, ui.role === 'region'));
  }

  function showAnalysisDrawer(source, draft, ss, readOnly) {
    draft = readOnly ? clone(clue(source.id)) : getClueDraft(source.id);
    ui.analysisDrawer[source.id] = true;
    const visibleAnomalies = draft.anomalies.filter((a)=>!a.deleted && seed.metricSupported(a.typeId, ss));
    const requestedIndex = Math.min(ui.activeAnomaly[source.id] || 0, Math.max(0, draft.anomalies.length - 1));
    let activeIndex = requestedIndex;
    let anomaly = draft.anomalies[activeIndex];
    if (!anomaly || anomaly.deleted || !seed.metricSupported(anomaly.typeId, ss)) {
      anomaly = visibleAnomalies[0];
      activeIndex = anomaly ? draft.anomalies.indexOf(anomaly) : -1;
    }
    ui.activeAnomaly[source.id] = Math.max(0, activeIndex);
    const insight = lessonInsightData(source, draft, ss);
    const state = resultState(source, draft.anomalies);
    const list = Object.entries(db.categoryGroups).map(([groupId, group]) => {
      const groupAnomalies = visibleAnomalies.filter((item) => categoryMatches(type(item.typeId)?.category, groupId));
      const groupTypes = insight.enabledTypes.filter((item) => categoryMatches(item.category, groupId));
      const normalCount = groupTypes.filter((item) => insight.statusByType[item.id]?.state === 'normal').length;
      const groupState = groupAnomalies.length
        ? `${groupAnomalies.length} 项需关注`
        : `已完成 ${normalCount} 项 · 未发现异常`;
      const header = `<div class="finding-category-title"><strong>${escapeHtml(group.label)}</strong><span>${groupState}</span></div>`;
      if (!groupAnomalies.length) return `<div class="finding-category empty">${header}</div>`;
      const scenes = `<div class="finding-scene">${groupAnomalies.map((a)=>{
          const index=draft.anomalies.indexOf(a);
          return `<button class="finding-item ${index===activeIndex?'active':''}" data-anomaly-tab="${index}"><span class="finding-status ai"></span><span class="finding-main"><strong>${escapeHtml(type(a.typeId)?.label||'异常项')}</strong><small>${lessonClock(ss,a.occurredSecond)} · 分析结果</small></span></button>`;
        }).join('')}</div>`;
      return `<section class="finding-category">${header}${scenes}</section>`;
    }).join('');
    const emptyCopy = `<div class="empty-state analysis-drawer-empty"><div>本节课未发现异常</div>${readOnly?'<span class="muted">当前为区域只读视图</span>':''}</div>`;
    const batchActions = readOnly ? '' : `<div class="field" style="margin-top:16px"><label for="batch-edit-reason">修改原因（选填，最多 200 字）</label><textarea id="batch-edit-reason" class="control" maxlength="200" rows="3" placeholder="整次保存共用一个原因">${escapeHtml(draft._editReason || '')}</textarea></div><div class="form-actions"><button class="btn primary" id="save-all-result-changes">保存修改</button></div>`;
    const body = `${readOnly ? '<div class="read-only-banner">区域管理员只可查看，不可修改或删除异常项。</div>' : '<div class="read-only-banner">可连续修改多条异常后统一确认；删除异常项会立即二次确认。</div>'}<div class="analysis-drawer-toolbar"><span class="muted">本节课共 ${visibleAnomalies.length} 项异常 · 正常 ${insight.normalMetrics} 项${insight.unavailableMetrics?` · 分析异常 ${insight.unavailableMetrics} 项`:''}</span></div><div class="finding-list analysis-drawer-list">${list}</div>${anomaly ? anomalyForm(draft, anomaly, activeIndex, ss, [], readOnly) : emptyCopy}${batchActions}`;
    showDrawer(readOnly ? '查看分析结果' : '修正分析结果', body);
    enhanceSelects();
    bindAnalysisDrawer(source,draft,ss,anomaly,activeIndex,readOnly);
  }

  function bindAnalysisDrawer(source, draft, ss, anomaly, activeIndex, readOnly) {
    const refreshDrawer = () => showAnalysisDrawer(source, draft, ss, readOnly);
    portal.querySelectorAll('[data-anomaly-tab]').forEach((el)=>el.addEventListener('click',()=>{ui.activeAnomaly[source.id]=Number(el.dataset.anomalyTab);refreshDrawer();}));
    portal.querySelectorAll('[data-seek-evidence]').forEach((el)=>el.addEventListener('click',()=>{
      const targetIndex=Number(el.dataset.seekEvidence);
      const target=draft.anomalies[targetIndex];
      if (!target || !canReplayLesson(ss,target.occurredSecond)) return;
      requestLeave(()=>{ui.activeAnomaly[source.id]=targetIndex;ui.detailPlayback[source.id]=target.occurredSecond;ui.analysisDrawer[source.id]=false;renderApp();});
    }));
    if (readOnly) return;
    document.getElementById('batch-edit-reason')?.addEventListener('input',(event)=>{draft._editReason=event.target.value;});
    document.getElementById('save-all-result-changes')?.addEventListener('click',()=>{
      draft._editReason=document.getElementById('batch-edit-reason')?.value||'';
      saveAnalysisResult(source,draft,null,draft._editReason);
    });
    if(anomaly){
      document.querySelectorAll('.anomaly-input').forEach((el)=>{
        const capture=()=>{
          if(el.dataset.field==='occurredSecond'){
            draft._timeInputs[anomaly.id]=el.value;
            anomaly.occurredSecond=clockToLessonSecond(ss,el.value);
          } else {
            anomaly.typeId=el.value;
            anomaly.category=type(el.value)?.category;
          }
          delete draft._validationError;
          portal.querySelector('#anomaly-field-error')?.remove();
          portal.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
          const activeTitle = portal.querySelector('.finding-item.active strong');
          const activeTime = portal.querySelector('.finding-item.active small');
          if (activeTitle) activeTitle.textContent = type(anomaly.typeId)?.label || '异常项';
          if (activeTime) activeTime.textContent = `${Number.isFinite(anomaly.occurredSecond) ? lessonClock(ss, anomaly.occurredSecond) : '时间待校验'} · 分析结果`;
        };
        if(el.dataset.field==='occurredSecond')el.addEventListener('input',capture);
        el.addEventListener('change',capture);
      });
      const editBtn=document.getElementById('edit-anomaly');
      if(editBtn)editBtn.addEventListener('click',()=>{ui.anomalyEditor[`${draft.id}:${anomaly.id}`]=true;refreshDrawer();});
      const deleteBtn=document.getElementById('delete-anomaly');
      if(deleteBtn)deleteBtn.addEventListener('click',()=>{
        showModal({title:'删除异常项',body:'<div class="warning-box">确认后，此异常项立即从当前结果中删除。其他未保存修改继续保留。</div>',confirmText:'确认删除',confirmClass:'danger',onCancel:refreshDrawer,onConfirm:()=>saveAnalysisResult(source,draft,anomaly)});
      });
    }
  }

  function lessonReview(source) {
    if (!source.lessonReview) source.lessonReview = { tags: [], comment: '', rubric: {}, updatedAt: '', updatedBy: '' };
    if (!Array.isArray(source.lessonReview.tags)) source.lessonReview.tags=[];
    if (typeof source.lessonReview.comment !== 'string') source.lessonReview.comment='';
    if (!source.lessonReview.rubric) source.lessonReview.rubric={};
    return source.lessonReview;
  }

  function showRemoteShoutDrawer(source, ss, readOnly) {
    const shout = source.remoteShout || { target: 'teacher', message: '', sentAt: '' };
    const body = `${readOnly ? '<div class="read-only-banner">区域管理员仅可查看喊话记录，不能发起远程喊话。</div>' : '<div class="read-only-banner">演示模式：发送后记录一次课堂远程喊话，不接入真实音频或广播设备。</div>'}<div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)} · ${fmtDate(ss.startAt)}</div><div class="form-grid"><div class="field"><label for="shout-target">喊话目标</label><select id="shout-target" class="control" ${readOnly?'disabled':''}>${option('teacher','教师全景',shout.target)}${option('students','学生全景',shout.target)}</select></div><div class="field wide"><label for="shout-message">喊话内容</label><textarea id="shout-message" class="control" maxlength="120" rows="4" placeholder="请输入需要传达给课堂的内容" ${readOnly?'disabled':''}>${escapeHtml(shout.message || '')}</textarea></div></div>${shout.sentAt ? `<div class="muted" style="margin-top:12px">最近一次：${escapeHtml(shout.message)} · ${fmtDate(shout.sentAt)}</div>` : ''}${readOnly?'':'<div class="drawer-actions"><button class="btn primary" id="send-remote-shout">发送喊话</button></div>'}`;
    showDrawer('远程喊话', body);
    if (readOnly) return;
    portal.querySelector('#send-remote-shout').addEventListener('click', () => {
      const message = portal.querySelector('#shout-message').value.trim();
      if (!message) { toast('请输入喊话内容', 'warning'); return; }
      source.remoteShout = { target: portal.querySelector('#shout-target').value, message, sentAt: seed.DEMO_NOW };
      saveDB(); closePortal(); toast('远程喊话已发送（演示）');
    });
  }

  function showInviteReviewDrawer(source, ss, readOnly) {
    const invite = source.reviewInvite || { reviewer: '', deadline: '', note: '', invitedAt: '' };
    const reviewers = db.people.filter((item) => item.role === '校级管理员' || item.role === '区域管理员');
    const body = `${readOnly ? '<div class="read-only-banner">区域管理员仅可查看点评邀请记录。</div>' : '<div class="read-only-banner">邀请后，点评人将在演示环境收到待点评记录。</div>'}<div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)} · ${fmtDate(ss.startAt)}</div><div class="form-grid"><div class="field"><label for="review-invite-person">邀请点评人</label><select id="review-invite-person" class="control" ${readOnly?'disabled':''}>${option('','请选择点评人',invite.reviewer)}${reviewers.map((item)=>option(item.id,item.name,invite.reviewer)).join('')}</select></div><div class="field"><label for="review-invite-deadline">完成期限</label><input id="review-invite-deadline" class="control" type="date" value="${escapeHtml(invite.deadline || '')}" ${readOnly?'disabled':''}/></div><div class="field wide"><label for="review-invite-note">邀请说明（选填）</label><textarea id="review-invite-note" class="control" rows="3" maxlength="200" ${readOnly?'disabled':''} placeholder="说明希望重点关注的内容">${escapeHtml(invite.note || '')}</textarea></div></div>${invite.invitedAt ? `<div class="muted" style="margin-top:12px">已发送邀请 · ${escapeHtml(invite.invitedAt)}</div>` : ''}${readOnly?'':'<div class="drawer-actions"><button class="btn primary" id="send-review-invite">发送邀请</button></div>'}`;
    showDrawer('邀请点评', body);
    if (readOnly) return;
    portal.querySelector('#send-review-invite').addEventListener('click', () => {
      const reviewer = portal.querySelector('#review-invite-person').value;
      if (!reviewer) { toast('请选择点评人', 'warning'); return; }
      source.reviewInvite = { reviewer, deadline: portal.querySelector('#review-invite-deadline').value, note: portal.querySelector('#review-invite-note').value.trim(), invitedAt: seed.DEMO_NOW, status: 'pending' };
      saveDB(); closePortal(); toast('点评邀请已发送');
    });
  }

  function showTextReviewDrawer(source, ss, readOnly) {
    const review=lessonReview(source);
    const reviewTags=['目标明确','环节流畅','突出重点','教态亲切','师生互动','学生参与','课堂秩序良好','建议关注个别学生'];
    if (readOnly) {
      const saved = Boolean(review.comment || review.tags.length);
      const body = `<div class="read-only-banner">区域管理员仅可查看校级管理员已保存的点评。</div><div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)} · ${fmtDate(ss.startAt)}</div>${saved ? `<section class="review-section"><div class="field-label">评价标签</div><div class="review-tag-list">${review.tags.map((label)=>`<span class="review-tag selected">${escapeHtml(label)}</span>`).join('') || '<span class="muted">未设置标签</span>'}</div></section><section class="review-section"><div class="field-label">文字点评</div><div class="anomaly-reading-detail">${escapeHtml(review.comment || '未填写文字点评')}</div></section><div class="muted">${review.updatedBy ? `由 ${escapeHtml(review.updatedBy)} 于 ${fmtDate(review.updatedAt)} 保存` : ''}</div>` : '<div class="empty-state"><div>暂无已保存点评</div></div>'}`;
      showDrawer('查看文字点评',body);
      return;
    }
    const body=`<div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)} · ${fmtDate(ss.startAt)}</div><section class="review-section"><div class="field-label">评价标签</div><div class="review-tag-list">${reviewTags.map((label)=>`<button class="review-tag ${review.tags.includes(label)?'selected':''}" data-review-tag="${escapeHtml(label)}">${escapeHtml(label)}</button>`).join('')}</div></section><section class="review-section"><div class="review-text-head"><label class="field-label" for="text-review-content">文字点评</label><span id="review-char-count">${review.comment.length}/1000</span></div><textarea id="text-review-content" class="control review-textarea" maxlength="1000" placeholder="记录本节课的观察与建议">${escapeHtml(review.comment)}</textarea></section><div class="drawer-actions review-save-actions"><button class="btn primary" id="save-text-review">保存点评</button></div>`;
    showDrawer('文字点评',body);
    const textarea=portal.querySelector('#text-review-content'); const counter=portal.querySelector('#review-char-count');
    textarea.addEventListener('input',()=>{counter.textContent=`${textarea.value.length}/1000`;});
    portal.querySelectorAll('[data-review-tag]').forEach((el)=>el.addEventListener('click',()=>{const label=el.dataset.reviewTag;review.tags=review.tags.includes(label)?review.tags.filter((item)=>item!==label):[...review.tags,label];el.classList.toggle('selected',review.tags.includes(label));}));
    portal.querySelector('#save-text-review').addEventListener('click',()=>{if(ui.role==='region'){toast('区域管理员仅可查看点评','warning');return;}const comment=textarea.value.trim();if(!comment&&!review.tags.length){toast('请填写文字点评或选择评价标签','warning');return;}review.comment=comment;review.updatedAt=seed.DEMO_NOW;review.updatedBy=currentUser()?.name||'校级管理员';saveDB();renderApp();toast('文字点评已保存');});
  }

  function showParticipationDrawer(source, ss) {
    const insight = lessonInsightData(source, getClueDraft(source.id), ss);
    const status = insight.statusByType.student_participation || { state: 'normal' };
    const values = insight.participationValues;
    const peak = Math.max(...values);
    const low = Math.min(...values);
    const trend = values[values.length - 1] > values[0] ? '整体上升' : values[values.length - 1] < values[0] ? '整体下降' : '整体平稳';
    const result = status.state === 'normal'
      ? `<div class="participation-detail-heading"><div><span>学生参与度</span><strong>正常 · ${insight.participation}%</strong></div><span class="tag green">处于学校设定正常范围</span></div><div class="participation-chart-large">${participationTrendChart(values)}<div class="participation-axis"><span>开始</span><span>20 分钟</span><span>结束</span></div></div><div class="participation-detail-metrics"><div><span>课堂峰值</span><strong>${peak}%</strong></div><div><span>课堂低点</span><strong>${low}%</strong></div><div><span>变化趋势</span><strong>${trend}</strong></div></div><p class="muted">按学生画面识别的抬头率统计。本节课已完成分析，未触发“学生参与度低”异常。</p>`
      : status.state === 'issue'
        ? `<div class="participation-detail-heading"><div><span>学生参与度</span><strong>需关注</strong></div><span class="tag orange">已触发异常规则</span></div><p class="muted">本节课已命中“学生参与度低”规则，可在分析详情的关键异常片段回看对应时段。</p>`
        : '';
    const body = `<div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${fmtDate(ss.startAt)} · ${escapeHtml(ss.subject)}</div><section class="participation-detail">${result}</section>`;
    showDrawer('学生参与度变化', body);
  }

  function normalMetricObservation(item, source, ss, insight) {
    const expected = Number(klass(ss.classId)?.expected || 0);
    const duration = Number(ss.duration || 40);
    const values = {
      teacher_absent: '迟到 0 次 · 早退 0 次',
      teacher_phone: '使用手机 0 次 · 打电话 0 次 · 抽烟 0 次',
      teacher_misconduct: '疑似体罚 0 次 · 疑似语言暴力 0 次',
      teacher_schedule: '提前到位 0 分钟 · 拖堂 0 分钟',
      teacher_attire: '3 分裤 0 次 · 5 分裤 0 次',
      teacher_sitting: `累计就坐 ${Math.round(duration * 0.45)} 分钟 · 累计站立 ${Math.round(duration * 0.55)} 分钟`,
      teacher_mandarin: '非普通话占比 0% · 连续非普通话 0 分钟',
      teacher_frequent_exit: '出入教室 0 次',
      student_discipline: '交头接耳 0 次 · 随意走动 0 次',
      class_count: `实到 ${expected} 人 · 应到 ${expected} 人`,
      student_participation: `平均抬头率 ${insight.participation ?? 79}% · 峰值 ${Math.max(...(insight.participationValues || [79]))}% · 谷值 ${Math.min(...(insight.participationValues || [79]))}%`,
      student_phone: '使用手机 0 次 · 单次持续 0 秒',
      student_desk: '趴桌 0 人 · 连续趴桌 0 分钟',
      student_eating: '涉及人数 0 人 · 行为次数 0 次',
      fighting: '涉及人数 0 人 · 行为持续 0 秒',
      chasing: '涉及人数 0 人 · 行为持续 0 秒'
    };
    return values[item.id] || (item.criteria || []).map((criterion) => `${criterion.label} 0${criterion.unit || ''}`).join(' · ');
  }

  function showBehaviorInsightDrawer(source, draft, ss, groupId) {
    const group = db.categoryGroups[groupId];
    if (!group) return;
    const insight = lessonInsightData(source, draft, ss);
    const groupTypes = insight.enabledTypes.filter((item) => categoryMatches(item.category, groupId));
    const groupIssues = insight.visible.filter((item) => categoryMatches(type(item.typeId)?.category, groupId));
    const issueTypeIds = unique(groupIssues.map((item) => item.typeId));
    const normalCount = groupTypes.filter((item) => insight.statusByType[item.id]?.state === 'normal').length;
    const priority = { issue:0, unavailable:1, normal:2 };
    const rows = [...groupTypes].sort((a,b) => priority[insight.statusByType[a.id]?.state] - priority[insight.statusByType[b.id]?.state]).map((item) => {
        const occurrences = groupIssues.filter((issue) => issue.typeId === item.id);
        const isIssue = occurrences.length > 0;
        const metricStatus = insight.statusByType[item.id] || { state: 'normal' };
        const isUnavailable = metricStatus.state === 'unavailable';
        const meta = isIssue && occurrences.some(issue => !issue.corrected) ? ruleCriteriaSummary(item, insight.ruleSnapshot) : '';
        const result = isIssue
          ? `<div class="metric-insight-result issue-result"><span>发现 ${occurrences.length} 项</span>${occurrences.map((issue) => `<button data-portrait-seek="${draft.anomalies.indexOf(issue)}" ${canReplayLesson(ss,issue.occurredSecond)?'':'disabled'}>${lessonClock(ss,issue.occurredSecond)} 回看</button>`).join('')}</div>`
          : isUnavailable
            ? `<div class="metric-insight-result unavailable-result"><span>分析异常</span><small>${escapeHtml(metricStatus.reason || item.unavailablePolicy || '分析所需数据不足')}</small></div>`
            : `<div class="metric-insight-result normal-result"><span>正常</span><small class="normal-observation-value">${escapeHtml(normalMetricObservation(item, source, ss, insight))}</small></div>`;
        return `<article class="metric-insight-row ${isIssue ? 'has-issue' : isUnavailable ? 'is-unavailable' : 'is-normal'}"><div class="metric-insight-main"><strong>${escapeHtml(item.label)}</strong>${meta ? `<span>${escapeHtml(meta)}</span>` : ''}</div><div class="metric-insight-status">${isIssue ? tag(['需关注', 'orange']) : isUnavailable ? tag(['分析异常', 'gray']) : tag(['正常', 'green'])}</div>${result}</article>`;
      }).join('');
    const unavailableCount = groupTypes.filter((item) => insight.statusByType[item.id]?.state === 'unavailable').length;
    const body = `<div class="behavior-insight-summary${unavailableCount ? ' has-unavailable' : ''}"><div><span>需关注</span><strong>${groupIssues.length} 项异常</strong></div><div><span>正常</span><strong>${normalCount} 项指标</strong></div>${unavailableCount ? `<div><span>分析异常</span><strong>${unavailableCount} 项指标</strong></div>` : ''}</div><div class="metric-insight-list">${rows}</div><div class="drawer-actions"><button class="btn" id="open-group-management">查看异常项</button></div>`;
    showDrawer(`${group.label}分析`, body);
    portal.querySelectorAll('[data-portrait-seek]').forEach((el) => el.addEventListener('click', () => {
      const index = Number(el.dataset.portraitSeek);
      ui.activeAnomaly[source.id] = index;
      ui.detailPlayback[source.id] = draft.anomalies[index]?.occurredSecond || 0;
      portal.innerHTML = '';
      renderApp();
    }));
    portal.querySelector('#open-group-management')?.addEventListener('click', () => {
      portal.innerHTML = '';
      ui.analysisDrawer[source.id] = true;
      showAnalysisDrawer(source, draft, ss, ui.role==='region');
    });
  }

  function showRubricReviewDrawer(source, ss, readOnly) {
    const review=lessonReview(source);
    const rubricItems=[
      {id:'objective',label:'教学目标',desc:'目标明确，任务与教学内容一致'},
      {id:'organization',label:'课堂组织',desc:'节奏适宜，环节衔接自然'},
      {id:'interaction',label:'师生互动',desc:'提问、回应与反馈有效'},
      {id:'engagement',label:'学生参与',desc:'学生专注并积极参与课堂'},
      {id:'achievement',label:'学习达成',desc:'学生能够理解并完成学习任务'}
    ];
    const options=[['','请选择'],['5','优秀（5分）'],['4','良好（4分）'],['3','合格（3分）'],['2','待改进（2分）'],['1','需重点关注（1分）']];
    const optionLabel=(value)=>options.find((item)=>item[0]===String(value||''))?.[1]||'未评价';
    const body=`${readOnly?'<div class="read-only-banner">区域管理员仅可查看校级管理员已保存的评价结果。</div>':''}<div class="review-context">${escapeHtml(klass(ss.classId).name)} · ${escapeHtml(person(ss.teacherId).name)} · ${fmtDate(ss.startAt)}</div><div class="rubric-list">${rubricItems.map((item)=>`<div class="rubric-row"><div class="rubric-info"><strong>${item.label}</strong><small>${item.desc}</small></div>${readOnly?`<strong>${escapeHtml(optionLabel(review.rubric[item.id]))}</strong>`:`<select class="control rubric-input" data-rubric-key="${item.id}">${options.map(([value,label])=>option(value,label,review.rubric[item.id]||'')).join('')}</select>`}</div>`).join('')}</div>${readOnly?`<div class="muted">${review.updatedBy?`由 ${escapeHtml(review.updatedBy)} 于 ${fmtDate(review.updatedAt)} 保存`:'暂无保存记录'}</div>`:'<div class="drawer-actions review-save-actions"><button class="btn primary" id="save-rubric-review">保存评价</button></div>'}`;
    showDrawer(readOnly?'查看课堂评价':'课堂评价表',body);
    if(readOnly)return;
    enhanceSelects();
    portal.querySelector('#save-rubric-review').addEventListener('click',()=>{if(ui.role==='region'){toast('区域管理员仅可查看评价','warning');return;}portal.querySelectorAll('.rubric-input').forEach((el)=>{review.rubric[el.dataset.rubricKey]=el.value;});review.updatedAt=seed.DEMO_NOW;review.updatedBy=currentUser()?.name||'校级管理员';saveDB();renderApp();toast('课堂评价已保存');});
  }

  function validateResultDraft(source, draft, reason = '') {
    const ss = session(source.sessionId);
    const snapshot = ruleSnapshotForSession(ss.id);
    if (reason.length > 200) return { field: 'reason', message: '修改原因最多 200 字' };
    for (const item of draft.anomalies.filter((entry) => !entry.deleted)) {
      const baseline = draft._baseAnomalies?.find((entry) => entry.id === item.id) || source.anomalies.find((entry) => entry.id === item.id);
      const selected = type(item.typeId);
      if (!baseline || !selected || snapshot.enabledTypes?.[item.typeId] !== true || categoryGroupId(type(baseline.typeId)?.category) !== categoryGroupId(selected.category)) return { id: item.id, field: 'typeId', message: '请选择原一级分类内、本课堂规则已启用的指标' };
      if (!Number.isInteger(item.occurredSecond) || !occurrenceMatchesScene(item.typeId, item.occurredSecond, ss)) return { id: item.id, field: 'occurredSecond', message: `${selected.label}的发生时间须为有效分析时段内的 HH:mm:ss` };
      const isTeacher = selected.category === 'teacher';
      if ((isTeacher && (item.teacherId !== ss.teacherId || item.classId)) || (!isTeacher && (item.classId !== ss.classId || item.teacherId))) return { id: item.id, field: 'object', message: '问题对象必须为本课堂教师或整个班级' };
    }
    return null;
  }

  function correctedResultItem(item, baseline, ss) {
    const next = clone(item);
    const changed = !baseline || JSON.stringify(resultEditFields([item])) !== JSON.stringify(resultEditFields([baseline]));
    if (!changed) return next;
    // 原 AI 观测与证据留在后台基线/审计；当前修正结果不借用原识别依据。
    Object.keys(next).filter((key) => /^(evidence|rationale|confidence|observ|actual|threshold|matched|criterion|recognition)/i.test(key)).forEach((key) => delete next[key]);
    const isTeacher = type(next.typeId)?.category === 'teacher';
    Object.assign(next, { category: type(next.typeId)?.category, objectKind: isTeacher ? 'teacher' : 'class', teacherId: isTeacher ? ss.teacherId : null, classId: isTeacher ? null : ss.classId, position: isTeacher ? '' : '整个班级', corrected: true, recipients: [] });
    return next;
  }

  function saveAnalysisResult(source,draft,anomaly,message) {
    const current = clue(source.id);
    const ss = session(current?.sessionId);
    if (!current || ui.role !== 'school' || ss?.schoolId !== ui.schoolId) { toast('当前身份不可修改此课堂结果','warning'); return false; }
    const deleting = Boolean(anomaly);
    const savedTarget = deleting ? current.anomalies.find((item) => item.id === anomaly.id && !item.deleted) : null;
    if (deleting && !savedTarget) return false;
    if (!deleting && !hasClueChanges(draft)) return false;
    const reason = deleting ? '' : String(message ?? draft._editReason ?? '').trim();
    if (!deleting) {
      const invalid = validateResultDraft(current, draft, reason);
      if (invalid) {
        draft._validationError = invalid;
        if (invalid.id) { ui.activeAnomaly[current.id] = draft.anomalies.findIndex((item) => item.id === invalid.id); ui.anomalyEditor[`${draft.id}:${invalid.id}`] = true; }
        showAnalysisDrawer(current,draft,ss,false);
        focusPortal(invalid.field === 'reason' ? '#batch-edit-reason' : `[data-field="${invalid.field}"]`);
        toast(invalid.message,'error');
        return false;
      }
    }
    const beforeSnapshot = clone(current);
    const before = resultState(current,current.anomalies);
    if (deleting) current.anomalies = current.anomalies.map((item) => item.id === savedTarget.id ? { ...item, deleted: true, result: 'deleted', recipients: [] } : item);
    else current.anomalies = draft.anomalies.map((item) => correctedResultItem(item, current.anomalies.find((original) => original.id === item.id), ss));
    current.revision = Number(current.revision || 0) + 1;
    current.lastUpdatedAt = new Date().toISOString();
    current.lastUpdatedBy = currentUser()?.name || '校级管理员';
    const after = updateCurrentResult(current);
    current.history = current.history || [];
    current.history.push({ version:current.revision, author:current.lastUpdatedBy, at:current.lastUpdatedAt, summary:deleting?'删除异常项':'修改异常', reason, before:clone(beforeSnapshot.anomalies), snapshot:clone(current.anomalies), diff:`${before.issueCount} 项 → ${after.issueCount} 项` });
    try {
      if (saveDB() === false) throw new Error('persist failed');
    } catch (_) {
      Object.keys(current).forEach((key) => delete current[key]);
      Object.assign(current,beforeSnapshot);
      syncFormalIssues();
      showAnalysisDrawer(current,draft,ss,false);
      toast('保存失败，修改仍保留。请检查浏览器存储后重试。','error');
      return false;
    }
    if (deleting) {
      const removed = current.anomalies.find((item) => item.id === savedTarget.id);
      draft.anomalies = draft.anomalies.map((item) => item.id === removed.id ? clone(removed) : item);
      draft._baseAnomalies = (draft._baseAnomalies || resultEditFields(beforeSnapshot.anomalies)).map((item) => item.id === removed.id ? resultEditFields([removed])[0] : item);
      draft._baseRevision = current.revision;
      delete draft._timeInputs?.[removed.id];
      delete ui.anomalyEditor[`${draft.id}:${removed.id}`];
      delete draft._validationError;
    } else {
      clearClueDraft(current.id);
      getClueDraft(current.id);
    }
    toast(deleting?'删除成功':'修改成功');
    renderApp();
    return true;
  }

  function taskListPage() {
    const f=ui.taskFilters;
    const schoolIds=ui.role==='school'?[ui.schoolId]:(f.schoolId!=='all'?[f.schoolId]:db.schools.map((s)=>s.id));
    let items=db.tasks.filter((t)=>schoolIds.includes(session(t.sessionId).schoolId));
    items=items.filter((t)=>{
      const ss=session(t.sessionId);
      return (f.roomId==='all'||ss.roomId===f.roomId)&&(f.status==='all'||t.status===f.status);
    }).sort((a,b)=>new Date(session(b.sessionId).startAt)-new Date(session(a.sessionId).startAt));
    const total=items.length; const pages=Math.max(1,Math.ceil(total/ui.taskPageSize)); if(ui.taskPage>pages)ui.taskPage=pages;
    const pageItems=items.slice((ui.taskPage-1)*ui.taskPageSize,ui.taskPage*ui.taskPageSize);
    const availableRooms=db.rooms.filter((r)=>schoolIds.includes(r.schoolId));
    const html=`<section class="page-body"><div class="page-header"><div><h1 class="page-title">分析任务</h1></div></div>
      <div class="filter-bar">${ui.role==='region'?`<select class="control task-filter" data-key="schoolId">${option('all','全部学校',f.schoolId)}${db.schools.map((s)=>option(s.id,s.name,f.schoolId)).join('')}</select>`:''}<select class="control task-filter" data-key="roomId">${option('all','全部教室',f.roomId)}${availableRooms.map((r)=>option(r.id,r.name,f.roomId)).join('')}</select><select class="control task-filter" data-key="status">${option('all','全部任务状态',f.status)}${Object.entries(db.statusLabels).map(([id,label])=>option(id,label,f.status)).join('')}</select><button class="btn" id="task-reset">重置</button></div>
      ${pageItems.length?`<div class="table-wrap"><table><thead><tr><th>课堂时间</th><th>${ui.role==='region'?'学校/教室':'教室'}</th><th>教师/班级</th><th>视频</th><th>任务状态</th><th>疑似线索</th><th>失败摘要</th><th>操作</th></tr></thead><tbody>${pageItems.map((t)=>taskRow(t)).join('')}</tbody></table></div>`:'<div class="card empty-state"><div class="empty-icon">□</div><div>当前筛选条件下暂无分析任务</div></div>'}
      <div class="pagination"><span class="result-count">共 ${total} 条</span><button class="page-btn" aria-label="上一页" title="上一页" data-task-page="${ui.taskPage-1}" ${ui.taskPage===1?'disabled':''}>‹</button>${Array.from({length:pages},(_,i)=>`<button class="page-btn ${ui.taskPage===i+1?'active':''}" aria-label="第 ${i+1} 页" ${ui.taskPage===i+1?'aria-current="page"':''} data-task-page="${i+1}">${i+1}</button>`).join('')}<button class="page-btn" aria-label="下一页" title="下一页" data-task-page="${ui.taskPage+1}" ${ui.taskPage===pages?'disabled':''}>›</button></div>
    </section>`;
    return {html,setup:()=>{
      document.querySelectorAll('.task-filter').forEach((el)=>el.addEventListener('change',()=>{ui.taskFilters[el.dataset.key]=el.value;ui.taskPage=1;if(el.dataset.key==='schoolId')ui.taskFilters.roomId='all';renderApp();}));
      document.getElementById('task-reset').addEventListener('click',()=>{ui.taskFilters={schoolId:'all',roomId:'all',status:'all'};ui.taskPage=1;renderApp();});
      document.querySelectorAll('[data-task-detail]').forEach((el)=>el.addEventListener('click',()=>showTaskDetail(task(el.dataset.taskDetail))));
      document.querySelectorAll('[data-task-page]').forEach((el)=>el.addEventListener('click',()=>{const p=Number(el.dataset.taskPage);if(p>=1&&p<=pages){ui.taskPage=p;renderApp();}}));
    }};
  }

  function taskRow(t) {
    const ss=session(t.sessionId); const related=db.clues.filter((c)=>c.taskId===t.id); const failure=t.failures[0]?.reason||'—';
    const schoolRoom=ui.role==='region'?`${school(ss.schoolId).name} / ${room(ss.roomId).name}`:room(ss.roomId).name;
    return `<tr><td title="${fmtDate(ss.startAt)}">${fmtDate(ss.startAt)}</td><td title="${escapeHtml(schoolRoom)}">${escapeHtml(schoolRoom)}</td><td title="${escapeHtml(`${person(ss.teacherId).name} / ${klass(ss.classId).name}`)}">${escapeHtml(`${person(ss.teacherId).name} / ${klass(ss.classId).name}`)}</td><td>${t.videoStatus==='deleted'?tag(['已删除','red']):t.videoStatus==='waiting'?tag(['等待视频','gray']):tag(['视频已到达','green'])}</td><td title="${escapeHtml(t.failures.map((x)=>x.reason).join('；'))}">${tag(taskStatusMeta[t.status])}</td><td>${related.length} 条</td><td title="${escapeHtml(failure)}">${escapeHtml(failure)}</td><td><button class="text-link" data-task-detail="${t.id}">查看详情</button></td></tr>`;
  }

  function showTaskDetail(t) {
    const ss=session(t.sessionId); const related=db.clues.filter((c)=>c.taskId===t.id);
    const resultTypes=db.anomalyTypes.map((tp)=>{
      const failed=t.failures.find((f)=>f.typeId===tp.id||f.typeId==='all');
      return `<div class="result-block ${failed?'error':''}"><div style="display:flex;justify-content:space-between"><strong>${escapeHtml(tp.label)}</strong>${failed?tag(['分析失败','red']):tag([related.some((c)=>c.anomalies.some((a)=>a.typeId===tp.id))?'发现线索':'无异常',related.some((c)=>c.anomalies.some((a)=>a.typeId===tp.id))?'orange':'green'])}</div>${failed?`<div class="danger-text" style="margin-top:6px">${escapeHtml(failed.reason)}</div>`:'<div class="muted" style="margin-top:6px">已按本次规则快照完成分析</div>'}</div>`;
    }).join('');
    const body=`<dl class="detail-list">${ui.role==='region'?`<dt>学校</dt><dd>${escapeHtml(school(ss.schoolId).name)}</dd>`:''}<dt>课堂</dt><dd>${fmtDate(ss.startAt)} · ${escapeHtml(ss.subject)}</dd><dt>教师 / 班级</dt><dd>${escapeHtml(person(ss.teacherId).name)} / ${escapeHtml(klass(ss.classId).name)}</dd><dt>教室</dt><dd>${escapeHtml(room(ss.roomId).name)}</dd><dt>视频状态</dt><dd>${t.videoStatus==='deleted'?'视频已删除':t.videoStatus==='waiting'?'等待视频':'视频已到达'}</dd><dt>任务状态</dt><dd>${tag(taskStatusMeta[t.status])}</dd><dt>规则快照</dt><dd>${escapeHtml(t.ruleSnapshot.version)} · ${fmtDate(t.ruleSnapshot.capturedAt)}</dd></dl><h3 style="margin-top:24px;color:var(--title)">异常类型分析结果</h3>${resultTypes}${related.length?`<button class="btn primary" id="drawer-view-clue" style="margin-top:16px">查看分析结果（${related.length}）</button>`:''}<div class="muted" style="margin-top:12px">当前不支持自动重试或手动重新分析。</div>`;
    showDrawer('分析任务详情',body);
    const view=portal.querySelector('#drawer-view-clue'); if(view)view.addEventListener('click',()=>{portal.innerHTML='';navigate(`clues/${related[0].id}`);});
  }

  function defaultRecipientLabel(value) {
    if (value === 'role:teacher') return '任课教师';
    if (value === 'role:homeroom') return '班主任';
    if (value === 'role:principal') return '校长/副校长';
    if (value === 'role:director') return '教导主任';
    if (value === 'role:research_lead') return '教研组长';
    return value;
  }

  function showDefaultNotifyEditor(kind, schoolId, draft) {
    const title = kind === 'notifyTeacher' ? '教师课堂行为默认通知' : '学生行为默认通知';
    const options = kind === 'notifyTeacher'
      ? [
          { id:'role:teacher', label:'任课教师', desc:'按课堂自动匹配' },
          { id:'role:principal', label:'校长/副校长', desc:'按学校岗位匹配' },
          { id:'role:director', label:'教导主任', desc:'按学校岗位匹配' },
          { id:'role:research_lead', label:'教研组长', desc:'按学校岗位匹配' }
        ]
      : [
          { id:'role:homeroom', label:'班主任', desc:'按班级自动匹配' },
          { id:'role:principal', label:'校长/副校长', desc:'按学校岗位匹配' },
          { id:'role:director', label:'教导主任', desc:'按学校岗位匹配' },
          { id:'role:research_lead', label:'教研组长', desc:'按学校岗位匹配' }
        ];
    const selected = draft[kind] || [];
    const body = `<div class="notify-editor-note">选择默认接收角色。系统将在课堂分析结果生成后，按课堂归属和学校岗位匹配具体接收人；管理员仍可在调整分析结果时单独设置接收人。</div><div class="notify-editor-list">${options.map((item)=>`<label><input type="checkbox" class="default-notify-input" value="${item.id}" ${selected.includes(item.id)?'checked':''}/> <span>${escapeHtml(item.label)}</span><small>${escapeHtml(item.desc)}</small></label>`).join('')}</div><div class="drawer-actions"><button class="btn primary" id="save-default-notify">保存</button></div>`;
    showDrawer(title, body);
    portal.querySelector('#save-default-notify').addEventListener('click', () => {
      draft[kind] = Array.from(portal.querySelectorAll('.default-notify-input:checked')).map((item) => item.value);
      portal.innerHTML = '';
      renderApp();
      toast('默认通知角色已更新，请保存巡课规则');
    });
  }

  function ruleValueError(raw, { min = 0, max = 9999, step = 1, unit = '' } = {}) {
    if (raw == null || String(raw).trim() === '') return '请填写数值';
    const value = Number(raw);
    if (!Number.isFinite(value)) return '请输入有效数值';
    if (value < min || value > max) return `请输入 ${min}–${max}${unit}之间的数值`;
    if (step === 1 && !Number.isInteger(value)) return '请输入整数';
    const steps = (value - min) / step;
    if (step > 0 && Math.abs(steps - Math.round(steps)) > 1e-8) return `请以 ${min}${unit}为起点，按 ${step}${unit}步长设置`;
    return '';
  }

  function ruleWindowError(raw) { return ruleValueError(raw, { min: 5, max: 20, step: 1, unit: '分钟' }); }

  function setRuleInputError(input, message, errorElement) {
    if (!input) return;
    input.classList.toggle('is-invalid', Boolean(message));
    input.setAttribute('aria-invalid', String(Boolean(message)));
    if (errorElement) { errorElement.textContent = message; errorElement.hidden = !message; }
  }

  function ruleObservationWindow(anomalyType, rule) {
    if (anomalyType.scene === 'break' || anomalyType.category === 'student_break') {
      return `课前 ${rule.preClassMinutes ?? 10} 分钟与课后 ${rule.postClassMinutes ?? 10} 分钟；有相邻课堂时截断到真实课间，不侵入相邻课堂`;
    }
    if (anomalyType.id === 'teacher_absent') return '课表开始至结束时间，按上课与下课边界判断迟到、早退';
    return anomalyType.observationWindow || '课表开始至结束时间';
  }

  function ruleDraftErrors(draft) {
    const errors = [];
    ['preClassMinutes', 'postClassMinutes'].forEach((key) => {
      const message = ruleWindowError(draft[key] ?? 10);
      if (message) errors.push({ key, message });
    });
    db.anomalyTypes.forEach((anomalyType) => {
      const values = ruleCriteriaValues(anomalyType, draft);
      (anomalyType.criteria || []).forEach((criterion) => {
        const message = ruleValueError(values[criterion.id], criterion);
        if (message) errors.push({ typeId: anomalyType.id, criterionId: criterion.id, message });
      });
    });
    return errors;
  }

  function showRuleCriteriaEditor(typeId, schoolId, draft, readOnly) {
    const anomalyType = type(typeId);
    if (!anomalyType) return;
    const values = ruleCriteriaValues(anomalyType, draft);
    const criteria = anomalyType.criteria || [];
    const profile = `<section class="metric-profile-card"><h3>指标定义与适用前提</h3><dl><dt>适用场景</dt><dd>${escapeHtml(anomalyType.applicableScene || anomalyScene(anomalyType.id))}</dd><dt>分析来源</dt><dd>${escapeHtml(anomalyType.signalSource || '课堂音视频')}</dd><dt>观测窗口</dt><dd>${escapeHtml(ruleObservationWindow(anomalyType, draft))}</dd><dt>聚合方式</dt><dd>${escapeHtml(anomalyType.aggregation || '按学校规则汇总')}</dd><dt>分析异常条件</dt><dd>${escapeHtml(anomalyType.unavailablePolicy || '分析所需数据不足时不输出结论')}</dd><dt>证据要求</dt><dd>${escapeHtml(anomalyType.evidenceRequirement || '保留必要时间点和来源片段')}</dd><dt>可信度规则</dt><dd>${escapeHtml(anomalyType.confidencePolicy || '达到算法门槛后再与规则比较')}</dd></dl>${anomalyType.governanceNote ? `<div class="metric-governance-note"><strong>使用注意</strong><span>${escapeHtml(anomalyType.governanceNote)}</span></div>` : ''}</section>`;
    const body = `<div class="rule-criteria-intro"><strong>${escapeHtml(anomalyType.label)}</strong><span>${escapeHtml(anomalyType.ruleLabel)}</span><small>每个观测条件独立判断，任一条件达到设定值即生成对应异常项。</small></div>${profile}<div class="rule-criteria-editor-list">${criteria.map((criterion) => `<div class="rule-criterion-card"><div class="rule-criterion-copy"><strong id="criterion-label-${criterion.id}">${escapeHtml(criterion.label)}</strong><span>${escapeHtml(criterion.help)}</span><small>${criterion.min ?? 0}–${criterion.max ?? 9999}${escapeHtml(criterion.unit)}，步长 ${criterion.step ?? 1}${escapeHtml(criterion.unit)}</small></div><div class="rule-criterion-input"><span>${escapeHtml(criterion.operatorLabel)}</span><input class="control rule-criterion-value" type="number" data-criterion="${criterion.id}" value="${escapeHtml(values[criterion.id])}" min="${criterion.min ?? 0}" max="${criterion.max ?? 9999}" step="${criterion.step ?? 1}" aria-labelledby="criterion-label-${criterion.id}" aria-describedby="criterion-error-${criterion.id}" ${readOnly ? 'disabled' : ''}/><em>${escapeHtml(criterion.unit)}</em></div><div class="field-error" id="criterion-error-${criterion.id}" role="alert" hidden></div></div>`).join('')}</div>${readOnly ? '<div class="drawer-actions"><button class="btn" data-drawer-close-action>关闭</button></div>' : '<div class="drawer-actions"><button class="btn" data-drawer-close-action>取消</button><button class="btn primary" id="save-rule-criteria">保存设置</button></div>'}`;
    showDrawer(`${anomalyType.label}判定设置`, body);
    portal.querySelectorAll('[data-drawer-close-action]').forEach((el) => el.addEventListener('click', closePortal));
    if (readOnly) return;
    const readInputs = () => Object.fromEntries(criteria.map((criterion) => [criterion.id, portal.querySelector(`[data-criterion="${criterion.id}"]`)?.value ?? '']));
    const initialInputs = JSON.stringify(readInputs());
    ui.portalGuard = { isDirty: () => JSON.stringify(readInputs()) !== initialInputs, discard: () => {} };
    const validateInput = (criterion) => {
      const input = portal.querySelector(`[data-criterion="${criterion.id}"]`);
      const message = ruleValueError(input?.value, criterion);
      setRuleInputError(input, message, portal.querySelector(`#criterion-error-${criterion.id}`));
      return message;
    };
    criteria.forEach((criterion) => portal.querySelector(`[data-criterion="${criterion.id}"]`)?.addEventListener('input', () => validateInput(criterion)));
    portal.querySelector('#save-rule-criteria').addEventListener('click', () => {
      const nextValues = {};
      let invalid = null;
      criteria.forEach((criterion) => {
        const input = portal.querySelector(`[data-criterion="${criterion.id}"]`);
        if (validateInput(criterion) && !invalid) invalid = input;
        nextValues[criterion.id] = Number(input?.value);
      });
      if (invalid) { invalid.focus(); return; }
      if (!draft.criteria) draft.criteria = {};
      draft.criteria[anomalyType.id] = nextValues;
      if (!draft.thresholds) draft.thresholds = {};
      draft.thresholds[anomalyType.id] = nextValues[criteria[0]?.id] ?? null;
      ui.portalGuard = null;
      closePortal();
      renderApp();
      toast(`${anomalyType.label}判定设置已更新，请保存巡课规则`);
    });
  }

  function showRuleModelField(schoolId) {
    return (db.boundDevices || seed.demoBoundDevices).filter(d => d.schoolId === schoolId).length >= 2;
  }

  function ruleModelField(typeId, show) {
    return show ? `<div class="rule-model-field"><strong>${escapeHtml(seed.modelSupportLabel(typeId))}</strong></div>` : '';
  }

  function ruleColumnHeader(show) {
    return `<div class="rule-row rule-column-header${show?' has-models':''}" aria-hidden="true"><span>指标</span><span>当前定义</span>${show?'<span>机型</span>':''}<span>启停</span><span>操作</span></div>`;
  }

  function rulesPage() {
    const viewSchoolId=ui.role==='school'?ui.schoolId:(ui.ruleSchoolId||'s1');
    const readOnly=ui.role==='region';
    const currentRule=db.rules[viewSchoolId];
    if(!readOnly&&!ui.ruleDrafts[viewSchoolId])ui.ruleDrafts[viewSchoolId]=clone(currentRule);
    const draft=readOnly?currentRule:ui.ruleDrafts[viewSchoolId];
    const hasChanges=!readOnly&&JSON.stringify(draft)!==JSON.stringify(db.rules[viewSchoolId]);
    const classroomTypeEnabled=draft.classroomTypeEnabled!==false;
    const showModels=showRuleModelField(viewSchoolId);
    const groups=['teacher','student'];
    const windowFields=[['preClassMinutes','课前分析时长'],['postClassMinutes','课后分析时长']].map(([key,label])=>{
      const value=draft[key]??10; const error=readOnly?'':ruleWindowError(value);
      return `<div class="rule-repeat-row"><label class="rule-name" for="rule-window-${key}">${label}</label><div class="repeat-config rule-window-field"><label><input id="rule-window-${key}" class="control rule-window-input${error?' is-invalid':''}" data-window="${key}" type="number" min="5" max="20" step="1" value="${escapeHtml(value)}" aria-label="${label}" aria-invalid="${Boolean(error)}" aria-describedby="rule-window-hint-${key} rule-window-error-${key}" ${readOnly?'disabled':''}/><span>分钟</span></label><small class="rule-window-hint" id="rule-window-hint-${key}">5–20 分钟整数，步长 1 分钟</small><div class="field-error" id="rule-window-error-${key}" role="alert" ${error?'':'hidden'}>${escapeHtml(error)}</div></div></div>`;
    }).join('');
    const html=`<section class="page-body"><div class="page-header"><div><div class="rule-title-row"><h1 class="page-title">巡课规则</h1>${readOnly?'':`<span id="rule-dirty-status" class="rule-dirty-status${hasChanges?' is-dirty':''}" aria-live="polite">${hasChanges?'有未保存修改':'当前规则已保存'}</span>`}</div></div>${ui.role==='region'?'<div class="page-actions"><span class="tag orange">区域管理员只读</span></div>':''}</div>
      ${ui.role==='region'?`<div class="filter-bar"><select class="control" id="rule-school">${db.schools.map((s)=>option(s.id,s.name,viewSchoolId)).join('')}</select><div class="read-only-banner" style="margin:0">区域管理员可以查看学校规则，但不能编辑或下发统一规则。</div></div>`:''}
      <div class="rule-version-panel"><div><span>当前学校</span><strong>${escapeHtml(school(viewSchoolId)?.name || '—')}</strong></div><div><span>最近生效</span><strong>${fmtDate(currentRule.effectiveFrom || currentRule.updatedAt)}</strong></div><div><span>操作人</span><strong>${escapeHtml(currentRule.updatedBy || '系统管理员')}</strong></div><p>本规则仅适用于生效后新开始的课堂；已经开始的课堂继续使用课表开始时锁定的规则快照。</p></div>
      <div class="rule-layout${readOnly?' read-only':''}"><nav class="rule-nav"><a data-scroll="rule-window">分析时段</a><a data-scroll="rule-classroom">课堂整体</a><a data-scroll="rule-teacher">教师课堂行为</a><a data-scroll="rule-student">学生行为</a></nav><div>
        <section class="card rule-section" id="rule-window"><div class="card-header"><div><div class="card-title">分析时段</div><div class="muted">严格以课表开始、结束时间为边界；以下配置全校统一生效</div></div></div><div class="card-body">${windowFields}</div></section>
        <section class="card rule-section" id="rule-classroom"><div class="card-header"><div><div class="card-title">课堂整体</div><div class="muted">课堂类型是独立结果指标，不计入业务异常统计</div></div></div><div class="card-body">${ruleColumnHeader(showModels)}<div class="rule-row${showModels?' has-models':''}${classroomTypeEnabled?'':' is-disabled'}"><div><div class="rule-name">课堂类型</div><div class="rule-desc">识别整堂课堂属于授课或全堂考试/练习</div><small class="rule-profile-line">整堂课堂 · 课表学科与课堂画面</small></div><div class="rule-definition-summary"><span>当前定义</span><strong>授课 / 全堂考试/练习</strong></div>${ruleModelField('classroom_type',showModels)}<label><input class="switch classroom-type-enabled" type="checkbox" ${classroomTypeEnabled?'checked':''} ${readOnly?'disabled':''}/> ${classroomTypeEnabled?'已启用':'已停用'}</label><span class="rule-setting-note">独立结果</span></div></div></section>
        ${groups.map((group)=>ruleTypeSection(group,draft,readOnly,showModels)).join('')}
        ${readOnly?'':`<div class="rule-footer${hasChanges?' is-sticky':''}"><button class="btn" id="discard-rules" ${hasChanges?'':'disabled'}>恢复当前规则</button><button class="btn primary" id="save-rules" ${hasChanges?'':'disabled'}>保存巡课规则</button></div>`}
      </div></div>
    </section>`;
    return {html,setup:()=>bindRules(viewSchoolId,draft,readOnly)};
  }

  function ruleTypeSection(group,draft,readOnly,showModels=false) {
    const groupMeta=db.categoryGroups[group];
    const ruleRow=(t)=>{const enabled=Boolean(draft.enabledTypes[t.id]);return `<div class="rule-row${showModels?' has-models':''}${enabled?'':' is-disabled'}"><div><div class="rule-name">${escapeHtml(t.label)}</div><div class="rule-desc">${escapeHtml(t.ruleLabel||'达到判定条件后生成异常项')}</div><small class="rule-profile-line">${escapeHtml(`${t.applicableScene || anomalyScene(t.id)} · ${t.signalSource || '课堂音视频'}`)}</small></div><div class="rule-definition-summary"><span>当前定义</span><strong>${escapeHtml(ruleCriteriaSummary(t,draft))}</strong></div>${ruleModelField(t.id,showModels)}<label><input class="switch rule-type" type="checkbox" value="${t.id}" ${enabled?'checked':''} ${readOnly?'disabled':''}/> ${enabled?'已启用':'已停用'}</label><button class="btn small rule-setting-button" data-edit-rule-criteria="${t.id}">${readOnly?'查看定义':'设置'}</button></div>`;};
    const sceneGroups = `<div class="rule-scene-group">${groupMeta.categoryIds.flatMap((category) => db.anomalyTypes.filter((t) => t.category === category)).map(ruleRow).join('')}</div>`;
    return `<section class="card rule-section" id="rule-${group}"><div class="card-header"><div><div class="card-title">${escapeHtml(groupMeta.label)}</div></div></div><div class="card-body">${ruleColumnHeader(showModels)}${sceneGroups}</div></section>`;
  }

  function bindRules(schoolId,draft,readOnly) {
    const schoolSelect=document.getElementById('rule-school'); if(schoolSelect)schoolSelect.addEventListener('change',()=>{ui.ruleSchoolId=schoolSelect.value;renderApp();});
    document.querySelectorAll('[data-scroll]').forEach((el)=>el.addEventListener('click',()=>document.getElementById(el.dataset.scroll)?.scrollIntoView({behavior:'smooth',block:'start'})));
    document.querySelectorAll('[data-edit-rule-criteria]').forEach((el)=>el.addEventListener('click',()=>showRuleCriteriaEditor(el.dataset.editRuleCriteria,schoolId,draft,readOnly)));
    if(readOnly)return;
    const updateDirty=()=>updateRuleDirtyStatus(schoolId,draft);
    document.querySelectorAll('.rule-type').forEach((el)=>el.addEventListener('change',()=>{draft.enabledTypes[el.value]=el.checked;renderApp();}));
    document.querySelector('.classroom-type-enabled')?.addEventListener('change',(event)=>{draft.classroomTypeEnabled=event.target.checked;renderApp();});
    document.querySelectorAll('.rule-window-input').forEach((el)=>el.addEventListener('input',()=>{
      const error=ruleWindowError(el.value);
      draft[el.dataset.window]=error?el.value:Number(el.value);
      setRuleInputError(el,error,document.getElementById(`rule-window-error-${el.dataset.window}`));
      updateDirty();
    }));
    document.getElementById('discard-rules').addEventListener('click',()=>{ui.ruleDrafts[schoolId]=clone(db.rules[schoolId]);renderApp();toast('已恢复为当前生效规则');});
    document.getElementById('save-rules').addEventListener('click',()=>{
      const errors=ruleDraftErrors(draft);
      if(errors.length){
        errors.filter((error)=>error.key).forEach((error)=>setRuleInputError(document.querySelector(`[data-window="${error.key}"]`),error.message,document.getElementById(`rule-window-error-${error.key}`)));
        const first=errors[0];
        if(first.key)document.querySelector(`[data-window="${first.key}"]`)?.focus();
        else {showRuleCriteriaEditor(first.typeId,schoolId,draft,false);portal.querySelector(`[data-criterion="${first.criterionId}"]`)?.focus();}
        return;
      }
      if(JSON.stringify(draft)===JSON.stringify(db.rules[schoolId]))return;
      const summary=describeRuleChanges(db.rules[schoolId],draft);
      showModal({title:'保存巡课规则',body:`<div class="rule-save-summary"><strong>本次变更</strong><ul>${summary.map((item)=>`<li>${escapeHtml(item)}</li>`).join('')}</ul></div><div class="warning-box">规则保存后，仅对之后新开始的课堂生效；进行中的课堂仍使用课表开始时锁定的规则快照。</div>`,confirmText:'确认保存并生效',onConfirm:()=>{
        if(!commitRuleDraft(schoolId,draft))return;
        toast(`巡课规则 ${db.rules[schoolId].version} 已生效`);renderApp();
      }});
    });
    updateDirty();
  }

  function commitRuleDraft(schoolId,draft) {
    if(ui.role!=='school'||schoolId!==ui.schoolId||ruleDraftErrors(draft).length)return false;
    const current=db.rules[schoolId];
    if(JSON.stringify(draft)===JSON.stringify(current))return false;
    const match=String(current.version).match(/\d+/);
    const next=clone(draft);
    next.version=`R${(match?Number(match[0]):1)+1}.0`;
    next.updatedAt=seed.DEMO_NOW; next.effectiveFrom=seed.DEMO_NOW;
    next.updatedBy=currentUser()?.name||'校级管理员';
    db.rules[schoolId]=next;
    try {
      if(saveDB()===false){db.rules[schoolId]=current;return false;}
    } catch(error) {db.rules[schoolId]=current;throw error;}
    ui.ruleDrafts[schoolId]=clone(next);
    return true;
  }

  function describeRuleChanges(current, draft) {
    const items = [];
    db.anomalyTypes.forEach((anomalyType)=>{
      const wasEnabled=Boolean(current.enabledTypes[anomalyType.id]);
      const isEnabled=Boolean(draft.enabledTypes[anomalyType.id]);
      if(wasEnabled!==isEnabled)items.push(`${anomalyType.label}：${wasEnabled?'已启用':'已停用'} → ${isEnabled?'已启用':'已停用'}`);
      const before=ruleCriteriaValues(anomalyType,current); const after=ruleCriteriaValues(anomalyType,draft);
      (anomalyType.criteria||[]).forEach((criterion)=>{
        if(before[criterion.id]!==after[criterion.id])items.push(`${anomalyType.label} · ${criterion.label}：${before[criterion.id]}${criterion.unit} → ${after[criterion.id]}${criterion.unit}`);
      });
    });
    [['preClassMinutes','课前分析时长'],['postClassMinutes','课后分析时长']].forEach(([key,label])=>{
      if((current[key]??10)!==(draft[key]??10))items.push(`${label}：${current[key]??10} 分钟 → ${draft[key]??10} 分钟`);
    });
    if ((current.classroomTypeEnabled !== false) !== (draft.classroomTypeEnabled !== false)) items.push(`课堂类型：${current.classroomTypeEnabled === false ? '已停用' : '已启用'} → ${draft.classroomTypeEnabled === false ? '已停用' : '已启用'}`);
    return items;
  }

  function updateRuleDirtyStatus(schoolId,draft) {
    const dirty=JSON.stringify(draft)!==JSON.stringify(db.rules[schoolId]);
    const status=document.getElementById('rule-dirty-status');
    const save=document.getElementById('save-rules');
    const discard=document.getElementById('discard-rules');
    const invalid=ruleDraftErrors(draft).length>0;
    if(status){status.textContent=dirty?(invalid?'有未保存修改，请修正输入':'有未保存修改'):'当前规则已保存';status.classList.toggle('is-dirty',dirty);}
    document.querySelector('.rule-footer')?.classList.toggle('is-sticky',dirty);
    if(save)save.disabled=!dirty||invalid;
    if(discard)discard.disabled=!dirty;
  }

  function messageListPage() {
    const personalItems=personalNotifications();
    let items=personalItems.slice();
    if(ui.messageKind!=='all')items=items.filter((n)=>n.kind===ui.messageKind);
    items.sort((a,b)=>new Date(b.sentAt)-new Date(a.sentAt));
    const total=items.length; const pages=Math.max(1,Math.ceil(total/ui.messagePageSize)); if(ui.messagePage>pages)ui.messagePage=pages;
    const pageItems=items.slice((ui.messagePage-1)*ui.messagePageSize,ui.messagePage*ui.messagePageSize);
    const html=`<section class="page-body"><div class="page-header"><div><h1 class="page-title">消息中心</h1><div class="page-subtitle">${escapeHtml(currentUser()?.name||'当前用户')}的个人收件箱</div></div><div class="page-actions"><span class="tag blue">${personalItems.filter((n)=>!n.read).length} 条未查看</span></div></div>
      <div class="filter-bar"><select class="control" id="message-kind">${option('all','全部通知类型',ui.messageKind)}${Object.entries(noticeMeta).map(([id,m])=>option(id,m[0],ui.messageKind)).join('')}</select></div>
      ${pageItems.length?`<div class="table-wrap"><table><thead><tr><th style="width:40px"></th><th>通知类型</th><th>标题</th><th>课堂</th><th>问题变化</th><th>发送时间</th><th>操作</th></tr></thead><tbody>${pageItems.map((n)=>messageRow(n)).join('')}</tbody></table></div>`:'<div class="card empty-state"><div class="empty-icon">□</div><div>当前个人收件箱暂无此类通知</div></div>'}
      <div class="pagination"><span class="result-count">共 ${total} 条</span><button class="page-btn" aria-label="上一页" title="上一页" data-message-page="${ui.messagePage-1}" ${ui.messagePage===1?'disabled':''}>‹</button>${Array.from({length:pages},(_,i)=>`<button class="page-btn ${ui.messagePage===i+1?'active':''}" aria-label="第 ${i+1} 页" ${ui.messagePage===i+1?'aria-current="page"':''} data-message-page="${i+1}">${i+1}</button>`).join('')}<button class="page-btn" aria-label="下一页" title="下一页" data-message-page="${ui.messagePage+1}" ${ui.messagePage===pages?'disabled':''}>›</button></div>
    </section>`;
    return {html,setup:()=>{
      document.getElementById('message-kind').addEventListener('change',(e)=>{ui.messageKind=e.target.value;ui.messagePage=1;renderApp();});
      document.querySelectorAll('[data-message-row]').forEach((el)=>el.addEventListener('click',(event)=>{if(!event.target.closest('button'))navigate(`messages/${el.dataset.messageRow}`);}));
      document.querySelectorAll('[data-message-open]').forEach((el)=>el.addEventListener('click',(event)=>{event.stopPropagation();navigate(`messages/${el.dataset.messageOpen}`);}));
      document.querySelectorAll('[data-message-page]').forEach((el)=>el.addEventListener('click',()=>{const p=Number(el.dataset.messagePage);if(p>=1&&p<=pages){ui.messagePage=p;renderApp();}}));
    }};
  }

  function messageRow(n) {
    const ss=session(n.sessionId); const delta=n.kind==='formal'?`新增 ${n.after.length} 项`:n.kind==='withdraw'?`撤回 ${n.before.length} 项`:`${n.before.length} → ${n.after.length} 项`;
    return `<tr class="clickable" data-message-row="${n.id}"><td>${n.read?'':'<span class="legend-dot" style="background:var(--theme);display:inline-block"></span>'}</td><td>${tag(noticeMeta[n.kind])}</td><td title="${escapeHtml(n.title)}">${escapeHtml(n.title)}</td><td title="${escapeHtml(`${fmtDate(ss.startAt)} · ${klass(ss.classId).name} · ${ss.subject}`)}">${escapeHtml(`${fmtDate(ss.startAt)} · ${klass(ss.classId).name} · ${ss.subject}`)}</td><td>${escapeHtml(delta)}</td><td>${fmtDate(n.sentAt)}</td><td><button class="text-link" data-message-open="${n.id}">查看详情</button></td></tr>`;
  }

  function resolveAnomaly(clueItem, id) {
    let found=clueItem?.anomalies.find((a)=>a.id===id);
    if(found)return found;
    const versions=(clueItem?.history||[]).slice().reverse();
    for(const version of versions){found=version.snapshot?.find((a)=>a.id===id);if(found)return found;}
    return null;
  }

  function messageDetailPage(id) {
    const notice=byId(db.notifications,id); if(!notice)return notFoundPage('未找到该通知');
    if(notice.recipientId!==currentUserId())return noPermissionPage();
    notice.read=true; saveDB();
    const ss=session(notice.sessionId); const c=clue(notice.clueId); const scRule=db.rules[notice.schoolId];
    const beforeItems=(notice.beforeSnapshot||notice.before.map((aid)=>resolveAnomaly(c,aid)).filter(Boolean)); const afterItems=(notice.afterSnapshot||notice.after.map((aid)=>resolveAnomaly(c,aid)).filter(Boolean));
    const issueList=(items)=>items.length?items.map((a)=>`<div class="issue-card"><div class="issue-head"><span class="issue-title">${escapeHtml(type(a.typeId)?.label||'已撤销问题')}</span><span>${fmtClock(a.occurredSecond)}</span></div><div class="muted">问题对象：${a.teacherId?escapeHtml(person(a.teacherId)?.name):a.classId?escapeHtml(klass(a.classId)?.name):escapeHtml(a.position||'画面位置')}</div>${ss.videoDeleted?'<div class="muted" style="margin-top:7px">原视频已删除，对应必要证据不可查看</div>':a.evidence?.length?`<button class="evidence-preview" data-notice-evidence="${escapeHtml(a.id)}">▶ 查看必要证据</button>`:'<div class="muted" style="margin-top:7px">未保留必要证据</div>'}</div>`).join(''):'<div class="empty-state" style="min-height:150px"><div>无保留问题</div></div>';
    const body=notice.kind==='correction'?`<div class="notice-compare"><div class="notice-side before"><strong>修改前</strong><div style="margin-top:10px">${issueList(beforeItems)}</div></div><div class="notice-side after"><strong>修改后</strong><div style="margin-top:10px">${issueList(afterItems)}</div></div></div>`:notice.kind==='withdraw'?`<div class="warning-box">与您相关的课堂巡课问题已撤回。原通知内容仅用于说明变化，不再作为当前有效问题。</div><div style="margin-top:14px">${issueList(beforeItems)}</div>`:issueList(afterItems);
    const html=`<section class="page-body"><div class="detail-top"><button class="back-link" id="back-messages">← 返回消息中心</button><span class="muted">/</span>${tag(noticeMeta[notice.kind])}</div><div class="page-header"><div><h1 class="page-title">${escapeHtml(notice.title)}</h1><div class="page-subtitle">发送时间：${fmtDate(notice.sentAt)}</div></div></div>
      <div class="card"><div class="card-body"><dl class="detail-list"><dt>学校</dt><dd>${escapeHtml(school(notice.schoolId).name)}</dd><dt>课堂时间</dt><dd>${fmtDate(ss.startAt)}</dd><dt>教室</dt><dd>${escapeHtml(room(ss.roomId).name)}</dd><dt>课程</dt><dd>${escapeHtml(ss.subject)}</dd><dt>教师 / 班级</dt><dd>${escapeHtml(person(ss.teacherId).name)} / ${escapeHtml(klass(ss.classId).name)}</dd></dl><hr class="side-divider"/><h3 style="color:var(--title)">${notice.kind==='correction'?'问题变更内容':notice.kind==='withdraw'?'已撤回内容':'与您相关的问题'}</h3>${body}${ss.videoDeleted?'<div class="read-only-banner">原视频及对应必要证据已删除，无法播放；通知和问题记录继续保留。</div>':scRule.allowFullVideo?'<button class="btn" id="open-notice-full-video" style="margin-top:8px">查看整节课视频</button>':'<div class="read-only-banner" style="margin-top:12px">学校未授权查看整节课视频，您仍可查看管理员保留的必要证据。</div>'}</div></div>
    </section>`;
    return {html,setup:()=>{document.getElementById('back-messages').addEventListener('click',()=>navigate('messages'));document.getElementById('open-notice-full-video')?.addEventListener('click',()=>showDrawer('课堂视频',`<div class="full-video-drawer"><video src="./assets/videos/classroom-teacher.mp4" controls playsinline preload="metadata"></video><div class="muted">${escapeHtml(room(ss.roomId).name)} · ${fmtDate(ss.startAt)} · ${escapeHtml(ss.subject)}</div></div>`));document.querySelectorAll('[data-notice-evidence]').forEach((el)=>el.addEventListener('click',()=>{const target=[...beforeItems,...afterItems].find((item)=>item.id===el.dataset.noticeEvidence);const meta=target?anomalyEvidenceMeta(target):{camera:'课堂画面',range:'—'};showDrawer('必要证据',`<div class="full-video-drawer"><video src="./assets/videos/classroom-teacher.mp4" controls playsinline preload="metadata"></video><div class="evidence-context"><strong>${escapeHtml(type(target?.typeId)?.label||'课堂问题')}</strong><span>${escapeHtml(meta.camera)} · ${escapeHtml(meta.range)}</span><small>${target?.confidence?`识别可信度 ${target.confidence}%（演示值） · `:''}${escapeHtml(target?.rationale||'观测结果达到学校当前判定定义')}</small></div></div>`);}));}};
  }

  function qualityPage() {
    const totals={success:db.tasks.filter((t)=>['complete_none','complete_issue'].includes(t.status)).length,partial:db.tasks.filter((t)=>t.status==='partial').length,failed:db.tasks.filter((t)=>t.status==='failed').length};
    const aiFormal=db.clues.flatMap((c)=>c.anomalies).filter((a)=>a.source==='ai'&&a.result==='formal').length;
    const aiFalse=db.clues.flatMap((c)=>c.anomalies).filter((a)=>a.source==='ai'&&a.result==='false').length;
    const html=`<section class="page-body"><div class="page-header"><div><h1 class="page-title">研发质量统计</h1><div class="page-subtitle">内部研发视角，不展示给业务用户</div></div><span class="version-pill">研发人员可见</span></div><div class="metrics">${metricCard('分析成功',totals.success,'节')}${metricCard('部分失败',totals.partial,'节')}${metricCard('分析失败',totals.failed,'节')}${metricCard('AI确认比例',pct(aiFormal,aiFormal+aiFalse),'%')}${metricCard('人工删除',db.clues.flatMap((c)=>c.anomalies).filter((a)=>a.result==='deleted').length,'项')}${metricCard('模型版本',unique(db.tasks.map((t)=>t.modelVersion)).length,'个')}</div><div class="card"><div class="card-header"><div class="card-title">模型版本</div></div><div class="card-body">${unique(db.tasks.map((t)=>t.modelVersion)).map((v)=>`<span class="tag blue">${v}</span>`).join('')}</div></div></section>`;
    return {html,setup:()=>{}};
  }

  function notFoundPage(message) { return {html:`<section class="page-body"><div class="card empty-state"><div class="empty-icon">?</div><div>${escapeHtml(message)}</div><button class="btn primary" id="go-home">返回巡课看板</button></div></section>`,setup:()=>{document.getElementById('go-home').addEventListener('click',()=>navigate('dashboard'));}}; }
  function noPermissionPage() { return {html:'<section class="page-body"><div class="card empty-state"><div class="empty-icon">⊘</div><div>暂无权限查看该内容</div><span class="muted">请切换到有权限的学校范围，或返回分析结果列表。</span><button class="btn primary" id="permission-back">返回分析结果</button></div></section>',setup:()=>{document.getElementById('permission-back')?.addEventListener('click',()=>navigate('clues'));}}; }

  function liveModule() {
    return ui.liveModule ||= window.AIPCLive.create({ database: () => db, persist: saveDB, ui, escapeHtml, render: renderApp, navigate, toast, session, clue, task, categoryMatches, inDateRange, fmtDate, noPermissionPage, bindPatrolActions, reportPage: clueDetailPage });
  }

  function renderApp() {
    window.AIPCMedia?.destroy();
    ui.liveModule?.cleanup();
    portal.innerHTML='';
    ui.portalGuard = null;
    ui.modalCancel = null;
    ui.renderedHash = location.hash;
    const route=routeInfo(); let result; let active=route.page;
    if(route.page==='dashboard')result=dashboardPage();
    else if(route.page==='clues'&&route.id){const live=window.AIPCLive && liveModule().get(route.id);result=live ? liveModule().detail(route.id) : clueDetailPage(route.id);active=live && liveModule().origin()==='realtime' ? 'realtime' : 'clues';}
    else if(route.page==='clues')result=clueListPage();
    else if(route.page==='tasks')result=notFoundPage('页面不存在');
    else if(route.page==='rules')result=rulesPage();
    else if(route.page==='realtime'&&window.AIPCLive)result=liveModule().page();
    else if(route.page==='messages')result=notFoundPage('页面不存在');
    else if(route.page==='quality')result=notFoundPage('页面不存在');
    else result=notFoundPage('页面不存在');
    app.innerHTML=shell(result,active); bindGlobal(); result.setup(); enhanceSelects();
  }

  document.addEventListener('click', (event) => {
    closeCustomSelects();
    if (ui.openDatePicker) {
      const dateRangeTarget = event.target instanceof Element ? event.target.closest('.date-range-control') : null;
      if (!dateRangeTarget) {
        ui.openDatePicker = null;
        renderApp();
      }
    }
    const target=event.target instanceof Element ? event.target.closest('[data-detail-action]') : null;
    if(!target) return;
    const route=routeInfo(); if(route.page!=='clues'||!route.id) return;
    const source=clue(route.id) || (window.AIPCLive ? clue(liveModule().get(route.id)?.reportId) : null); if(!source) return;
    const ss=session(source.sessionId); if(!ss) return;
    if(target.dataset.detailAction==='management') { ui.analysisDrawer[source.id]=true; showAnalysisDrawer(source,getClueDraft(source.id),ss,ui.role==='region'); }
    if(target.dataset.detailAction==='participation') showParticipationDrawer(source,ss);
    if(target.dataset.detailAction==='behavior-insight') showBehaviorInsightDrawer(source,getClueDraft(source.id),ss,target.dataset.behaviorGroup);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && ui.openDatePicker) {
      ui.openDatePicker = null;
      renderApp();
      return;
    }
    if (event.key === 'Escape' && portal.innerHTML) {
      if (ui.modalCancel) ui.modalCancel();
      else closePortal();
    }
  });
  window.addEventListener('hashchange', () => {
    const target = location.hash;
    if (ui.renderedHash && ui.renderedHash !== target && hasUnsavedChanges()) {
      history.replaceState(null, '', ui.renderedHash);
      requestLeave(() => { location.hash = target; });
    } else renderApp();
  });
  window.addEventListener('beforeunload', (event) => {
    if (!hasUnsavedChanges()) return;
    event.preventDefault();
    event.returnValue = '';
  });
  if(!location.hash)location.hash='#/dashboard'; else renderApp();
  scheduleExportProgress();
  if (storageNotice) setTimeout(() => toast(storageNotice, 'warning'), 0);
})();
