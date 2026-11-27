const DASHBOARD_URL = 'https://us-index-radar.pages.dev';
const MARKET_API = `${DASHBOARD_URL}/api/market?fresh=1`;

// 港美休市日（非双边营业日，不推送）
const CLOSED_HOLIDAYS = new Set([
  '2026-11-26', // 美股感恩节
  '2026-12-25', // 圣诞节
  '2026-12-26', // 香港节礼日
  '2027-01-01', // 元旦
]);

// 重磅数据夜/半日市（常规微跌不盲目触发，除非极端暴跌 <= -2.0% 或砸进第 2/3 档）
const CAUTION_DAYS = {
  '2026-11-27': '美股黑五半日市（流动性清淡）',
  '2026-12-04': '今晚 21:30 公布 11 月非农就业报告',
  '2026-12-09': '明晨 03:00 公布 FOMC 利率决议与点阵图',
};

const UNIT_RMB = 10000;
const FUT_TRIGGER_PCT = -1.0;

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
  const effNdx = ndx.impliedPrice || ndx.price;
  const effSpx = spx.impliedPrice || spx.price;
  const futPct = nq.changePct ?? 0;
  const cautionReason = CAUTION_DAYS[dateStr] || null;

  let shouldBuy = false;
  let tierName = '第 0 档 · 观望区';
  let shares = 0;
  let ndxRatio = 0.5;
  let spxRatio = 0.5;
  let reason = `等效纳指 100 位于 ${fmtNum(effNdx)}，期货 ${fmtPct(futPct)}，未触发加仓条件。`;

  if (effNdx < 24910) {
    // 第 3 档：恐慌黄金坑（任何时候都触发）
    shouldBuy = true;
    tierName = '第 3 档 · 恐慌黄金坑';
    shares = 2;
    ndxRatio = 0.7;
    spxRatio = 0.3;
    reason = `等效纳指 100（${fmtNum(effNdx)}）跌破 24,910 机构前低进入黄金深蹲区，建议加倍买入 2 至 3 份。`;
  } else if (effNdx < 25500) {
    // 第 2 档：W 底核心区（期货为负即触发；若在谨慎日则需跌超 -1.0%）
    tierName = '第 2 档 · W 底核心区';
    if ((!cautionReason && futPct < 0) || (cautionReason && futPct <= -1.0)) {
      shouldBuy = true;
      shares = futPct <= -1.5 ? 2 : 1;
      ndxRatio = 0.6;
      spxRatio = 0.4;
      reason = `等效纳指 100（${fmtNum(effNdx)}）落入 W 底核心区（24,910 至 25,499），期货 ${fmtPct(futPct)}，触发加仓。`;
    } else {
      reason = `处于第 2 档（${fmtNum(effNdx)}），但期货 ${fmtPct(futPct)} 未达触发条件，暂不推送。`;
    }
  } else if (effNdx < 26400) {
    // 第 1 档：缺口回踩区（期货 <= -1.0% 触发；谨慎日需 <= -1.5%）
    tierName = '第 1 档 · 缺口回踩区';
    const thresh = cautionReason ? -1.5 : FUT_TRIGGER_PCT;
    if (futPct <= thresh) {
      shouldBuy = true;
      shares = 1;
      ndxRatio = 0.5;
      spxRatio = 0.5;
      reason = `等效纳指 100（${fmtNum(effNdx)}）落入缺口回踩区，且纳指期货跌 ${fmtPct(futPct)}（低于 ${thresh.toFixed(1)}%），触发第 1 档加仓。`;
    } else {
      reason = `处于第 1 档（${fmtNum(effNdx)}），但纳指期货 ${fmtPct(futPct)} 未跌破 ${thresh.toFixed(1)}% 阈值。`;
    }
  }

  const totalRmb = shares * UNIT_RMB;
  const ndxRmb = Math.round(totalRmb * ndxRatio);
  const spxRmb = totalRmb - ndxRmb;

  return {
    shouldBuy,
    tierName,
    shares,
    totalRmb,
    ndxRmb,
    spxRmb,
    ndxRatioPct: Math.round(ndxRatio * 100),
    spxRatioPct: Math.round(spxRatio * 100),
    effNdx,
    effSpx,
    futPct,
    esPct: es.changePct ?? 0,
    tnxPrice: tnx.price,
    cnhPrice: cnh.price,
    cautionReason,
    reason,
  };
}

function buildHtmlMessage(slot, sig, bjt) {
  const isMorning = slot === '09:00';
  const headline = isMorning
    ? `【09:00 备资提醒】触发${sig.tierName}，建议先转账到南向通`
    : `【13:45 截单确认】维持${sig.tierName}，请于 14:00 前下单`;

  const actionLine = isMorning
    ? `建议提前准备资金 <b>${fmtRmb(sig.totalRmb)} 元</b>（${sig.shares} 份），下午 13:45 若维持加仓信号将再发一次确认。`
    : `距 14:00 南向通截单仅剩 15 分钟，建议执行 <b>${fmtRmb(sig.totalRmb)} 元</b>（${sig.shares} 份）：<br/>• 易方达纳指 100（人民币 A）：<b>${fmtRmb(sig.ndxRmb)} 元</b>（${sig.ndxRatioPct}%）<br/>• 易方达标普 500（人民币 A）：<b>${fmtRmb(sig.spxRmb)} 元</b>（${sig.spxRatioPct}%）`;

  const cautionBlock = sig.cautionReason
    ? `<p style="color:#B45309;margin:8px 0;"><b>特别提示</b>：今日为 ${sig.cautionReason}，已按更严格跌幅门槛触发，请严控 12-10 点阵图前总仓位。</p>`
    : '';

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif;line-height:1.6;color:#1F1E1C;">
      <p style="margin:0 0 10px;">${actionLine}</p>
      ${cautionBlock}
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:10px 0;">
        <tr><td style="padding:5px 0;color:#6C6962;">触发时间</td><td style="padding:5px 0;text-align:right;"><b>${bjt.dateStr} ${bjt.timeStr}</b></td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">推算等效纳指 100</td><td style="padding:5px 0;text-align:right;"><b>${fmtNum(sig.effNdx)}</b></td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">纳指 100 期货 (NQ=F)</td><td style="padding:5px 0;text-align:right;color:#DC2626;"><b>${fmtPct(sig.futPct)}</b></td></tr>
        <tr><td style="padding:5px 0;color:#6C6962;">推算等效标普 500</td><td style="padding:5px 0;text-align:right;"><b>${fmtNum(sig.effSpx)}</b>（期货 ${fmtPct(sig.esPct)}）</td></tr>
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
        • 推算等效 NDX：<b>${fmtNum(sig.effNdx)}</b>（期货 ${fmtPct(sig.futPct)}）<br/>
        • 推算等效 SPX：<b>${fmtNum(sig.effSpx)}</b>（期货 ${fmtPct(sig.esPct)}）</p>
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
