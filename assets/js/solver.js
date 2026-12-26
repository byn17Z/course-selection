/* global window */
(function (global) {
  'use strict';

  var CS = global.CS = global.CS || {};
  var T = CS.time;
  var M = CS.model;

  var SKIP = '\u0000SKIP';

  function failInput(message) {
    return { status: 'error', message: message, selected: null, nodes: 0 };
  }

  /**
   * 自动生成选课方案。
   *
   * 约束：
   *  - 目标课程数 targetCount 按不同课程代码计数（每个代码最多选一个编号）；
   *  - 必选课程代码全部选中；目标数包含关联约束强制带出的课程；
   *  - 已选课程两两无时间冲突，且不占用排除时间段；
   *  - 每门已选课程，对其关联列表中出现的每个课程代码，恰好选中一个关联候选编号。
   *
   * options: { targetCount, requiredCodes: string[], excludedSlots: [{day,start,end}], maxNodes? }
   * 返回：
   *  { status: 'found', selected: [courseId], nodes }
   *  { status: 'infeasible', selected: null, nodes }
   *  { status: 'limit', selected: null, nodes }
   *  { status: 'error', message, selected: null, nodes }
   */
  function solve(courses, options) {
    options = options || {};
    courses = Array.isArray(courses) ? courses : [];

    if (!courses.length) return failInput('课程库为空，无法生成方案');
    if (!Number.isInteger(options.targetCount)) {
      return failInput('目标课程数必须是正整数');
    }
    var target = options.targetCount;
    if (target < 1) return failInput('目标课程数必须大于等于 1');

    var excludedSlots = Array.isArray(options.excludedSlots) ? options.excludedSlots : [];
    for (var e = 0; e < excludedSlots.length; e++) {
      var slot = excludedSlots[e];
      if (!slot || typeof slot !== 'object' || !Number.isInteger(slot.day) || slot.day < 1 || slot.day > 7 ||
        !T.isValidTimeMinutes(slot.start) || !T.isValidTimeMinutes(slot.end) || slot.start >= slot.end) {
        return failInput('第 ' + (e + 1) + ' 个排除时间段无效');
      }
    }

    var courseMap = new Map();
    courses.forEach(function (c) { courseMap.set(c.id, c); });

    var byCode = new Map();
    courses.forEach(function (c) {
      if (!byCode.has(c.code)) byCode.set(c.code, []);
      byCode.get(c.code).push(c.id);
    });
    var codeList = Array.from(byCode.keys()).sort(function (a, b) {
      return a.localeCompare(b, 'zh-Hans-CN');
    });

    var requiredSet = new Set();
    (options.requiredCodes || []).forEach(function (code) {
      if (typeof code === 'string') requiredSet.add(code);
    });
    var missingCodes = Array.from(requiredSet).filter(function (code) { return !byCode.has(code); });
    if (missingCodes.length) {
      return failInput('必选课程代码不存在：' + missingCodes.join('、'));
    }
    if (target > codeList.length) {
      return failInput('目标课程数（' + target + '）超过课程库中的课程代码数量（' + codeList.length + '）');
    }
    if (target < requiredSet.size) {
      return failInput('目标课程数（' + target + '）不能小于必选课程代码数量（' + requiredSet.size + '）');
    }

    // 排除时间段 / 自身重叠 => 不可用
    var usable = new Map();
    courses.forEach(function (c) {
      var excluded = M.findExcludedOverlaps(c, excludedSlots).length > 0;
      var selfConflict = M.courseSelfConflicts(c).length > 0;
      var validShape = Array.isArray(c.meetings) && c.meetings.length > 0 && c.meetings.every(function (m) {
        return m && Number.isInteger(m.day) && m.day >= 1 && m.day <= 7 &&
          T.isValidTimeMinutes(m.start) && T.isValidTimeMinutes(m.end) && m.start < m.end;
      });
      usable.set(c.id, validShape && !excluded && !selfConflict);
    });

    // 时间冲突表（按课程代码互斥，不需要跨编号冲突，但保留按编号的冲突集合）
    var conflictMap = new Map();
    courses.forEach(function (c) { conflictMap.set(c.id, new Set()); });
    for (var i = 0; i < courses.length; i++) {
      for (var j = i + 1; j < courses.length; j++) {
        var ca = courses[i];
        var cb = courses[j];
        if (M.meetingsConflict(ca, cb)) {
          conflictMap.get(ca.id).add(cb.id);
          conflictMap.get(cb.id).add(ca.id);
        }
      }
    }

    // 关联约束：课程 => [{ code, allowedIds }]
    var requirements = new Map();
    var relatedDataError = null;
    courses.forEach(function (c) {
      if (relatedDataError) return;
      if (Array.isArray(c.related)) {
        for (var k = 0; k < c.related.length; k++) {
          if (!courseMap.has(c.related[k])) {
            relatedDataError = '课程《' + M.courseLabel(c) + '》的关联课程引用已失效';
            return;
          }
        }
      }
      var groups = M.getRelatedGroups(c, courseMap);
      var reqs = [];
      groups.forEach(function (group) {
        if (group.code === c.code) {
          relatedDataError = '课程《' + M.courseLabel(c) + '》不能关联同一课程代码的其他编号';
          return;
        }
        var allowed = new Set();
        group.entries.forEach(function (entry) { allowed.add(entry.id); });
        reqs.push({ code: group.code, allowedIds: allowed });
      });
      requirements.set(c.id, reqs);
    });
    if (relatedDataError) return failInput(relatedDataError);

    var decisions = new Map(); // code -> courseId | SKIP
    var solution = null;
    var nodes = 0;
    var limited = false;
    var maxNodes = options.maxNodes || 300000;

    function violatesSelected(id, selected) {
      if (!usable.get(id)) return true;
      var conflicts = conflictMap.get(id);
      for (var s = 0; s < selected.length; s++) {
        if (conflicts.has(selected[s])) return true;
      }
      return false;
    }

    function search() {
      if (solution || limited) return !!solution;
      nodes++;
      if (nodes > maxNodes) {
        limited = true;
        return false;
      }

      var selected = [];
      decisions.forEach(function (value) {
        if (value !== SKIP) selected.push(value);
      });
      if (selected.length > target) return false;

      // 当前所选课程必须可用且两两不冲突
      for (var si = 0; si < selected.length; si++) {
        if (!usable.get(selected[si])) return false;
        var conflicts = conflictMap.get(selected[si]);
        for (var sj = si + 1; sj < selected.length; sj++) {
          if (conflicts.has(selected[sj])) return false;
        }
      }

      // 必选代码 / 已选课程关联约束 => 尚未决定的必选代码及允许编号集合
      var required = new Map();
      var impossible = false;
      requiredSet.forEach(function (code) {
        var decided = decisions.get(code);
        if (decided === undefined) {
          required.set(code, new Set(byCode.get(code) || []));
        } else if (decided === SKIP) {
          impossible = true;
        }
      });
      if (impossible) return false;

      for (var ti = 0; ti < selected.length; ti++) {
        var id = selected[ti];
        var reqs = requirements.get(id) || [];
        for (var ri = 0; ri < reqs.length; ri++) {
          var req = reqs[ri];
          var decidedValue = decisions.get(req.code);
          if (decidedValue === undefined) {
            var domain = required.get(req.code) || new Set(byCode.get(req.code) || []);
            var next = new Set();
            domain.forEach(function (candidateId) {
              if (req.allowedIds.has(candidateId)) next.add(candidateId);
            });
            if (!next.size) return false;
            required.set(req.code, next);
          } else if (decidedValue === SKIP || !req.allowedIds.has(decidedValue)) {
            return false;
          }
        }
      }

      // 已经决定的 required 代码必须落在允许集合内
      var requiredEntries = Array.from(required.entries());
      for (var rk = 0; rk < requiredEntries.length; rk++) {
        var rcode = requiredEntries[rk][0];
        var rdom = requiredEntries[rk][1];
        if (decisions.has(rcode)) {
          if (!rdom.has(decisions.get(rcode))) return false;
          required.delete(rcode);
        }
      }

      if (selected.length + required.size > target) return false;

      if (required.size > 0) {
        var pickCode = null;
        var pickCandidates = null;
        var blocked = false;
        required.forEach(function (domain, code) {
          var candidates = [];
          domain.forEach(function (candidateId) {
            if (!violatesSelected(candidateId, selected)) candidates.push(candidateId);
          });
          if (candidates.length === 0) {
            blocked = true;
            return;
          }
          if (!pickCandidates || candidates.length < pickCandidates.length) {
            pickCode = code;
            pickCandidates = candidates;
          }
        });
        if (blocked || !pickCandidates || pickCandidates.length === 0) return false;

        for (var pc = 0; pc < pickCandidates.length; pc++) {
          decisions.set(pickCode, pickCandidates[pc]);
          if (search()) return true;
          decisions.delete(pickCode);
          if (limited) return false;
        }
        return false;
      }

      if (selected.length === target) {
        solution = selected.slice();
        return true;
      }

      // 可选阶段：先统计仍可能选择的课程代码
      var feasible = [];
      var noCandidates = [];
      for (var ci = 0; ci < codeList.length; ci++) {
        var code = codeList[ci];
        if (decisions.has(code)) continue;
        var candidates = byCode.get(code).filter(function (cid) {
          return !violatesSelected(cid, selected);
        });
        if (candidates.length > 0) {
          feasible.push({ code: code, candidates: candidates });
        } else {
          noCandidates.push(code);
        }
      }
      if (selected.length + feasible.length < target) return false;
      if (!feasible.length) return false;

      // 当前已无可行编号的代码不可能是未来方案的一部分，直接跳过
      for (var nc = 0; nc < noCandidates.length; nc++) {
        decisions.set(noCandidates[nc], SKIP);
      }

      var chosen = feasible[0];
      for (var cc = 0; cc < chosen.candidates.length; cc++) {
        decisions.set(chosen.code, chosen.candidates[cc]);
        if (search()) return true;
        decisions.delete(chosen.code);
        if (limited) {
          for (var ns = 0; ns < noCandidates.length; ns++) decisions.delete(noCandidates[ns]);
          return false;
        }
      }

      decisions.set(chosen.code, SKIP);
      var skipFound = search();
      decisions.delete(chosen.code);
      for (var ns2 = 0; ns2 < noCandidates.length; ns2++) decisions.delete(noCandidates[ns2]);
      return skipFound;
    }

    var found = search();
    if (limited) {
      return { status: 'limit', selected: null, nodes: nodes };
    }
    if (!found || !solution) {
      return { status: 'infeasible', selected: null, nodes: nodes };
    }

    // 内部复检
    var validation = M.validatePlan(courses, { selected: solution });
    if (!validation.ok) {
      return {
        status: 'error',
        message: '生成结果未通过内部校验：' + validation.errors.join('；'),
        selected: null,
        nodes: nodes
      };
    }
    if (solution.length !== target) {
      return { status: 'error', message: '生成结果的课程数与目标不一致', selected: null, nodes: nodes };
    }
    for (var v = 0; v < solution.length; v++) {
      var solvedCourse = courseMap.get(solution[v]);
      if (M.findExcludedOverlaps(solvedCourse, excludedSlots).length) {
        return { status: 'error', message: '生成结果占用排除时间段', selected: null, nodes: nodes };
      }
    }

    return { status: 'found', selected: solution, nodes: nodes };
  }

  CS.solver = { solve: solve };
})(window);
