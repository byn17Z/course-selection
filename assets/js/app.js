/* global window, document */
(function (global) {
  'use strict';

  var CS = global.CS;
  var T = CS.time;
  var M = CS.model;
  var S = CS.store;
  var esc = M.escapeHtml;

  var COURSE_COLORS = [
    '#2563eb', '#7c3aed', '#0d9488', '#db2777', '#ea580c', '#0891b2',
    '#4d7c0f', '#9333ea', '#b45309', '#be123c', '#4f46e5', '#0f766e'
  ];

  var state = null;
  var ui = {
    sidebarTab: 'library',
    search: '',
    filter: 'all',
    ttScrollTop: 420,
    ttScrollLeft: 0
  };

  var editorState = null;
  var autoState = null;
  var parserState = null;
  var confirmState = null;
  var nameState = null;

  var sidebarEl;
  var planBarEl;
  var timetableEl;
  var timetableToolbarEl;
  var modalRoot;
  var toastRoot;
  var fileInput;

  /* =========================================================
   * 基础工具
   * ========================================================= */

  function activePlan() {
    if (!state) return null;
    var plan = state.plans.find(function (p) { return p.id === state.activePlanId; });
    if (!plan) {
      plan = state.plans[0];
      if (plan) state.activePlanId = plan.id;
    }
    return plan;
  }

  function getCourseMap() {
    var map = new Map();
    state.courses.forEach(function (c) { map.set(c.id, c); });
    return map;
  }

  function findCourse(id) {
    return state.courses.find(function (c) { return c.id === id; });
  }

  function validationFor(plan) {
    return M.validatePlan(state.courses, plan);
  }

  function ensureProjectShape() {
    if (!state || typeof state !== 'object') state = S.createEmptyProject();
    if (!Array.isArray(state.courses)) state.courses = [];
    if (!Array.isArray(state.plans)) state.plans = [];
    if (!state.plans.length) {
      var plan = S.makePlan('方案 1', [], S.emptyAutoGen());
      state.plans.push(plan);
    }
    state.plans.forEach(function (p) {
      if (!p.id) p.id = M.uid('plan');
      if (!p.name) p.name = '方案';
      if (!Array.isArray(p.selected)) p.selected = [];
      if (!p.autoGen || typeof p.autoGen !== 'object') p.autoGen = S.emptyAutoGen();
      if (!Array.isArray(p.autoGen.requiredCodes)) p.autoGen.requiredCodes = [];
      if (!Array.isArray(p.autoGen.excludedSlots)) p.autoGen.excludedSlots = [];
      if (p.autoGen.targetCount === undefined) p.autoGen.targetCount = null;
    });
    if (!state.plans.some(function (p) { return p.id === state.activePlanId; })) {
      state.activePlanId = state.plans[0].id;
    }
    if (!state.format) state.format = S.FORMAT;
    if (!state.version) state.version = S.VERSION;
  }

  function persist() {
    S.saveLocalProject(state);
  }

  function toast(message, type) {
    if (!toastRoot) return;
    var el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.textContent = message;
    toastRoot.appendChild(el);
    setTimeout(function () {
      el.classList.add('toast-out');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, type === 'error' ? 4600 : 3200);
  }

  function courseColor(code) {
    var hash = 0;
    for (var i = 0; i < code.length; i++) {
      hash = (hash * 31 + code.charCodeAt(i)) >>> 0;
    }
    return COURSE_COLORS[hash % COURSE_COLORS.length];
  }

  function planNameExists(name, exceptId) {
    return state.plans.some(function (p) {
      return p.id !== exceptId && p.name === name;
    });
  }

  function nextDefaultPlanName() {
    var n = 1;
    while (planNameExists('方案 ' + n, null)) n++;
    return '方案 ' + n;
  }

  function uniqueCopyName(base) {
    var name = base + ' 副本';
    if (!planNameExists(name, null)) return name;
    var n = 2;
    while (planNameExists(base + ' 副本 ' + n, null)) n++;
    return base + ' 副本 ' + n;
  }

  function blockersMessage(course, blockers) {
    var parts = [];
    if (blockers.sameCode.length) {
      parts.push('同一课程代码只能选择一个编号，已选 ' +
        blockers.sameCode.map(function (c) { return M.courseLabel(c); }).join('、'));
    }
    blockers.conflictDetails.forEach(function (detail) {
      parts.push('与《' + M.courseLabel(detail.course) + '》时间冲突：' +
        M.describeConflictSegments(detail.segments));
    });
    return '无法选择 ' + M.courseLabel(course) + '：' + parts.join('；');
  }

  function selectedCourseConflict(course, plan, courseMap) {
    var others = [];
    plan.selected.forEach(function (id) {
      if (id === course.id) return;
      var other = courseMap.get(id);
      if (other && M.meetingsConflict(course, other)) {
        others.push(other);
      }
    });
    return others;
  }

  function errorListHtml(errors, limit) {
    var shown = limit ? errors.slice(0, limit) : errors;
    var html = shown.map(function (msg) { return '<li>' + esc(msg) + '</li>'; }).join('');
    if (limit && errors.length > limit) {
      html += '<li class="muted">…… 还有 ' + (errors.length - limit) + ' 项未显示</li>';
    }
    return '<ul class="error-list">' + html + '</ul>';
  }

  /* =========================================================
   * 渲染：顶部方案栏 / 侧栏 / 课表
   * ========================================================= */

  function renderAll() {
    ensureProjectShape();
    renderPlanBar();
    renderSidebar();
    renderTimetable();
  }

  function renderPlanBar() {
    if (!planBarEl) return;
    var plan = activePlan();
    var validation = validationFor(plan);
    var tabs = state.plans.map(function (p) {
      return '<button type="button" class="plan-tab' + (p.id === plan.id ? ' is-active' : '') +
        '" role="tab" aria-selected="' + (p.id === plan.id ? 'true' : 'false') +
        '" data-action="switch-plan" data-id="' + esc(p.id) + '" title="切换到 ' + esc(p.name) + '">' +
        esc(p.name) + '<span class="plan-count">' + p.selected.length + '</span></button>';
    }).join('');

    planBarEl.innerHTML =
      '<div class="plan-bar-inner">' +
        '<div class="plan-tabs" role="tablist" aria-label="选课方案">' +
          '<span class="plan-bar-label">方案</span>' + tabs +
          '<button type="button" class="plan-add" data-action="add-plan" title="新建方案" aria-label="新建方案">＋</button>' +
        '</div>' +
        '<div class="plan-actions">' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="rename-plan">重命名</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="duplicate-plan">复制</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="delete-plan"' +
            (state.plans.length <= 1 ? ' disabled title="至少保留一个方案"' : '') + '>删除</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="compare-plans">对比方案</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="clear-selected" ' +
            'title="取消当前方案的全部已选课程">清空已选课程</button>' +
        '</div>' +
        '<button type="button" class="plan-summary ' + (validation.ok ? 'is-ok' : 'is-bad') +
          '" data-action="validate-plan" title="查看验证结果">' +
          (validation.ok ? '✓ 方案有效' : '! ' + validation.errors.length + ' 项待处理') +
        '</button>' +
      '</div>';
  }

  function renderSidebar() {
    if (!sidebarEl) return;
    var plan = activePlan();
    sidebarEl.innerHTML =
      '<div class="sidebar-tabs">' +
        '<button type="button" class="sidebar-tab' + (ui.sidebarTab === 'library' ? ' is-active' : '') +
          '" data-action="sidebar-tab" data-tab="library">课程库<span class="tab-count">' +
          state.courses.length + '</span></button>' +
        '<button type="button" class="sidebar-tab' + (ui.sidebarTab === 'selected' ? ' is-active' : '') +
          '" data-action="sidebar-tab" data-tab="selected">已选课程<span class="tab-count">' +
          plan.selected.length + '</span></button>' +
      '</div>' +
      '<div class="sidebar-panel" id="sidebar-panel"></div>';
    renderSidebarPanel();
  }

  function renderSidebarPanel() {
    var panel = document.getElementById('sidebar-panel');
    if (!panel) return;
    var plan = activePlan();
    if (ui.sidebarTab === 'library') {
      renderLibraryPanel(panel, plan);
    } else {
      renderSelectedPanel(panel, plan);
    }
  }

  function searchMatch(course, query) {
    if (!query) return true;
    var q = query.toLowerCase();
    return String(course.code).toLowerCase().indexOf(q) !== -1 ||
      String(course.section).toLowerCase().indexOf(q) !== -1 ||
      String(course.name || '').toLowerCase().indexOf(q) !== -1 ||
      String(course.teacher || '').toLowerCase().indexOf(q) !== -1;
  }

  function renderLibraryPanel(panel, plan) {
    panel.innerHTML =
      '<div class="library-tools">' +
        '<div class="search-box">' +
          '<span class="search-icon" aria-hidden="true">⌕</span>' +
          '<input id="course-search" type="search" placeholder="搜索课程代码 / 编号 / 名称 / 老师" ' +
            'value="' + esc(ui.search) + '" data-input="course-search" autocomplete="off">' +
        '</div>' +
        '<select id="course-filter" class="select select-sm" data-change="course-filter" aria-label="筛选课程">' +
          '<option value="all"' + (ui.filter === 'all' ? ' selected' : '') + '>全部</option>' +
          '<option value="unselected"' + (ui.filter === 'unselected' ? ' selected' : '') + '>未选</option>' +
          '<option value="selected"' + (ui.filter === 'selected' ? ' selected' : '') + '>已选</option>' +
          '<option value="blocked"' + (ui.filter === 'blocked' ? ' selected' : '') + '>不可选</option>' +
        '</select>' +
      '</div>' +
      (state.courses.length === 0
        ? '<div class="empty-state">' +
            '<div class="empty-icon">◫</div>' +
            '<h3>还没有课程</h3>' +
            '<p>录入课程后，可以在周课表上直接勾选；也可以先载入示例数据体验。</p>' +
            '<div class="empty-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-action="add-course">＋ 新增课程</button>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-action="load-sample">载入示例数据</button>' +
            '</div>' +
          '</div>'
        : '<div class="library-meta-row">' +
            '<span class="hint">共 ' + state.courses.length + ' 门课程</span>' +
            '<button type="button" class="mini-btn mini-btn-danger" data-action="clear-courses" ' +
              'title="删除课程库中全部课程信息">清空课程库</button>' +
          '</div>' +
          '<div class="course-list" id="course-list">' + renderCourseListHtml(plan) + '</div>');
  }

  function courseFilterPass(course, plan, isSelected, blocked) {
    if (ui.filter === 'selected') return isSelected;
    if (ui.filter === 'unselected') return !isSelected;
    if (ui.filter === 'blocked') return !isSelected && blocked;
    return true;
  }

  function renderCourseListHtml(plan) {
    var query = ui.search.trim();
    var courseMap = getCourseMap();
    var courses = M.sortCourses(state.courses).filter(function (c) {
      return searchMatch(c, query);
    });
    var html = '';
    var shown = 0;

    courses.forEach(function (course) {
      var isSelected = plan.selected.indexOf(course.id) !== -1;
      var blockers = isSelected ? null : M.selectionBlockers(course.id, plan.selected, state.courses);
      var blocked = blockers ? blockers.blocked : false;
      if (!courseFilterPass(course, plan, isSelected, blocked)) return;
      shown++;

      var conflicts = isSelected ? selectedCourseConflict(course, plan, courseMap) : [];
      var relatedGroups = M.getRelatedGroups(course, courseMap);
      var color = courseColor(course.code);
      var badges = '';
      if (isSelected) badges += '<span class="badge badge-selected">已选</span>';
      if (isSelected && conflicts.length) {
        badges += '<span class="badge badge-danger">时间冲突</span>';
      }
      if (!isSelected && blockers.sameCode.length) {
        badges += '<span class="badge badge-danger">同代码已选</span>';
      }
      if (!isSelected && blockers.timeConflicts.length) {
        badges += '<span class="badge badge-danger">时间冲突</span>';
      }
      if (relatedGroups.length) {
        badges += '<span class="badge badge-related" title="' +
          esc('关联课程要求：' + M.describeRelatedGroups(course, courseMap)) + '">关联 ' +
          esc(relatedGroups.map(function (g) { return g.code; }).join('/')) + '</span>';
      }

      var cardClass = (isSelected ? ' is-selected' : '') +
        (blocked ? ' is-blocked' : '') + (conflicts.length ? ' has-conflict' : '');
      html +=
        '<div class="course-card' + cardClass + '" data-course-id="' + esc(course.id) + '">' +
          '<div class="course-card-main">' +
            '<div class="course-card-title">' +
              '<span class="course-code-chip" style="--course-color:' + color + '">' + esc(course.code) + '</span>' +
              '<span class="course-section">' + esc(course.section) + '</span>' +
              (course.teacher ? '<span class="course-teacher">' + esc(course.teacher) + '</span>' : '') +
            '</div>' +
            (course.name ? '<div class="course-name">' + esc(course.name) + '</div>' : '') +
            '<div class="course-meta">' + esc(M.summarizeMeetings(course.meetings)) + '</div>' +
            (badges ? '<div class="course-badges">' + badges + '</div>' : '') +
          '</div>' +
          '<div class="course-actions">' +
            '<button type="button" class="mini-btn' + (isSelected ? ' mini-btn-active' : '') +
              '" data-action="toggle-course" data-id="' + esc(course.id) + '">' +
              (isSelected ? '取消选择' : '选择') + '</button>' +
            '<button type="button" class="mini-btn" data-action="edit-course" data-id="' + esc(course.id) + '">编辑</button>' +
            '<button type="button" class="mini-btn" data-action="template-course" data-id="' + esc(course.id) + '">模板</button>' +
            '<button type="button" class="mini-btn mini-btn-danger" data-action="delete-course" data-id="' + esc(course.id) + '">删除</button>' +
          '</div>' +
        '</div>';
    });

    if (!shown) {
      if (state.courses.length === 0) return '';
      return '<div class="empty-mini">' + (query ? '没有匹配“' + esc(query) + '”的课程' : '当前筛选条件下没有课程') + '</div>';
    }
    return html;
  }

  function renderCourseListOnly() {
    var list = document.getElementById('course-list');
    if (!list) return;
    list.innerHTML = renderCourseListHtml(activePlan());
  }

  function renderSelectedPanel(panel, plan) {
    var validation = validationFor(plan);
    var courseMap = getCourseMap();
    var selectedCourses = plan.selected.map(function (id) { return courseMap.get(id); })
      .filter(Boolean);
    selectedCourses = M.sortCourses(selectedCourses);

    var cards = selectedCourses.map(function (course) {
      var groups = M.getRelatedGroups(course, courseMap);
      var missing = [];
      var satisfied = [];
      groups.forEach(function (group) {
        var chosen = plan.selected.filter(function (sid) {
          return group.entries.some(function (e) { return e.id === sid; });
        });
        if (chosen.length === 1) satisfied.push(group.code);
        else missing.push(group.code);
      });
      var conflicts = selectedCourseConflict(course, plan, courseMap);

      var badges = '';
      if (conflicts.length) {
        badges += '<span class="badge badge-danger">与 ' +
          esc(conflicts.map(function (c) { return M.courseLabel(c); }).join('、')) + ' 时间冲突</span>';
      }
      missing.forEach(function (code) {
        badges += '<span class="badge badge-danger">关联待满足：' + esc(code) + '</span>';
      });
      if (satisfied.length) {
        badges += '<span class="badge badge-ok">关联已满足：' + esc(satisfied.join('、')) + '</span>';
      }

      return '<div class="selected-card">' +
        '<div class="selected-card-main">' +
          '<div class="course-card-title">' +
            '<span class="course-code-chip" style="--course-color:' + courseColor(course.code) + '">' +
              esc(course.code) + '</span>' +
            '<span class="course-section">' + esc(course.section) + '</span>' +
            (course.teacher ? '<span class="course-teacher">' + esc(course.teacher) + '</span>' : '') +
          '</div>' +
          (course.name ? '<div class="course-name">' + esc(course.name) + '</div>' : '') +
          '<div class="course-meta">' + esc(M.summarizeMeetings(course.meetings)) + '</div>' +
          (badges ? '<div class="course-badges">' + badges + '</div>' : '') +
        '</div>' +
        '<button type="button" class="mini-btn mini-btn-danger" data-action="toggle-course" data-id="' +
          esc(course.id) + '">取消选择</button>' +
      '</div>';
    }).join('');

    panel.innerHTML =
      '<div class="selected-summary ' + (validation.ok ? 'is-ok' : 'is-bad') + '">' +
        '<div class="summary-title">' + (validation.ok ? '当前方案有效' : '当前方案有 ' + validation.errors.length + ' 项待处理') + '</div>' +
        '<div class="summary-sub">已选 ' + plan.selected.length + ' 门课程（按课程代码计）</div>' +
        '<div class="summary-actions">' +
          '<button type="button" class="btn btn-sm" data-action="validate-plan">查看验证结果</button>' +
        '</div>' +
      '</div>' +
      '<div class="selected-list">' +
        (cards || '<div class="empty-state empty-state-small"><div class="empty-icon">☑</div>' +
          '<h3>还没有选择课程</h3><p>切回“课程库”，或在右侧周课表中点击课程块来选择课程。</p></div>') +
      '</div>';
  }

  function assignLanes(items) {
    var sorted = items.slice().sort(function (a, b) {
      return a.start - b.start || a.end - b.end;
    });
    var groups = [];
    var current = null;
    sorted.forEach(function (item) {
      if (!current || item.start >= current.maxEnd) {
        current = { items: [], maxEnd: item.end };
        groups.push(current);
      } else {
        current.maxEnd = Math.max(current.maxEnd, item.end);
      }
      current.items.push(item);
    });
    groups.forEach(function (group) {
      var laneEnds = [];
      group.items.forEach(function (item) {
        var lane = -1;
        for (var i = 0; i < laneEnds.length; i++) {
          if (laneEnds[i] <= item.start) { lane = i; break; }
        }
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(item.end);
        } else {
          laneEnds[lane] = item.end;
        }
        item.lane = lane;
      });
      group.items.forEach(function (item) { item.laneCount = laneEnds.length; });
    });
  }

  function blockTitle(course, meeting, status) {
    var courseMap = getCourseMap();
    var parts = [
      M.courseLabel(course),
      course.teacher || '老师未填写',
      M.summarizeMeetings(course.meetings),
      '状态：' + status
    ];
    var related = M.describeRelatedGroups(course, courseMap);
    if (related) parts.push('关联课程：' + related);
    return parts.join('\n');
  }

  function renderTimetable() {
    if (!timetableEl || !timetableToolbarEl) return;
    var plan = activePlan();
    var courseMap = getCourseMap();
    var validation = validationFor(plan);

    var oldScroll = timetableEl.querySelector('.tt-scroll');
    if (oldScroll) {
      ui.ttScrollTop = oldScroll.scrollTop;
      ui.ttScrollLeft = oldScroll.scrollLeft;
    }

    var legend = '<div class="timetable-legend">' +
      '<span class="legend-item"><i class="legend-dot legend-dot-selected"></i>已选</span>' +
      '<span class="legend-item"><i class="legend-dot legend-dot-available"></i>可选</span>' +
      '<span class="legend-item"><i class="legend-dot legend-dot-blocked"></i>不可选</span>' +
      '<span class="legend-item"><i class="legend-dot legend-dot-excluded"></i>排除时间段</span>' +
      '</div>';

    timetableToolbarEl.innerHTML =
      '<div class="timetable-head">' +
        '<div class="timetable-title">' +
          '<h2>周课表</h2>' +
          '<p>' + esc(plan.name) + ' · 已选 ' + plan.selected.length + ' 门 · ' +
            (validation.ok ? '无冲突且关联满足' : validation.errors.length + ' 项待处理') +
            ' · 点击课程块选择或取消</p>' +
        '</div>' + legend +
      '</div>';

    var selectedSet = {};
    plan.selected.forEach(function (id) { selectedSet[id] = true; });

    var blocksByDay = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };

    state.courses.forEach(function (course) {
      var isSelected = !!selectedSet[course.id];
      var blockers = isSelected ? null : M.selectionBlockers(course.id, plan.selected, state.courses);
      var conflictWith = isSelected ? selectedCourseConflict(course, plan, courseMap) : [];
      course.meetings.forEach(function (meeting) {
        if (!blocksByDay[meeting.day]) return;
        blocksByDay[meeting.day].push({
          course: course,
          meeting: meeting,
          start: meeting.start,
          end: meeting.end,
          isSelected: isSelected,
          blocked: blockers ? blockers.blocked : false,
          blockedBySameCode: blockers ? blockers.sameCode.length > 0 : false,
          blockedByTime: blockers ? blockers.timeConflicts.length > 0 : false,
          conflictWith: conflictWith
        });
      });
    });

    var excludedSlots = (plan.autoGen && Array.isArray(plan.autoGen.excludedSlots))
      ? plan.autoGen.excludedSlots : [];

    var headerCells = '<div class="tt-cell tt-corner">时间</div>' +
      T.DAY_NAMES.slice(1).map(function (name, index) {
        var day = index + 1;
        return '<div class="tt-cell tt-day-head' + (day >= 6 ? ' is-weekend' : '') + '">' +
          esc(name) + '</div>';
      }).join('');

    var axis = '';
    for (var h = 0; h <= 23; h++) {
      axis += '<div class="tt-hour-label" style="top:' + (h * 60 + 2) + 'px">' +
        T.pad2(h) + ':00</div>';
    }
    axis += '<div class="tt-hour-label tt-hour-end" style="top:1424px">24:00</div>';

    var dayCols = '';
    for (var day = 1; day <= 7; day++) {
      var blocks = blocksByDay[day];
      assignLanes(blocks);

      var excludedHtml = excludedSlots.filter(function (slot) {
        return slot && slot.day === day && T.isValidTimeMinutes(slot.start) &&
          T.isValidTimeMinutes(slot.end) && slot.start < slot.end;
      }).map(function (slot) {
        return '<div class="excluded-block" style="top:' + slot.start + 'px;height:' +
          (slot.end - slot.start) + 'px" title="排除时间段 ' + T.DAY_NAMES[day] + ' ' +
          T.formatMinutes(slot.start) + '–' + T.formatMinutes(slot.end) + '">' +
          '<span>排除</span></div>';
      }).join('');

      var blockHtml = blocks.map(function (block) {
        var course = block.course;
        var color = courseColor(course.code);
        var duration = block.end - block.start;
        var status = block.isSelected
          ? (block.conflictWith.length ? '已选（存在冲突）' : '已选')
          : (block.blocked
            ? '不可选' + (block.blockedBySameCode ? '（同代码已选）' : '') +
              (block.blockedByTime ? '（时间冲突）' : '')
            : '可点击选择');
        var cls = 'course-block' + (block.isSelected ? ' is-selected' : '') +
          (block.blocked ? ' is-blocked' : '') +
          (block.conflictWith.length ? ' has-conflict' : '');
        var left = (block.lane / block.laneCount * 100).toFixed(2);
        var width = (100 / block.laneCount).toFixed(2);
        var title = blockTitle(course, block.meeting, status);
        var showTeacher = duration >= 35 && !!course.teacher;
        return '<button type="button" class="' + cls + '" data-action="toggle-course" data-id="' +
          esc(course.id) + '" style="top:' + block.start + 'px;height:' + Math.max(duration, 14) +
          'px;left:calc(' + left + '% + 2px);width:calc(' + width + '% - 4px);--course-color:' + color +
          '" title="' + esc(title) + '">' +
          '<span class="block-title">' + esc(course.code) + '-' + esc(course.section) + '</span>' +
          (showTeacher ? '<span class="block-sub">' + esc(course.teacher) + '</span>' : '') +
        '</button>';
      }).join('');

      dayCols += '<div class="tt-day-col' + (day >= 6 ? ' is-weekend' : '') + '" data-day="' + day + '">' +
        excludedHtml + blockHtml + '</div>';
    }

    var emptyHtml = state.courses.length === 0
      ? '<div class="tt-empty">' +
          '<div class="empty-icon big">◫</div>' +
          '<h3>周课表还是空的</h3>' +
          '<p>添加课程后，每个上课时间段都会显示在这里。点击课程块即可加入当前方案。</p>' +
          '<div class="empty-actions">' +
            '<button type="button" class="btn btn-primary" data-action="add-course">＋ 新增课程</button>' +
            '<button type="button" class="btn" data-action="load-sample">载入示例数据</button>' +
          '</div>' +
        '</div>'
      : '';

    timetableEl.innerHTML =
      '<div class="tt-scroll" tabindex="0" aria-label="周课表，可滚动">' +
        '<div class="tt">' +
          '<div class="tt-header">' + headerCells + '</div>' +
          '<div class="tt-body">' +
            '<div class="tt-axis">' + axis + '</div>' +
            dayCols +
          '</div>' +
        '</div>' +
      '</div>' + emptyHtml;

    var scroller = timetableEl.querySelector('.tt-scroll');
    if (scroller) {
      scroller.scrollTop = ui.ttScrollTop;
      scroller.scrollLeft = ui.ttScrollLeft;
    }
  }

  /* =========================================================
   * 选中 / 方案操作
   * ========================================================= */

  function toggleCourse(courseId) {
    var plan = activePlan();
    var course = findCourse(courseId);
    if (!course) {
      toast('课程不存在，可能已被删除。', 'error');
      return;
    }
    var index = plan.selected.indexOf(courseId);
    if (index !== -1) {
      plan.selected.splice(index, 1);
      persist();
      renderAll();
      toast('已取消选择 ' + M.courseLabel(course), 'info');
      return;
    }
    var blockers = M.selectionBlockers(courseId, plan.selected, state.courses);
    if (blockers.blocked) {
      toast(blockersMessage(course, blockers), 'error');
      return;
    }
    plan.selected.push(courseId);
    persist();
    renderAll();
    var pendingRelated = M.getRelatedGroups(course, getCourseMap()).filter(function (group) {
      var chosen = plan.selected.filter(function (sid) {
        return group.entries.some(function (entry) { return entry.id === sid; });
      });
      return chosen.length !== 1;
    }).map(function (group) { return group.code; });
    var message = '已选择 ' + M.courseLabel(course);
    if (pendingRelated.length) {
      message += '；关联课程待满足：' + pendingRelated.join('、') + '（验证方案时会提醒）';
    }
    toast(message, 'success');
  }

  function switchPlan(planId) {
    if (!state.plans.some(function (p) { return p.id === planId; })) return;
    state.activePlanId = planId;
    persist();
    renderAll();
  }

  function duplicatePlan() {
    var source = activePlan();
    var copy = S.makePlan(uniqueCopyName(source.name), source.selected.slice(), source.autoGen);
    state.plans.push(copy);
    state.activePlanId = copy.id;
    persist();
    renderAll();
    toast('已复制为“' + copy.name + '”', 'success');
  }

  function confirmDeletePlan() {
    var plan = activePlan();
    if (state.plans.length <= 1) {
      toast('至少需要保留一个方案。', 'error');
      return;
    }
    openConfirm({
      title: '删除方案',
      html: '<p>确定删除方案 <strong>' + esc(plan.name) + '</strong> 吗？</p>' +
        '<p class="muted">该方案中的 ' + plan.selected.length + ' 门已选课程也会被一并删除，操作不可撤销。</p>',
      confirmLabel: '删除方案',
      danger: true,
      onConfirm: function () {
        var index = state.plans.findIndex(function (p) { return p.id === plan.id; });
        state.plans.splice(index, 1);
        if (state.activePlanId === plan.id) {
          var next = state.plans[Math.min(index, state.plans.length - 1)];
          state.activePlanId = next.id;
        }
        persist();
        renderAll();
        toast('已删除方案 ' + plan.name, 'info');
      }
    });
  }

  function confirmClearSelected() {
    var plan = activePlan();
    if (!plan.selected.length) {
      toast('当前方案没有已选课程。', 'info');
      return;
    }
    var count = plan.selected.length;
    var planId = plan.id;
    openConfirm({
      title: '清空已选课程',
      html: '<p>将<strong>取消方案“' + esc(plan.name) + '”中全部 ' + count + ' 门已选课程</strong>。</p>' +
        '<p class="muted">自动生成规则（必选课程代码、排除时间段）会保留；其他方案不受影响。</p>',
      confirmLabel: '确认清空',
      danger: true,
      onConfirm: function () {
        var current = state.plans.find(function (p) { return p.id === planId; });
        if (!current) return;
        current.selected = [];
        persist();
        renderAll();
        toast('已清空方案“' + current.name + '”的已选课程', 'info');
      }
    });
  }

  function confirmClearCourses() {
    if (!state.courses.length) {
      toast('课程库已经是空的。', 'info');
      return;
    }
    var courseCount = state.courses.length;
    var planCount = state.plans.length;
    var selectedTotal = state.plans.reduce(function (total, p) {
      return total + (Array.isArray(p.selected) ? p.selected.length : 0);
    }, 0);
    openConfirm({
      title: '清空课程库',
      html: '<p>将删除课程库中全部 <strong>' + courseCount + ' 门课程信息</strong>。</p>' +
        '<p class="muted">课程之间的关联引用会被移除；所有方案（共 ' + planCount + ' 个）的已选课程会被清空' +
        (selectedTotal ? '（当前共 ' + selectedTotal + ' 门已选）' : '') +
        '，自动生成的必选课程代码也会被清空。方案本身、排除时间段和其他设置会保留。</p>',
      confirmLabel: '确认清空',
      danger: true,
      onConfirm: function () {
        state.courses = [];
        state.plans.forEach(function (p) {
          p.selected = [];
          if (p.autoGen) p.autoGen.requiredCodes = [];
        });
        ui.search = '';
        ui.filter = 'all';
        ui.sidebarTab = 'library';
        persist();
        renderAll();
        toast('已清空课程库和全部方案的已选课程', 'info');
      }
    });
  }

  function openPlanNameDialog(mode) {
    var plan = activePlan();
    nameState = {
      mode: mode,
      planId: mode === 'rename' ? plan.id : null,
      value: mode === 'rename' ? plan.name : nextDefaultPlanName()
    };
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="plan-name-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="plan-name-title" class="modal-title">' + (mode === 'rename' ? '重命名方案' : '新建方案') + '</h2>' +
              '<p class="modal-sub">' + (mode === 'rename' ? '方案名称在当前文件内不能重复。' : '新方案初始为空，可稍后选择课程。') + '</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="form-errors" id="plan-name-error" hidden></div>' +
            '<label class="field"><span>方案名称</span>' +
              '<input type="text" id="plan-name-input" class="input" value="' + esc(nameState.value) +
              '" data-autofocus data-select autocomplete="off" maxlength="60"></label>' +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
            '<button type="button" class="btn btn-primary" data-action="plan-name-ok">' +
              (mode === 'rename' ? '保存' : '创建') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    focusModalInput();
  }

  function submitPlanName() {
    if (!nameState) return;
    var input = document.getElementById('plan-name-input');
    var value = input ? input.value.trim() : nameState.value.trim();
    var errorEl = document.getElementById('plan-name-error');
    var error = '';
    if (!value) error = '方案名称不能为空。';
    else if (planNameExists(value, nameState.planId)) error = '已存在同名方案：' + value;
    if (error) {
      if (errorEl) {
        errorEl.hidden = false;
        errorEl.innerHTML = '<div class="error-banner">' + esc(error) + '</div>';
      }
      if (input) input.focus();
      return;
    }
    if (nameState.mode === 'rename') {
      var plan = state.plans.find(function (p) { return p.id === nameState.planId; });
      if (plan) plan.name = value;
      closeModal();
      persist();
      renderAll();
      toast('方案已重命名为“' + value + '”', 'success');
    } else {
      var newPlan = S.makePlan(value, [], S.emptyAutoGen());
      state.plans.push(newPlan);
      state.activePlanId = newPlan.id;
      closeModal();
      persist();
      renderAll();
      toast('已创建新方案“' + value + '”', 'success');
    }
  }

  /* =========================================================
   * 课程编辑
   * ========================================================= */

  function openEditor(courseId, templateId) {
    var source = null;
    var mode = 'create';
    if (courseId) {
      source = findCourse(courseId);
      if (!source) return;
      mode = 'edit';
    } else if (templateId) {
      source = findCourse(templateId);
      if (!source) return;
      mode = 'template';
    }

    editorState = {
      mode: mode,
      courseId: courseId || null,
      code: source ? source.code : '',
      section: source ? source.section : '',
      name: source ? source.name || '' : '',
      teacher: source ? source.teacher || '' : '',
      meetings: source && source.meetings.length
        ? source.meetings.map(function (m) {
            return { day: m.day, start: T.formatMinutes(m.start), end: T.formatMinutes(m.end) };
          })
        : [{ day: 1, start: '08:00', end: '09:40' }],
      relatedIds: source ? source.related.slice() : [],
      relatedSearch: '',
      direction: 'oneway',
      errors: []
    };
    renderEditorModal();
    focusModalInput();
  }

  function renderEditorErrors() {
    var el = document.getElementById('editor-errors');
    if (!el || !editorState) return;
    if (!editorState.errors || !editorState.errors.length) {
      el.hidden = true;
      el.innerHTML = '';
    } else {
      el.hidden = false;
      el.innerHTML = '<div class="error-banner">请修正以下问题：</div>' + errorListHtml(editorState.errors);
    }
  }

  function editorMeetingsHtml() {
    return editorState.meetings.map(function (row, index) {
      var removeDisabled = editorState.meetings.length <= 1 ? ' disabled title="至少保留一个时间段"' : '';
      return '<div class="meeting-row">' +
        '<select class="select" data-change="editor-day" data-index="' + index + '" aria-label="上课日">' +
          T.dayOptions(Number(row.day)) +
        '</select>' +
        '<input type="text" class="input time-input" value="' + esc(row.start) +
          '" placeholder="08:00" data-input="editor-time" data-index="' + index + '" data-field="start" ' +
          'autocomplete="off" spellcheck="false" aria-label="开始时间">' +
        '<span class="time-sep">–</span>' +
        '<input type="text" class="input time-input" value="' + esc(row.end) +
          '" placeholder="09:40" data-input="editor-time" data-index="' + index + '" data-field="end" ' +
          'autocomplete="off" spellcheck="false" aria-label="结束时间">' +
        '<button type="button" class="icon-btn small" data-action="editor-remove-meeting" data-index="' +
          index + '"' + removeDisabled + ' aria-label="移除时间段">✕</button>' +
      '</div>';
    }).join('');
  }

  function editorRelatedCandidates() {
    var selfId = editorState.courseId;
    var currentCode = editorState.code.trim();
    var q = editorState.relatedSearch.trim();
    return M.sortCourses(state.courses).filter(function (c) {
      return c.id !== selfId && c.code !== currentCode && searchMatch(c, q);
    });
  }

  function editorRelatedListHtml() {
    var candidates = editorRelatedCandidates();
    if (!candidates.length) {
      return '<div class="empty-mini">' +
        (state.courses.length === 0
          ? '还没有已录入课程，暂时无法添加关联课程。'
          : '没有匹配的可选关联课程（不能关联本课程或同一课程代码的其他编号）。') +
        '</div>';
    }
    return candidates.map(function (c) {
      var checked = editorState.relatedIds.indexOf(c.id) !== -1;
      return '<label class="related-item' + (checked ? ' is-checked' : '') + '">' +
        '<input type="checkbox" data-change="editor-related" data-id="' + esc(c.id) + '"' +
          (checked ? ' checked' : '') + '>' +
        '<span class="related-item-main">' +
          '<span class="related-item-title">' +
            '<strong style="color:' + courseColor(c.code) + '">' + esc(c.code) + '</strong>' +
            '<span class="course-section">' + esc(c.section) + '</span>' +
            (c.name ? '<span class="course-name-inline">' + esc(c.name) + '</span>' : '') +
            (c.teacher ? '<span class="course-teacher">' + esc(c.teacher) + '</span>' : '') +
          '</span>' +
          '<span class="related-item-meta">' + esc(M.summarizeMeetings(c.meetings)) + '</span>' +
        '</span>' +
      '</label>';
    }).join('');
  }

  function editorRelatedChipsHtml() {
    var map = getCourseMap();
    var courses = editorState.relatedIds.map(function (id) { return map.get(id); }).filter(Boolean);
    if (!courses.length) {
      return '<span class="muted">暂时没有选择关联课程。可以不选，但验证方案时会对有要求的已选课程给出提醒。</span>';
    }
    return M.sortCourses(courses).map(function (c) {
      return '<span class="chip">' + esc(M.courseLabel(c)) +
        '<button type="button" class="chip-remove" data-action="editor-unrelate" data-id="' +
        esc(c.id) + '" aria-label="移除关联课程 ' + esc(M.courseLabel(c)) + '">×</button></span>';
    }).join('');
  }

  function renderEditorRelatedPanel() {
    var chips = document.getElementById('editor-related-chips');
    var list = document.getElementById('editor-related-list');
    if (chips) chips.innerHTML = editorRelatedChipsHtml();
    if (list) list.innerHTML = editorRelatedListHtml();
  }

  function renderEditorModal() {
    if (!editorState) return;
    var isEdit = editorState.mode === 'edit';
    var title = isEdit ? '编辑课程' : (editorState.mode === 'template' ? '以模板新建课程' : '新增课程');
    var subtitle = editorState.mode === 'template'
      ? '已复制模板课程的代码、编号、名称、时间、老师和关联课程，请修改后保存；同一“课程代码 + 课程编号”组合只能存在一门课程。'
      : (isEdit
        ? '修改关联列表只更新本课程，不会自动改动其他课程的反向关联；若修改已选课程的时间造成冲突，验证方案时会提示。'
        : '课程代码可对应多个课程编号；（课程代码, 课程编号）组合必须唯一。');
    var directionHtml = '';
    if (!isEdit) {
      directionHtml =
        '<div class="direction-options">' +
          '<span class="direction-label">关联方向</span>' +
          '<label class="radio"><input type="radio" name="relation-direction" value="oneway" data-change="editor-direction"' +
            (editorState.direction !== 'twoway' ? ' checked' : '') + '><span>单向关联</span></label>' +
          '<label class="radio"><input type="radio" name="relation-direction" value="twoway" data-change="editor-direction"' +
            (editorState.direction === 'twoway' ? ' checked' : '') + '><span>双向关联</span></label>' +
          '<span class="hint">双向关联会在保存时同时把这些课程加入本课程的关联来源。</span>' +
        '</div>';
    }

    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="editor-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="editor-title" class="modal-title">' + title + '</h2>' +
              '<p class="modal-sub">' + esc(subtitle) + '</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="form-errors" id="editor-errors" role="alert" hidden></div>' +
            '<div class="form-grid">' +
              '<label class="field"><span>课程代码 <em>*</em></span>' +
                '<input type="text" id="editor-code" class="input" value="' + esc(editorState.code) +
                '" placeholder="如 CS101" data-input="editor-code" data-autofocus autocomplete="off" maxlength="40"></label>' +
              '<label class="field"><span>课程编号 <em>*</em></span>' +
                '<input type="text" id="editor-section" class="input" value="' + esc(editorState.section) +
                '" placeholder="如 01" data-input="editor-section" autocomplete="off" maxlength="30"></label>' +
              '<label class="field"><span>课程名称</span>' +
                '<input type="text" id="editor-name" class="input" value="' + esc(editorState.name) +
                '" placeholder="可留空，如 数据结构" data-input="editor-name" autocomplete="off" maxlength="100"></label>' +
              '<label class="field"><span>授课老师</span>' +
                '<input type="text" id="editor-teacher" class="input" value="' + esc(editorState.teacher) +
                '" placeholder="可留空" data-input="editor-teacher" autocomplete="off" maxlength="60"></label>' +
            '</div>' +
            '<section class="form-section">' +
              '<div class="section-head"><h3>上课时间段</h3>' +
                '<span class="hint">每周重复；每个上课日可设置不同时间；5 分钟为单位，24 小时制。可输入 8:00、0800、8点半、8pm 等。</span></div>' +
              '<div id="editor-meetings" class="meeting-rows">' + editorMeetingsHtml() + '</div>' +
              '<button type="button" class="btn btn-sm" data-action="editor-add-meeting">＋ 添加时间段</button>' +
            '</section>' +
            '<section class="form-section">' +
              '<div class="section-head"><h3>关联课程</h3>' +
                '<span class="hint">对关联列表中出现的每个课程代码，方案中必须从候选中恰好选择 1 个编号；不同代码都需要满足。</span></div>' +
              directionHtml +
              '<div class="related-selected" id="editor-related-chips">' + editorRelatedChipsHtml() + '</div>' +
              '<div class="search-box search-box-sm">' +
                '<span class="search-icon" aria-hidden="true">⌕</span>' +
                '<input type="search" id="editor-related-search" placeholder="搜索已录入课程（代码 / 编号 / 名称 / 老师）" ' +
                  'value="' + esc(editorState.relatedSearch) + '" data-input="editor-related-search" autocomplete="off">' +
              '</div>' +
              '<div id="editor-related-list" class="related-list">' + editorRelatedListHtml() + '</div>' +
            '</section>' +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
            '<button type="button" class="btn btn-primary" data-action="editor-save">' +
              (isEdit ? '保存修改' : '保存课程') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    renderEditorErrors();
  }

  function addEditorMeeting() {
    if (!editorState) return;
    editorState.meetings.push({ day: 1, start: '08:00', end: '09:40' });
    var container = document.getElementById('editor-meetings');
    if (container) container.innerHTML = editorMeetingsHtml();
  }

  function removeEditorMeeting(index) {
    if (!editorState || editorState.meetings.length <= 1) return;
    editorState.meetings.splice(index, 1);
    var container = document.getElementById('editor-meetings');
    if (container) container.innerHTML = editorMeetingsHtml();
  }

  function toggleEditorRelated(courseId, checked) {
    if (!editorState) return;
    var idx = editorState.relatedIds.indexOf(courseId);
    if (checked && idx === -1) editorState.relatedIds.push(courseId);
    if (!checked && idx !== -1) editorState.relatedIds.splice(idx, 1);
    renderEditorRelatedPanel();
  }

  function saveEditor() {
    if (!editorState) return;
    var errors = [];
    var code = editorState.code.trim();
    var section = editorState.section.trim();
    var name = editorState.name.trim();
    var teacher = editorState.teacher.trim();
    var parsedMeetings = [];

    if (!editorState.meetings.length) errors.push('至少需要一个上课时间段');
    editorState.meetings.forEach(function (row, index) {
      var rowLabel = '第 ' + (index + 1) + ' 个时间段：';
      var start = T.parseTimeInput(row.start);
      var end = T.parseTimeInput(row.end);
      if (!start.ok) errors.push(rowLabel + '开始时间：' + start.error);
      if (!end.ok) errors.push(rowLabel + '结束时间：' + end.error);
      if (start.ok && end.ok) {
        if (start.minutes >= end.minutes) {
          errors.push(rowLabel + '结束时间必须晚于开始时间（不支持跨午夜）');
        } else {
          parsedMeetings.push({ day: Number(row.day), start: start.minutes, end: end.minutes });
        }
      }
    });
    parsedMeetings = M.sortMeetings(parsedMeetings);

    var newId = editorState.courseId || M.uid('c');
    var related = editorState.relatedIds.slice();
    var candidate = {
      id: newId,
      code: code,
      section: section,
      name: name,
      teacher: teacher,
      meetings: parsedMeetings,
      related: related
    };
    M.validateCourseData(candidate, state.courses).forEach(function (msg) {
      errors.push(msg);
    });

    if (editorState.mode === 'edit') {
      var currentMap = getCourseMap();
      state.plans.forEach(function (plan) {
        if (plan.selected.indexOf(newId) === -1) return;
        var conflicts = plan.selected.filter(function (sid) {
          if (sid === newId) return false;
          var other = currentMap.get(sid);
          return other && other.code === code;
        }).map(function (sid) { return currentMap.get(sid); });
        if (conflicts.length) {
          errors.push('方案《' + plan.name + '》已选择同一课程代码的 ' +
            conflicts.map(function (c) { return M.courseLabel(c); }).join('、') +
            '。同一课程代码不能选择多个编号，请先从该方案取消选择后再修改。');
        }
      });
    }

    errors = errors.filter(function (msg, index) { return errors.indexOf(msg) === index; });
    if (errors.length) {
      editorState.errors = errors;
      renderEditorErrors();
      var body = modalRoot.querySelector('.modal-body');
      if (body) body.scrollTop = 0;
      return;
    }

    if (editorState.mode === 'edit') {
      var index = state.courses.findIndex(function (c) { return c.id === newId; });
      if (index === -1) {
        toast('要编辑的课程已不存在。', 'error');
        return;
      }
      state.courses[index] = candidate;
      var introduced = false;
      state.plans.forEach(function (plan) {
        if (plan.selected.indexOf(newId) === -1) return;
        plan.selected.forEach(function (sid) {
          if (sid === newId) return;
          var other = findCourse(sid);
          if (other && M.meetingsConflict(candidate, other)) introduced = true;
        });
      });
      var label = M.courseLabel(candidate);
      closeModal();
      persist();
      renderAll();
      toast('已保存课程 ' + label, 'success');
      if (introduced) {
        toast('注意：修改后的时间与其他已选课程冲突，请在“验证当前方案”中查看。', 'warning');
      }
    } else {
      state.courses.push(candidate);
      if (editorState.direction === 'twoway') {
        candidate.related.forEach(function (relatedId) {
          var relatedCourse = findCourse(relatedId);
          if (relatedCourse && relatedCourse.related.indexOf(candidate.id) === -1) {
            relatedCourse.related.push(candidate.id);
          }
        });
      }
      var newLabel = M.courseLabel(candidate);
      var twoway = editorState.direction === 'twoway';
      closeModal();
      persist();
      renderAll();
      toast('已新增课程 ' + newLabel + (twoway ? '（已设置双向关联）' : ''), 'success');
    }
  }

  /* =========================================================
   * 删除课程 / 示例数据
   * ========================================================= */

  function confirmDeleteCourse(courseId) {
    var course = findCourse(courseId);
    if (!course) return;
    var referencing = state.courses.filter(function (c) {
      return c.id !== courseId && c.related.indexOf(courseId) !== -1;
    });
    var plansUsing = state.plans.filter(function (p) { return p.selected.indexOf(courseId) !== -1; });
    var requiredUsing = state.plans.filter(function (p) {
      return p.autoGen && p.autoGen.requiredCodes.indexOf(course.code) !== -1;
    });
    var html = '<p>确定删除课程 <strong>' + esc(M.courseLabel(course)) + '</strong> 吗？</p>';
    var impacts = [];
    if (referencing.length) impacts.push('它会被从 ' + referencing.length + ' 门课程的关联列表中移除');
    if (plansUsing.length) impacts.push('会从 ' + plansUsing.length + ' 个方案的已选课程中移除');
    if (requiredUsing.length) impacts.push('在它的课程代码没有其他编号后，会从 ' + requiredUsing.length +
      ' 个方案的自动生成必选代码中移除');
    if (impacts.length) {
      html += '<p class="muted">' + esc(impacts.join('；')) + '。</p>';
    }
    openConfirm({
      title: '删除课程',
      html: html,
      confirmLabel: '删除课程',
      danger: true,
      onConfirm: function () {
        var removedCode = course.code;
        state.courses = state.courses.filter(function (c) { return c.id !== courseId; });
        state.courses.forEach(function (c) {
          c.related = c.related.filter(function (rid) { return rid !== courseId; });
        });
        var codeStillExists = state.courses.some(function (c) { return c.code === removedCode; });
        state.plans.forEach(function (p) {
          p.selected = p.selected.filter(function (sid) { return sid !== courseId; });
          if (!codeStillExists && p.autoGen) {
            p.autoGen.requiredCodes = p.autoGen.requiredCodes.filter(function (code) { return code !== removedCode; });
          }
        });
        persist();
        renderAll();
        toast('已删除课程 ' + M.courseLabel(course), 'info');
      }
    });
  }

  function confirmLoadSample() {
    var doLoad = function () {
      var result = S.validateProjectData(S.createSampleProject());
      if (!result.ok) {
        toast('示例数据异常：' + result.errors.join('；'), 'error');
        return;
      }
      state = result.project;
      ui.search = '';
      ui.filter = 'all';
      ui.sidebarTab = 'library';
      persist();
      renderAll();
      toast('已载入示例数据：8 门课程、2 个方案，可在顶部切换方案对比。', 'success');
    };
    if (state.courses.length || state.plans.some(function (p) { return p.selected.length; })) {
      openConfirm({
        title: '载入示例数据',
        html: '<p>载入示例数据会<strong>覆盖</strong>当前课程库和全部方案。</p>' +
          '<p class="muted">当前有 ' + state.courses.length + ' 门课程、' + state.plans.length + ' 个方案。</p>',
        confirmLabel: '载入并覆盖',
        danger: true,
        onConfirm: doLoad
      });
    } else {
      doLoad();
    }
  }

  /* =========================================================
   * 自动生成
   * ========================================================= */

  function openAutoModal() {
    var plan = activePlan();
    var autoGen = plan.autoGen || S.emptyAutoGen();
    var existingCodes = {};
    state.courses.forEach(function (c) { existingCodes[c.code] = true; });
    autoState = {
      targetCount: autoGen.targetCount == null ? '' : String(autoGen.targetCount),
      requiredCodes: new Set((autoGen.requiredCodes || []).filter(function (code) { return existingCodes[code]; })),
      excludedSlots: (autoGen.excludedSlots || []).map(function (slot) {
        return { day: slot.day, start: T.formatMinutes(slot.start), end: T.formatMinutes(slot.end) };
      }),
      codeSearch: '',
      result: null,
      error: null
    };
    renderAutoModal();
    focusModalInput();
  }

  function autoRequiredListHtml() {
    var codes = M.uniqueCodes(state.courses);
    var q = autoState.codeSearch.trim().toLowerCase();
    var shown = codes.filter(function (code) { return code.toLowerCase().indexOf(q) !== -1; });
    if (!shown.length) {
      return '<div class="empty-mini">' + (codes.length ? '没有匹配的课程代码' : '课程库为空，无法设置必选课程代码。') + '</div>';
    }
    return shown.map(function (code) {
      var count = state.courses.filter(function (c) { return c.code === code; }).length;
      return '<label class="check-row">' +
        '<input type="checkbox" data-change="auto-required" data-code="' + esc(code) + '"' +
          (autoState.requiredCodes.has(code) ? ' checked' : '') + '>' +
        '<span><strong>' + esc(code) + '</strong><span class="muted">（' + count + ' 个编号）</span></span>' +
      '</label>';
    }).join('');
  }

  function renderAutoRequiredList() {
    var el = document.getElementById('auto-required-list');
    if (el) el.innerHTML = autoRequiredListHtml();
  }

  function autoSlotsHtml() {
    if (!autoState.excludedSlots.length) {
      return '<div class="muted auto-empty-slots">未设置排除时间段。可添加如“周五 14:00–17:00 不排课”。</div>';
    }
    return autoState.excludedSlots.map(function (row, index) {
      return '<div class="meeting-row">' +
        '<select class="select" data-change="auto-day" data-index="' + index + '" aria-label="排除星期">' +
          T.dayOptions(Number(row.day)) +
        '</select>' +
        '<input type="text" class="input time-input" value="' + esc(row.start) +
          '" placeholder="08:00" data-input="auto-time" data-index="' + index + '" data-field="start" ' +
          'autocomplete="off" spellcheck="false" aria-label="排除开始时间">' +
        '<span class="time-sep">–</span>' +
        '<input type="text" class="input time-input" value="' + esc(row.end) +
          '" placeholder="09:40" data-input="auto-time" data-index="' + index + '" data-field="end" ' +
          'autocomplete="off" spellcheck="false" aria-label="排除结束时间">' +
        '<button type="button" class="icon-btn small" data-action="auto-remove-slot" data-index="' + index +
          '" aria-label="移除排除时间段">✕</button>' +
      '</div>';
    }).join('');
  }

  function renderAutoSlots() {
    var el = document.getElementById('auto-slots');
    if (el) el.innerHTML = autoSlotsHtml();
  }

  function renderAutoResult() {
    var el = document.getElementById('auto-result');
    if (!el || !autoState) return;
    if (autoState.error) {
      el.innerHTML = '<div class="result-banner bad"><strong>无法生成</strong><p>' +
        esc(autoState.error) + '</p></div>';
      return;
    }
    if (!autoState.result) {
      el.innerHTML = '';
      return;
    }
    var map = getCourseMap();
    var selected = autoState.result.selected.map(function (id) { return map.get(id); }).filter(Boolean);
    selected = M.sortCourses(selected);
    el.innerHTML =
      '<div class="result-banner ok">' +
        '<strong>已找到可行方案（' + selected.length + ' 门课程）</strong>' +
        '<p>已满足必选课程、关联课程、时间不冲突和排除时间段约束。</p>' +
      '</div>' +
      '<div class="result-list">' +
        selected.map(function (c) {
          return '<div class="result-item">' +
            '<span class="course-code-chip" style="--course-color:' + courseColor(c.code) + '">' + esc(c.code) + '</span>' +
            '<span class="course-section">' + esc(c.section) + '</span>' +
            (c.name ? '<span class="result-name">' + esc(c.name) + '</span>' : '') +
            (c.teacher ? '<span class="course-teacher">' + esc(c.teacher) + '</span>' : '') +
            '<span class="result-meta">' + esc(M.summarizeMeetings(c.meetings)) + '</span>' +
          '</div>';
        }).join('') +
      '</div>' +
      '<div class="result-actions">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="auto-apply-new">另存为新方案</button>' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="auto-apply-current">应用到当前方案</button>' +
      '</div>';
  }

  function clearAutoResult() {
    if (!autoState) return;
    autoState.result = null;
    autoState.error = null;
    renderAutoResult();
  }

  function renderAutoModal() {
    if (!autoState) return;
    var plan = activePlan();
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="auto-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="auto-title" class="modal-title">自动生成选课方案</h2>' +
              '<p class="modal-sub">为当前方案“' + esc(plan.name) + '”生成课程组合；同一课程代码最多选一个编号，关联约束强制带出的课程计入目标数。</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="auto-intro">' +
              '<span class="pill">规则</span> 目标课程数按不同课程代码计数；必选代码必须选中；' +
              '所有已选课程时间不冲突、不占用排除时间段；每门课关联列表中的每个课程代码都要恰好选中 1 个候选编号。' +
            '</div>' +
            '<div class="form-grid">' +
              '<label class="field"><span>目标课程数 <em>*</em></span>' +
                '<input type="number" id="auto-target" class="input" min="1" step="1" inputmode="numeric" ' +
                  'value="' + esc(autoState.targetCount) + '" data-input="auto-target" data-autofocus autocomplete="off"></label>' +
            '</div>' +
            '<section class="form-section">' +
              '<div class="section-head"><h3>必选课程代码</h3>' +
                '<span class="hint">可搜索并勾选必须出现的课程代码（每个代码最终只会选一个编号）。</span></div>' +
              '<div class="search-box search-box-sm">' +
                '<span class="search-icon" aria-hidden="true">⌕</span>' +
                '<input type="search" id="auto-code-search" placeholder="搜索课程代码" value="' + esc(autoState.codeSearch) +
                  '" data-input="auto-code-search" autocomplete="off">' +
              '</div>' +
              '<div class="check-list" id="auto-required-list">' + autoRequiredListHtml() + '</div>' +
            '</section>' +
            '<section class="form-section">' +
              '<div class="section-head"><h3>排除时间段</h3>' +
                '<span class="hint">生成方案中的课程不会与这些时间段重叠。</span></div>' +
              '<div id="auto-slots" class="meeting-rows">' + autoSlotsHtml() + '</div>' +
              '<button type="button" class="btn btn-sm" data-action="auto-add-slot">＋ 添加排除时间段</button>' +
            '</section>' +
            '<div id="auto-result" class="auto-result"></div>' +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
            '<button type="button" class="btn btn-primary" data-action="auto-solve">开始生成</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    renderAutoResult();
  }

  function addAutoSlot() {
    if (!autoState) return;
    autoState.excludedSlots.push({ day: 1, start: '08:00', end: '09:40' });
    renderAutoSlots();
    clearAutoResult();
  }

  function removeAutoSlot(index) {
    if (!autoState) return;
    autoState.excludedSlots.splice(index, 1);
    renderAutoSlots();
    clearAutoResult();
  }

  function collectAutoConfig() {
    var errors = [];
    var targetText = String(autoState.targetCount == null ? '' : autoState.targetCount).trim();
    var target = Number(targetText);
    if (!targetText || !Number.isInteger(target) || target < 1) {
      errors.push('目标课程数必须是正整数');
    }
    var slots = [];
    autoState.excludedSlots.forEach(function (row, index) {
      var rowLabel = '第 ' + (index + 1) + ' 个排除时间段：';
      var start = T.parseTimeInput(row.start);
      var end = T.parseTimeInput(row.end);
      if (!start.ok) errors.push(rowLabel + '开始时间：' + start.error);
      if (!end.ok) errors.push(rowLabel + '结束时间：' + end.error);
      if (start.ok && end.ok) {
        if (start.minutes >= end.minutes) {
          errors.push(rowLabel + '结束时间必须晚于开始时间（不支持跨午夜）');
        } else {
          slots.push({ day: Number(row.day), start: start.minutes, end: end.minutes });
        }
      }
    });
    var requiredCodes = Array.from(autoState.requiredCodes);
    return {
      errors: errors,
      config: errors.length ? null : {
        targetCount: target,
        requiredCodes: requiredCodes,
        excludedSlots: slots
      }
    };
  }

  function solveAuto() {
    if (!autoState) return;
    var collected = collectAutoConfig();
    if (collected.errors.length) {
      autoState.result = null;
      autoState.error = collected.errors.join('；');
      renderAutoResult();
      return;
    }
    var plan = activePlan();
    plan.autoGen = {
      targetCount: collected.config.targetCount,
      requiredCodes: collected.config.requiredCodes.slice(),
      excludedSlots: collected.config.excludedSlots.map(function (s) {
        return { day: s.day, start: s.start, end: s.end };
      })
    };
    persist();

    var result = CS.solver.solve(state.courses, {
      targetCount: collected.config.targetCount,
      requiredCodes: collected.config.requiredCodes,
      excludedSlots: collected.config.excludedSlots
    });

    if (result.status === 'found') {
      autoState.result = {
        selected: result.selected.slice(),
        config: plan.autoGen
      };
      autoState.error = null;
    } else if (result.status === 'error') {
      autoState.result = null;
      autoState.error = result.message || '生成条件无效';
    } else if (result.status === 'limit') {
      autoState.result = null;
      autoState.error = '搜索量过大，未能确定是否存在方案。请调整条件或减少课程数量后重试。';
    } else {
      autoState.result = null;
      autoState.error = '在给定条件下没有找到可行方案。可尝试调整目标课程数、必选课程代码或排除时间段。';
    }
    renderAutoResult();
    var resultEl = document.getElementById('auto-result');
    if (resultEl && resultEl.scrollIntoView) {
      resultEl.scrollIntoView({ block: 'nearest' });
    }
    // 后台课表/方案栏同步刷新排除时间段和当前规则（不重绘弹窗）
    renderAll();
  }

  function applyAutoToCurrent() {
    if (!autoState || !autoState.result) return;
    var plan = activePlan();
    plan.selected = autoState.result.selected.slice();
    plan.autoGen = S.cloneJson(autoState.result.config);
    closeModal();
    persist();
    renderAll();
    toast('已应用自动生成的方案到当前方案', 'success');
  }

  function applyAutoAsNew() {
    if (!autoState || !autoState.result) return;
    var name = nextDefaultPlanName();
    var plan = S.makePlan(name, autoState.result.selected.slice(), autoState.result.config);
    state.plans.push(plan);
    state.activePlanId = plan.id;
    closeModal();
    persist();
    renderAll();
    toast('已将自动生成的方案另存为“' + name + '”', 'success');
  }

  /* =========================================================
   * 课程信息自动录入（格式解析模块）
   * ========================================================= */

  function parserModules() {
    return (CS.parsers && Array.isArray(CS.parsers.modules)) ? CS.parsers.modules : [];
  }

  function currentParserModule() {
    var modules = parserModules();
    if (!parserState || !modules.length) return null;
    if (CS.parsers && typeof CS.parsers.get === 'function') {
      var found = CS.parsers.get(parserState.parserId);
      if (found) return found;
    }
    return modules[0];
  }

  function parserHintText() {
    var module = currentParserModule();
    return module ? (module.description || '') : '未找到可用的格式解析模块。';
  }

  function parserHelpHtml(module) {
    var help = module && module.help;
    if (!help || !help.href || !help.label) return '';
    return ' <a class="parser-help-link" href="' + esc(help.href) + '" target="_blank" rel="noopener" ' +
      'data-action="parser-help" aria-controls="parser-guide" aria-expanded="false">' +
      esc(help.label) + '</a>';
  }

  function parserHelpGuideHtml(module) {
    var help = module && module.help;
    var steps = help && Array.isArray(help.steps) ? help.steps : [];
    if (!steps.length) return '';
    return '<section id="parser-guide" class="parser-guide" aria-label="如何获取输入字符串" hidden>' +
      '<div class="parser-guide-title">如何获取输入字符串</div>' +
      '<ol class="parser-guide-steps">' +
        steps.map(function (step) {
          var image = step.image
            ? '<img src="' + esc(step.image) + '" alt="' + esc(step.alt || '') + '">'
            : '';
          return '<li><p>' + esc(step.text) + '</p>' + image + '</li>';
        }).join('') +
      '</ol></section>';
  }

  function toggleParserHelp(link) {
    var guide = document.getElementById('parser-guide');
    if (!guide) return;
    var willShow = guide.hidden;
    guide.hidden = !willShow;
    if (link) link.setAttribute('aria-expanded', willShow ? 'true' : 'false');
    // 指引插入在输入框上方；回到弹窗内容顶部，避免浏览器为保持焦点而停在指引末尾。
    var body = modalRoot.querySelector('.modal-body');
    if (body) body.scrollTop = 0;
  }

  function openParserModal() {
    var modules = parserModules();
    parserState = {
      parserId: modules.length ? modules[0].id : '',
      raw: '',
      errors: []
    };
    renderParserModal();
    focusModalInput();
  }

  function renderParserHint() {
    var el = document.getElementById('parser-hint');
    if (!el) return;
    var module = currentParserModule();
    el.innerHTML = esc(parserHintText()) + parserHelpHtml(module);
    var guideHost = document.getElementById('parser-guide-host');
    if (guideHost) guideHost.innerHTML = parserHelpGuideHtml(module);
  }

  function renderParserErrors() {
    var el = document.getElementById('parser-errors');
    if (!el || !parserState) return;
    if (!parserState.errors || !parserState.errors.length) {
      el.hidden = true;
      el.innerHTML = '';
    } else {
      el.hidden = false;
      el.innerHTML = '<div class="error-banner">无法录入课程，请修正以下问题：</div>' +
        errorListHtml(parserState.errors);
    }
  }

  function renderParserModal() {
    if (!parserState) return;
    var modules = parserModules();
    var noModules = modules.length === 0;
    var options = modules.map(function (m) {
      return '<option value="' + esc(m.id) + '"' +
        (m.id === parserState.parserId ? ' selected' : '') + '>' + esc(m.label || m.id) + '</option>';
    }).join('');
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="parser-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="parser-title" class="modal-title">课程信息自动录入</h2>' +
              '<p class="modal-sub">选择格式解析模块并粘贴原始课程文本，解析 code、section、name、teacher、meetings 后直接录入课程库。</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="form-errors" id="parser-errors" role="alert" hidden></div>' +
            '<label class="field"><span>格式解析模块</span>' +
              '<select id="parser-format" class="select parser-select" data-change="parser-format"' +
                (noModules ? ' disabled' : '') + '>' +
                (noModules ? '<option value="">没有可用的解析模块</option>' : options) +
              '</select></label>' +
            '<div class="auto-intro parser-intro" id="parser-hint">' + esc(parserHintText()) +
              parserHelpHtml(currentParserModule()) + '</div>' +
            '<div id="parser-guide-host">' + parserHelpGuideHtml(currentParserModule()) + '</div>' +
            '<label class="field"><span>输入字符串 <em>*</em></span>' +
              '<textarea id="parser-raw-input" class="input textarea" rows="12" ' +
                'placeholder="在此粘贴 CUHKSZ-SIS 格式的课程页面文本（一次解析一门课程）…" ' +
                'data-input="parser-raw" data-autofocus autocomplete="off" spellcheck="false">' +
                esc(parserState.raw) + '</textarea></label>' +
            '<p class="hint">解析成功后会自动检查课程代码与编号组合是否重复，并录入课程库；已选方案、关联课程不会被自动修改。</p>' +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
            '<button type="button" class="btn btn-primary" data-action="parser-submit"' +
              (noModules ? ' disabled' : '') + '>解析并录入</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    renderParserErrors();
  }

  function submitParserInput() {
    if (!parserState) return;
    var module = currentParserModule();
    if (!module) {
      parserState.errors = ['没有可用的格式解析模块。'];
      renderParserErrors();
      return;
    }
    if (!parserState.raw.trim()) {
      parserState.errors = ['请输入需要解析的课程文本。'];
      renderParserErrors();
      return;
    }
    var result = CS.parsers.parse(module.id, parserState.raw);
    if (!result || !result.ok) {
      parserState.errors = (result && result.errors && result.errors.length)
        ? result.errors.slice()
        : ['解析失败：输入不符合该格式。'];
      renderParserErrors();
      var body = modalRoot.querySelector('.modal-body');
      if (body) body.scrollTop = 0;
      return;
    }

    var parsed = result.course;
    var candidate = {
      id: M.uid('c'),
      code: parsed.code,
      section: parsed.section,
      name: parsed.name,
      teacher: parsed.teacher,
      meetings: parsed.meetings,
      related: []
    };
    var errors = M.validateCourseData(candidate, state.courses);
    if (errors.length) {
      parserState.errors = errors;
      renderParserErrors();
      var body2 = modalRoot.querySelector('.modal-body');
      if (body2) body2.scrollTop = 0;
      return;
    }

    state.courses.push(candidate);
    ui.sidebarTab = 'library';
    ui.search = '';
    ui.filter = 'all';
    closeModal();
    persist();
    renderAll();
    toast('已自动录入课程 ' + M.courseLabel(candidate) +
      (candidate.name ? '（' + candidate.name + '）' : ''), 'success');
  }

  /* =========================================================
   * 验证 / 对比 / 确认 / 导入导出
   * ========================================================= */

  function openValidationModal() {
    var plan = activePlan();
    var result = validationFor(plan);
    var body;
    if (result.ok) {
      body = '<div class="result-banner ok"><strong>方案有效</strong>' +
        '<p>已选 ' + plan.selected.length + ' 门课程，无时间冲突，所选课程的关联课程要求均已满足。</p></div>';
    } else {
      body = '<div class="result-banner bad"><strong>发现 ' + result.errors.length + ' 个问题</strong>' +
        '<p>修正后方案才能通过验证。</p></div>' +
        '<ul class="validation-list">' +
          result.errors.map(function (msg) { return '<li>' + esc(msg) + '</li>'; }).join('') +
        '</ul>';
    }
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="validation-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="validation-title" class="modal-title">验证当前方案</h2>' +
              '<p class="modal-sub">方案“' + esc(plan.name) + '” · 已选 ' + plan.selected.length + ' 门课程</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' + body + '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-primary" data-action="close-modal">知道了</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function openCompareModal() {
    var courseMap = getCourseMap();
    var cards = state.plans.map(function (plan) {
      var result = validationFor(plan);
      var courses = M.sortCourses(plan.selected.map(function (id) { return courseMap.get(id); }).filter(Boolean));
      var list = courses.length
        ? '<ul class="compare-courses">' + courses.map(function (c) {
            return '<li><span class="compare-course-code" style="color:' + courseColor(c.code) + '">' +
              esc(M.courseLabel(c)) + '</span>' +
              (c.name ? '<span class="compare-course-name">' + esc(c.name) + '</span>' : '') +
              '<span class="compare-course-meta">' +
              esc(M.summarizeMeetings(c.meetings)) + '</span></li>';
          }).join('') + '</ul>'
        : '<div class="compare-empty">尚未选择课程</div>';
      var excluded = (plan.autoGen && plan.autoGen.excludedSlots) ? plan.autoGen.excludedSlots : [];
      var isActive = plan.id === state.activePlanId;
      return '<div class="compare-card' + (isActive ? ' is-active' : '') + '">' +
        '<div class="compare-head"><h3>' + esc(plan.name) + '</h3>' +
          (isActive ? '<span class="pill pill-active">当前</span>' : '') + '</div>' +
        '<div class="compare-status ' + (result.ok ? 'is-ok' : 'is-bad') + '">' +
          (result.ok ? '✓ 方案有效' : '! ' + result.errors.length + ' 项待处理') + '</div>' +
        '<div class="compare-meta">' + plan.selected.length + ' 门课程 · 排除时间段 ' + excluded.length + ' 个</div>' +
        list +
        '<button type="button" class="btn btn-sm' + (isActive ? ' btn-ghost' : ' btn-primary') +
          '" data-action="switch-plan-close" data-id="' + esc(plan.id) + '"' +
          (isActive ? ' disabled' : '') + '>' + (isActive ? '当前查看' : '切换到此方案') + '</button>' +
      '</div>';
    }).join('');
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="compare-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="compare-title" class="modal-title">方案对比</h2>' +
              '<p class="modal-sub">共 ' + state.plans.length + ' 个方案；可切换方案查看课表，或在此对比课程与验证状态。</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body"><div class="compare-grid">' + cards + '</div></div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">关闭</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function openConfirm(options) {
    confirmState = { onConfirm: options.onConfirm };
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="confirm-title" class="modal-title">' + esc(options.title || '确认操作') + '</h2></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' + (options.html || '') + '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>' +
            '<button type="button" class="btn ' + (options.danger ? 'btn-danger' : 'btn-primary') +
              '" data-action="confirm-ok">' + esc(options.confirmLabel || '确定') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function openImportErrors(errors) {
    modalRoot.innerHTML =
      '<div class="modal-backdrop">' +
        '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="import-error-title">' +
          '<div class="modal-head">' +
            '<div><h2 id="import-error-title" class="modal-title">无法打开文件</h2>' +
              '<p class="modal-sub">文件内容未通过校验，当前课程库和方案保持不变。</p></div>' +
            '<button type="button" class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div class="result-banner bad"><strong>发现 ' + errors.length + ' 个问题</strong></div>' +
            errorListHtml(errors, 40) +
          '</div>' +
          '<div class="modal-foot">' +
            '<button type="button" class="btn btn-primary" data-action="close-modal">知道了</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function applyImportedProject(project) {
    state = project;
    ui.search = '';
    ui.filter = 'all';
    ui.sidebarTab = 'library';
    ensureProjectShape();
    persist();
    renderAll();
    toast('已打开本地文件：' + state.courses.length + ' 门课程、' + state.plans.length + ' 个方案', 'success');
  }

  function onFileChange(event) {
    var input = event.target;
    var file = input.files && input.files[0];
    if (!file) return;
    file.text().then(function (text) {
      input.value = '';
      var result = S.parseProjectText(text);
      if (!result.ok) {
        openImportErrors(result.errors);
        return;
      }
      var project = result.project;
      var planNames = project.plans.map(function (p) { return p.name; }).join('、');
      openConfirm({
        title: '打开本地文件',
        html: '<p>将打开文件 <strong>' + esc(file.name) + '</strong>，并<strong>覆盖</strong>当前课程库和全部方案。</p>' +
          '<p class="muted">文件内容：' + project.courses.length + ' 门课程、' + project.plans.length +
            ' 个方案（' + esc(planNames) + '）。</p>',
        confirmLabel: '覆盖并打开',
        danger: true,
        onConfirm: function () {
          applyImportedProject(project);
        }
      });
    }).catch(function (err) {
      input.value = '';
      openImportErrors(['读取文件失败：' + (err && err.message ? err.message : String(err))]);
    });
  }

  function saveProjectFile() {
    var filename = S.downloadProject(state);
    toast('已保存到本地：' + filename + '（课程库 + ' + state.plans.length + ' 个方案）', 'success');
  }

  /* =========================================================
   * 事件处理
   * ========================================================= */

  function focusModalInput() {
    setTimeout(function () {
      var el = modalRoot.querySelector('[data-autofocus]');
      if (!el) return;
      el.focus();
      if (el.hasAttribute('data-select') && typeof el.select === 'function') {
        el.select();
      }
    }, 20);
  }

  function closeModal() {
    modalRoot.innerHTML = '';
    editorState = null;
    autoState = null;
    parserState = null;
    confirmState = null;
    nameState = null;
  }

  function switchPlanAndClose(planId) {
    closeModal();
    switchPlan(planId);
  }

  function handleAction(action, el) {
    var id = el.dataset ? el.dataset.id : null;
    switch (action) {
      case 'add-course':
        openEditor(null, null);
        break;
      case 'auto-input-course':
        openParserModal();
        break;
      case 'parser-submit':
        submitParserInput();
        break;
      case 'edit-course':
        openEditor(id, null);
        break;
      case 'template-course':
        openEditor(null, id);
        break;
      case 'delete-course':
        confirmDeleteCourse(id);
        break;
      case 'toggle-course':
        toggleCourse(id);
        break;
      case 'sidebar-tab':
        ui.sidebarTab = el.dataset.tab === 'selected' ? 'selected' : 'library';
        renderSidebar();
        break;
      case 'load-sample':
        confirmLoadSample();
        break;
      case 'add-plan':
        openPlanNameDialog('create');
        break;
      case 'rename-plan':
        openPlanNameDialog('rename');
        break;
      case 'duplicate-plan':
        duplicatePlan();
        break;
      case 'delete-plan':
        confirmDeletePlan();
        break;
      case 'compare-plans':
        openCompareModal();
        break;
      case 'clear-selected':
        confirmClearSelected();
        break;
      case 'clear-courses':
        confirmClearCourses();
        break;
      case 'switch-plan':
        if (el.dataset.close === '1') closeModal();
        switchPlan(id);
        break;
      case 'switch-plan-close':
        switchPlanAndClose(id);
        break;
      case 'validate-plan':
        openValidationModal();
        break;
      case 'auto-generate':
        openAutoModal();
        break;
      case 'save-file':
        saveProjectFile();
        break;
      case 'open-file':
        fileInput.click();
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'confirm-ok':
        if (confirmState && typeof confirmState.onConfirm === 'function') {
          var callback = confirmState.onConfirm;
          closeModal();
          callback();
        } else {
          closeModal();
        }
        break;
      case 'editor-add-meeting':
        addEditorMeeting();
        break;
      case 'editor-remove-meeting':
        removeEditorMeeting(Number(el.dataset.index));
        break;
      case 'editor-unrelate':
        toggleEditorRelated(id, false);
        break;
      case 'editor-save':
        saveEditor();
        break;
      case 'plan-name-ok':
        submitPlanName();
        break;
      case 'auto-add-slot':
        addAutoSlot();
        break;
      case 'auto-remove-slot':
        removeAutoSlot(Number(el.dataset.index));
        break;
      case 'auto-solve':
        solveAuto();
        break;
      case 'auto-apply-current':
        applyAutoToCurrent();
        break;
      case 'auto-apply-new':
        applyAutoAsNew();
        break;
      default:
        break;
    }
  }

  function onClick(event) {
    var target = event.target;
    if (target && target.classList && target.classList.contains('modal-backdrop')) {
      closeModal();
      return;
    }
    var actionEl = target.closest ? target.closest('[data-action]') : null;
    if (!actionEl) return;
    if (actionEl.dataset.action === 'parser-help') {
      // 按住修饰键时保留普通链接行为（例如在新标签页打开原始说明文件）。
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      toggleParserHelp(actionEl);
      return;
    }
    handleAction(actionEl.dataset.action, actionEl);
  }

  function onInput(event) {
    var target = event.target;
    var name = target.dataset ? target.dataset.input : null;
    if (!name) return;

    if (name === 'course-search') {
      ui.search = target.value;
      renderCourseListOnly();
      return;
    }
    if (name === 'parser-raw') {
      if (parserState) parserState.raw = target.value;
      return;
    }
    if (!editorState && !autoState) return;

    if (editorState) {
      if (name === 'editor-code') {
        editorState.code = target.value;
        renderEditorRelatedPanel();
      } else if (name === 'editor-section') {
        editorState.section = target.value;
      } else if (name === 'editor-name') {
        editorState.name = target.value;
      } else if (name === 'editor-teacher') {
        editorState.teacher = target.value;
      } else if (name === 'editor-related-search') {
        editorState.relatedSearch = target.value;
        renderEditorRelatedPanel();
      } else if (name === 'editor-time') {
        var idx = Number(target.dataset.index);
        if (editorState.meetings[idx]) {
          editorState.meetings[idx][target.dataset.field] = target.value;
        }
        target.classList.remove('is-invalid');
      }
    }

    if (autoState) {
      if (name === 'auto-target') {
        autoState.targetCount = target.value;
        clearAutoResult();
      } else if (name === 'auto-code-search') {
        autoState.codeSearch = target.value;
        renderAutoRequiredList();
      } else if (name === 'auto-time') {
        var sIdx = Number(target.dataset.index);
        if (autoState.excludedSlots[sIdx]) {
          autoState.excludedSlots[sIdx][target.dataset.field] = target.value;
        }
        target.classList.remove('is-invalid');
        clearAutoResult();
      }
    }
  }

  function onChange(event) {
    var target = event.target;
    var name = target.dataset ? target.dataset.change : null;
    if (!name) return;

    if (name === 'course-filter') {
      ui.filter = target.value;
      renderCourseListOnly();
      return;
    }
    if (name === 'parser-format') {
      if (parserState) {
        parserState.parserId = target.value;
        parserState.errors = [];
        renderParserHint();
        renderParserErrors();
      }
      return;
    }
    if (!editorState && !autoState) return;

    if (editorState) {
      if (name === 'editor-day') {
        var idx = Number(target.dataset.index);
        if (editorState.meetings[idx]) editorState.meetings[idx].day = Number(target.value);
      } else if (name === 'editor-related') {
        toggleEditorRelated(target.dataset.id, target.checked);
      } else if (name === 'editor-direction') {
        editorState.direction = target.value === 'twoway' ? 'twoway' : 'oneway';
      }
    }

    if (autoState) {
      if (name === 'auto-required') {
        var code = target.dataset.code;
        if (target.checked) autoState.requiredCodes.add(code);
        else autoState.requiredCodes.delete(code);
        clearAutoResult();
      } else if (name === 'auto-day') {
        var sIdx = Number(target.dataset.index);
        if (autoState.excludedSlots[sIdx]) autoState.excludedSlots[sIdx].day = Number(target.value);
        clearAutoResult();
      }
    }
  }

  function onFocusOut(event) {
    var target = event.target;
    var name = target.dataset ? target.dataset.input : null;
    if (name !== 'editor-time' && name !== 'auto-time') return;
    var raw = target.value;
    if (String(raw).trim() === '') {
      target.classList.remove('is-invalid');
      return;
    }
    var parsed = T.parseTimeInput(raw);
    if (!parsed.ok) {
      target.classList.add('is-invalid');
      return;
    }
    var formatted = T.formatMinutes(parsed.minutes);
    target.value = formatted;
    target.classList.remove('is-invalid');
    var idx = Number(target.dataset.index);
    var field = target.dataset.field;
    if (name === 'editor-time' && editorState && editorState.meetings[idx]) {
      editorState.meetings[idx][field] = formatted;
    }
    if (name === 'auto-time' && autoState && autoState.excludedSlots[idx]) {
      autoState.excludedSlots[idx][field] = formatted;
    }
  }

  function onKeyDown(event) {
    if (event.key === 'Escape' && modalRoot && modalRoot.innerHTML) {
      closeModal();
      return;
    }
    if (event.key === 'Enter' && event.target && event.target.id === 'plan-name-input') {
      event.preventDefault();
      submitPlanName();
    }
  }

  function onTimetableScroll(event) {
    var target = event.target;
    if (target && target.classList && target.classList.contains('tt-scroll')) {
      ui.ttScrollTop = target.scrollTop;
      ui.ttScrollLeft = target.scrollLeft;
    }
  }

  function bindEvents() {
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    timetableEl.addEventListener('scroll', onTimetableScroll, true);
    fileInput.addEventListener('change', onFileChange);
  }

  function init() {
    sidebarEl = document.getElementById('sidebar');
    planBarEl = document.getElementById('plan-bar');
    timetableEl = document.getElementById('timetable');
    timetableToolbarEl = document.getElementById('timetable-toolbar');
    modalRoot = document.getElementById('modal-root');
    toastRoot = document.getElementById('toast-root');
    fileInput = document.getElementById('file-input');

    var loaded = S.loadLocalProject();
    state = loaded || S.createEmptyProject();
    ensureProjectShape();
    bindEvents();
    renderAll();

    if (!loaded && !S.saveLocalProject(state)) {
      // localStorage 不可用时仍然可以通过文件保存/打开使用
    }
  }

  // 对外暴露少量只读调试接口，便于自动化测试和排查
  CS.app = {
    getState: function () { return state; },
    getUi: function () { return ui; },
    getActivePlan: activePlan,
    getEditorState: function () { return editorState; },
    getAutoState: function () { return autoState; },
    renderAll: renderAll,
    openEditor: openEditor,
    openAutoModal: openAutoModal
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
