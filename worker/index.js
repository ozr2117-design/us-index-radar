const DASHBOARD_URL = 'https://us-index-radar.pages.dev';
const MARKET_API = `${DASHBOARD_URL}/api/market?fresh=1`;

// 2026 年底 + 2027 全年港美休市日（非双边营业日，不推送）
const CLOSED_HOLIDAYS = new Set([
  '2026-12-25', // 圣诞节港美同休
  '2027-01-01', // 元旦港美同休
  '2027-01-18', // 美股马丁路德金纪念日
  '2027-02-08', // 香港农历年初三
  '2027-02-09', // 香港农历年初四补假
  '2027-02-15', // 美股总统日
  '2027-03-26', // 耶稣受难日港美同休
  '2027-03-29', // 香港复活节星期一
  '2027-04-05', // 香港清明节
  '2027-05-13', // 香港佛诞
  '2027-05-31', // 美股阵亡将士纪念日
  '2027-06-09', // 香港端午节
  '2027-06-18', // 美股六月节补休
  '2027-07-01', // 香港回归纪念日
  '2027-07-05', // 美股独立日补休
  '2027-09-06', // 美股劳工节
  '2027-09-16', // 香港中秋节翌日
  '2027-10-01', // 香港国庆日
  '2027-10-08', // 香港重阳节
  '2027-11-25', // 美股感恩节
  '2027-12-24', // 美股圣诞节补休
  '2027-12-27', // 香港圣诞节后补假
]);

// 2026 年底 + 2027 全年重磅数据夜与半日市（提高触发门槛，防止盲赌）
const CAUTION_DAYS = {
  '2026-12-24': '平安夜港美半日市（流动性清淡）',
  '2026-12-31': '港股除夕半日市（留意截单时间）',
  '2027-01-08': '今晚 21:30 公布美国 12 月非农就业报告',
  '2027-01-13': '今晚 21:30 公布美国 12 月 CPI 通胀数据',
  '2027-01-27': '明晨 03:00 公布美联储 1 月 FOMC 利率决议',
  '2027-02-05': '港股除夕半日市叠加今晚 21:30 非农就业报告',
  '2027-02-11': '今晚 21:30 公布美国 1 月 CPI 通胀数据',
  '2027-03-05': '今晚 21:30 公布美国 2 月非农就业报告',
  '2027-03-10': '今晚 21:30 公布美国 2 月 CPI 通胀数据',
  '2027-03-17': '明晨 02:00 公布美联储 3 月 FOMC 决议与季度点阵图',
  '2027-04-02': '今晚 20:30 公布美国 3 月非农就业报告',
  '2027-04-13': '今晚 20:30 公布美国 3 月 CPI 通胀数据',
  '2027-04-28': '明晨 02:00 公布美联储 4 月 FOMC 利率决议',
  '2027-05-07': '今晚 20:30 公布美国 4 月非农就业报告',
  '2027-05-12': '今晚 20:30 公布美国 4 月 CPI 通胀数据',
  '2027-06-04': '今晚 20:30 公布美国 5 月非农就业报告',
  '2027-06-10': '凌晨 FOMC 点阵图 + 今晚 20:30 美国 5 月 CPI 超级数据日',
  '2027-07-02': '今晚 20:30 公布美国 6 月非农就业报告（长周末前夕）',
  '2027-07-14': '今晚 20:30 公布美国 6 月 CPI 通胀数据',
  '2027-07-28': '明晨 02:00 公布美联储 7 月 FOMC 利率决议',
  '2027-08-06': '今晚 20:30 公布美国 7 月非农就业报告',
  '2027-08-11': '今晚 20:30 公布美国 7 月 CPI 通胀数据',
  '2027-09-03': '今晚 20:30 公布美国 8 月非农就业报告',
  '2027-09-14': '今晚 20:30 公布美国 8 月 CPI 通胀数据',
  '2027-09-15': '明晨 02:00 公布美联储 9 月 FOMC 决议与点阵图（次日港休）',
  '2027-10-14': '今晚 20:30 公布美国 9 月 CPI 通胀数据',
  '2027-11-05': '今晚 20:30 公布美国 10 月非农就业报告',
  '2027-11-10': '今晚 21:30 公布美国 10 月 CPI 通胀数据',
  '2027-11-17': '明晨 03:00 公布美联储 11 月年度收官 FOMC 利率决议',
  '2027-11-26': '美股黑五半日市（流动性清淡）',
  '2027-12-03': '今晚 21:30 公布美国 11 月非农就业报告',
  '2027-12-10': '今晚 21:30 公布美国 11 月 CPI 通胀数据',
  '2027-12-31': '港股除夕半日市（留意截单时间）',
};

