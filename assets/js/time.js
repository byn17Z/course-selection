/* global window */
(function (global) {
  'use strict';

  var CS = global.CS = global.CS || {};

  var DAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  var MINUTES_PER_DAY = 24 * 60;
  var TIME_STEP = 5;

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  /** 把分钟数显示为 24 小时制的 HH:mm（1440 => 24:00）。 */
  function formatMinutes(minutes) {
    if (typeof minutes !== 'number' || !isFinite(minutes)) return '';
    if (minutes < 0 || minutes > MINUTES_PER_DAY) return '';
    if (minutes === MINUTES_PER_DAY) return '24:00';
    return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
  }

  /** 统一处理全角数字、全角冒号、空白。 */
  function normalizeInput(raw) {
    var text = String(raw == null ? '' : raw).trim();
    text = text.replace(/[０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    text = text.replace(/：/g, ':').replace(/\u3000/g, ' ');
    text = text.replace(/\s+/g, ' ').trim();
    return text;
  }

  /** 判断 HM 是否合法（0:00–24:00，5 分钟粒度）。 */
  function buildTime(hour, minute) {
    if (hour < 0 || hour > 24) {
      return { ok: false, error: '小时需在 0–24 之间' };
    }
    if (minute < 0 || minute > 59) {
      return { ok: false, error: '分钟需在 0–59 之间' };
    }
    var total = hour * 60 + minute;
    if (total > MINUTES_PER_DAY) {
      return { ok: false, error: '时间不能超过 24:00' };
    }
    if (total % TIME_STEP !== 0) {
      return { ok: false, error: '时间必须是 5 分钟的倍数' };
    }
    return { ok: true, minutes: total };
  }

  /**
   * 解析用户输入的时间。
   * 支持：8:00 / 08:00 / 8:5 / 800 / 0800 / 8 / 8时 / 8点30分 / 8点半 /
   *       8am / 8:30 pm / 上午8点 / 下午3点30分 等写法。
   * 返回 { ok: true, minutes } 或 { ok: false, error }。
   */
  function parseTimeInput(raw) {
    var text = normalizeInput(raw);
    if (!text) return { ok: false, error: '请输入时间，如 08:00' };

    var m;
    var lower = text.toLowerCase();

    // 12 小时制英文：8am / 8:30 pm / 8 a.m.
    m = /^(\d{1,2})(?:\s*:\s*(\d{1,2}))?\s*(a\.?m\.?|p\.?m\.?)$/.exec(lower);
    if (m) {
      var h12 = parseInt(m[1], 10);
      var mm = m[2] === undefined ? 0 : parseInt(m[2], 10);
      if (h12 < 1 || h12 > 12) return { ok: false, error: '小时需在 1–12 之间（12 小时制）' };
      var isPm = m[3].charAt(0) === 'p';
      var h24 = h12 % 12 + (isPm ? 12 : 0);
      return buildTime(h24, mm);
    }

    // 中文前缀：上午8点 / 下午3点30分 / 晚上8:00
    m = /^(上午|早上|早晨|下午|晚上|傍晚)\s*(.+)$/.exec(text);
    if (m) {
      var prefix = m[1];
      var inner = parseTimeInput(m[2]);
      if (!inner.ok) return inner;
      var ih = Math.floor(inner.minutes / 60);
      var im = inner.minutes % 60;
      if (prefix === '下午' || prefix === '晚上' || prefix === '傍晚') {
        if (ih === 12) {
          // 下午12点 = 12:00
          return buildTime(12, im);
        }
        if (ih > 12) {
          return { ok: false, error: '使用“' + prefix + '”时小时不能超过 12' };
        }
        return buildTime(ih + 12, im);
      }
      if (ih === 12) {
        // 上午12点 = 00:00
        return buildTime(0, im);
      }
      if (ih > 12) {
        return { ok: false, error: '使用“' + prefix + '”时小时不能超过 12' };
      }
      return buildTime(ih, im);
    }

    // 8:00 / 8：00 / 8:5
    m = /^(\d{1,2})\s*:\s*(\d{1,2})$/.exec(text);
    if (m) return buildTime(parseInt(m[1], 10), parseInt(m[2], 10));

    // 8点 / 8时 / 8点30分 / 8点半 / 8点整
    m = /^(\d{1,2})\s*(?:点|时)\s*(?:(半|整)|(\d{1,2})\s*分?)?$/.exec(text);
    if (m) {
      var chm = 0;
      if (m[2] === '半') chm = 30;
      else if (m[3] !== undefined) chm = parseInt(m[3], 10);
      return buildTime(parseInt(m[1], 10), chm);
    }

    // 0800 / 830 / 800
    m = /^(\d{3,4})$/.exec(text);
    if (m) {
      var digits = m[1];
      var mins = parseInt(digits.slice(-2), 10);
      var hrs = parseInt(digits.slice(0, digits.length - 2), 10);
      return buildTime(hrs, mins);
    }

    // 8 / 08
    m = /^(\d{1,2})$/.exec(text);
    if (m) return buildTime(parseInt(m[1], 10), 0);

    return { ok: false, error: '时间格式无法识别，可输入 8:00、0800、8点半、8pm 等' };
  }

  /** 把输入解析成分钟，失败返回 null。 */
  function timeToMinutes(raw) {
    var parsed = parseTimeInput(raw);
    return parsed.ok ? parsed.minutes : null;
  }

  /** 输入框失焦时尽量规整为 HH:mm；解析失败返回 null。 */
  function normalizeTimeText(raw) {
    var parsed = parseTimeInput(raw);
    return parsed.ok ? formatMinutes(parsed.minutes) : null;
  }

  function isValidTimeMinutes(value) {
    return typeof value === 'number' && isFinite(value) && value >= 0 &&
      value <= MINUTES_PER_DAY && value % TIME_STEP === 0;
  }

  /** 周一到周日的选项 HTML。 */
  function dayOptions(selectedDay) {
    var html = '';
    for (var d = 1; d <= 7; d++) {
      html += '<option value="' + d + '"' + (d === selectedDay ? ' selected' : '') + '>' +
        DAY_NAMES[d] + '</option>';
    }
    return html;
  }

  CS.time = {
    DAY_NAMES: DAY_NAMES,
    MINUTES_PER_DAY: MINUTES_PER_DAY,
    TIME_STEP: TIME_STEP,
    pad2: pad2,
    formatMinutes: formatMinutes,
    normalizeInput: normalizeInput,
    parseTimeInput: parseTimeInput,
    timeToMinutes: timeToMinutes,
    normalizeTimeText: normalizeTimeText,
    isValidTimeMinutes: isValidTimeMinutes,
    dayOptions: dayOptions,
    buildTime: buildTime
  };
})(window);
