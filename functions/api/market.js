const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept': 'application/json',
};

async function fetchYahoo(symbol, range, interval) {
  const encoded = encodeURIComponent(symbol);
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = null;
  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encoded}?range=${range}&interval=${interval}&includePrePost=true`;
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result) throw new Error('Empty chart result');
      return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error(`Failed to fetch ${symbol}`);
}

async function fetchDailySeries(symbol) {
  try {
    const res5y = await fetchYahoo(symbol, '5y', '1d');
    if (res5y?.meta?.dataGranularity === '1d') {
      return res5y;
    }
  } catch {}
  return fetchYahoo(symbol, '1y', '1d');
}

function parseDailyIndex(result, fallbackAth) {
  const meta = result.meta || {};
  const rawCloses = result?.indicators?.quote?.[0]?.close || [];
  const rawHighs = result?.indicators?.quote?.[0]?.high || [];
  const timestamps = result?.timestamp || [];

  const validCloses = [];
  for (let i = 0; i < rawCloses.length; i++) {
    const c = rawCloses[i];
    if (typeof c === 'number' && Number.isFinite(c)) {
      validCloses.push({ t: timestamps[i], c });
    }
  }

  const price = typeof meta.regularMarketPrice === 'number'
    ? meta.regularMarketPrice
    : (validCloses.length ? validCloses[validCloses.length - 1].c : null);

  let prevClose = null;
  if (validCloses.length >= 2) {
    const last = validCloses[validCloses.length - 1];
    // If latest candle close matches current price closely, previous trading day is length - 2
    if (price !== null && Math.abs(last.c - price) / Math.max(price, 1) < 0.0005) {
      prevClose = validCloses[validCloses.length - 2].c;
    } else {
      prevClose = last.c;
    }
  } else if (typeof meta.previousClose === 'number') {
    prevClose = meta.previousClose;
  }

  const change = (price !== null && prevClose) ? price - prevClose : 0;
  const changePct = (price !== null && prevClose) ? (change / prevClose) * 100 : 0;

  const maSlice = validCloses.slice(-200);
  const ma200 = maSlice.length >= 150
    ? maSlice.reduce((acc, x) => acc + x.c, 0) / maSlice.length
    : null;

  const closeMax = validCloses.length
    ? Math.max(...validCloses.map((x) => x.c))
    : fallbackAth;
  const athClose = Math.max(closeMax, fallbackAth || 0);

  const highVals52w = rawHighs.slice(-252).filter((h) => typeof h === 'number' && Number.isFinite(h));
  const high52w = highVals52w.length ? Math.max(...highVals52w) : athClose;

  const drawdownPct = (price !== null && athClose)
    ? ((price / athClose) - 1) * 100
    : null;
  const vsMa200Pct = (price !== null && ma200)
    ? ((price / ma200) - 1) * 100
    : null;

  const sparkline = validCloses.slice(-22).map((x) => Number(x.c.toFixed(2)));
  const lastTradeTime = meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now();

  return {
    symbol: meta.symbol,
    price: price !== null ? Number(price.toFixed(2)) : null,
    prevClose: prevClose !== null ? Number(prevClose.toFixed(2)) : null,
    change: Number(change.toFixed(2)),
    changePct: Number(changePct.toFixed(2)),
    ma200: ma200 !== null ? Number(ma200.toFixed(2)) : null,
    athClose: Number(athClose.toFixed(2)),
    athWindow: validCloses.length >= 400 ? '5Y' : '1Y',
    high52w: Number(high52w.toFixed(2)),
    drawdownPct: drawdownPct !== null ? Number(drawdownPct.toFixed(2)) : null,
    vsMa200Pct: vsMa200Pct !== null ? Number(vsMa200Pct.toFixed(2)) : null,
    sparkline,
    lastTradeTime,
  };
}

function parseIntradayQuote(result, digits = 2) {
  const meta = result.meta || {};
  const price = typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
  const prevClose = typeof meta.chartPreviousClose === 'number'
    ? meta.chartPreviousClose
    : (typeof meta.previousClose === 'number' ? meta.previousClose : null);

  const change = (price !== null && prevClose) ? price - prevClose : 0;
  const changePct = (price !== null && prevClose) ? (change / prevClose) * 100 : 0;

  return {
    symbol: meta.symbol,
    price: price !== null ? Number(price.toFixed(digits)) : null,
    prevClose: prevClose !== null ? Number(prevClose.toFixed(digits)) : null,
    change: Number(change.toFixed(digits)),
    changePct: Number(changePct.toFixed(2)),
    lastTradeTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(),
  };
}

function computeImpliedSpot(spot, spotRaw, fut, futRaw, nowSec = Math.floor(Date.now() / 1000)) {
  if (spot.price === null) return null;
  if (fut.changePct === null || fut.changePct === undefined) return spot.price;

  const spotReg = spotRaw?.meta?.currentTradingPeriod?.regular;
  const futReg = futRaw?.meta?.currentTradingPeriod?.regular;
  const spotTradeSec = spot.lastTradeTime ? Math.floor(spot.lastTradeTime / 1000) : null;
  const futTradeSec = fut.lastTradeTime ? Math.floor(fut.lastTradeTime / 1000) : null;

  if (spotReg) {
    // 1. US regular trading session: spot index is live, never double-count futures move
    if (nowSec >= spotReg.start && nowSec <= spotReg.end) {
      return spot.price;
    }

    // 2. Yahoo has rolled spotReg forward to the upcoming session (e.g. after 00:00 ET / 13:00 BJT winter
    //    or Sunday daytime). spot.price is the official close of the last completed session — never use prevClose.
    if (nowSec < spotReg.start) {
      if (spotTradeSec && futTradeSec && futTradeSec <= spotTradeSec + 2700) {
        return spot.price;
      }
      return Number((spot.price * (1 + fut.changePct / 100)).toFixed(2));
    }

    // 3. After US cash close on the same session day (nowSec > spotReg.end, i.e. 16:00-23:59 ET)
    const cmeRolloverSec = spotReg.end + 7200;
    if (futTradeSec && futTradeSec < cmeRolloverSec) {
      // Weekend / holiday / after CME closed with no new-session trade yet -> keep official spot close
      if (nowSec >= cmeRolloverSec || (futReg && nowSec > futReg.end)) {
        return spot.price;
      }
      // Live post-close window (16:00-17:59 ET) before CME rollover: futures changePct is vs previous day
      const base = spot.prevClose || spot.price;
      return Number((base * (1 + fut.changePct / 100)).toFixed(2));
    }
  }

  // Fallback physical trade-time guard when spotReg is absent
  if (spotTradeSec && futTradeSec && futTradeSec <= spotTradeSec + 2700) {
    return spot.price;
  }

  // 4. US market closed and futures have real trades on the new session (e.g. 18:00-23:59 ET / 07:00-12:59 BJT)
  return Number((spot.price * (1 + fut.changePct / 100)).toFixed(2));
}

export async function onRequestGet(context) {
  const cache = caches.default;
  const cacheKey = new Request(context.request.url, context.request);
  const url = new URL(context.request.url);
  const forceRefresh = url.searchParams.get('fresh') === '1';

  if (!forceRefresh) {
    const cached = await cache.match(cacheKey);
    if (cached) {
      return cached;
    }
  }

  try {
    const [ndxRaw, spxRaw, nqRaw, esRaw, tnxRaw, cnhRaw, vixRaw] = await Promise.all([
      fetchDailySeries('^NDX'),
      fetchDailySeries('^GSPC'),
      fetchYahoo('NQ=F', '1d', '5m').catch(() => fetchYahoo('NQ=F', '5d', '1d')),
      fetchYahoo('ES=F', '1d', '5m').catch(() => fetchYahoo('ES=F', '5d', '1d')),
      fetchYahoo('^TNX', '1d', '5m').catch(() => fetchYahoo('^TNX', '5d', '1d')),
      fetchYahoo('CNH=X', '1d', '5m').catch(() => fetchYahoo('CNH=X', '5d', '1d')),
      fetchYahoo('^VIX', '1d', '5m').catch(() => fetchYahoo('^VIX', '5d', '1d')).catch(() => null),
    ]);

    const ndx = parseDailyIndex(ndxRaw, 31224.69);
    const spx = parseDailyIndex(spxRaw, 7818.93);
    const nq = parseIntradayQuote(nqRaw, 2);
    const es = parseIntradayQuote(esRaw, 2);
    const tnx = parseIntradayQuote(tnxRaw, 3);
    const cnh = parseIntradayQuote(cnhRaw, 4);
    const vix = vixRaw
      ? parseIntradayQuote(vixRaw, 2)
      : { symbol: '^VIX', price: null, prevClose: null, change: 0, changePct: null, lastTradeTime: Date.now() };

    // Implied live spot level (avoids double-counting futures move during US regular hours)
    const nowSec = Math.floor(Date.now() / 1000);
    const impliedNdx = computeImpliedSpot(ndx, ndxRaw, nq, nqRaw, nowSec);
    const impliedSpx = computeImpliedSpot(spx, spxRaw, es, esRaw, nowSec);

    const impliedNdxDd = (impliedNdx !== null && ndx.athClose)
      ? Number((((impliedNdx / ndx.athClose) - 1) * 100).toFixed(2))
      : ndx.drawdownPct;
    const impliedNdxVsMa = (impliedNdx !== null && ndx.ma200)
      ? Number((((impliedNdx / ndx.ma200) - 1) * 100).toFixed(2))
      : ndx.vsMa200Pct;

    const impliedSpxDd = (impliedSpx !== null && spx.athClose)
      ? Number((((impliedSpx / spx.athClose) - 1) * 100).toFixed(2))
      : spx.drawdownPct;
    const impliedSpxVsMa = (impliedSpx !== null && spx.ma200)
      ? Number((((impliedSpx / spx.ma200) - 1) * 100).toFixed(2))
      : spx.vsMa200Pct;

    const payload = {
      ok: true,
      updatedAt: Date.now(),
      data: {
        ndx: {
          ...ndx,
          impliedPrice: impliedNdx,
          impliedDrawdownPct: impliedNdxDd,
          impliedVsMa200Pct: impliedNdxVsMa,
        },
        spx: {
          ...spx,
          impliedPrice: impliedSpx,
          impliedDrawdownPct: impliedSpxDd,
          impliedVsMa200Pct: impliedSpxVsMa,
        },
        nq,
        es,
        vix,
        tnx,
        cnh,
      },
    };

    const response = new Response(JSON.stringify(payload), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=45, s-maxage=45',
        'Access-Control-Allow-Origin': '*',
      },
    });

    if (!forceRefresh) {
      context.waitUntil(cache.put(cacheKey, response.clone()));
    }
    return response;
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        error: err?.message || 'Market data temporarily unavailable',
        updatedAt: Date.now(),
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