const UNIT_RMB = 10000;
const FUT_T1_TRIGGER_PCT = -1.2;
const DEFAULT_NDX_ATH = 31224.69;
const DEFAULT_SPX_ATH = 7818.93;

function getBjtDateInfo(nowMs = Date.now()) {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  const y = bjt.getUTCFullYear();
  const m = String(bjt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bjt.getUTCDate()).padStart(2, '0');
  const hh = String(bjt.getUTCHours()).padStart(2, '0');
  const mm = String(bjt.getUTCMinutes()).padStart(2, '0');
  const dow = bjt.getUTCDay();
  return {
    dateStr: `${y}-${m}-${d}`,
    timeStr: `${hh}:${mm}`,
    isWeekend: dow === 0 || dow === 6,
  };
}

function fmtNum(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(n)) return '--';
  return Number(n).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '--';
  const sign = n > 0 ? '+' : '';
  return `${sign}${Number(n).toFixed(2)}%`;
}

function fmtRmb(n) {
  return Number(n || 0).toLocaleString('zh-CN');
}

function evaluateBuySignal(marketData, dateStr) {
  const { ndx, spx, nq, es, tnx, cnh } = marketData;
  const vix = marketData.vix || { price: null, changePct: null };
  const effNdx = ndx.impliedPrice || ndx.price;
  const effSpx = spx.impliedPrice || spx.price;
  const ndxAth = ndx.athClose || DEFAULT_NDX_ATH;
  const spxAth = spx.athClose || DEFAULT_SPX_ATH;
  const effDd = typeof ndx.impliedDrawdownPct === 'number'
    ? ndx.impliedDrawdownPct
    : Number((((effNdx / ndxAth) - 1) * 100).toFixed(2));
  const effSpxDd = typeof spx.impliedDrawdownPct === 'number'
    ? spx.impliedDrawdownPct
    : Number((((effSpx / spxAth) - 1) * 100).toFixed(2));
  const futPct = nq.changePct ?? 0;
  const vixPrice = typeof vix.price === 'number' ? vix.price : null;
  const cautionReason = CAUTION_DAYS[dateStr] || null;

  let shouldBuy = false;
  let tierId = 't0';
  let tierName = '第 0 档 · 常规震荡区';
  let shares = 0;
  let ndxRatio = 0.5;
  let spxRatio = 0.5;
  let reason = `等效纳指 100 位于 ${fmtNum(effNdx)}（回撤 ${fmtPct(effDd)}），期货 ${fmtPct(futPct)}，未触发南向通加仓条件。`;

  if (effDd <= -25) {
    // 第 3 档：恐慌黄金坑（回撤深于 -25%，期货下跌或 VIX >= 30 触发）
    tierId = 't3';
    tierName = '第 3 档 · 恐慌黄金坑';
    if (futPct < 0 || (vixPrice !== null && vixPrice >= 30)) {
      shouldBuy = true;
      shares = 2;
      ndxRatio = 0.6;
      spxRatio = 0.4;
      reason = `等效纳指 100（${fmtNum(effNdx)}）距高点回撤 ${fmtPct(effDd)} 深穿 -25% 恐慌黄金坑，建议重手加倍 2 至 3 份。`;
    } else {
      reason = `处于第 3 档深坑（回撤 ${fmtPct(effDd)}），但白天期货反弹 ${fmtPct(futPct)} 且 VIX 未破 30，避免日内追高。`;
    }
  } else if (effDd <= -20) {
    // 第 2 档：熊市狙击区（-20% 至 -25%，期货 <= -0.5% 触发；谨慎日 <= -1.0%）
    tierId = 't2';
    tierName = '第 2 档 · 熊市狙击区';
    const t2Thresh = cautionReason ? -1.0 : -0.5;
    if (futPct <= t2Thresh) {
      shouldBuy = true;
      const doubleHit = futPct <= -1.5 || (vixPrice !== null && vixPrice >= 28 && futPct <= -0.8);
      shares = doubleHit ? 2 : 1;
      ndxRatio = 0.5;
      spxRatio = 0.5;
      reason = `等效纳指 100（${fmtNum(effNdx)}）回撤 ${fmtPct(effDd)} 落入 -20% 至 -25% 熊市狙击带，期货 ${fmtPct(futPct)}，触发主力加仓。`;
    } else {
      reason = `处于第 2 档熊市带（回撤 ${fmtPct(effDd)}），但期货 ${fmtPct(futPct)} 未跌破 ${t2Thresh.toFixed(1)}%，暂不推送。`;
    }
  } else if (effDd <= -15) {
    // 第 1 档：深度拉锯区（-15% 至 -20%，期货 <= -1.2% 或 VIX >= 22 且期货 <= -0.8% 触发；谨慎日 <= -1.8%）
    tierId = 't1';
    tierName = '第 1 档 · 深度拉锯区';
    const thresh = cautionReason ? -1.8 : FUT_T1_TRIGGER_PCT;
    const vixTrigger = !cautionReason && vixPrice !== null && vixPrice >= 22 && futPct <= -0.8;
    if (futPct <= thresh || vixTrigger) {
      shouldBuy = true;
      shares = 1;
      ndxRatio = 0.5;
      spxRatio = 0.5;
      reason = vixTrigger && futPct > thresh
        ? `等效纳指 100 回撤 ${fmtPct(effDd)}，且 VIX 升至 ${fmtNum(vixPrice)} 叠加期货 ${fmtPct(futPct)}，触发第 1 档轻仓试探（本档建议封顶 2 至 3 份）。`
        : `等效纳指 100 回撤 ${fmtPct(effDd)}，且纳指期货急跌 ${fmtPct(futPct)}（低于 ${thresh.toFixed(1)}%），触发第 1 档轻仓试探（本档建议封顶 2 至 3 份）。`;
    } else {
      reason = `处于第 1 档拉锯区（回撤 ${fmtPct(effDd)}），期货 ${fmtPct(futPct)} 未达急跌门槛，继续交由场外免税定投。`;
    }
  } else if (effDd > -10 && (ndx.ma200 === null || effNdx >= ndx.ma200)) {
    tierId = 'bull';
    tierName = '多头区 · 年线上方';
    reason = `等效纳指 100 位于 ${fmtNum(effNdx)}（回撤 ${fmtPct(effDd)}，年线上方），绝不追高，仅跑场外免税定投。`;
  }

  const totalRmb = shares * UNIT_RMB;
  const ndxRmb = Math.round(totalRmb * ndxRatio);
  const spxRmb = totalRmb - ndxRmb;

  return {
    shouldBuy,
    tierId,
    tierName,
    shares,
    totalRmb,
    ndxRmb,
    spxRmb,
    ndxRatioPct: Math.round(ndxRatio * 100),
    spxRatioPct: Math.round(spxRatio * 100),
    effNdx,
    effSpx,
    effDd,
    effSpxDd,
    ndxAth,
    futPct,
    esPct: es.changePct ?? 0,
    vixPrice,
    tnxPrice: tnx.price,
    cnhPrice: cnh.price,
    cautionReason,
    reason,
  };
}

