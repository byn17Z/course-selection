/* global window */
(function (global) {
  'use strict';

  var CS = global.CS = global.CS || {};
  var T = CS.time;

  /* ---------------- 基础工具 ---------------- */

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function uid(prefix) {
    var rand = Math.random().toString(36).slice(2, 8);
    return (prefix || 'id') + '_' + Date.now().toString(36) + rand;
  }

  function trimText(value) {
    return String(value == null ? '' : value).trim();
  }

  function courseLabel(course) {
    if (!course) return '';
    return course.code + '-' + course.section;
  }

  function codeSectionKey(code, section) {
    return code + '\u0000' + section;
  }

  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }

  /* ---------------- 时间与课表 ---------------- */

  function sortMeetings(meetings) {
    return meetings.slice().sort(function (a, b) {
      return a.day - b.day || a.start - b.start || a.end - b.end;
    });
  }

  function summarizeMeetings(meetings) {
    if (!meetings || !meetings.length) return '暂无上课时间';
    return sortMeetings(meetings).map(function (m) {
      return T.DAY_NAMES[m.day] + ' ' + T.formatMinutes(m.start) + '–' + T.formatMinutes(m.end);
    }).join(' · ');
  }

  /** 校验已规范为分钟数的 meetings；返回错误字符串数组。 */
  function validateMeetingsData(meetings, labelPrefix) {
    var errors = [];
    var prefix = labelPrefix || '上课时间段';
    if (!Array.isArray(meetings) || meetings.length === 0) {
      return [prefix + '至少需要一项'];
    }
    var normalized = [];
    meetings.forEach(function (m, index) {
      var row = prefix + '第 ' + (index + 1) + ' 项：';
      if (!m || typeof m !== 'object') {
        errors.push(row + '格式不正确');
        return;
      }
      if (!Number.isInteger(m.day) || m.day < 1 || m.day > 7) {
        errors.push(row + '星期无效');
      }
      if (!T.isValidTimeMinutes(m.start) || !T.isValidTimeMinutes(m.end)) {
        errors.push(row + '时间必须是 0:00–24:00 之间且为 5 分钟的倍数');
      } else {
        if (m.start >= m.end) errors.push(row + '结束时间必须晚于开始时间（不支持跨午夜）');
      }
      normalized.push(m);
    });

    for (var i = 0; i < normalized.length; i++) {
      for (var j = i + 1; j < normalized.length; j++) {
        var a = normalized[i];
        var b = normalized[j];
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') continue;
        if (a.day === b.day && T.isValidTimeMinutes(a.start) && T.isValidTimeMinutes(a.end) &&
          T.isValidTimeMinutes(b.start) && T.isValidTimeMinutes(b.end) &&
          overlaps(a.start, a.end, b.start, b.end)) {
          errors.push('第 ' + (i + 1) + ' 个与第 ' + (j + 1) + ' 个' + prefix.replace(/^上课/, '') +
            '重叠：' + T.DAY_NAMES[a.day] + ' ' + T.formatMinutes(Math.max(a.start, b.start)) +
            '–' + T.formatMinutes(Math.min(a.end, b.end)));
        }
      }
    }
    return errors;
  }

  /** 两门课之间所有重叠的时间段。 */
  function findMeetingConflicts(courseA, courseB) {
    var result = [];
    if (!courseA || !courseB || !Array.isArray(courseA.meetings) || !Array.isArray(courseB.meetings)) {
      return result;
    }
    courseA.meetings.forEach(function (a) {
      courseB.meetings.forEach(function (b) {
        if (a.day === b.day && overlaps(a.start, a.end, b.start, b.end)) {
          result.push({
            day: a.day,
            start: Math.max(a.start, b.start),
            end: Math.min(a.end, b.end)
          });
        }
      });
    });
    return result;
  }

  function meetingsConflict(courseA, courseB) {
    return findMeetingConflicts(courseA, courseB).length > 0;
  }

  function courseSelfConflicts(course) {
    if (!course || !Array.isArray(course.meetings)) return [];
    var result = [];
    for (var i = 0; i < course.meetings.length; i++) {
      for (var j = i + 1; j < course.meetings.length; j++) {
        var a = course.meetings[i];
        var b = course.meetings[j];
        if (a.day === b.day && overlaps(a.start, a.end, b.start, b.end)) {
          result.push({ day: a.day, start: Math.max(a.start, b.start), end: Math.min(a.end, b.end) });
        }
      }
    }
    return result;
  }

  function describeConflictSegments(segments) {
    return segments.map(function (s) {
      return T.DAY_NAMES[s.day] + ' ' + T.formatMinutes(s.start) + '–' + T.formatMinutes(s.end);
    }).join('，');
  }

  /** 判断课程是否有任一时间段落在排除时间段中。 */
  function findExcludedOverlaps(course, excludedSlots) {
    var result = [];
    if (!course || !Array.isArray(course.meetings) || !Array.isArray(excludedSlots)) return result;
    course.meetings.forEach(function (m) {
      excludedSlots.forEach(function (slot) {
        if (slot && m.day === slot.day && overlaps(m.start, m.end, slot.start, slot.end)) {
          result.push({
            day: m.day,
            start: Math.max(m.start, slot.start),
            end: Math.min(m.end, slot.end)
          });
        }
      });
    });
    return result;
  }

  /* ---------------- 关联课程 ---------------- */

  /**
   * 把课程的关联列表按“关联课程代码”分组。
   * 返回 [{ code, entries: [course, ...] }]；失效引用会被忽略（校验时单独报错）。
   */
  function getRelatedGroups(course, courseMap) {
    var groups = [];
    var byCode = {};
    if (!course || !Array.isArray(course.related)) return groups;
    course.related.forEach(function (id) {
      var related = courseMap.get(id);
      if (!related) return;
      if (!byCode[related.code]) {
        byCode[related.code] = { code: related.code, entries: [] };
        groups.push(byCode[related.code]);
      }
      if (!byCode[related.code].entries.some(function (e) { return e.id === related.id; })) {
        byCode[related.code].entries.push(related);
      }
    });
    groups.sort(function (a, b) { return a.code.localeCompare(b.code); });
    return groups;
  }

  /** 关联课程的展示文案，如“CS201L-01、CS201L-02”。 */
  function describeRelatedGroups(course, courseMap) {
    return getRelatedGroups(course, courseMap).map(function (group) {
      return group.code + '（' + group.entries.map(function (e) { return e.section; }).join('/') + '）';
    }).join('、');
  }

  /* ---------------- 课程数据校验 ---------------- */

  function validateCourseData(course, allCourses, options) {
    options = options || {};
    var errors = [];
    if (!course || typeof course !== 'object') return ['课程数据格式不正确'];

    if (typeof course.id !== 'string' || !course.id) errors.push('课程 id 无效');
    if (typeof course.code !== 'string' || !course.code.trim()) errors.push('课程代码不能为空');
    if (typeof course.section !== 'string' || !course.section.trim()) errors.push('课程编号不能为空');
    if (course.name !== undefined && typeof course.name !== 'string') {
      errors.push('课程名称格式不正确');
    }
    if (course.teacher !== undefined && typeof course.teacher !== 'string') {
      errors.push('授课老师格式不正确');
    }

    if (!Array.isArray(course.meetings) || course.meetings.length === 0) {
      errors.push('至少需要一个上课时间段');
    } else {
      errors = errors.concat(validateMeetingsData(course.meetings, '上课时间段'));
    }

    var courseMap = new Map();
    (allCourses || []).forEach(function (c) { if (c && c.id) courseMap.set(c.id, c); });

    if (!Array.isArray(course.related)) {
      errors.push('关联课程列表格式不正确');
    } else {
      var seen = {};
      course.related.forEach(function (relatedId) {
        if (typeof relatedId !== 'string') {
          errors.push('关联课程引用格式不正确');
          return;
        }
        if (relatedId === course.id) {
          errors.push('不能将本课程加入自己的关联列表');
          return;
        }
        if (seen[relatedId]) {
          errors.push('关联课程列表中存在重复项');
          return;
        }
        seen[relatedId] = true;
        var related = courseMap.get(relatedId);
        if (!related) {
          errors.push('关联课程不存在（id: ' + relatedId + '）');
        } else if (related.code === course.code) {
          errors.push('不能关联同一课程代码的其他编号：' + courseLabel(related));
        }
      });
    }

    if (options.checkUnique !== false) {
      var others = (allCourses || []).filter(function (c) {
        return c && c.id !== course.id;
      });
      var duplicate = others.find(function (c) {
        return c.code === course.code && c.section === course.section;
      });
      if (duplicate) {
        errors.push('课程代码与编号组合已存在：' + courseLabel(duplicate));
      }
    }
    return errors;
  }

  /* ---------------- 选课与方案校验 ---------------- */

  /**
   * 当前已选课程是否允许加入某课程。
   * 同一课程代码只能选一个编号；任意时间段重叠都不允许。
   */
  function selectionBlockers(courseId, selectedIds, courses) {
    var map = new Map();
    courses.forEach(function (c) { map.set(c.id, c); });
    var course = map.get(courseId);
    var selectedCourses = [];
    (selectedIds || []).forEach(function (id) {
      if (id === courseId) return;
      var c = map.get(id);
      if (c && !selectedCourses.some(function (x) { return x.id === c.id; })) selectedCourses.push(c);
    });
    if (!course) {
      return { blocked: true, missing: true, sameCode: [], timeConflicts: [], conflictDetails: [] };
    }
    var sameCode = selectedCourses.filter(function (c) { return c.code === course.code; });
    var timeConflicts = [];
    var details = [];
    selectedCourses.forEach(function (c) {
      var conflicts = findMeetingConflicts(c, course);
      if (conflicts.length) {
        timeConflicts.push(c);
        details.push({ course: c, segments: conflicts });
      }
    });
    return {
      blocked: sameCode.length > 0 || timeConflicts.length > 0,
      missing: false,
      sameCode: sameCode,
      timeConflicts: timeConflicts,
      conflictDetails: details
    };
  }

  /**
   * 验证一个方案的内部一致性。
   * 规则：
   *  - 课程存在、课程代码不重复选择；
   *  - 任意两门已选课程无时间冲突；
   *  - 每门已选课程，对其关联列表中出现的每个课程代码，都必须从该代码的关联候选中恰好选中一个编号。
   */
  function validatePlan(courses, plan) {
    var errors = [];
    var map = new Map();
    (courses || []).forEach(function (c) { map.set(c.id, c); });
    var selectedIds = (plan && Array.isArray(plan.selected)) ? plan.selected.slice() : [];
    var seenIds = {};
    var uniqueSelectedIds = [];
    selectedIds.forEach(function (id) {
      if (!seenIds[id]) {
        seenIds[id] = true;
        uniqueSelectedIds.push(id);
      }
    });

    var selectedCourses = [];
    uniqueSelectedIds.forEach(function (id) {
      var course = map.get(id);
      if (!course) {
        errors.push('方案中引用了不存在的课程（id: ' + id + '）');
      } else {
        selectedCourses.push(course);
      }
    });

    // 同一课程代码只能选择一个编号
    var codeGroups = {};
    selectedCourses.forEach(function (c) {
      if (!codeGroups[c.code]) codeGroups[c.code] = [];
      codeGroups[c.code].push(c);
    });
    Object.keys(codeGroups).forEach(function (code) {
      var group = codeGroups[code];
      if (group.length > 1) {
        errors.push('同一课程代码 ' + code + ' 选择了多个编号：' +
          group.map(function (c) { return c.section; }).join('、'));
      }
    });

    // 课程自身时间段重叠（数据异常时也给出提示）
    selectedCourses.forEach(function (c) {
      var selfConflicts = courseSelfConflicts(c);
      if (selfConflicts.length) {
        errors.push('课程《' + courseLabel(c) + '》自身时间段重叠：' + describeConflictSegments(selfConflicts));
      }
    });

    // 两两时间冲突
    for (var i = 0; i < selectedCourses.length; i++) {
      for (var j = i + 1; j < selectedCourses.length; j++) {
        var a = selectedCourses[i];
        var b = selectedCourses[j];
        var conflicts = findMeetingConflicts(a, b);
        if (conflicts.length) {
          errors.push('《' + courseLabel(a) + '》与《' + courseLabel(b) + '》时间冲突：' +
            describeConflictSegments(conflicts));
        }
      }
    }

    // 关联课程：按关联课程代码分组，逐个代码恰好选中一个候选
    selectedCourses.forEach(function (c) {
      if (!Array.isArray(c.related) || c.related.length === 0) return;
      var broken = c.related.filter(function (id) { return !map.has(id); });
      if (broken.length) {
        errors.push('《' + courseLabel(c) + '》的关联课程引用已失效');
      }
      var groups = getRelatedGroups(c, map);
      groups.forEach(function (group) {
        var candidates = group.entries.map(function (e) { return e.id; });
        var chosen = selectedIds.filter(function (id) { return candidates.indexOf(id) !== -1; });
        var chosenUnique = chosen.filter(function (id, index) { return chosen.indexOf(id) === index; });
        if (chosenUnique.length === 0) {
          errors.push('《' + courseLabel(c) + '》要求从关联课程代码 ' + group.code +
            ' 的候选中选择恰好 1 个编号（' +
            group.entries.map(function (e) { return courseLabel(e); }).join('、') +
            '），当前未选择');
        } else if (chosenUnique.length > 1) {
          errors.push('《' + courseLabel(c) + '》要求关联课程代码 ' + group.code +
            ' 恰好选择 1 个编号，当前选择了 ' +
            chosenUnique.map(function (id) { return courseLabel(map.get(id)); }).join('、'));
        }
      });
    });

    return { ok: errors.length === 0, errors: errors };
  }

  /* ---------------- 排序/索引辅助 ---------------- */

  function sortCourses(courses) {
    return (courses || []).slice().sort(function (a, b) {
      return String(a.code).localeCompare(String(b.code), 'zh-Hans-CN') ||
        String(a.section).localeCompare(String(b.section), 'zh-Hans-CN') ||
        String(a.teacher || '').localeCompare(String(b.teacher || ''), 'zh-Hans-CN');
    });
  }

  function uniqueCodes(courses) {
    var seen = {};
    var codes = [];
    (courses || []).forEach(function (c) {
      if (!seen[c.code]) {
        seen[c.code] = true;
        codes.push(c.code);
      }
    });
    return codes.sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); });
  }

  function coursesOfCode(courses, code) {
    return (courses || []).filter(function (c) { return c.code === code; });
  }

  CS.util = {
    escapeHtml: escapeHtml,
    uid: uid,
    trimText: trimText
  };

  CS.model = {
    uid: uid,
    escapeHtml: escapeHtml,
    courseLabel: courseLabel,
    codeSectionKey: codeSectionKey,
    overlaps: overlaps,
    sortMeetings: sortMeetings,
    summarizeMeetings: summarizeMeetings,
    validateMeetingsData: validateMeetingsData,
    findMeetingConflicts: findMeetingConflicts,
    meetingsConflict: meetingsConflict,
    courseSelfConflicts: courseSelfConflicts,
    describeConflictSegments: describeConflictSegments,
    findExcludedOverlaps: findExcludedOverlaps,
    getRelatedGroups: getRelatedGroups,
    describeRelatedGroups: describeRelatedGroups,
    validateCourseData: validateCourseData,
    selectionBlockers: selectionBlockers,
    validatePlan: validatePlan,
    sortCourses: sortCourses,
    uniqueCodes: uniqueCodes,
    coursesOfCode: coursesOfCode
  };
})(window);
