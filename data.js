(function () {
  const DEMO_NOW = '2026-08-18T11:30:00+08:00';
  const DEMO_VERSION = 'V0.65';
  // 线上指标库 06f38b revision 809（2026-11-27）只读能力字典。
  const deviceModels = { gen5_card: '五代机带算力卡', gen5: '五代机不带算力卡', sv22_25: 'SV22/25' };
  const demoBoundDevices = [
    { id: 'device11', schoolId: 's1', roomId: 'rm11', model: 'gen5_card' },
    { id: 'device12', schoolId: 's1', roomId: 'rm12', model: 'gen5' },
    { id: 'device13', schoolId: 's1', roomId: 'rm13', model: 'sv22_25' },
    { id: 'device21', schoolId: 's2', roomId: 'rm21', model: 'gen5_card' },
    { id: 'device22', schoolId: 's2', roomId: 'rm22', model: 'gen5_card' },
    { id: 'device31', schoolId: 's3', roomId: 'rm31', model: 'gen5_card' }
  ];
  const cardOnly = ['teacher_misconduct', 'teacher_schedule', 'teacher_mandarin', 'teacher_frequent_exit', 'fighting', 'chasing', 'classroom_type'];
  const allModels = ['teacher_absent', 'teacher_attire', 'teacher_sitting', 'class_count', 'student_participation'];
  function supportedModels(typeId) {
    if (typeId === 'teacher_sensitive_words') return ['gen5_card', 'gen5', 'sv22_25'];
    if (cardOnly.includes(typeId)) return ['gen5_card'];
    if (allModels.includes(typeId)) return ['gen5_card', 'gen5', 'sv22_25'];
    return ['teacher_phone', 'student_discipline', 'student_phone', 'student_desk', 'student_eating'].includes(typeId) ? ['gen5_card', 'gen5'] : [];
  }
  function deviceModel(ss) {
    // 明确的演示设备分配；不是实际学校设备信息。旧存储无需重置。
    return ss?.deviceModel || 'gen5_card';
  }
  function metricSupported(typeId, ss) {
    if (typeId === 'teacher_sensitive_words' && deviceModel(ss) === 'sv22_25') return ss?.audioDevice === 'SV13P';
    return supportedModels(typeId).includes(deviceModel(ss));
  }
  function modelSupportLabel(typeId) { return (supportedModels(typeId).map(id => deviceModels[id] + (typeId === 'teacher_sensitive_words' && id === 'sv22_25' ? '（需加配SV13P）' : '')).join('、')) || '未配置'; }
  const classroomTypes = ['授课', '全堂考试/练习'];
  function classroomTypeLabel(value) {
    if (['授课', '讲授课'].includes(value)) return '授课';
    if (['随堂练习', '全堂考试', '全堂练习/考试', '练习课', '全堂考试/练习'].includes(value)) return '全堂考试/练习';
    return '';
  }
  const anomalyTypes = [
    { id: 'teacher_absent', category: 'teacher', label: '教师考勤', ruleLabel: '迟到、早退分别判定，任一命中即触发', defaultSeverity: 'important', criteria: [
      { id: 'late_minutes', label: '迟到', operatorLabel: '超过', defaultValue: 5, unit: '分钟', min: 1, max: 30, help: '超过课表上课时间仍未到岗' },
      { id: 'early_leave_minutes', label: '早退', operatorLabel: '提前', defaultValue: 5, unit: '分钟', min: 1, max: 30, help: '早于课表下课时间离开教学区域' }
    ] },
    { id: 'teacher_phone', category: 'teacher', label: '教师异常行为', ruleLabel: '使用手机、打电话、疑似抽烟分别计次，任一命中即触发', defaultSeverity: 'serious', criteria: [
      { id: 'phone_count', label: '使用手机', operatorLabel: '达到', defaultValue: 2, unit: '次', min: 1, max: 20, help: '课堂内识别到使用手机行为' },
      { id: 'call_count', label: '打电话', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 20, help: '课堂内识别到接打电话行为' },
      { id: 'smoking_count', label: '抽烟', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 20, help: '课堂内识别到疑似抽烟行为' }
    ] },
    { id: 'teacher_misconduct', category: 'teacher', label: '体罚辱生', ruleLabel: '疑似体罚、疑似语言暴力分别计次，任一命中即触发', defaultSeverity: 'serious', defaultEnabled: false, criteria: [
      { id: 'corporal_count', label: '体罚', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 10, help: '识别到疑似体罚行为' },
      { id: 'verbal_count', label: '语言暴力', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 10, help: '识别到疑似侮辱或威胁性语言' }
    ] },
    { id: 'teacher_schedule', category: 'teacher', scene: 'break', label: '课间行为情况', ruleLabel: '提前到位、拖堂分别判定，任一命中即触发', defaultSeverity: 'important', criteria: [
      { id: 'arrival_lead_minutes', label: '提前到位', operatorLabel: '少于', defaultValue: 5, unit: '分钟', min: 1, max: 30, help: '距离上课开始的提前到位时间不足' },
      { id: 'overrun_minutes', label: '拖堂', operatorLabel: '超过', defaultValue: 5, unit: '分钟', min: 1, max: 30, help: '超过课表下课时间仍持续授课' }
    ] },
    { id: 'teacher_attire', category: 'teacher', label: '教师着装', ruleLabel: '3 分裤、5 分裤分别计次，任一命中即触发', defaultSeverity: 'normal', defaultEnabled: false, criteria: [
      { id: 'three_quarter_count', label: '3 分裤', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 10, help: '识别到对应着装后计次' },
      { id: 'five_quarter_count', label: '5 分裤', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 10, help: '识别到对应着装后计次' }
    ] },
    { id: 'teacher_sitting', category: 'teacher', label: '教师就坐', ruleLabel: '就坐、站立时长分别判定，任一命中即触发', defaultSeverity: 'normal', criteria: [
      { id: 'seated_minutes', label: '累计就坐', operatorLabel: '超过', defaultValue: 20, unit: '分钟', min: 1, max: 60, help: '课堂内累计处于就坐状态' },
      { id: 'standing_minutes', label: '累计站立', operatorLabel: '少于', defaultValue: 15, unit: '分钟', min: 1, max: 60, help: '课堂内累计处于站立状态' }
    ] },
    { id: 'teacher_mandarin', category: 'teacher', label: '不使用普通话教学', ruleLabel: '占比、持续时长分别判定，任一命中即触发', defaultSeverity: 'normal', defaultEnabled: false, criteria: [
      { id: 'non_mandarin_ratio', label: '非普通话占比', operatorLabel: '超过', defaultValue: 20, unit: '%', min: 1, max: 100, help: '课堂有效语音中非普通话内容占比' },
      { id: 'continuous_minutes', label: '连续非普通话', operatorLabel: '超过', defaultValue: 3, unit: '分钟', min: 1, max: 30, help: '单次连续使用非普通话的时长' }
    ] },
    { id: 'teacher_frequent_exit', category: 'teacher', label: '教师频繁出入教室', ruleLabel: '连续5分钟内出入次数大于学校设置值，按互不重叠的命中事件计数', defaultSeverity: 'important', criteria: [
      { id: 'exit_count', label: '连续5分钟内出入次数', operatorLabel: '大于', defaultValue: 2, unit: '次', min: 1, max: 20, help: '连续5分钟窗口和“大于”关系固定，只允许修改次数阈值' }
    ] },
    { id: 'student_discipline', category: 'student_class', label: '纪律情况', ruleLabel: '交头接耳、随意走动分别判定，任一命中即触发', defaultSeverity: 'normal', criteria: [
      { id: 'whisper_count', label: '交头接耳', operatorLabel: '达到', defaultValue: 3, unit: '次', min: 1, max: 30, help: '课堂内识别到交头接耳行为' },
      { id: 'leave_seat_seconds', label: '随意走动', operatorLabel: '持续超过', defaultValue: 30, unit: '秒', min: 5, max: 600, step: 5, help: '未获允许离开座位并持续走动' }
    ] },
    { id: 'class_count', category: 'student_class', label: '课堂人数异常', ruleLabel: '人数偏差、迟到、早退分别判定，任一命中即触发', defaultSeverity: 'important', criteria: [
      { id: 'deviation_percent', label: '人数偏差', operatorLabel: '超过', defaultValue: 20, unit: '%', min: 1, max: 100, help: '实到人数与课表应到人数的偏差' },
      { id: 'late_students', label: '学生迟到', operatorLabel: '达到', defaultValue: 3, unit: '人', min: 1, max: 50, help: '超过上课时间进入教室的学生人数' },
      { id: 'early_leave_students', label: '学生早退', operatorLabel: '达到', defaultValue: 3, unit: '人', min: 1, max: 50, help: '早于下课时间离开教室的学生人数' }
    ] },
    { id: 'student_participation', category: 'student_class', label: '学生参与度', ruleLabel: '按抬头率与学校设置的百分比阈值判断；实时取当前值，课后取整堂平均值', defaultSeverity: 'normal', criteria: [
      { id: 'head_ratio', label: '抬头率', operatorLabel: '低于', defaultValue: 10, unit: '%', min: 1, max: 100, help: '指标库默认10%，不使用旧综合得分或持续时长判断' }
    ] },
    { id: 'student_phone', category: 'student_class', label: '学生疑似使用手机', ruleLabel: '次数、持续时长分别判定，任一命中即触发', defaultSeverity: 'important', criteria: [
      { id: 'phone_count', label: '使用手机', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 20, help: '课堂内识别到疑似使用手机行为' },
      { id: 'continuous_seconds', label: '单次持续', operatorLabel: '超过', defaultValue: 10, unit: '秒', min: 5, max: 300, step: 5, help: '单次疑似使用手机的连续时长' }
    ] },
    { id: 'student_desk', category: 'student_class', label: '学生长时间趴桌', ruleLabel: '人数、持续时长分别判定，任一命中即触发', defaultSeverity: 'normal', criteria: [
      { id: 'people_count', label: '趴桌人数', operatorLabel: '达到', defaultValue: 1, unit: '人', min: 1, max: 50, help: '同时处于趴桌状态的学生人数' },
      { id: 'continuous_minutes', label: '连续趴桌', operatorLabel: '超过', defaultValue: 10, unit: '分钟', min: 1, max: 60, help: '单次连续趴桌的时长' }
    ] },
    { id: 'student_eating', category: 'student_class', label: '吃东西', ruleLabel: '人数、次数分别判定，任一命中即触发', defaultSeverity: 'normal', criteria: [
      { id: 'people_count', label: '涉及人数', operatorLabel: '达到', defaultValue: 1, unit: '人', min: 1, max: 50, help: '识别到吃东西行为的学生人数' },
      { id: 'eating_count', label: '行为次数', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 20, help: '课堂内识别到吃东西行为的次数' }
    ] },
    { id: 'fighting', category: 'student_break', label: '学生疑似打斗', ruleLabel: '人数、持续时长分别判定，任一命中即触发', defaultSeverity: 'serious', criteria: [
      { id: 'people_count', label: '涉及人数', operatorLabel: '达到', defaultValue: 2, unit: '人', min: 2, max: 20, help: '课间疑似参与打斗的学生人数' },
      { id: 'continuous_seconds', label: '行为持续', operatorLabel: '超过', defaultValue: 5, unit: '秒', min: 1, max: 300, help: '疑似打斗行为连续持续的时长' }
    ] },
    { id: 'chasing', category: 'student_break', label: '学生追逐', ruleLabel: '人数、持续时长分别判定，任一命中即触发', defaultSeverity: 'important', criteria: [
      { id: 'people_count', label: '涉及人数', operatorLabel: '达到', defaultValue: 2, unit: '人', min: 2, max: 50, help: '课间参与追逐或打闹的学生人数' },
      { id: 'continuous_seconds', label: '行为持续', operatorLabel: '超过', defaultValue: 20, unit: '秒', min: 5, max: 600, step: 5, help: '追逐或打闹行为连续持续的时长' }
    ] }
  ];

  anomalyTypes.splice(2, 0, { id: 'teacher_sensitive_words', category: 'teacher', label: '敏感词', ruleLabel: '涉黄、涉政、涉暴的发言次数达到学校设置值时触发', defaultSeverity: 'important', applicableScene: '课堂中', signalSource: '教师全景音频 · ASR', criteria: [
    { id: 'sensitive_count', label: '敏感词发言', operatorLabel: '达到', defaultValue: 1, unit: '次', min: 1, max: 100, help: '展示敏感词、次数、发生时间与对应句子；演示文本脱敏' }
  ] });

  const metricProfiles = {
    teacher_absent: { applicableScene: '课前、课堂与下课边界', signalSource: '课表 + 教师全景', observationWindow: '上课前 10 分钟至下课后 10 分钟', aggregation: '按单节课堂分别计算迟到和早退', unavailablePolicy: '课表缺失或教师画面不可用时不输出结论', evidenceRequirement: '保留教师到岗或离岗时间点及对应画面', confidencePolicy: '人员识别与课表时间均有效时才生成异常' },
    teacher_phone: { applicableScene: '课堂中', signalSource: '教师全景', observationWindow: '整节课堂', aggregation: '同类行为按独立事件计次', unavailablePolicy: '教师画面遮挡或清晰度不足时不输出结论', evidenceRequirement: '每次事件保留前后视频片段', confidencePolicy: '达到事件识别门槛后再与次数规则比较', governanceNote: '抽烟为敏感行为，仅在学校制度允许且模型能力通过专项验收后启用。' },
    teacher_misconduct: { applicableScene: '课堂中', signalSource: '教师全景 + 课堂音频', observationWindow: '整节课堂', aggregation: '体罚与疑似语言暴力分别计次', unavailablePolicy: '音频缺失时不判断语言类观测点', evidenceRequirement: '保留对应画面、音频时间点与文本片段', confidencePolicy: '仅作为疑似线索，不替代人工事实认定', governanceNote: '属于高敏感指标，通知文案必须使用“疑似”，并限制证据访问范围。' },
    teacher_schedule: { applicableScene: '课前与课后课间', signalSource: '课表 + 教师全景 + 课堂音频', observationWindow: '上课前 10 分钟与下课后 10 分钟', aggregation: '提前到位与拖堂分别计算时长', unavailablePolicy: '课表或连续视频缺失时不输出结论', evidenceRequirement: '保留课堂边界前后的时间片段', confidencePolicy: '以课表时间为唯一边界基准' },
    teacher_attire: { applicableScene: '课堂中', signalSource: '教师全景', observationWindow: '教师可见且站立的有效画面', aggregation: '同一课堂同类着装只计一次', unavailablePolicy: '下半身不可见或遮挡时不输出结论', evidenceRequirement: '保留可辨识着装的最短必要片段', confidencePolicy: '画面质量和人体关键点均满足门槛才判断', governanceNote: '是否启用由学校制度和合规评审决定，默认不应作为教师能力评价。' },
    teacher_sitting: { applicableScene: '课堂中', signalSource: '教师全景', observationWindow: '整节课堂有效教学时段', aggregation: '累计就坐与累计站立分别汇总', unavailablePolicy: '教师持续离开画面时标记无结论', evidenceRequirement: '保留状态变化时间点并支持整段回看', confidencePolicy: '有效跟踪时长达到课堂时长 80% 才输出' },
    teacher_mandarin: { applicableScene: '课堂中', signalSource: '课堂音频', observationWindow: '有效教师语音片段', aggregation: '计算非普通话占比和最长连续时长', unavailablePolicy: '无音频、噪声过大或教师声纹不可分离时不输出结论', evidenceRequirement: '保留音频时间点与脱敏文本片段', confidencePolicy: '有效语音时长达到课堂时长 60% 才输出', governanceNote: '方言课程、双语课程及特殊教学场景应支持停用或排除。' },
    teacher_frequent_exit: { applicableScene: '课堂中', signalSource: '教师全景 + 人脸识别', observationWindow: '连续5分钟', aggregation: '窗口内次数大于阈值时命中，按互不重叠的命中事件分别计数', unavailablePolicy: '教师身份或出入口区域不可辨识时不输出结论', evidenceRequirement: '保留每次出入时间和前后回看片段', confidencePolicy: '同一教师身份连续跟踪后再累计次数' },
    student_discipline: { applicableScene: '课堂中', signalSource: '学生全景', observationWindow: '整节课堂', aggregation: '交头接耳计次，随意走动按连续时长', unavailablePolicy: '学生画面覆盖不足时不输出结论', evidenceRequirement: '保留事件位置、时间与前后片段', confidencePolicy: '人数和行为轨迹同时满足门槛才生成线索' },
    class_count: { applicableScene: '课堂中及课堂边界', signalSource: '学生全景 + 班级应到名单', observationWindow: '开课后 5 分钟、课堂中与下课前 5 分钟', aggregation: '人数偏差、迟到人数和早退人数分别统计', unavailablePolicy: '应到人数缺失或画面无法覆盖全班时不输出结论', evidenceRequirement: '保留人数统计时点与出入画面片段', confidencePolicy: '稳定人数统计连续满足 30 秒后输出' },
    student_participation: { applicableScene: '课堂中', signalSource: '学生全景', observationWindow: '实时当前值；课后整堂平均值', aggregation: '统计抬头率并与学校百分比阈值比较，课后曲线按5分钟采样展示', unavailablePolicy: '尚无有效识别结果时不输出数值', evidenceRequirement: '保留抬头率趋势及峰谷时段', confidencePolicy: '仅表达课堂状态，不作为学生或教师能力评分' },
    student_phone: { applicableScene: '课堂中', signalSource: '学生全景', observationWindow: '整节课堂', aggregation: '按对象合并相邻事件并计算单次时长', unavailablePolicy: '手部区域或终端不可辨识时不输出结论', evidenceRequirement: '保留疑似使用终端的局部区域和前后片段', confidencePolicy: '物体识别与动作持续时长同时满足门槛' },
    student_desk: { applicableScene: '课堂中', signalSource: '学生全景', observationWindow: '整节课堂', aggregation: '按人数与连续趴桌时长分别判断', unavailablePolicy: '座位区域遮挡或学生不可见时不输出结论', evidenceRequirement: '保留连续状态的起止时间与画面', confidencePolicy: '连续跟踪不中断才累计时长' },
    student_eating: { applicableScene: '课堂中', signalSource: '学生全景', observationWindow: '整节课堂', aggregation: '按对象和独立行为事件计数', unavailablePolicy: '手部与口部区域不可辨识时不输出结论', evidenceRequirement: '保留事件时间、位置与前后片段', confidencePolicy: '动作与物体识别同时满足门槛' },
    fighting: { applicableScene: '课前与课后课间', signalSource: '学生全景', observationWindow: '课前 10 分钟与课后 10 分钟', aggregation: '按参与人数和连续行为时长判断', unavailablePolicy: '课间视频缺失或人群严重遮挡时不输出结论', evidenceRequirement: '保留事件全程、参与区域和前后片段', confidencePolicy: '仅生成“疑似打斗”线索，不自动作事实定性', governanceNote: '应提供快速回看，不自动产生纪律处分结论。' },
    chasing: { applicableScene: '课前与课后课间', signalSource: '学生全景', observationWindow: '课前 10 分钟与课后 10 分钟', aggregation: '按参与人数和连续移动轨迹判断', unavailablePolicy: '课间视频缺失或轨迹不可连续跟踪时不输出结论', evidenceRequirement: '保留完整追逐轨迹和前后片段', confidencePolicy: '排除正常进出教室后再生成线索' }
  };

  anomalyTypes.forEach((item) => Object.assign(item, metricProfiles[item.id] || {}));

  const categories = {
    teacher: '教师课堂行为',
    student_class: '学生课堂行为',
    student_break: '学生课间行为'
  };

  const categoryGroups = {
    teacher: { label: '教师课堂行为', categoryIds: ['teacher'] },
    student: { label: '学生行为', categoryIds: ['student_class', 'student_break'] }
  };

  const categoryScenes = {
    teacher: '',
    student_class: '课堂中',
    student_break: '课间'
  };

  const statusLabels = {
    waiting: '等待视频',
    analyzing: '分析中',
    complete_none: '分析完成—无异常',
    complete_issue: '分析完成—有疑似线索',
    partial: '分析完成—部分失败',
    failed: '分析失败'
  };

  const resultLabels = {
    unprocessed: '未处理',
    formal: '正式问题',
    false: '误报',
    uncertain: '暂不确定',
    deleted: '人工删除'
  };

  const severityLabels = { normal: '一般', important: '重要', serious: '严重' };

  function day(offset, hour, minute) {
    const d = new Date(DEMO_NOW);
    d.setDate(d.getDate() - offset);
    d.setHours(hour || 9, minute || 0, 0, 0);
    return d.toISOString();
  }

  function anomalyOccurrenceSecond(anomalyType, session, clueIndex, anomalyIndex) {
    const durationSeconds = session.duration * 60;
    const breakSeconds = 600;
    const classStart = 0;
    const classEnd = durationSeconds;
    const breakOnly = anomalyType.category === 'student_break' || anomalyType.scene === 'break';
    const offsetSeed = clueIndex * 173 + anomalyIndex * 221;
    if (breakOnly) {
      const useEndingBreak = (clueIndex + anomalyIndex) % 2 === 1;
      if (!useEndingBreak) return -breakSeconds + 120 + (offsetSeed % (breakSeconds - 240));
      return classEnd + 90 + (offsetSeed % (breakSeconds - 180));
    }
    const safeStart = Math.min(classEnd - 90, classStart + 90);
    const safeSpan = Math.max(60, classEnd - safeStart - 90);
    return safeStart + (offsetSeed % safeSpan);
  }

  function createSeedData() {
    const region = { id: 'r1', name: '青川区' };
    const schools = [
      { id: 's1', regionId: 'r1', name: '青川实验小学', shortName: '实验小学' },
      { id: 's2', regionId: 'r1', name: '春华中学', shortName: '春华中学' },
      { id: 's3', regionId: 'r1', name: '启明小学', shortName: '启明小学' }
    ];
    const classes = [
      { id: 'c11', schoolId: 's1', name: '三年级1班', expected: 42, homeroomId: 'p12' },
      { id: 'c12', schoolId: 's1', name: '四年级2班', expected: 40, homeroomId: 'p13' },
      { id: 'c13', schoolId: 's1', name: '五年级1班', expected: 45, homeroomId: 'p14' },
      { id: 'c21', schoolId: 's2', name: '七年级3班', expected: 48, homeroomId: 'p22' },
      { id: 'c22', schoolId: 's2', name: '八年级2班', expected: 46, homeroomId: 'p23' },
      { id: 'c31', schoolId: 's3', name: '二年级2班', expected: 38, homeroomId: 'p32' },
      { id: 'c32', schoolId: 's3', name: '六年级1班', expected: 43, homeroomId: 'p33' }
    ];
    const people = [
      { id: 'p10', schoolId: 's1', name: '林静', role: '校级管理员', position: '教导主任' },
      { id: 'p11', schoolId: 's1', name: '李明远', role: '任课教师' },
      { id: 'p12', schoolId: 's1', name: '周雨桐', role: '班主任' },
      { id: 'p13', schoolId: 's1', name: '王海燕', role: '班主任' },
      { id: 'p14', schoolId: 's1', name: '陈思远', role: '任课教师' },
      { id: 'p15', schoolId: 's1', name: '谢文华', role: '校级管理员', position: '校长/副校长' },
      { id: 'p16', schoolId: 's1', name: '马睿', role: '校级管理员', position: '教研组长' },
      { id: 'p20', schoolId: 's2', name: '方立新', role: '校级管理员', position: '教导主任' },
      { id: 'p21', schoolId: 's2', name: '赵文博', role: '任课教师' },
      { id: 'p22', schoolId: 's2', name: '刘晓晴', role: '班主任' },
      { id: 'p23', schoolId: 's2', name: '孙嘉诚', role: '班主任' },
      { id: 'p24', schoolId: 's2', name: '杜若岚', role: '校级管理员', position: '校长/副校长' },
      { id: 'p25', schoolId: 's2', name: '顾明川', role: '校级管理员', position: '教研组长' },
      { id: 'p30', schoolId: 's3', name: '郑欣', role: '校级管理员', position: '教导主任' },
      { id: 'p31', schoolId: 's3', name: '吴佳宁', role: '任课教师' },
      { id: 'p32', schoolId: 's3', name: '何俊杰', role: '班主任' },
      { id: 'p33', schoolId: 's3', name: '张雅婷', role: '班主任' },
      { id: 'p34', schoolId: 's3', name: '许安澜', role: '校级管理员', position: '校长/副校长' },
      { id: 'p35', schoolId: 's3', name: '蒋书言', role: '校级管理员', position: '教研组长' },
      { id: 'p90', regionId: 'r1', name: '宋倩', role: '区域管理员' },
      { id: 'p91', regionId: 'r1', name: '高云峰', role: '区域教研员' }
    ];
    const rooms = [
      { id: 'rm11', schoolId: 's1', name: '博学楼301录播教室', cameras: 3, hasVideo: true },
      { id: 'rm12', schoolId: 's1', name: '启智楼402录播教室', cameras: 2, hasVideo: true },
      { id: 'rm13', schoolId: 's1', name: '综合楼报告厅', cameras: 3, hasVideo: true },
      { id: 'rm21', schoolId: 's2', name: '求真楼201录播教室', cameras: 2, hasVideo: true },
      { id: 'rm22', schoolId: 's2', name: '格物楼305录播教室', cameras: 3, hasVideo: true },
      { id: 'rm31', schoolId: 's3', name: '启明楼101录播教室', cameras: 2, hasVideo: true },
      { id: 'rm32', schoolId: 's3', name: '启明楼203录播教室', cameras: 2, hasVideo: true }
    ];
    const schoolMap = {
      s1: { classes: ['c11', 'c12', 'c13'], teachers: ['p11', 'p12', 'p13', 'p14'], rooms: ['rm11', 'rm12', 'rm13'] },
      s2: { classes: ['c21', 'c22'], teachers: ['p21', 'p22', 'p23'], rooms: ['rm21', 'rm22'] },
      s3: { classes: ['c31', 'c32'], teachers: ['p31', 'p32', 'p33'], rooms: ['rm31', 'rm32'] }
    };

    const sessions = [];
    let sessionNo = 1;
    const subjects = ['语文', '数学', '英语', '科学', '道德与法治'];
    schools.forEach((school, schoolIndex) => {
      const count = school.id === 's1' ? 12 : 8;
      for (let i = 0; i < count; i += 1) {
        const map = schoolMap[school.id];
        sessions.push({
          id: `ss${sessionNo}`,
          schoolId: school.id,
          classId: map.classes[i % map.classes.length],
          teacherId: map.teachers[i % map.teachers.length],
          roomId: map.rooms[i % map.rooms.length],
          subject: subjects[(i + schoolIndex) % subjects.length],
          startAt: day(1 + ((i * 2 + schoolIndex) % 28), 8 + (i % 5), i % 2 ? 40 : 0),
          duration: 40 + (i % 3) * 5,
          cameraCount: rooms.find((r) => r.id === map.rooms[i % map.rooms.length]).cameras,
          videoDeleted: school.id === 's1' && i === 7
        });
        sessionNo += 1;
      }
    });

    const defaultEnabledTypes = anomalyTypes.reduce((acc, item) => { acc[item.id] = item.defaultEnabled !== false; return acc; }, {});
    const defaultCriteria = anomalyTypes.reduce((acc, item) => { acc[item.id] = Object.fromEntries((item.criteria || []).map((criterion) => [criterion.id, criterion.defaultValue])); return acc; }, {});
    const taskCycle = ['complete_issue', 'complete_issue', 'complete_none', 'partial', 'complete_issue', 'failed', 'waiting', 'analyzing'];
    const tasks = sessions.map((session, index) => {
      const status = taskCycle[index % taskCycle.length];
      const failures = status === 'partial'
        ? [
            { typeId: 'student_discipline', reason: '关键画面清晰度不足' },
            { typeId: 'student_phone', reason: '该画面清晰度不足' }
          ]
        : status === 'failed'
          ? [{ typeId: 'all', reason: index % 2 ? '课堂结束后24小时仍未获取到录播视频' : '视频文件损坏，无法解析' }]
          : [];
      return {
        id: `task${index + 1}`,
        sessionId: session.id,
        status,
        videoStatus: session.videoDeleted ? 'deleted' : status === 'waiting' ? 'waiting' : 'ready',
        createdAt: session.startAt,
        completedAt: ['complete_issue', 'complete_none', 'partial', 'failed'].includes(status) ? day(Math.max(0, 1 + (index % 27)), 17, 20) : null,
        failures,
        modelVersion: `classroom-ai-2.${3 + (index % 3)}`,
        ruleSnapshot: { version: `R${1 + (index % 4)}.0`, capturedAt: session.startAt, preClassMinutes: 10, postClassMinutes: 10, dictionaryVersion: 'V1.0-r13', enabledTypes: JSON.parse(JSON.stringify(defaultEnabledTypes)), criteria: JSON.parse(JSON.stringify(defaultCriteria)) }
      };
    });

    const resultTasks = tasks.filter((t) => ['complete_issue', 'complete_none', 'partial'].includes(t.status));
    let partialNo = 0;
    const clues = resultTasks.map((task, index) => {
      const session = sessions.find((s) => s.id === task.sessionId);
      const categoryList = ['teacher', 'student_class', 'student_break'];
      const category = categoryList[index % categoryList.length];
      const types = anomalyTypes.filter((t) => t.category === category);
      const classInfo = classes.find((c) => c.id === session.classId);
      const partialIndex = task.status === 'partial' ? partialNo++ : -1;
      const deletedAiScenario = task.status === 'complete_issue' && index === 4;
      const manualScenario = false;
      const anomalyCount = task.status === 'complete_none'
        ? 0
        : task.status === 'partial'
          ? (partialIndex % 2 === 0 ? 1 : 0)
          : (index % 3 === 0 ? 2 : 1);
      const anomalies = Array.from({ length: anomalyCount }, (_, anomalyIndex) => {
        const type = types[(index * 2 + anomalyIndex) % types.length];
        const isTeacher = category === 'teacher';
        const source = manualScenario ? 'manual' : 'ai';
        const deleted = deletedAiScenario;
        const recipients = deleted ? [] : [isTeacher ? session.teacherId : classInfo.homeroomId];
        return {
          id: `a${index + 1}_${anomalyIndex + 1}`,
          source,
          typeId: type.id,
          category,
          objectKind: isTeacher ? 'teacher' : anomalyIndex % 2 ? 'position' : 'class',
          teacherId: isTeacher ? session.teacherId : null,
          classId: isTeacher ? null : session.classId,
          position: isTeacher ? '讲台及主要教学区域' : anomalyIndex % 2 ? '画面右侧第二区域' : '整个班级',
          occurredSecond: anomalyOccurrenceSecond(type, session, index, anomalyIndex),
          evidence: [],
          result: deleted ? 'deleted' : 'formal',
          severity: type.defaultSeverity,
          recipients,
          submitted: true,
          repeat: type.id === 'teacher_sitting' && session.teacherId === 'p11',
          confidence: 88 + ((index + anomalyIndex) % 8),
          rationale: `${type.criteria?.[0]?.label || type.label}观测结果达到学校当前判定定义`,
          deleted,
          manualNote: source === 'manual' ? '巡课人员结合课堂实际补充记录' : ''
        };
      });
      anomalies.forEach((anomaly, anomalyIndex) => {
        anomaly.evidence = [{ id: `e${index}_${anomalyIndex}_1`, start: Math.max(-600, anomaly.occurredSecond - 20), end: Math.min(session.duration * 60 + 600, anomaly.occurredSecond + 32), camera: anomaly.category === 'teacher' ? 1 : 2 }];
      });
      const aiBaseline = anomalies.filter((item) => item.source === 'ai').map((item) => ({
        ...JSON.parse(JSON.stringify(item)),
        result: 'formal',
        deleted: false,
        recipients: []
      }));
      const adjusted = deletedAiScenario || manualScenario;
      const visibleCount = anomalies.filter((item) => !item.deleted).length;
      const completeness = task.status === 'partial' ? 'partial' : 'complete';
      return {
        id: `clue${index + 1}`,
        taskId: task.id,
        sessionId: session.id,
        classroomType: classroomTypes[index % classroomTypes.length],
        category,
        aiCreatedAt: day(Math.max(0, 1 + (index % 27)), 18, 5),
        aiOriginalCount: aiBaseline.length,
        aiBaseline,
        revision: adjusted ? 2 : 1,
        lastUpdatedAt: adjusted ? day(Math.max(0, index % 20), 16, 30) : null,
        lastUpdatedBy: adjusted ? (index % 2 ? '林静' : '方立新') : null,
        conflictDemo: false,
        conflictTriggered: false,
        anomalies,
        currentResult: {
          anomalyStatus: visibleCount ? 'issue' : 'none',
          completeness,
          issueCount: visibleCount,
          unavailableCount: task.failures.filter((item) => item.typeId !== 'all').length,
          adjusted
        },
        history: adjusted
          ? [{
              version: 1,
              author: index % 2 ? '林静' : '方立新',
              at: day(Math.max(0, index % 20), 16, 30),
              summary: deletedAiScenario ? '删除 AI 异常后重新计算课堂结果' : '人工新增异常后重新计算课堂结果',
              diff: `AI 原始异常 ${aiBaseline.length} 项，当前有效异常 ${visibleCount} 项`,
              snapshot: JSON.parse(JSON.stringify(anomalies))
            }]
          : []
      };
    });

    // 历史结果严格使用课堂创建时的规则快照；种子异常和失败指标必须属于当时启用的指标。
    clues.forEach((clue) => {
      const sourceTask = tasks.find((item) => item.id === clue.taskId);
      [...clue.anomalies, ...(sourceTask?.failures || [])].forEach((item) => {
        if (item.typeId && item.typeId !== 'all') sourceTask.ruleSnapshot.enabledTypes[item.typeId] = true;
      });
    });

    // 让李明远在近30天重复出现同一类型，支持重点提醒演示。
    clues.filter((clue) => clue.category === 'teacher').slice(0, 3).forEach((clue) => {
      const session = sessions.find((s) => s.id === clue.sessionId);
      session.teacherId = 'p11';
      clue.anomalies.forEach((a) => {
        a.teacherId = 'p11';
        if (a.typeId === 'teacher_sitting' || a.typeId === 'teacher_absent') a.repeat = true;
      });
      clue.aiBaseline.forEach((a) => {
        a.teacherId = 'p11';
        if (a.typeId === 'teacher_sitting' || a.typeId === 'teacher_absent') a.repeat = true;
      });
    });

    const rules = {};
    schools.forEach((school, idx) => {
      const schoolRooms = rooms.filter((r) => r.schoolId === school.id);
      rules[school.id] = {
        version: `R${idx + 2}.0`,
        updatedAt: day(4 + idx, 15, 0),
        effectiveFrom: day(4 + idx, 15, 0),
        updatedBy: idx === 0 ? '林静' : idx === 1 ? '方立新' : '郑欣',
        enabledRooms: schoolRooms.map((r) => r.id),
        preClassMinutes: 10,
        postClassMinutes: 10,
        classroomTypeEnabled: true,
        enabledTypes: anomalyTypes.reduce((acc, t) => { acc[t.id] = t.defaultEnabled !== false; return acc; }, {}),
        thresholds: anomalyTypes.reduce((acc, t) => { acc[t.id] = t.criteria?.[0]?.defaultValue ?? null; return acc; }, {}),
        criteria: anomalyTypes.reduce((acc, t) => {
          acc[t.id] = Object.fromEntries((t.criteria || []).map((criterion) => [criterion.id, criterion.defaultValue]));
          return acc;
        }, {}),
        severityDefaults: anomalyTypes.reduce((acc, t) => { acc[t.id] = t.defaultSeverity; return acc; }, {}),
        repeat: anomalyTypes.filter((t) => t.category === 'teacher').reduce((acc, t) => {
          acc[t.id] = { days: 30, times: 3 };
          return acc;
        }, {}),
        notifyTeacher: ['role:teacher', 'role:director'],
        notifyStudent: ['role:homeroom', 'role:director'],
        allowFullVideo: idx === 0
      };
    });

    clues.forEach((clue) => {
      const session = sessions.find((item) => item.id === clue.sessionId);
      const director = people.find((item) => item.schoolId === session.schoolId && item.position === '教导主任');
      clue.anomalies.filter((item) => item.result === 'formal' && !item.deleted).forEach((item) => {
        if (director && !item.recipients.includes(director.id)) item.recipients.push(director.id);
      });
    });

    if (clues[0]) {
      clues[0].lessonReview = {
        tags: ['目标明确', '课堂秩序良好'],
        comment: '课堂目标清晰，师生互动自然，建议继续关注个别学生的参与情况。',
        rubric: { objective: '5', organization: '4', interaction: '4', engagement: '4', achievement: '4' },
        updatedAt: day(0, 16, 0),
        updatedBy: '林静'
      };
    }

    const formalIssues = [];
    clues.forEach((clue) => {
      clue.anomalies.filter((a) => a.result === 'formal' && !a.deleted).forEach((a) => {
        formalIssues.push({
          id: `fi_${clue.id}_${a.id}`,
          clueId: clue.id,
          anomalyId: a.id,
          active: true,
          severity: a.severity,
          repeat: !!a.repeat,
          source: a.source,
          createdAt: clue.lastUpdatedAt || clue.aiCreatedAt
        });
      });
    });

    const notifications = [];
    let noticeNo = 1;
    clues.forEach((clue) => {
      const session = sessions.find((s) => s.id === clue.sessionId);
      const byRecipient = {};
      clue.anomalies.filter((a) => a.result === 'formal' && !a.deleted).forEach((a) => {
        a.recipients.forEach((recipientId) => {
          if (!byRecipient[recipientId]) byRecipient[recipientId] = [];
          byRecipient[recipientId].push(a.id);
        });
      });
      Object.entries(byRecipient).forEach(([recipientId, anomalyIds]) => {
        const afterSnapshot = clue.anomalies.filter((a) => anomalyIds.includes(a.id)).map((a) => JSON.parse(JSON.stringify(a)));
        notifications.push({
          id: `n${noticeNo}`,
          schoolId: session.schoolId,
          sessionId: session.id,
          clueId: clue.id,
          recipientId,
          kind: 'formal',
          title: '课堂巡课问题提醒',
          sentAt: clue.lastUpdatedAt || clue.aiCreatedAt,
          anomalyIds,
          before: [],
          after: anomalyIds,
          beforeSnapshot: [],
          afterSnapshot,
          read: noticeNo % 3 !== 0
        });
        noticeNo += 1;
      });
    });

    // 提供更正和撤回通知初始样例。
    const personalNotice = notifications.find((item) => item.recipientId === 'p10');
    if (personalNotice) {
      const correctionBefore = JSON.parse(JSON.stringify(personalNotice.afterSnapshot));
      const correctionAfter = JSON.parse(JSON.stringify(correctionBefore.slice(0, 1)));
      if (correctionAfter[0]) correctionAfter[0].occurredSecond += 90;
      notifications.push({ ...personalNotice, id: `n${noticeNo++}`, kind: 'correction', title: '课堂巡课问题更正通知', sentAt: day(1, 17, 20), before: personalNotice.anomalyIds, after: personalNotice.anomalyIds.slice(0, 1), beforeSnapshot: correctionBefore, afterSnapshot: correctionAfter, read: false });
      notifications.push({ ...personalNotice, id: `n${noticeNo++}`, kind: 'withdraw', title: '课堂巡课问题撤回通知', sentAt: day(2, 11, 10), before: personalNotice.anomalyIds, after: [], beforeSnapshot: JSON.parse(JSON.stringify(personalNotice.afterSnapshot)), afterSnapshot: [], read: true });
    }

    const exportRecords = [
      { id: 'export-ready-p10', userId: 'p10', fileName: 'AI巡课分析结果_20260817.xls', createdAt: day(1, 15, 20), status: 'ready', expiresAt: day(-13, 15, 20), snapshot: [] },
      { id: 'export-failed-p10', userId: 'p10', fileName: 'AI巡课分析结果_20260816.xls', createdAt: day(2, 10, 5), status: 'failed', expiresAt: '', snapshot: [] },
      { id: 'export-ready-p90', userId: 'p90', fileName: '青川区AI巡课分析结果_20260817.xls', createdAt: day(1, 14, 10), status: 'ready', expiresAt: day(-13, 14, 10), snapshot: [] },
      { id: 'export-failed-p90', userId: 'p90', fileName: '青川区AI巡课分析结果_20260816.xls', createdAt: day(2, 9, 30), status: 'failed', expiresAt: '', snapshot: [] }
    ];

    // Already-formed results survive later video loss; these are reachable QA examples.
    const partialVideo = sessions.find(item => item.id === clues.find(item => item.id === 'clue3')?.sessionId);
    if (partialVideo) partialVideo.videoAvailability = { teacher: true, students: true, computer: false };
    const removedVideo = sessions.find(item => item.id === clues.find(item => item.id === 'clue8')?.sessionId);
    if (removedVideo) { removedVideo.videoDeleted = true; tasks.find(item => item.sessionId === removedVideo.id).videoStatus = 'deleted'; }

    return {
      schemaVersion: 21,
      timeContractVersion: 2,
      demoVersion: DEMO_VERSION,
      generatedAt: DEMO_NOW,
      region,
      schools,
      classes,
      people,
      rooms,
      sessions,
      tasks,
      clues,
      formalIssues,
      notifications,
      exportRecords,
      rules,
      anomalyTypes,
      categories,
      categoryGroups,
      categoryScenes,
      statusLabels,
      resultLabels,
      severityLabels
    };
  }

  function upgradeData(database) {
    if (database.timeContractVersion !== 2) {
      for (const result of database.clues || []) {
        const ss = database.sessions.find(item => item.id === result.sessionId);
        if (!ss) continue;
        const duration = ss.duration * 60, formerBreak = Math.min(600, Math.floor(duration / 3));
        for (const item of [...(result.anomalies || []), ...(result.aiBaseline || [])]) {
          const metric = anomalyTypes.find(metric => metric.id === item.typeId);
          if (metric?.scene === 'break' || metric?.category === 'student_break') {
            item.occurredSecond = item.occurredSecond < formerBreak ? item.occurredSecond - formerBreak : item.occurredSecond + formerBreak;
            (item.evidence || []).forEach(evidence => { evidence.start = Math.max(-600, item.occurredSecond - 20); evidence.end = Math.min(duration + 600, item.occurredSecond + 32); });
          }
        }
      }
    }
    for (const item of database.tasks || []) {
      item.ruleSnapshot ||= {};
      item.ruleSnapshot.preClassMinutes ??= 10;
      item.ruleSnapshot.postClassMinutes ??= 10;
      item.ruleSnapshot.dictionaryVersion ??= 'V1.0-r13';
      item.ruleSnapshot.capturedAt ||= database.sessions.find(ss => ss.id === item.sessionId)?.startAt;
    }
    for (const rule of Object.values(database.rules || {})) {
      rule.preClassMinutes ??= 10; rule.postClassMinutes ??= 10;
      rule.classroomTypeEnabled ??= true;
      rule.dictionaryVersion ??= 'V1.0-r13';
      rule.enabledTypes ||= {};
      rule.criteria ||= {};
      anomalyTypes.forEach((metric) => {
        if (rule.enabledTypes[metric.id] === undefined) rule.enabledTypes[metric.id] = metric.defaultEnabled !== false;
        rule.criteria[metric.id] ||= Object.fromEntries((metric.criteria || []).map((criterion) => [criterion.id, criterion.defaultValue]));
      });
    }
    for (const task of database.tasks || []) {
      task.ruleSnapshot ||= {};
      task.ruleSnapshot.classroomTypeEnabled ??= true;
      task.ruleSnapshot.enabledTypes ||= {};
      task.ruleSnapshot.criteria ||= {};
      anomalyTypes.forEach((metric) => {
        if (task.ruleSnapshot.enabledTypes[metric.id] === undefined) task.ruleSnapshot.enabledTypes[metric.id] = metric.id === 'teacher_sensitive_words' ? false : metric.defaultEnabled !== false;
        task.ruleSnapshot.criteria[metric.id] ||= Object.fromEntries((metric.criteria || []).map((criterion) => [criterion.id, criterion.defaultValue]));
      });
    }
    database.anomalyTypes = anomalyTypes;
    (database.clues || []).forEach((result) => {
      result.classroomType = classroomTypeLabel(result.classroomType) || result.classroomType;
    });
    database.schemaVersion = 21; database.timeContractVersion = 2; database.demoVersion = DEMO_VERSION;
    return database;
  }

  window.AIPCDemoData = {
    deviceModels, demoBoundDevices, deviceModel, metricSupported, modelSupportLabel, classroomTypeLabel,
    DEMO_NOW,
    DEMO_VERSION,
    anomalyTypes,
    categories,
    categoryGroups,
    categoryScenes,
    statusLabels,
    resultLabels,
    severityLabels,
    classroomTypes,
    createSeedData,
    upgradeData
  };
})();