function buildHtmlMessage(slot, sig, bjt) {
  const isMorning = slot === '09:00';
  const headline = isMorning
    ? `【09:00 备资提醒】触发${sig.tierName}，建议核对南向通弹药`
    : `【13:45 截单确认】维持${sig.tierName}，请于 14:00 前下单`;

  const actionLine = isMorning
    ? `建议提前准备资金 <b>${fmtRmb(sig.totalRmb)} 元</b>（参考 ${sig.shares} 份），下午 13:45 若维持加仓信号将再发一次确认。`
    : `距 14:00 南向通截单仅剩 15 分钟，建议执行 <b>${fmtRmb(sig.totalRmb)} 元</b>（参考 ${sig.shares} 份）：<br/>• 易方达标普 500（人民币 A）：<b>${fmtRmb(sig.spxRmb)} 元</b>（${sig.spxRatioPct}%）<br/>• 易方达纳指 100（人民币 A）：<b>${fmtRmb(sig.ndxRmb)} 元</b>（${sig.ndxRatioPct}%）`;

  const cautionBlock = sig.cautionReason
    ? `<p style="color:#B45309;margin:8px 0;"><b>数据夜提示</b>：今日为 ${sig.cautionReason}，已按更严格门槛触发，请留足弹药防晚间洗盘。</p>`
    : '';

  const disciplineBlock = `<p style="color:#6C6962;font-size:12px;margin:8px 0;"><b>纪律核对</b>：确认距上次南向通加仓已满 5 个交易日（或回撤再深 3%）；第 1 档累计建议封顶 2 至 3 份。</p>`;

  const vixRow = sig.vixPrice !== null
    ? `<tr><td style="padding:5px 0;color:#6C6962;">恐慌指数 (^VIX)</td><td style="padding:5px 0;text-align:right;"><b>${fmtNum(sig.vixPrice, 2)}</b></td></tr>`
    : '';

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;line-height:1.6;color:#1F1E1C;">
      <p style="margin:0 0 10px;">${actionLine}</p>
      ${cautionBlock}
      ${disciplineBlock}
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:10px 0;">
        <tr><td style="padding:5px 0;color:#6C6962;">触发时间</td><td style="padding:5px 0;text-align:right;"><b>${bjt.dateStr} ${bjt.timeStr}</b></td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">推算等效纳指 100</td><td style="padding:5px 0;text-align:right;"><b>${fmtNum(sig.effNdx)}</b>（回撤 ${fmtPct(sig.effDd)}）</td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">纳指 100 期货 (NQ=F)</td><td style="padding:5px 0;text-align:right;color:#DC2626;"><b>${fmtPct(sig.futPct)}</b></td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">推算等效标普 500</td><td style="padding:5px 0;text-align:right;"><b>${fmtNum(sig.effSpx)}</b>（回撤 ${fmtPct(sig.effSpxDd)}）</td></tr>
        ${vixRow}
        <tr><td style="padding:5px 0;color:#6C6962;">10年美债 / 离岸人民币</td><td style="padding:5px 0;text-align:right;">${fmtNum(sig.tnxPrice, 3)}% / ${fmtNum(sig.cnhPrice, 4)}</td></tr>
      </table>
      <p style="font-size:12px;color:#6C6962;margin:8px 0;">判断依据：${sig.reason}</p>
      <p style="margin:12px 0 0;"><a href="${DASHBOARD_URL}" style="color:#9E5B32;font-weight:600;">打开 US Index Radar 实时看板 →</a></p>
    </div>
  `.trim();

  return { title: headline, content: html };
}

async function sendPushPlus(token, title, content) {
  const res = await fetch('https://www.pushplus.plus/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token,
      title,
      content,
      template: 'html',
    }),
  });
  return res.json();
}

async function runCheck(slot, env, forceTest = false) {
  const bjt = getBjtDateInfo();
  if (!forceTest && (bjt.isWeekend || CLOSED_HOLIDAYS.has(bjt.dateStr))) {
    return { skipped: true, reason: '非港美双边营业日', bjt };
  }

  const res = await fetch(MARKET_API, {
    headers: { 'User-Agent': 'us-index-radar-alert/1.0' },
  });
  if (!res.ok) {
    throw new Error(`Market API HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json?.ok || !json?.data) {
    throw new Error(json?.error || 'Invalid market payload');
  }

  const sig = evaluateBuySignal(json.data, bjt.dateStr);
  if (!sig.shouldBuy && !forceTest) {
    return { pushed: false, slot, bjt, signal: sig };
  }

  if (!env.PUSHPLUS_TOKEN) {
    throw new Error('Missing PUSHPLUS_TOKEN secret');
  }

  let title, content;
  if (forceTest && !sig.shouldBuy) {
    title = `【测试连通】US Index Radar 定时监控已上线（当前观望）`;
    content = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;line-height:1.6;color:#1F1E1C;">
        <p style="margin:0 0 8px;">这是一条一次性部署连通测试消息。正式运行后，<b>仅在触发加仓信号时</b>才会于工作日 <b>09:00</b>（备资转账提醒）与 <b>13:45</b>（截单前确认）推送，观望日完全静默。</p>
        <p style="font-size:13px;margin:8px 0;">当前实时状态（${bjt.dateStr} ${bjt.timeStr}）：<br/>
        • 所处档位：<b>${sig.tierName}</b>（暂不加仓）<br/>
        • 推算等效 NDX：<b>${fmtNum(sig.effNdx)}</b>（回撤 ${fmtPct(sig.effDd)}，期货 ${fmtPct(sig.futPct)}）<br/>
        • 推算等效 SPX：<b>${fmtNum(sig.effSpx)}</b>（回撤 ${fmtPct(sig.effSpxDd)}，期货 ${fmtPct(sig.esPct)}）<br/>
        • 恐慌指数 VIX：<b>${sig.vixPrice !== null ? fmtNum(sig.vixPrice, 2) : '--'}</b></p>
        <p style="margin:10px 0 0;"><a href="${DASHBOARD_URL}" style="color:#9E5B32;font-weight:600;">打开 US Index Radar 实时看板 →</a></p>
      </div>
    `.trim();
  } else {
    ({ title, content } = buildHtmlMessage(slot, sig, bjt));
  }

  const pushRes = await sendPushPlus(env.PUSHPLUS_TOKEN, title, content);
  return { pushed: true, slot, bjt, signal: sig, pushRes };
}

export default {
  async scheduled(event, env, ctx) {
    const bjt = getBjtDateInfo();
    // 兼容单 Cron (0,45 1,5 * * 1-5)：仅在北京时间 09:00 与 13:45 窗口执行
    let slot = null;
    if (bjt.timeStr.startsWith('09:0')) slot = '09:00';
    else if (bjt.timeStr.startsWith('13:4')) slot = '13:45';
    else return;

    ctx.waitUntil(
      runCheck(slot, env, false).then((r) => {
        console.log('Cron run result:', JSON.stringify(r));
      }).catch((err) => {
        console.error('Cron error:', err?.message || err);
      })
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      const bjt = getBjtDateInfo();
      const res = await fetch(MARKET_API);
      const json = await res.json();
      const sig = json?.ok ? evaluateBuySignal(json.data, bjt.dateStr) : null;
      return new Response(
        JSON.stringify({ ok: true, service: 'us-index-radar-alert', crons: ['09:00 BJT', '13:45 BJT'], bjt, signal: sig }, null, 2),
        { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    if (url.pathname === '/cron-trigger') {
      const auth = request.headers.get('X-Push-Secret') || '';
      if (!env.PUSHPLUS_TOKEN || auth !== env.PUSHPLUS_TOKEN) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), { status: 401 });
      }
      const slot = url.searchParams.get('slot') || (getBjtDateInfo().timeStr < '12:00' ? '09:00' : '13:45');
      const result = await runCheck(slot, env, false);
      return new Response(JSON.stringify({ ok: true, result }, null, 2), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    if (url.pathname === '/test-push') {
      const auth = request.headers.get('X-Push-Secret') || '';
      if (!env.PUSHPLUS_TOKEN || auth !== env.PUSHPLUS_TOKEN) {
        return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), { status: 401 });
      }
      const result = await runCheck('09:00', env, true);
      return new Response(JSON.stringify({ ok: true, result }, null, 2), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    return new Response('US Index Radar Alert Worker is running. Visit /health for status.', { status: 200 });
  },
};
