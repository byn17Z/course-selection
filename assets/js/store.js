/* global window */
(function (global) {
  'use strict';

  var CS = global.CS = global.CS || {};
  var M = CS.model;
  var T = CS.time;

  var FORMAT = 'course-selection';
  var VERSION = 1;
  var STORAGE_KEY = 'course-selection:v1';

  function emptyAutoGen() {
    return { targetCount: null, requiredCodes: [], excludedSlots: [] };
  }

  function makePlan(name, selected, autoGen) {
    return {
      id: M.uid('plan'),
      name: name || '方案',
      selected: Array.isArray(selected) ? selected.slice() : [],
      autoGen: autoGen ? cloneJson(autoGen) : emptyAutoGen()
    };
  }

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createEmptyProject() {
    var project = {
      format: FORMAT,
      version: VERSION,
      courses: [],
      plans: [],
      activePlanId: null
    };
    var plan = makePlan('方案 1', [], emptyAutoGen());
    project.plans.push(plan);
    project.activePlanId = plan.id;
    return project;
  }

  function createSampleProject() {
    var courses = [
      {
        id: 'c_cs101_01', code: 'CS101', section: '01', name: '程序设计基础', teacher: '张明',
        meetings: [
          { day: 1, start: 8 * 60, end: 9 * 60 + 40 },
          { day: 3, start: 8 * 60, end: 9 * 60 + 40 }
        ],
        related: []
      },
      {
        id: 'c_cs101_02', code: 'CS101', section: '02', name: '程序设计基础', teacher: '李华',
        meetings: [
          { day: 2, start: 8 * 60, end: 9 * 60 + 40 },
          { day: 4, start: 8 * 60, end: 9 * 60 + 40 }
        ],
        related: []
      },
      {
        id: 'c_ma101_01', code: 'MA101', section: '01', name: '高等数学', teacher: '王芳',
        meetings: [{ day: 1, start: 10 * 60, end: 11 * 60 + 40 }],
        related: []
      },
      {
        id: 'c_ph101_01', code: 'PH101', section: '01', name: '大学物理', teacher: '赵强',
        meetings: [
          { day: 2, start: 10 * 60, end: 11 * 60 + 40 },
          { day: 4, start: 10 * 60, end: 11 * 60 + 40 }
        ],
        related: []
      },
      {
        id: 'c_cs201_01', code: 'CS201', section: '01', name: '算法设计', teacher: '张明',
        meetings: [{ day: 1, start: 14 * 60, end: 15 * 60 + 40 }],
        related: ['c_cs201l_1', 'c_cs201l_2']
      },
      {
        id: 'c_cs201l_1', code: 'CS201L', section: 'L1', name: '算法设计实验', teacher: '刘洋',
        meetings: [{ day: 3, start: 14 * 60, end: 15 * 60 + 40 }],
        related: []
      },
      {
        id: 'c_cs201l_2', code: 'CS201L', section: 'L2', name: '算法设计实验', teacher: '刘洋',
        meetings: [{ day: 5, start: 14 * 60, end: 15 * 60 + 40 }],
        related: []
      },
      {
        id: 'c_ai101_01', code: 'AI101', section: '01', name: '人工智能导论', teacher: '陈静',
        meetings: [{ day: 5, start: 10 * 60, end: 11 * 60 + 40 }],
        related: []
      }
    ];

    var planA = makePlan('方案 A', ['c_cs101_01', 'c_ma101_01', 'c_cs201_01', 'c_cs201l_1'], {
      targetCount: 4,
      requiredCodes: ['CS101', 'MA101', 'CS201'],
      excludedSlots: []
    });
    var planB = makePlan('方案 B', ['c_cs101_02', 'c_ma101_01', 'c_cs201_01', 'c_cs201l_2'], {
      targetCount: 4,
      requiredCodes: ['CS101', 'CS201'],
      excludedSlots: [{ day: 5, start: 8 * 60, end: 10 * 60 }]
    });

    return {
      format: FORMAT,
      version: VERSION,
      courses: courses,
      plans: [planA, planB],
      activePlanId: planA.id
    };
  }

  function normalizeCourse(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    var course = {
      id: typeof raw.id === 'string' ? raw.id : raw.id,
      code: typeof raw.code === 'string' ? raw.code.trim() : raw.code,
      section: typeof raw.section === 'string' ? raw.section.trim() : raw.section,
      name: raw.name == null ? '' : (typeof raw.name === 'string' ? raw.name.trim() : raw.name),
      teacher: raw.teacher == null ? '' : (typeof raw.teacher === 'string' ? raw.teacher.trim() : raw.teacher),
      meetings: Array.isArray(raw.meetings) ? raw.meetings.map(function (m) {
        if (!m || typeof m !== 'object') return m;
        return { day: m.day, start: m.start, end: m.end };
      }) : raw.meetings,
      related: Array.isArray(raw.related) ? raw.related.slice() : raw.related
    };
    return course;
  }

  function normalizeAutoGen(raw) {
    var source = (raw && typeof raw === 'object') ? raw : {};
    var targetCount = source.targetCount === undefined ? null : source.targetCount;
    var requiredCodes = source.requiredCodes === undefined ? [] : source.requiredCodes;
    var excludedSlots = source.excludedSlots === undefined ? [] : source.excludedSlots;
    return {
      targetCount: targetCount,
      requiredCodes: Array.isArray(requiredCodes) ? requiredCodes.slice() : requiredCodes,
      excludedSlots: Array.isArray(excludedSlots) ? excludedSlots.map(function (s) {
        if (!s || typeof s !== 'object') return s;
        return { day: s.day, start: s.start, end: s.end };
      }) : excludedSlots
    };
  }

  function normalizePlan(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    return {
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name.trim() : raw.name,
      selected: Array.isArray(raw.selected) ? raw.selected.slice() : raw.selected,
      autoGen: normalizeAutoGen(raw.autoGen)
    };
  }

  function validateAutoGen(autoGen, prefix) {
    var errors = [];
    if (!autoGen || typeof autoGen !== 'object') {
      return [prefix + '设置格式不正确'];
    }
    if (autoGen.targetCount !== null && !(Number.isInteger(autoGen.targetCount) && autoGen.targetCount >= 1)) {
      errors.push(prefix + '目标课程数必须为空或正整数');
    }
    if (!Array.isArray(autoGen.requiredCodes)) {
      errors.push(prefix + '必选课程代码列表格式不正确');
    } else {
      autoGen.requiredCodes.forEach(function (code) {
        if (typeof code !== 'string' || !code.trim()) {
          errors.push(prefix + '必选课程代码列表包含无效项');
        }
      });
    }
    if (!Array.isArray(autoGen.excludedSlots)) {
      errors.push(prefix + '排除时间段格式不正确');
    } else {
      autoGen.excludedSlots.forEach(function (slot, index) {
        if (!slot || typeof slot !== 'object' || !Number.isInteger(slot.day) || slot.day < 1 || slot.day > 7 ||
          !T.isValidTimeMinutes(slot.start) || !T.isValidTimeMinutes(slot.end) || slot.start >= slot.end) {
          errors.push(prefix + '排除时间段第 ' + (index + 1) + ' 项无效');
        }
      });
    }
    return errors;
  }

  /**
   * 校验并规范化项目文件数据。
   * 返回 { ok, errors, project }。
   * 允许方案存在时间冲突或未满足关联（交给“验证方案”处理），
   * 但同一课程代码选中多个编号属于任何场景都禁止的状态，会被拒绝。
   */
  function validateProjectData(raw) {
    var errors = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, errors: ['文件内容不是有效的 JSON 对象'], project: null };
    }
    if (raw.format !== FORMAT) {
      errors.push('不是本应用的选课方案文件（format 字段不匹配）');
    }
    if (raw.version !== VERSION) {
      errors.push('不支持的文件版本：' + raw.version + '（当前支持 version ' + VERSION + '）');
    }
    if (!Array.isArray(raw.courses)) errors.push('courses 必须是数组');
    if (!Array.isArray(raw.plans)) errors.push('plans 必须是数组');
    if (errors.length) return { ok: false, errors: errors, project: null };

    var courses = raw.courses.map(normalizeCourse);
    var courseMap = new Map();
    var seenIds = {};
    courses.forEach(function (c, index) {
      if (c && typeof c.id === 'string' && c.id) {
        if (seenIds[c.id]) {
          errors.push('课程 id 重复：' + c.id);
        }
        seenIds[c.id] = true;
        courseMap.set(c.id, c);
      } else {
        errors.push('第 ' + (index + 1) + ' 门课程缺少有效 id');
      }
    });
    courses.forEach(function (c, index) {
      var label = '第 ' + (index + 1) + ' 门课程';
      if (c && (typeof c.code === 'string' || typeof c.section === 'string')) {
        label += '（' + (c.code || '?') + '-' + (c.section || '?') + '）';
      }
      M.validateCourseData(c, courses).forEach(function (message) {
        errors.push(label + '：' + message);
      });
    });

    var plans = raw.plans.map(normalizePlan);
    if (plans.length === 0) {
      var defaultPlan = makePlan('方案 1', [], emptyAutoGen());
      plans.push(defaultPlan);
    }
    var planIds = {};
    var seenPlanNames = {};
    plans.forEach(function (plan, index) {
      var prefix = '第 ' + (index + 1) + ' 个方案';
      if (!plan || typeof plan !== 'object') {
        errors.push(prefix + '格式不正确');
        return;
      }
      if (typeof plan.id !== 'string' || !plan.id) {
        errors.push(prefix + '缺少有效 id');
      } else if (planIds[plan.id]) {
        errors.push('方案 id 重复：' + plan.id);
      } else {
        planIds[plan.id] = true;
      }
      if (typeof plan.name !== 'string' || !plan.name.trim()) {
        errors.push(prefix + '名称不能为空');
      } else if (seenPlanNames[plan.name]) {
        // 允许重名，但为了多方案切换清晰，给出提示性错误
        errors.push(prefix + '名称重复：' + plan.name);
      } else {
        seenPlanNames[plan.name] = true;
      }
      if (!Array.isArray(plan.selected)) {
        errors.push(prefix + '已选课程列表格式不正确');
      } else {
        var seenSelected = {};
        var selected = [];
        plan.selected.forEach(function (id) {
          if (typeof id !== 'string') {
            errors.push(prefix + '已选课程列表包含无效项');
            return;
          }
          if (!courseMap.has(id)) {
            errors.push(prefix + '引用了不存在的课程（id: ' + id + '）');
          }
          if (!seenSelected[id]) {
            seenSelected[id] = true;
            selected.push(id);
          }
        });
        var codeSeen = {};
        selected.forEach(function (id) {
          var course = courseMap.get(id);
          if (!course) return;
          if (codeSeen[course.code]) {
            errors.push(prefix + '同一课程代码 ' + course.code + ' 选择了多个编号');
          }
          codeSeen[course.code] = true;
        });
      }
      validateAutoGen(plan.autoGen, prefix).forEach(function (message) { errors.push(message); });
    });

    var activePlanId = raw.activePlanId;
    if (plans.length && !plans.some(function (p) { return p && p.id === activePlanId; })) {
      activePlanId = plans[0].id;
    }

    if (errors.length) return { ok: false, errors: errors, project: null };

    var project = {
      format: FORMAT,
      version: VERSION,
      courses: courses,
      plans: plans,
      activePlanId: activePlanId
    };
    return { ok: true, errors: [], project: project };
  }

  function parseProjectText(text) {
    var raw;
    try {
      raw = JSON.parse(text);
    } catch (err) {
      return { ok: false, errors: ['JSON 解析失败：' + err.message], project: null };
    }
    return validateProjectData(raw);
  }

  function serializeProject(project) {
    return {
      format: FORMAT,
      version: VERSION,
      savedAt: new Date().toISOString(),
      courses: project.courses,
      plans: project.plans,
      activePlanId: project.activePlanId
    };
  }

  function projectToText(project) {
    return JSON.stringify(serializeProject(project), null, 2);
  }

  function downloadProject(project) {
    var text = projectToText(project);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var now = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    var filename = '选课方案-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
      '-' + pad(now.getHours()) + pad(now.getMinutes()) + '.json';
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return filename;
  }

  function saveLocalProject(project) {
    try {
      global.localStorage.setItem(STORAGE_KEY, projectToText(project));
      return true;
    } catch (err) {
      return false;
    }
  }

  function loadLocalProject() {
    try {
      if (!global.localStorage) return null;
      var text = global.localStorage.getItem(STORAGE_KEY);
      if (!text) return null;
      var result = parseProjectText(text);
      return result.ok ? result.project : null;
    } catch (err) {
      return null;
    }
  }

  function clearLocalProject() {
    try {
      if (global.localStorage) global.localStorage.removeItem(STORAGE_KEY);
    } catch (err) { /* ignore */ }
  }

  CS.store = {
    FORMAT: FORMAT,
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    emptyAutoGen: emptyAutoGen,
    makePlan: makePlan,
    cloneJson: cloneJson,
    createEmptyProject: createEmptyProject,
    createSampleProject: createSampleProject,
    validateProjectData: validateProjectData,
    parseProjectText: parseProjectText,
    serializeProject: serializeProject,
    projectToText: projectToText,
    downloadProject: downloadProject,
    saveLocalProject: saveLocalProject,
    loadLocalProject: loadLocalProject,
    clearLocalProject: clearLocalProject
  };
})(window);
