(function () {
  'use strict';
  // V1.1 增量仅扩展现有壳层、列表与详情，不复制 V1.0 的报告实现。
  window.AIPCLive = {
    create(host) {
      const { ui, escapeHtml: esc, render, navigate, toast } = host;
      const copy = value => JSON.parse(JSON.stringify(value));
      const view = { school: 'all', room: 'all', query: '', schoolQuery: '', typeId: 'all', detailTypeId: 'all', dedicated: false, focus: '', origin: 'realtime', auto: false, timer: null, playing: true, muted: true, camera: 'teacher' };
      const db = () => host.database();
      const named = (list, id) => list.find(item => item.id === id);
      const school = id => named(db().schools, id);
      const room = id => named(db().rooms, id);
      const person = id => named(db().people, id);
      const klass = id => named(db().classes, id);
      const type = id => named(db().anomalyTypes, id);
      const supportedTypes = ['teacher_absent', 'teacher_phone', 'teacher_sensitive_words', 'teacher_attire', 'teacher_sitting', 'student_discipline', 'class_count', 'student_participation', 'student_phone', 'student_desk', 'student_eating'];
      // 父指标支持实时，不代表其全部观测点均支持；早退仅保留在课后规则中。
      const postOnlyCriteria = new Set(['early_leave_minutes', 'early_leave_students']);
      const realtimeCriteria = item => (item?.criteria || []).filter(c => !postOnlyCriteria.has(c.id));
      let lessons = [];

      function reset() {
        cleanup();
        lessons = db().rooms.map((r, index) => {
          const template = db().sessions.find(s => s.roomId === r.id);
          const ss = copy(template);
          ss.id = `live-session-${r.id}`;
          ss.deviceModel = (db().boundDevices || window.AIPCDemoData.demoBoundDevices).find(d => d.roomId === r.id)?.model || 'gen5_card';
          ss.audioDevice = (db().boundDevices || window.AIPCDemoData.demoBoundDevices).find(d => d.roomId === r.id)?.audioDevice || null;
          ss.startAt = window.AIPCDemoData.DEMO_NOW.replace('11:30:00', '11:00:00');
          ss.duration = 45;
          ss.videoDeleted = false;
          delete ss.videoAvailability;
          const report = db().clues.find(c => host.session(c.sessionId).roomId === r.id);
          const expected = klass(ss.classId)?.expected || 0;
          const savedReport = db().clues.find(c => c.id === `live-${r.id}-report`);
          return { id: `live-${r.id}`, live: true, sessionId: ss.id, ss, phase: savedReport ? 'report' : 'live', expected,
            max: index % 3 === 2 ? null : expected, head: index % 3 === 2 ? null : index % 2 ? 91.2 : 78.6,
            snapshot: copy(db().rules[r.schoolId]), events: [], templateId: report?.id, reportId: savedReport?.id || null };
        });
        lessons.forEach((l, index) => {
          if (index % 3 !== 0) return;
          const id = index % 2 ? 'teacher_phone' : 'student_discipline';
          const criterion = realtimeCriteria(type(id))[0];
          if (!l.snapshot.enabledTypes[id] || !criterion || !window.AIPCDemoData.metricSupported(id, l.ss)) return;
          const threshold = l.snapshot.criteria?.[id]?.[criterion.id] ?? criterion.defaultValue;
          l.events.push({ typeId: id, label: criterion.label, text: `本堂已识别${criterion.label} ${threshold} 次，达到本堂用户设置的 ${threshold} 次阈值。`, time: '11:16:28' });
        });
        lessons.forEach(l => { l.initialState = copy({...l, phase:'live', reportId:null, recording:false}); });
        Object.assign(view, { school: 'all', room: 'all', query: '', schoolQuery: '', typeId: 'all', detailTypeId: 'all', dedicated: false, focus: lessons[0]?.id || '', origin: 'realtime', auto: false });
      }
      const get = id => lessons.find(l => l.id === id || l.reportId === id);
      const ssOf = item => item.live ? item.ss : host.session(item.sessionId);
      const inScope = l => ui.role === 'region' || l.ss.schoolId === ui.schoolId;
      const enabled = (l, id) => Boolean(l.snapshot.enabledTypes?.[id]) && window.AIPCDemoData.metricSupported(id, l.ss);
      const eligible = l => supportedTypes.some(id => enabled(l, id));
      const isLive = l => l.phase === 'live';
      const isReport = l => l.phase === 'report';
      function metric(l, key) {
        if (!enabled(l, key === 'head' ? 'student_participation' : 'class_count')) return null;
        if (l[key] == null || (key === 'max' && !l.expected)) return '—';
        return `${(key === 'head' ? l.head : Math.min(100, l.max / l.expected * 100)).toFixed(1)}%`;
      }
      function loadShowcase(l) {
        if (!l || !inScope(l) || !isLive(l)) return;
        if (!l.showcase) l.showcaseBaseline = { events: copy(l.events), snapshot: copy(l.snapshot) };
        l.showcase = true;
        view.detailTypeId = 'all';
        l.events = [];
        for (const id of supportedTypes) {
          const item = type(id);
          if (!item || !window.AIPCDemoData.metricSupported(id, l.ss)) continue;
          // 仅修改该演示课堂的独立快照，不启用学校真实配置中的关闭项。
          l.snapshot.enabledTypes[id] = true;
          for (const criterion of realtimeCriteria(item)) {
            const threshold = l.snapshot.criteria?.[id]?.[criterion.id] ?? criterion.defaultValue;
            const lower = /少于|低于/.test(criterion.operatorLabel);
            const strict = /超过|大于/.test(criterion.operatorLabel);
            const actual = lower ? Math.max(0, threshold - 1) : strict ? threshold + (criterion.step || 1) : threshold;
            const number = l.events.length;
            const totalSeconds = 6 * 60 + number * 65;
            const time = '11:' + String(Math.floor(totalSeconds / 60)).padStart(2, '0') + ':' + String(totalSeconds % 60).padStart(2, '0');
            const label = criterion.id === 'smoking_count' ? '疑似抽烟' : criterion.label;
            l.events.push({ typeId: id, criterionId: criterion.id, label, time, actual, threshold, unit: criterion.unit,
              text: `讲解样例：${label}，观测值 ${actual}${criterion.unit}；样例规则为${criterion.operatorLabel} ${threshold}${criterion.unit}。${id === 'teacher_sensitive_words' ? ' 敏感词：[脱敏词]；对应句子：“这是一条包含[脱敏词]的演示句子”。非真实发言。' : ''}` });
          }
        }
        render();
        toast('已加载本堂完整异常样例，仅用于展示，不修改学校规则或保存为课后结果');
      }
      function clearShowcase(l) {
        if (!l?.showcaseBaseline) return;
        l.events = l.showcaseBaseline.events;
        l.snapshot = l.showcaseBaseline.snapshot;
        delete l.showcaseBaseline;
        l.showcase = false;
        render();
      }
      function metrics(l) {
        return ['max', 'head'].map(key => metric(l, key) == null ? '' : `<div><span>${key === 'max' ? '学生出勤率' : '平均抬头率'}</span><strong>${metric(l, key)}</strong></div>`).join('');
      }
      // head 为开课至今的均值；模拟后续同长度采样，不把新瞬时值冒充累计均值。
      function addHeadSample(l, value) {
        if (!isLive(l) || !Number.isFinite(value) || value < 0 || value > 100) return;
        l.headSampleCount ??= l.head == null ? 0 : 30;
        l.headSampleTotal ??= (l.head || 0) * l.headSampleCount;
        l.headSampleTotal += value;
        l.headSampleCount++;
        l.head = l.headSampleTotal / l.headSampleCount;
      }
      function anomaly(l) {
        if (!l.events.length) return '<span class="muted rt-no-issue">暂无业务异常</span>';
        const names = [...new Set(l.events.map(e => e.typeId))];
        return `<span class="rt-tip-wrap"><button class="rt-issue-tag" data-live-open="${l.id}" aria-describedby="rt-tip-${l.id}">${names.map(id => esc(type(id)?.label || id)).join('、')} · ${l.events.length} 条</button><span class="rt-tooltip" role="tooltip" id="rt-tip-${l.id}">${names.map(id => `<span><b>${esc(type(id)?.label)}</b>${l.events.filter(e => e.typeId === id).map(e => esc(e.text)).join('<br>')}</span>`).join('')}</span></span>`;
      }
      function typeFilter(id, selected, candidates) {
        const ids = new Set(candidates.flatMap(l => l.events.map(e => e.typeId)));
        const options = db().anomalyTypes.filter(item => supportedTypes.includes(item.id) && (ids.has(item.id) || candidates.some(l => enabled(l, item.id))));
        return '<label class="rt-type-filter">异常类型<select class="control" id="' + id + '" aria-label="筛选异常类型"><option value="all">全部类型</option><option value="issue"' + (selected === 'issue' ? ' selected' : '') + '>所有有异常</option>' +
          options.map(item => '<option value="' + item.id + '"' + (selected === item.id ? ' selected' : '') + '>' + esc(item.label) + '</option>').join('') + '</select></label>';
      }
      function scopedRooms() {
        return lessons.filter(inScope).filter(l => view.school === 'all' || l.ss.schoolId === view.school);
      }
      function roomRows() {
        return scopedRooms().filter(l => (view.room === 'all' || l.ss.roomId === view.room)
          && (!view.query || [room(l.ss.roomId)?.name, klass(l.ss.classId)?.name, person(l.ss.teacherId)?.name].join('').includes(view.query))
          && (!view.dedicated || room(l.ss.roomId)?.cameras >= 3)
          && (view.typeId === 'all' || isLive(l) && eligible(l) && l.events.some(e => view.typeId === 'issue' || e.typeId === view.typeId)));
      }
      function controls(l) {
        if (!l) return '';
        return `<div class="rt-demo-controls"><span>演示场景 · ${esc(klass(l.ss.classId)?.name)}</span><button class="btn small" data-live-showcase="${l.id}" ${!isLive(l) && !l.showcase ? 'disabled' : ''}>${l.showcase ? '退出完整异常样例' : '加载完整异常样例'}</button><button class="btn small" data-live-end="${l.id}" ${!isLive(l) ? 'disabled' : ''}>模拟下课</button><button class="btn small" data-live-report="${l.id}" ${l.phase !== 'waiting' ? 'disabled' : ''}>生成课后报告</button><button class="btn small" data-live-recover="${l.id}" ${!isLive(l) || !l.events.length ? 'disabled' : ''}>模拟当前恢复</button><button class="btn small" data-live-reset="${l.id}">重置本堂演示</button><small>仅用于演示场景切换，非正式功能</small></div>`;
      }
      function frame(l) {
        return `<button class="rt-frame" data-live-open="${l.id}" aria-label="查看${esc(room(l.ss.roomId)?.name)}直播"><video src="./assets/videos/classroom-${l.ss.roomId.endsWith('2') ? 'teacher' : 'students'}.mp4" poster="./assets/classroom.svg" autoplay muted loop playsinline preload="metadata"></video><span class="rt-frame-label">导播画面 · 演示</span>${isLive(l) ? '<span class="rt-onair">● 上课中</span>' : ''}</button>`;
      }
      function page() {
        const rows = roomRows();
        const schools = db().schools.filter(s => ui.role === 'region' || s.id === ui.schoolId).filter(s => !view.schoolQuery || s.name.includes(view.schoolQuery));
        const current = rows.find(l => l.id === view.focus) || rows[0];
        return { html: `<section class="rt-page"><div class="rt-page-title"><h1 class="page-title">实时巡课</h1><span class="muted">当前课堂 · ${host.fmtDate(window.AIPCDemoData.DEMO_NOW)}（演示时钟）</span></div><div class="rt-layout"><aside class="rt-tree" aria-label="学校与教室"><input class="control" id="rt-school-search" aria-label="搜索学校" placeholder="搜索学校" value="${esc(view.schoolQuery)}"><button class="rt-tree-item ${view.school === 'all' && view.room === 'all' ? 'selected' : ''}" data-live-school="all">全部教室 <span>${lessons.filter(inScope).length}</span></button>${schools.map(s => `<button class="rt-tree-item ${view.school === s.id && view.room === 'all' ? 'selected' : ''}" data-live-school="${s.id}"><span>⌄ ${esc(s.name)}</span><small>${lessons.filter(l => l.ss.schoolId === s.id).length}</small></button><div class="rt-tree-rooms">${lessons.filter(l => l.ss.schoolId === s.id).map(l => `<button class="rt-tree-item ${view.room === l.ss.roomId ? 'selected' : ''}" data-live-room="${l.ss.roomId}">${esc(room(l.ss.roomId)?.name)}</button>`).join('')}</div>`).join('')}</aside><div class="rt-main"><div class="rt-toolbar"><select class="control" id="rt-room" aria-label="选择教室"><option value="all">全部教室</option>${scopedRooms().map(l => `<option value="${l.ss.roomId}" ${view.room === l.ss.roomId ? 'selected' : ''}>${esc(room(l.ss.roomId)?.name)}</option>`).join('')}</select><div class="search"><input class="control" id="rt-search" aria-label="输入教室信息" placeholder="搜索教室、班级或教师" value="${esc(view.query)}"></div><button class="btn" id="rt-search-button">搜索</button><label><input type="checkbox" id="rt-dedicated" ${view.dedicated ? 'checked' : ''}>仅看专递课堂</label>${typeFilter('rt-type', view.typeId, scopedRooms())}<button class="btn primary" id="rt-auto">${view.auto ? '停止自动巡课' : '自动巡课'}</button></div><div class="rt-grid">${rows.map(l => `<article class="rt-card ${view.focus === l.id && view.auto ? 'rt-current' : ''}">${frame(l)}<div class="rt-card-info"><strong title="${esc(room(l.ss.roomId)?.name)}">${esc(room(l.ss.roomId)?.name)}</strong><small>${esc(school(l.ss.schoolId)?.name)} · ${esc(klass(l.ss.classId)?.name)}</small><small>${esc(person(l.ss.teacherId)?.name)} · ${esc(l.ss.subject)}</small></div>${isLive(l) && eligible(l) && metrics(l) ? `<div class="rt-metrics">${metrics(l)}</div>` : ''}<div class="rt-card-bottom">${isLive(l) && eligible(l) ? anomaly(l) : '<span class="muted">普通视频展示</span>'}<button class="text-link" data-live-open="${l.id}">查看课堂</button></div></article>`).join('') || '<div class="empty-state"><div>当前条件下没有匹配的教室</div><button class="btn" id="rt-clear">重置筛选</button></div>'}</div><div class="rt-count">共 ${rows.length} 间教室<span>视频与识别结果均为演示数据</span></div>${controls(current)}</div></div></section>`, setup: () => {
          bind();
          const on = (id, event, handler) => document.getElementById(id)?.addEventListener(event, handler);
          on('rt-school-search', 'change', e => { view.schoolQuery = e.target.value.trim(); render(); });
          on('rt-room', 'change', e => { view.room = e.target.value; render(); });
          const search = () => { view.query = document.getElementById('rt-search').value.trim(); render(); };
          on('rt-search', 'keydown', e => { if (e.key === 'Enter') search(); });
          on('rt-search-button', 'click', search);
          on('rt-type', 'change', e => { view.typeId = e.target.value; render(); });
          on('rt-dedicated', 'change', e => { view.dedicated = e.target.checked; render(); });
          on('rt-clear', 'click', () => { Object.assign(view, { typeId: 'all', query: '', dedicated: false, room: 'all', school: 'all' }); render(); });
          on('rt-auto', 'click', () => { view.auto = !view.auto; render(); if (!rows.length) toast('当前没有可巡视的教室'); });
          if (view.auto && rows.length) view.timer = setInterval(() => { const index = rows.findIndex(l => l.id === view.focus); view.focus = rows[(index + 1) % rows.length].id; render(); }, 8000);
        } };
      }
      function matchedRows(f, schoolIds) {
        if (ui.liveStage === 'post') return lessons.filter(l => !isLive(l) && !isReport(l)).filter(matches);
        return lessons.filter(l => !isReport(l)).filter(matches);
        function matches(l) {
          if (!inScope(l) || !schoolIds.includes(l.ss.schoolId) || !eligible(l)) return false;
          if (f.dashboardResultScope) return false;
          if (f.classroomTypes?.length) return false;
          // 跨阶段高级筛选口径尚待评审；Demo 不将实时课堂伪装成已分析成功。
          if (f.analysisStatus && f.analysisStatus !== 'all' || f.analysisScene === 'break') return false;
          const ss = l.ss;
          const includes = (list, value) => !list?.length || list.includes(value);
          return includes(f.roomIds, ss.roomId) && includes(f.teacherIds, ss.teacherId) && includes(f.classIds, ss.classId) && includes(f.subjects, ss.subject)
            && (f.category === 'all' || l.events.some(e => host.categoryMatches(type(e.typeId)?.category, f.category)))
            && (!f.typeIds?.length || l.events.some(e => f.typeIds.includes(e.typeId)))
            && (f.anomalyStatus === 'all' || (l.events.length ? 'issue' : 'none') === f.anomalyStatus)
            && host.inDateRange(ss.startAt, f.days, f.rangeStart, f.rangeEnd)
            && (!f.keyword || [person(ss.teacherId)?.name, klass(ss.classId)?.name, room(ss.roomId)?.name].join('').toLowerCase().includes(f.keyword.toLowerCase()))
            && (ui.liveStage !== 'live' || isLive(l));
        }
      }
      function row(l) {
        return `<tr data-live-row="${l.id}"><td class="class-time-cell"><span>${host.fmtDate(l.ss.startAt, false)}</span><small>11:00–11:45</small></td>${ui.role === 'region' ? `<td>${esc(school(l.ss.schoolId)?.name)}</td>` : ''}<td class="stacked-cell"><span>${esc(person(l.ss.teacherId)?.name)}</span><small>${esc(l.ss.subject)}</small></td><td class="stacked-cell"><span>${esc(klass(l.ss.classId)?.name)}</span><small>${esc(room(l.ss.roomId)?.name)}</small></td><td>—</td><td>${metric(l, 'max') ?? '—'}</td><td>${metric(l, 'head') ?? '—'}</td><td><span class="tag ${l.events.length ? 'red' : 'green'}">${l.events.length ? '有异常' : '无异常'}</span></td><td><span class="tag blue">${isLive(l) ? '实时分析中' : '课后分析中'}</span></td><td>${anomaly(l)}</td><td class="table-action-cell"><button class="text-link table-action-link" data-live-open="${l.id}">查看结果</button></td></tr>`;
      }
      function detailTree(l) {
        const schools = db().schools.filter(s => ui.role === 'region' || s.id === ui.schoolId)
          .filter(s => !view.schoolQuery || s.name.includes(view.schoolQuery));
        return '<aside class="rt-tree" aria-label="学校与教室"><input class="control" id="rt-school-search" aria-label="搜索学校" placeholder="搜索学校" value="' + esc(view.schoolQuery) + '">' +
          '<button class="rt-tree-item" data-live-school="all">全部教室 <span>' + lessons.filter(inScope).length + '</span></button>' +
          schools.map(s => '<button class="rt-tree-item" data-live-school="' + s.id + '"><span>⌄ ' + esc(s.name) + '</span><small>' + lessons.filter(item => item.ss.schoolId === s.id).length + '</small></button>' +
            '<div class="rt-tree-rooms">' + lessons.filter(item => item.ss.schoolId === s.id).map(item =>
              '<button class="rt-tree-item ' + (item.id === l.id ? 'selected' : '') + '" data-live-open="' + item.id + '"' + (item.id === l.id ? ' aria-current="page"' : '') + '>' + esc(room(item.ss.roomId)?.name) + '</button>').join('') + '</div>').join('') + '</aside>';
      }
      function detailHeading(l) {
        const s = l.ss, report = isReport(l), readOnly = ui.role === 'region';
        const stage = report ? '课后报告' : isLive(l) ? '实时分析中' : '等待课后报告';
        const reportSource = report ? host.clue(l.reportId) : null;
        const reportType = report && window.AIPCDemoData.metricSupported('classroom_type', s) ? '<span class="detail-classroom-type"><span>课堂类型</span><strong>' +
          (l.snapshot.classroomTypeEnabled === false ? '未启用' : window.AIPCDemoData.classroomTypeLabel(reportSource?.classroomType) || '分析异常') + '</strong></span>' : '';
        const title = esc(school(s.schoolId)?.name) + '–' + esc(room(s.roomId)?.name);
        const meta = [['学校', school(s.schoolId)?.name], ['教师', person(s.teacherId)?.name],
          ['教室', room(s.roomId)?.name], ['学科', s.subject], ['班级', klass(s.classId)?.name]];
        const recording = isLive(l) ? '<button class="btn primary" id="rt-record" ' + (readOnly ? 'disabled title="当前身份只读"' : '') + '>' + (l.recording ? '停止录制' : '开始录制') + '</button>' : '';
        const actions = [['remote-shout','远程喊话'],['invite-review','邀请点评'],['text-review','文字点评'],['rubric-review','评课表']]
          .map(([action,label]) => '<button class="btn primary" data-detail-action="' + action + '">' + label + '</button>').join('');
        return '<header class="rt-detail-heading"><div class="rt-detail-title-row"><button class="back-link" id="back-clues" aria-label="返回' + (view.origin === 'realtime' ? '实时巡课' : '分析结果') + '">‹</button>' +
          '<h1 class="page-title">' + title + '</h1><span class="tag blue">' + stage + '</span>' + (readOnly ? '<span class="tag">区域只读</span>' : '') +
          reportType + '</div><div class="analysis-detail-actions rt-detail-actions">' + recording + actions +
          (report ? '<button class="btn" data-detail-action="management">' + (readOnly ? '查看分析结果' : '修正分析结果') + '</button>' : '') +
          '</div><div class="rt-detail-meta">' + meta.map(([label,value]) => '<span>' + label + '：' + esc(value || '—') + '</span>').join('') + '</div></header>';
      }
      function detailFrame(l, content) {
        return '<div class="rt-layout rt-detail-layout">' + detailTree(l) + '<div class="rt-detail-main">' + content + '</div></div>';
      }
      function collaboration(l) {
        const records = db().patrolCollaborations ||= {};
        return records[l.id] ||= { id: l.id, sessionId: l.sessionId };
      }
      function bindDetailFrame(l, interceptBack) {
        bind();
        const back = document.getElementById('back-clues');
        back?.addEventListener('click', event => { event.stopImmediatePropagation(); navigate(view.origin); }, Boolean(interceptBack));
        document.getElementById('rt-school-search')?.addEventListener('change', event => { view.schoolQuery = event.target.value.trim(); render(); });
        document.getElementById('rt-detail-type')?.addEventListener('change', event => { view.detailTypeId = event.target.value; render(); });
        document.getElementById('rt-record')?.addEventListener('click', () => {
          if (ui.role !== 'school' || !isLive(l) || !inScope(l)) return;
          l.recording = !l.recording;
          document.getElementById('rt-record').textContent = l.recording ? '停止录制' : '开始录制';
          toast(l.recording ? '录制演示已开始，未连接真实录播设备' : '录制演示已停止，不生成真实录制文件');
        });
      }
      function detail(id) {
        const l = get(id);
        if (!l || !inScope(l)) return host.noPermissionPage();
        if (id === l.reportId) view.origin = 'clues';
        view.focus = l.id;
        if (isReport(l)) {
          const result = host.reportPage(l.reportId, { heading: detailHeading(l) });
          const setup = result.setup;
          result.html = detailFrame(l, result.html + controls(l));
          result.setup = () => { setup(); bindDetailFrame(l, true); };
          return result;
        }
        const cameras = [['teacher','教师全景','classroom-teacher.mp4'],['students','学生全景','classroom-students.mp4']];
        const player = '<div class="card video-panel rt-live-player"><div class="rt-live-stage"><div class="rt-live-panes">' +
          cameras.map(([key,label,file]) => '<div class="rt-live-pane"><video data-live-video="' + key + '" src="./assets/videos/' + file + '" poster="./assets/classroom.svg" ' +
            (view.playing ? 'autoplay ' : '') + (view.muted || key !== 'teacher' ? 'muted ' : '') + 'loop playsinline preload="metadata"></video>' +
            '<span class="pane-label">' + label + '</span><div class="rt-live-unavailable">该画面不可用</div></div>').join('') +
          '</div></div><div class="rt-stream-controls"><button class="btn" id="rt-play">' + (view.playing ? '暂停' : '播放') + '</button>' +
          '<button class="btn" id="rt-mute">' + (view.muted ? '开启声音' : '静音') + '</button><span>' + (isLive(l) ? '直播示意' : '课堂视频示意') + ' · 非真实课堂原声</span></div></div>';
        const events = l.events.filter(e => view.detailTypeId === 'all' || view.detailTypeId === 'issue' || e.typeId === view.detailTypeId);
        const analysis = '<section class="card rt-live-analysis"><div class="card-header"><h2 class="card-title">AI 分析结果</h2><span class="muted">' +
          (l.showcase ? '完整异常讲解样例 · 非实际识别结果' : isLive(l) ? '实时结果 · 只读' : '暂保留本堂实时数据') + '</span><button class="btn small" data-live-showcase="' + l.id + '" ' + (!isLive(l) && !l.showcase ? 'disabled' : '') + '>' + (l.showcase ? '退出完整异常样例' : '加载完整异常样例') + '</button></div>' +
          (l.showcase ? '<div class="read-only-banner">本堂集中展示现有实时指标的全部观测点；各条为独立展示样例，并非一堂真实课堂的连贯识别记录。样例启用关闭项仅用于讲解，不修改学校规则；可用“异常类型”逐项筛选。仅展示当前机型支持的指标；敏感词使用脱敏演示文本，不代表真实识别。</div>' : '') + '<div class="rt-metrics">' + metrics(l) +
          '</div><div class="rt-events"><div class="rt-events-toolbar"><h3 class="rt-events-title">本堂已出现的异常 <span>' + events.length + ' 条 / 共 ' + l.events.length + ' 条</span></h3>' + typeFilter('rt-detail-type', view.detailTypeId, [l]) + '</div>' +
          (events.map(e => '<article><div class="rt-event-heading"><span class="tag orange">' + esc(type(e.typeId)?.label || e.typeId) + '</span><strong>' + esc(e.label) + '</strong><small>' + e.time + '</small></div><p>' + esc(e.text) + '</p></article>').join('') || '<div class="empty-state">' + (l.events.length ? '当前类型下暂无业务异常' : '暂无业务异常') + '</div>') +
          '<p class="rt-event-note">按开课时锁定的用户规则判断，异常恢复后仍保留；实时结果不支持定位回看或修正。</p></div></section>';
        const waiting = isLive(l) ? '' : '<div class="read-only-banner">课堂已结束，暂保留本堂实时数据；课表结束后 1 小时内生成报告，再统一展示课后 AI 分析结果。</div>';
        return { html: detailFrame(l, '<section class="page-body analysis-result-page">' + detailHeading(l) + waiting + player + analysis + controls(l) + '</section>'), setup: () => {
          bindDetailFrame(l, false);
          host.bindPatrolActions?.(collaboration(l), l.ss);
          const videos = [...document.querySelectorAll('[data-live-video]')];
          videos.forEach(video => video.addEventListener('error', () => { video.parentElement.classList.add('is-unavailable'); }));
          document.getElementById('rt-play').addEventListener('click', () => {
            view.playing = !view.playing;
            videos.forEach(video => { if (view.playing) video.play().catch(() => toast('请点击画面播放')); else video.pause(); });
            document.getElementById('rt-play').textContent = view.playing ? '暂停' : '播放';
          });
          document.getElementById('rt-mute').addEventListener('click', () => {
            view.muted = !view.muted;
            videos.forEach(video => { video.muted = view.muted || video.dataset.liveVideo !== 'teacher'; });
            document.getElementById('rt-mute').textContent = view.muted ? '开启声音' : '静音';
          });
        } };
      }
      function resetLesson(l) {
        if (!l || !inScope(l)) return;
        const reportId = `${l.id}-report`, taskId = `${l.id}-task`;
        const previous = { clues:db().clues, tasks:db().tasks, sessions:db().sessions, collaborations:copy(db().patrolCollaborations || {}) };
        db().clues = db().clues.filter(c => c.id !== reportId);
        db().tasks = db().tasks.filter(t => t.id !== taskId);
        db().sessions = db().sessions.filter(s => s.id !== l.sessionId);
        if (db().patrolCollaborations) delete db().patrolCollaborations[l.id];
        if (host.persist?.() === false) {
          Object.assign(db(), {clues:previous.clues,tasks:previous.tasks,sessions:previous.sessions,patrolCollaborations:previous.collaborations});
          toast('重置未保存，本堂演示保持不变'); return;
        }
        const initial = copy(l.initialState);
        Object.keys(l).forEach(key => { if (key !== 'initialState') delete l[key]; });
        Object.assign(l, initial, { phase:'live', reportId:null, showcase:false });
        view.detailTypeId = 'all';
        if (typeof location !== 'undefined' && location.hash.includes(reportId)) navigate(`clues/${l.id}`); else render();
        toast('已重置本堂演示，其他课堂和学校规则保持不变');
      }

      function generateReport(l) {
        if (l.phase !== 'waiting' || l.reportId) return;
        if (l.showcaseBaseline) { l.events = l.showcaseBaseline.events; l.snapshot = l.showcaseBaseline.snapshot; delete l.showcaseBaseline; l.showcase = false; }
        const source = host.clue(l.templateId);
        if (!source) { toast('该课堂没有可用课后报告样例'); return; }
        const ss = copy(l.ss), report = copy(source), task = copy(host.task(source.taskId));
        report.id = `${l.id}-report`; report.sessionId = ss.id; report.taskId = `${l.id}-task`;
        report.revision = 1; report.aiCreatedAt = ss.startAt; report.lastUpdatedAt = null;
        const related = db().patrolCollaborations?.[l.id];
        for (const key of ['remoteShout', 'reviewInvite', 'lessonReview']) {
          delete report[key];
          if (related?.[key]) report[key] = copy(related[key]);
        }
        task.id = report.taskId; task.sessionId = ss.id; task.ruleSnapshot = copy(l.snapshot);
        task.videoStatus = 'ready';
        report.anomalies.forEach(a => { a.sessionId = ss.id; a.teacherId = ss.teacherId; });
        db().sessions.push(ss); db().tasks.push(task); db().clues.push(report);
        if (host.persist?.() === false) {
          db().sessions.pop(); db().tasks.pop(); db().clues.pop();
          toast('课后报告未保存，请重试'); return;
        }
        l.reportId = report.id; l.phase = 'report'; l.recording = false;
        render(); toast('已切换为课后报告，沿用已有三画面、AI 分析及结果修正页面');
      }
      function bind() {
        document.querySelectorAll('[data-live-reset]').forEach(button => button.addEventListener('click', () => {
          const l = get(button.dataset.liveReset);
          if (!l || !inScope(l)) return;
          if (window.confirm('重置本堂演示？本堂演示报告、修正和协作记录将清除；其他课堂及学校规则不受影响。')) resetLesson(l);
        }));
        document.querySelectorAll('[data-live-showcase]').forEach(button => button.addEventListener('click', () => {
          const l = get(button.dataset.liveShowcase);
          if (!l || !inScope(l)) return;
          if (l.showcase) clearShowcase(l); else loadShowcase(l);
        }));
        document.querySelectorAll('[data-live-open]').forEach(button => button.addEventListener('click', () => {
          view.origin = location.hash.startsWith('#/realtime') ? 'realtime' : location.hash.startsWith('#/clues/live-') ? view.origin : 'clues';
          if (view.focus !== button.dataset.liveOpen) view.detailTypeId = 'all';
          view.focus = button.dataset.liveOpen; view.playing = true; navigate(`clues/${button.dataset.liveOpen}`);
        }));
        document.querySelectorAll('[data-live-school]').forEach(button => button.addEventListener('click', () => { view.school = button.dataset.liveSchool; view.room = 'all'; if (location.hash.startsWith('#/clues/live-')) navigate('realtime'); else render(); }));
        document.querySelectorAll('[data-live-room]').forEach(button => button.addEventListener('click', () => { view.room = button.dataset.liveRoom; view.school = room(view.room).schoolId; render(); }));
        document.querySelectorAll('[data-live-end]').forEach(button => button.addEventListener('click', () => { const l = get(button.dataset.liveEnd); l.phase = 'waiting'; l.recording = false; render(); toast('已下课：实时卡片恢复普通视频，列表与详情暂保留本堂实时数据'); }));
        document.querySelectorAll('[data-live-report]').forEach(button => button.addEventListener('click', () => generateReport(get(button.dataset.liveReport))));
        document.querySelectorAll('[data-live-recover]').forEach(button => button.addEventListener('click', () => { addHeadSample(get(button.dataset.liveRecover), 94.2); render(); toast('已模拟当前采样改善，累计平均抬头率随之更新，历史异常继续保留'); }));
        const positionTip = event => {
          const wrap = event.target.closest('.rt-tip-wrap'); if (!wrap) return;
          const tip = wrap.querySelector('.rt-tooltip'), rect = wrap.getBoundingClientRect(), width = Math.min(300, innerWidth - 24);
          tip.style.width = `${width}px`; tip.style.left = `${Math.max(12, Math.min(rect.left, innerWidth - width - 12))}px`;
          const height = tip.getBoundingClientRect().height;
          tip.style.top = `${rect.top > height + 12 ? rect.top - height - 8 : rect.bottom + 8}px`;
        };
        document.querySelectorAll('.rt-tip-wrap').forEach(wrap => { wrap.addEventListener('mouseover', positionTip); wrap.addEventListener('focusin', positionTip); });
      }
      function cleanup() { clearInterval(view.timer); view.timer = null; }
      reset();
      return { page, detail, row, bind, get, ssOf, matchedRows, cleanup, reset, resetLesson, metric, addHeadSample, roomRows, origin: () => view.origin, lessons: () => lessons, generateReport, loadShowcase, clearShowcase };
    }
  };
})();
