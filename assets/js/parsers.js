/* global window */
(function (global) {
  'use strict';

  var CS = global.CS = global.CS || {};
  var T = CS.time;

  var DAY_BY_TOKEN = {
    mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6, su: 7
  };

  function normalizeText(raw) {
    var text = String(raw == null ? '' : raw);
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    // 允许直接粘贴带外层引号的输入字符串（如示例文件中的 “..."）
    if (/^["“”]/.test(text)) text = text.slice(1);
    if (/["“”]$/.test(text)) text = text.slice(0, -1);
    return text.trim();
  }

  /** 把 TuTh / MoWeFr 这样的两个字母星期缩写序列转成 day 数组。 */
  function parseDays(token) {
    if (!token || token.length % 2 !== 0) return null;
    var days = [];
    for (var i = 0; i < token.length; i += 2) {
      var key = token.slice(i, i + 2).toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(DAY_BY_TOKEN, key)) return null;
      days.push(DAY_BY_TOKEN[key]);
    }
    return days.length ? days : null;
  }

  function parseTimeRange(text) {
    var value = String(text == null ? '' : text).trim();
    var parts = value.split(/\s*[-–—~]\s*/);
    if (parts.length !== 2) {
      return { ok: false, error: '时间段应形如 “10:30 - 11:50”' };
    }
    var start = T.parseTimeInput(parts[0]);
    var end = T.parseTimeInput(parts[1]);
    if (!start.ok) return { ok: false, error: '开始时间无法识别：' + start.error };
    if (!end.ok) return { ok: false, error: '结束时间无法识别：' + end.error };
    if (start.minutes >= end.minutes) {
      return { ok: false, error: '结束时间必须晚于开始时间（不支持跨午夜）' };
    }
    return { ok: true, start: start.minutes, end: end.minutes };
  }

  /**
   * 尝试解析一行 meetings 信息。
   * 格式：第一个空格前为星期缩写（如 TuTh），空格后为时间段（如 10:30 - 11:50）。
   * 返回 null（不是 meetings 行）、{ error } 或 { days, start, end }。
   */
  function parseMeetingLine(line) {
    var text = String(line == null ? '' : line).trim();
    if (!text) return null;
    var match = /^([A-Za-z]+)\s+(.+)$/.exec(text);
    if (!match) return null;
    var days = parseDays(match[1]);
    if (!days) return null;
    var rest = match[2].trim();
    // 只有同时包含数字和时间段分隔符才视为 meeting 行，避免误把老师/教室行当 meeting
    if (!/\d/.test(rest) || !/[-–—~]/.test(rest)) return null;
    var range = parseTimeRange(rest);
    if (!range.ok) return { error: range.error };
    return { days: days, start: range.start, end: range.end };
  }

  function collectMeetings(lines, startIndex) {
    var meetings = [];
    var errors = [];
    var lastMeetingIndex = -1;
    for (var i = startIndex; i < lines.length; i++) {
      var parsed = parseMeetingLine(lines[i]);
      if (!parsed) continue;
      if (parsed.error) {
        errors.push('第 ' + (i + 1) + ' 行上课时间无法解析：' + parsed.error);
        continue;
      }
      lastMeetingIndex = i;
      parsed.days.forEach(function (day) {
        meetings.push({ day: day, start: parsed.start, end: parsed.end });
      });
    }
    return { meetings: meetings, errors: errors, lastMeetingIndex: lastMeetingIndex };
  }

  function findFallbackStart(lines) {
    for (var i = 0; i < lines.length; i++) {
      if (/Days\s*&\s*Times/i.test(lines[i])) return i + 1;
    }
    for (var j = 0; j < lines.length; j++) {
      if (/^\s*Meeting Information\s*$/i.test(lines[j])) return j + 1;
    }
    return -1;
  }

  /**
   * CUHKSZ-SIS 格式解析模块。
   * 返回 { ok: true, errors: [], course: { code, section, name, teacher, meetings } }
   * 或 { ok: false, errors: [...], course: null }。
   */
  function parseCuhkszSis(raw) {
    var text = normalizeText(raw);
    if (!text) {
      return { ok: false, errors: ['输入为空，请粘贴 CUHKSZ-SIS 格式的课程文本。'], course: null };
    }
    var lines = text.split('\n');
    var errors = [];
    var firstLine = lines[0];

    var code = '';
    var section = '';
    var name = '';
    if (firstLine.length < 17) {
      errors.push('第 1 行格式错误：前 12 个字符应为课程代码，随后 2 个字符为课程编号，再空三个空格后为课程名称。');
    } else {
      code = firstLine.slice(0, 12).trim();
      section = firstLine.slice(12, 14).trim();
      var nameMatch = /^\s{3,}(.*)$/.exec(firstLine.slice(14));
      if (!code || !section) {
        errors.push('第 1 行格式错误：无法读取课程代码或课程编号。');
      }
      if (!nameMatch) {
        errors.push('第 1 行格式错误：课程编号后应隔三个空格后再写课程名称。');
      } else {
        name = nameMatch[1].trim();
      }
    }

    var collected = { meetings: [], errors: [], lastMeetingIndex: -1 };
    if (lines.length > 38) {
      collected = collectMeetings(lines, 38);
    }
    if (!collected.meetings.length && !collected.errors.length) {
      var fallbackStart = findFallbackStart(lines);
      if (fallbackStart !== -1) collected = collectMeetings(lines, fallbackStart);
    }
    collected.errors.forEach(function (message) { errors.push(message); });

    if (!collected.meetings.length) {
      errors.push('未找到上课时间：第 39 行起应至少有一行形如 “TuTh 10:30 - 11:50” 的 meetings 信息。');
    }

    var teacher = '';
    if (collected.lastMeetingIndex >= 0) {
      var teacherIndex = collected.lastMeetingIndex + 2;
      if (teacherIndex >= lines.length) {
        errors.push('未找到授课老师：meetings 部分结束后的第二行应为老师。');
      } else {
        teacher = lines[teacherIndex].trim();
        if (!teacher) {
          errors.push('未找到授课老师：meetings 部分结束后的第二行为空。');
        } else if (/^\d{4}[\/-]/.test(teacher)) {
          errors.push('未找到授课老师：meetings 部分结束后的第二行是日期，请检查输入是否完整。');
        }
      }
    }

    var uniqueErrors = errors.filter(function (message, index) {
      return errors.indexOf(message) === index;
    });
    if (uniqueErrors.length) {
      return { ok: false, errors: uniqueErrors, course: null };
    }
    return {
      ok: true,
      errors: [],
      course: {
        code: code,
        section: section,
        name: name,
        teacher: teacher,
        meetings: collected.meetings
      }
    };
  }

  var modules = [
    {
      id: 'cuhksz-sis',
      label: 'CUHKSZ-SIS 格式',
      description: 'CUHKSZ-SIS：第 1 行前 12 个字符为课程代码、随后 2 个字符为课程编号，再空三个空格后为课程名称；第 39 行起每行是“星期缩写 + 时间段”（可有多行，如 TuTh 10:30 - 11:50）；meetings 结束后的第二行为授课老师。',
      help: {
        label: '如何获取输入字符串？',
        href: 'CUHKSZ-SIS.md',
        steps: [
          {
            text: '在教务系统（sis.cuhk.edu.cn）中搜索课程（需选择英文界面），点击查看课程信息。',
            image: 'pic/1.png',
            alt: '在教务系统中查看课程信息'
          },
          {
            text: '选择并复制以下内容。',
            image: 'pic/2.png',
            alt: '选择并复制课程信息文本'
          },
          {
            text: '将复制的内容粘贴至输入框中。',
            image: 'pic/3.png',
            alt: '将课程信息粘贴到输入字符串输入框'
          }
        ]
      },
      parse: parseCuhkszSis
    }
  ];

  function getModule(id) {
    for (var i = 0; i < modules.length; i++) {
      if (modules[i].id === id) return modules[i];
    }
    return null;
  }

  function parse(id, raw) {
    var module = getModule(id);
    if (!module) {
      return { ok: false, errors: ['未知的格式解析模块：' + id], course: null };
    }
    try {
      return module.parse(raw);
    } catch (err) {
      return {
        ok: false,
        errors: ['解析模块执行失败：' + (err && err.message ? err.message : String(err))],
        course: null
      };
    }
  }

  CS.parsers = {
    modules: modules,
    get: getModule,
    parse: parse,
    parseCuhkszSis: parseCuhkszSis
  };
})(window);
