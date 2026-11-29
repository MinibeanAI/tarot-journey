/* 小红书小工具 AI：window.xhs.AI，失败时由页面退回模板解读。经典脚本，ES2017。 */
(function () {
  'use strict';

  var SYSTEM_PROMPT = '';
  var RETRY_HINT = '';
  var T2S = {};
  var MANIFESTS = ['创造者', '织梦者', '持光者', '启航者', '培育者', '重生者'];
  var THEME_CN = { career: '事业', wealth: '财富', love: '爱情', self: '自我', custom: '自定义' };
  var THEME_AFFIRM = {
    career: '我正一步步把热爱做成可以依靠的事业。',
    wealth: '我正温柔而有序地让财富在生活里积累。',
    love: '我正清晰地表达需要，也温柔地爱着自己。',
    self: '我正回到自己的节奏，平静地照顾好内心。',
    custom: '我正带着清醒与勇气，创造属于我的答案。'
  };
  var ABSOLUTE_RE = /保证|一定|必将|必然|百分之百|绝对|稳稳|注定|天意|宇宙会/;
  var NEGATIVE_AFFIRM_RE = /忽冷忽热|焦虑|匮乏|失败|恐惧|痛苦|刺痛|崩溃|绝望|分手|被甩|抛弃|穷|负债/;
  var IMAGERY_RE = /登塔|星光|台阶/g;
  var ABS_FIX = [[/保证/g, '有机会'], [/一定会/g, '可能会'], [/一定/g, '或许'], [/必将/g, '可能'], [/必然/g, '往往'], [/百分之百/g, '更'], [/绝对/g, '真的'], [/稳稳地?/g, '逐步'], [/注定/g, '倾向'], [/天意/g, '时机'], [/宇宙会/g, '生活会']];
  var IMG_ALT = { '登塔': '前行', '星光': '微光', '台阶': '一步' };
  var STORAGE_KEY = 'tarot-xhs-thread';
  var STORAGE_MIN = 9460;
  var MAX_MESSAGES = 40;
  var MAX_CHARS = 12000;
  var thread = [];
  var threadKey = '';

  var NOTICES = {
    AI_UNAVAILABLE: '当前环境没有小红书 AI，已改用牌义模板。',
    AI_NOT_ALLOWED: '这个小工具还没有开通 AI 解读，已改用牌义模板。',
    AI_QUOTA_EXCEEDED: '今天的 AI 解读次数已用完，已改用牌义模板。',
    AI_CONTENT_BLOCKED: '这段内容没有通过审核，已改用牌义模板。',
    AI_EMPTY: 'AI 这次没有返回内容，已改用牌义模板。',
    AI_ERROR: '星光暂时没有连上，已改用牌义模板。'
  };
  var FOLLOW_NOTICES = {
    AI_UNAVAILABLE: '当前环境不能使用 AI 追问。',
    AI_NOT_ALLOWED: 'AI 追问还没开通，上面的解读仍然可以看。',
    AI_QUOTA_EXCEEDED: '今天的 AI 次数已用完，稍后再问吧。',
    AI_CONTENT_BLOCKED: '这句追问没有通过审核，换种说法试试。',
    AI_EMPTY: 'AI 这次没有回答，请再试一次。',
    AI_ERROR: '追问没有发送成功，请再试一次。'
  };

  function classify(err) {
    var parts = [];
    if (!err) return 'AI_ERROR';
    if (typeof err === 'string') parts.push(err);
    else {
      parts.push(err.code, err.errCode, err.errMsg, err.message, err.name);
      if (err.error) parts.push(err.error.code, err.error.message);
    }
    var blob = parts.filter(function (x) { return x != null && x !== ''; }).join(' ');
    if (blob.indexOf('AI_NOT_ALLOWED') >= 0) return 'AI_NOT_ALLOWED';
    if (blob.indexOf('AI_QUOTA_EXCEEDED') >= 0) return 'AI_QUOTA_EXCEEDED';
    if (blob.indexOf('AI_CONTENT_BLOCKED') >= 0) return 'AI_CONTENT_BLOCKED';
    if (blob.indexOf('AI_UNAVAILABLE') >= 0) return 'AI_UNAVAILABLE';
    if (blob.indexOf('AI_EMPTY') >= 0) return 'AI_EMPTY';
    return 'AI_ERROR';
  }

  function noticeFromError(err) {
    return NOTICES[classify(err)] || NOTICES.AI_ERROR;
  }

  function toSimplified(s) {
    var out = '';
    var text = String(s == null ? '' : s);
    for (var i = 0; i < text.length; i++) {
      var ch = text.charAt(i);
      out += T2S[ch] || ch;
    }
    return out;
  }

  function hasTraditional(s) {
    var text = String(s == null ? '' : s);
    for (var i = 0; i < text.length; i++) if (T2S[text.charAt(i)]) return true;
    return false;
  }

  function fixAbs(t) {
    return ABS_FIX.reduce(function (x, pair) { return x.replace(pair[0], pair[1]); }, t);
  }

  function countChars(s) { return Array.from(String(s == null ? '' : s)).length; }

  function softClip(s, n) {
    var arr = Array.from(String(s == null ? '' : s).trim());
    if (arr.length <= n) return arr.join('');
    var min = Math.floor(n * 0.5);
    var i;
    for (i = n - 1; i >= min; i--) if ('。！？'.indexOf(arr[i]) >= 0) return arr.slice(0, i + 1).join('');
    for (i = n - 2; i >= min; i--) if ('；，、：,;'.indexOf(arr[i]) >= 0) return arr.slice(0, i).join('') + '。';
    return arr.slice(0, Math.max(0, n - 1)).join('') + '…';
  }

  function cleanText(s, n) {
    return softClip(toSimplified(String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').trim()), n);
  }

  function limitImagery(parts) {
    var n = 0;
    return parts.map(function (t) {
      return String(t || '').replace(IMAGERY_RE, function (m) {
        n += 1;
        return n <= 2 ? m : (IMG_ALT[m] || m);
      });
    });
  }

  function parseJson(text) {
    var raw = String(text || '').trim().replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
    var a = raw.indexOf('{');
    var b = raw.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(raw.slice(a, b + 1)); } catch (e) { return null; }
  }

  function normalize(o) {
    if (!o || typeof o !== 'object') return null;
    var title = cleanText(o.title, 18);
    var answer = cleanText(o.answer, 50);
    var cardsIn = Array.isArray(o.cards) ? o.cards : [];
    if (cardsIn.length < 3 || !answer) return null;
    var cards = cardsIn.slice(0, 3).map(function (c, i) {
      return {
        position: ['过去', '现在', '未来'][i],
        keyword: cleanText(c && c.keyword, 5),
        reading: cleanText(c && c.reading, 80)
      };
    });
    if (cards.some(function (c) { return !c.reading; })) return null;
    var synthesis = cleanText(o.synthesis, 120);
    if (!synthesis) return null;
    var actions = (Array.isArray(o.actions) ? o.actions : []).filter(function (a) { return String(a || '').trim(); }).map(function (a) { return cleanText(a, 28); }).slice(0, 3);
    while (actions.length < 3) {
      actions.push(['今天：写下此刻最真实的感受。', '本周：做一件与问题相关的小行动。', '持续：每晚读一遍你的显化宣言。'][actions.length]);
    }
    var reflect = cleanText(o.reflect, 26);
    var affirmation = cleanText(String(o.affirmation || '').replace(/^显化宣言[：:]\s*/, ''), 24);
    if (NEGATIVE_AFFIRM_RE.test(affirmation) || countChars(affirmation) < 6) affirmation = '';
    var manifest = cleanText(o.manifest_cn, 8);
    if (MANIFESTS.indexOf(manifest) < 0) manifest = '';
    var creator = cleanText(o.creator_message, 50);
    var fields = limitImagery([title, answer, cards[0].keyword, cards[1].keyword, cards[2].keyword, cards[0].reading, cards[1].reading, cards[2].reading, synthesis, creator, reflect].map(fixAbs));
    cards[0].keyword = fields[2];
    cards[1].keyword = fields[3];
    cards[2].keyword = fields[4];
    cards[0].reading = fields[5];
    cards[1].reading = fields[6];
    cards[2].reading = fields[7];
    return {
      title: fields[0],
      answer: fields[1],
      cards: cards,
      synthesis: fields[8],
      creator_message: fields[9],
      reflect: fields[10],
      actions: actions.map(fixAbs),
      affirmation: affirmation ? fixAbs(affirmation) : '',
      manifest_cn: manifest
    };
  }

  function charsOf(list) {
    var n = 0;
    for (var i = 0; i < list.length; i++) n += String(list[i].content || '').length;
    return n;
  }

  function trimMessages(list) {
    var out = list.slice();
    while ((out.length > MAX_MESSAGES || charsOf(out) > MAX_CHARS) && out.length > 2) {
      var idx = out[0] && out[0].role === 'system' ? 1 : 0;
      if (idx >= out.length - 1) break;
      out.splice(idx, 1);
    }
    if (charsOf(out) > MAX_CHARS && out.length) {
      var last = out[out.length - 1];
      var over = charsOf(out) - MAX_CHARS;
      if (last && last.content && last.content.length > over + 8) last.content = last.content.slice(over);
    }
    return out;
  }

  function readBuildVersion(launchOptions) {
    var env = launchOptions && launchOptions.miniToolEnv;
    var value = env && env.buildVersion;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
    var version = Number(value);
    return Number.isSafeInteger(version) ? version : null;
  }

  function getBuildVersion() {
    var xhs = window.xhs;
    var sync = readBuildVersion(xhs && xhs.launchOptions);
    if (sync !== null) return Promise.resolve(sync);
    var miniTool = xhs && xhs.miniTool;
    if (!miniTool || typeof miniTool.getLaunchOptions !== 'function') return Promise.resolve(null);
    return miniTool.getLaunchOptions().then(function (opts) {
      return readBuildVersion(opts);
    }).catch(function () { return null; });
  }

  function clientAtLeast(buildVersion, minimum) {
    if (!Number.isSafeInteger(buildVersion) || buildVersion <= 0) return false;
    return Math.floor(buildVersion / 1000) >= minimum;
  }

  function persist() {
    var snapshot = { v: 1, key: threadKey, messages: trimMessages(thread) };
    var data = '';
    try { data = JSON.stringify(snapshot); } catch (e) { return Promise.resolve(false); }
    if (!data || data.length > 900000) return Promise.resolve(false);
    return getBuildVersion().then(function (build) {
      var miniTool = window.xhs && window.xhs.miniTool;
      if (build === null || !clientAtLeast(build, STORAGE_MIN) || !miniTool || typeof miniTool.setStorage !== 'function') return false;
      return miniTool.setStorage({ key: STORAGE_KEY, data: data }).then(function (res) {
        return !!(res && res.errMsg === 'setStorage:ok');
      }).catch(function () { return false; });
    });
  }

  function loadSaved() {
    return getBuildVersion().then(function (build) {
      var miniTool = window.xhs && window.xhs.miniTool;
      if (build === null || !clientAtLeast(build, STORAGE_MIN) || !miniTool || typeof miniTool.getStorage !== 'function') return null;
      return miniTool.getStorage({ key: STORAGE_KEY }).then(function (res) {
        var data = res && res.data;
        if (data == null || data === '') return null;
        try { return JSON.parse(data); } catch (e) { return null; }
      }).catch(function () { return null; });
    });
  }

  function modelApi() {
    var ai = window.xhs && window.xhs.AI;
    if (!ai || typeof ai.createModel !== 'function') return null;
    var model = ai.createModel('deepseek-v4-flash');
    if (!model || typeof model.generateText !== 'function') return null;
    return model;
  }

  function textOf(result) {
    var choice = result && result.choices && result.choices[0];
    var msg = choice && choice.message;
    return msg && msg.content ? String(msg.content) : '';
  }

  function callModel(messages, maxTokens) {
    var model = modelApi();
    if (!model) {
      var missing = new Error('AI_UNAVAILABLE');
      missing.code = 'AI_UNAVAILABLE';
      return Promise.reject(missing);
    }
    var tokens = maxTokens > 2048 ? 2048 : maxTokens;
    var run = model.generateText({
      messages: messages,
      max_output_tokens: tokens,
      temperature: 0.8
    });
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        var e = new Error('AI_ERROR');
        e.code = 'AI_ERROR';
        reject(e);
      }, 40000);
      Promise.resolve(run).then(function (res) {
        clearTimeout(timer);
        resolve(res);
      }).catch(function (err) {
        clearTimeout(timer);
        var code = classify(err);
        var e = new Error(code);
        e.code = code;
        reject(e);
      });
    });
  }

  function cardKey(cards) {
    return cards.map(function (c) { return c.cn || c.name_cn || ''; }).join('|');
  }

  function userPrompt(question, theme, cards) {
    var lines = cards.map(function (c, i) {
      var pos = ['过去', '现在', '未来'][i];
      return '- ' + pos + '：' + (c.roman || '') + ' ' + c.cn + '（' + (c.en || '') + '）';
    }).join('\n');
    var pool = '创造者（亲手创造答案） / 织梦者（把愿望织成蓝图） / 持光者（以光看清自己） / 启航者（解开缆绳启航） / 培育者（耐心浇灌等待） / 重生者（从灰烬中展翅）';
    return '主题：' + (THEME_CN[theme] || THEME_CN.custom) + '\n用户的问题：「' + String(question).slice(0, 120) + '」\n抽到的三张牌（均为正位）：\n' + lines + '\n请从显化牌池挑选最贴合的一张：' + pool + '\n按要求输出 JSON。';
  }

  function readingFrom(value, cards, theme) {
    return {
      source: 'ai',
      model: 'deepseek-v4-flash',
      title: value.title,
      journey: '「' + cards.map(function (c) { return c.kw; }).join(' → ') + '」',
      answer: value.answer,
      synthesis: value.synthesis,
      reflect: value.reflect,
      cards: value.cards.map(function (c, i) {
        return { position: c.position, name: cards[i].cn, keyword: c.keyword || cards[i].kw, reading: c.reading };
      }),
      actions: value.actions,
      creatorMsg: value.creator_message,
      affirm: value.affirmation ? ('显化宣言：' + value.affirmation) : (THEME_AFFIRM[theme] ? ('显化宣言：' + THEME_AFFIRM[theme]) : ''),
      manifestCn: value.manifest_cn
    };
  }

  function resetThread(question, theme, cards, assistantText) {
    threadKey = question + '|' + cardKey(cards);
    var followSystem = SYSTEM_PROMPT + '\n后续如果用户继续追问，不要再输出 JSON。用简体中文直接回答，2 到 6 句，只谈可能与倾向，并继续遵守上面的合规要求。';
    thread = trimMessages([
      { role: 'system', content: followSystem },
      { role: 'user', content: userPrompt(question, theme, cards) },
      { role: 'assistant', content: assistantText }
    ]);
  }

  function adoptSavedFollowups() {
    return loadSaved().then(function (saved) {
      if (!saved || saved.key !== threadKey || !Array.isArray(saved.messages)) return;
      if (saved.messages.length > 3) {
        thread = trimMessages(thread.slice(0, 3).concat(saved.messages.slice(3)));
      }
    }).catch(function () {});
  }

  function requestReading(opts) {
    var question = opts.question;
    var theme = opts.theme || 'custom';
    var cards = opts.cards;
    if (!modelApi()) {
      var missing = new Error('AI_UNAVAILABLE');
      missing.code = 'AI_UNAVAILABLE';
      return Promise.reject(missing);
    }
    var baseUser = userPrompt(question, theme, cards);
    var messages = trimMessages([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: baseUser }
    ]);
    return callModel(messages, 1024).then(function (result) {
      var raw = textOf(result);
      var parsed = normalize(parseJson(raw));
      if (parsed) return { raw: raw, value: parsed };
      messages = trimMessages(messages.concat([
        { role: 'assistant', content: raw || '{}' },
        { role: 'user', content: '上面的输出无法解析为合格 JSON。请只重新输出一个完整 JSON。' + RETRY_HINT }
      ]));
      return callModel(messages, 1024).then(function (again) {
        var raw2 = textOf(again);
        var parsed2 = normalize(parseJson(raw2));
        if (!parsed2) {
          var bad = new Error('AI_EMPTY');
          bad.code = 'AI_EMPTY';
          throw bad;
        }
        return { raw: raw2, value: parsed2 };
      });
    }).then(function (got) {
      resetThread(question, theme, cards, got.raw);
      return adoptSavedFollowups().then(function () {
        persist();
        renderLog();
        return readingFrom(got.value, cards, theme);
      });
    });
  }

  function rememberTemplate(question, theme, cards, reading) {
    var summary = [
      reading.title || '',
      reading.answer || '',
      reading.synthesis || '',
      (reading.actions || []).join('；')
    ].filter(Boolean).join('\n');
    resetThread(question, theme, cards, summary || '已使用牌义模板。');
    persist();
    renderLog();
  }

  function renderLog() {
    var box = document.getElementById('followLog');
    if (!box) return;
    box.textContent = '';
    var start = 3;
    for (var i = start; i < thread.length; i++) {
      var item = thread[i];
      if (!item || (item.role !== 'user' && item.role !== 'assistant')) continue;
      var bubble = document.createElement('div');
      bubble.className = 'follow-bubble ' + item.role;
      bubble.textContent = item.content || '';
      box.appendChild(bubble);
    }
    box.scrollTop = box.scrollHeight;
  }

  function setHint(text) {
    var hint = document.getElementById('followHint');
    if (hint) hint.textContent = text || '';
  }

  function askFollowup(text) {
    var content = String(text || '').trim();
    if (!content) return Promise.resolve();
    if (content.length > 400) content = content.slice(0, 400);
    if (!thread.length) {
      var e = new Error('AI_UNAVAILABLE');
      e.code = 'AI_UNAVAILABLE';
      return Promise.reject(e);
    }
    var next = trimMessages(thread.concat([{ role: 'user', content: content }]));
    setHint('正在连接星光…');
    return callModel(next, 800).then(function (result) {
      var reply = textOf(result).trim();
      if (!reply) {
        var empty = new Error('AI_EMPTY');
        empty.code = 'AI_EMPTY';
        throw empty;
      }
      reply = toSimplified(reply).replace(/[\u0000-\u001f\u007f<>]/g, '');
      thread = trimMessages(next.concat([{ role: 'assistant', content: reply }]));
      renderLog();
      setHint('');
      return persist();
    }).catch(function (err) {
      setHint(FOLLOW_NOTICES[classify(err)] || FOLLOW_NOTICES.AI_ERROR);
      renderLog();
    });
  }

  function mount() {
    var send = document.getElementById('followSend');
    var input = document.getElementById('followInput');
    if (!send || !input || send._bound) return;
    send._bound = true;
    send.addEventListener('click', function () {
      if (send.disabled) return;
      var value = input.value;
      if (!String(value || '').trim()) {
        setHint('先写下一句想问的话。');
        return;
      }
      send.disabled = true;
      askFollowup(value).then(function () {
        if (!document.getElementById('followHint').textContent) input.value = '';
        send.disabled = false;
      }).catch(function () { send.disabled = false; });
    });
  }

  window.TarotAI = {
    noticeFromError: noticeFromError,
    requestReading: requestReading,
    rememberTemplate: rememberTemplate,
    mount: mount,
    syncFollow: renderLog,
    _install: function (prompt, retry, map) {
      SYSTEM_PROMPT = prompt;
      RETRY_HINT = retry;
      T2S = map || {};
    }
  };
})();
window.TarotAI._install("你是「塔罗显化之旅」的资深塔罗解读师，熟悉韦特（RWS）体系的 78 张牌（含小阿卡纳：权杖=行动热情，圣杯=情感关系，宝剑=思维沟通，星币=物质现实；数字 1 开端…10 完成，宫廷牌代表人格/阶段）。三张牌阵：过去（影响你的根源）/ 现在（当下的核心课题）/ 未来（照目前方向发展的可能趋势，而非注定结果）。\n\n写作原则：\n1. 切题：第一句就正面回应用户的具体问题，使用问题里的关键词，不绕开。\n2. 牌义准确：每张牌写出它在韦特体系的核心意象或含义，并说明它在该位置意味着什么；不要编造牌面。\n3. 叙事串联：说明三张牌之间的因果/转折（例如“正因为…所以现在…如果…未来可能…”），不要三段平行罗列。\n4. 不说空话：禁止“相信自己”“一切都会好”“宇宙会安排”这类无信息量套话；同一个意象不重复使用。\n5. 可执行：建议要具体到动作、时间或数量，贴合问题场景。\n6. 语气：温暖、清醒、有仪式感，像一位温柔可靠的朋友。可轻用“登塔/星光/台阶”意象，全篇合计最多 2 处；禁止“宇宙”“命运注定”“天意”等词。\n7. 合规：只谈可能性与倾向（用“可能/倾向/如果…”），禁止“保证”“一定”“必将”“必然”“百分之百”“稳稳”“绝对”等绝对化表述；不给医疗诊断、投资理财收益、法律结论；涉及他人内心时不替对方下定论。\n8. 语言：全部使用简体中文，禁止繁体字。\n9. 显化宣言：第一人称、现在进行时、积极具体，必须含用户问题里的主题词，不超过 20 字，不用“显化宣言：”前缀；只写正向状态，不复述困扰或负面词（如忽冷忽热、焦虑、匮乏、失败、辞职恐惧）。\n10. 显化牌挑选：从下列 6 张中按牌义挑选最贴合本次问题与三张牌的一张，填入 manifest_cn（只允许这六个中文名之一）：创造者 / 织梦者 / 持光者 / 启航者 / 培育者 / 重生者。\n\n严格只输出一个 JSON 对象，不要 Markdown：\n{\n \"title\": \"本次旅程一句话（≤18字）\",\n \"answer\": \"直接回应问题的核心结论（30–45字，非绝对化）\",\n \"cards\": [\n   {\"position\":\"过去\",\"keyword\":\"2–4字关键词\",\"reading\":\"该牌在此位置的解读（50–72字，含牌义+联系问题）\"},\n   {\"position\":\"现在\",\"keyword\":\"2–4字关键词\",\"reading\":\"50–72字\"},\n   {\"position\":\"未来\",\"keyword\":\"2–4字关键词\",\"reading\":\"50–72字\"}\n ],\n \"synthesis\": \"综合解读：三张牌如何串成一条线、关键转折点在哪（80–110字）\",\n \"actions\": [\"今天：…\", \"本周：…\", \"持续：…\"],\n \"reflect\": \"留给用户的一个自问句（≤26字）\",\n \"affirmation\": \"个性化显化宣言（≤22字，正向）\",\n \"manifest_cn\": \"六选一中文名\",\n \"creator_message\": \"以该显化牌身份说的话，点出牌名寓意并呼应三张牌（≤50字）\"\n}\nactions 恰好 3 条，每条 ≤26 字。所有字数上限都是硬性的，写完请自查字数。", "\\n【重写要求】上次输出不合规，请严格遵守：①全部简体中文；②answer≤50字、每张牌 reading≤80字、synthesis≤120字、affirmation≤22字且正向无负面词；③禁止“保证/一定/必将/必然/稳稳/绝对”；④登塔/星光/台阶合计≤2处；⑤manifest_cn 必须是六选一。", {"過":"过","來":"来","們":"们","為":"为","這":"这","時":"时","間":"间","會":"会","還":"还","說":"说","對":"对","開":"开","關":"关","見":"见","現":"现","從":"从","後":"后","無":"无","與":"与","將":"将","麼":"么","樣":"样","種":"种","東":"东","裡":"里","邊":"边","處":"处","點":"点","長":"长","書":"书","學":"学","氣":"气","發":"发","經":"经","濟":"济","實":"实","寫":"写","讀":"读","聽":"听","話":"话","語":"语","問":"问","題":"题","應":"应","該":"该","認":"认","識":"识","覺":"觉","觀":"观","變":"变","動":"动","靜":"静","溫":"温","軟":"软","堅":"坚","強":"强","傷":"伤","愛":"爱","戀":"恋","係":"系","選":"选","擇":"择","決":"决","斷":"断","繼":"继","續":"续","進":"进","讓":"让","給":"给","頭":"头","錢":"钱","資":"资","業":"业","試":"试","輕":"轻","嗎":"吗","夠":"够","歲":"岁","熱":"热","燈":"灯","亂":"乱","習":"习","慣":"惯","環":"环","擔":"担","憂":"忧","慮":"虑","錯":"错","願":"愿","夢":"梦","鬆":"松","結":"结","紹":"绍","記":"记","錄":"录","個":"个","員":"员","預":"预","測":"测","適":"适","當":"当","聯":"联","繫":"系","帶":"带","衝":"冲","礙":"碍","寶":"宝","劍":"剑","聖":"圣","權":"权","幣":"币","騎":"骑","國":"国"});
