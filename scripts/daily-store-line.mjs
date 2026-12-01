#!/usr/bin/env node

/**
 * 每日 VALORANT 商店查詢並推播至 LINE Messaging API
 * 執行環境：Node.js 22+（使用內建 fetch，無需額外安裝套件）
 */

const VP_CURRENCY_ID = '85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741';
const CLIENT_PLATFORM =
  'ew0KCSJwbGF0Zm9ybVR5cGUiOiAiUEMiLA0KCSJwbGF0Zm9ybU9TIjogIldpbmRvd3MiLA0KCSJwbGF0Zm9ybU9TVmVyc2lvbiI6ICIxMC4wLjE5MDQyLjEuMjU2LjY0Yml0IiwNCgkicGxhdGZvcm1DaGlwc2V0IjogIlVua25vd24iDQp9';

const isDryRun = process.argv.includes('--dry-run');

function getEnv(name, fallback = '') {
  return (process.env[name] || fallback).trim();
}

async function sendLineMessages(accessToken, userId, messages) {
  if (isDryRun) {
    console.log('[DRY RUN] LINE Push Payload:');
    console.log(JSON.stringify({ to: userId || '<LINE_USER_ID>', messages }, null, 2));
    return;
  }

  const res = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ to: userId, messages }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LINE Messaging API 失敗 (${res.status}): ${errText}`);
  }
}

async function getRiotTokensFromSsid(ssid) {
  const authUrl =
    'https://auth.riotgames.com/authorize' +
    '?redirect_uri=https%3A%2F%2Fplayvalorant.com%2Fopt_in' +
    '&client_id=play-valorant-web-prod' +
    '&response_type=token%20id_token' +
    '&nonce=1' +
    '&scope=account%20openid';

  const authRes = await fetch(authUrl, {
    method: 'GET',
    headers: {
      Cookie: `ssid=${ssid}`,
      'User-Agent': 'RiotClient/63.0.10.4926397.4789131 rso-auth (Windows;10;;Professional, x64)',
    },
    redirect: 'manual',
  });

  const location = authRes.headers.get('location') || '';
  const tokenMatch = location.match(/access_token=([^&]+)/);
  if (!tokenMatch) {
    throw new Error('RIOT_SSID_EXPIRED');
  }
  const accessToken = decodeURIComponent(tokenMatch[1]);

  const entRes = await fetch('https://entitlements.auth.riotgames.com/api/token/v1', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!entRes.ok) {
    throw new Error(`無法取得 Entitlements Token (${entRes.status})`);
  }
  const { entitlements_token: entitlementsToken } = await entRes.json();

  const userRes = await fetch('https://auth.riotgames.com/userinfo', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!userRes.ok) {
    throw new Error(`無法取得 Riot UserInfo (${userRes.status})`);
  }
  const userInfo = await userRes.json();
  const puuid = userInfo.sub;
  if (!puuid) {
    throw new Error('UserInfo 缺少 puuid (sub)');
  }

  return { accessToken, entitlementsToken, puuid };
}

async function getRiotClientVersion() {
  const res = await fetch('https://valorant-api.com/v1/version');
  if (!res.ok) {
    throw new Error(`無法取得 Valorant-API 版本資訊 (${res.status})`);
  }
  const json = await res.json();
  return json.data?.riotClientVersion || 'release-09.10-shipping-9-2942466';
}

async function getStorefront(shard, puuid, accessToken, entitlementsToken, clientVersion) {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'X-Riot-Entitlements-JWT': entitlementsToken,
    'X-Riot-ClientVersion': clientVersion,
    'X-Riot-ClientPlatform': CLIENT_PLATFORM,
    'Content-Type': 'application/json',
  };

  // Riot 商店端點：優先使用 v3 POST，若不支援則退回 v2 GET
  let res = await fetch(`https://pd.${shard}.a.pvp.net/store/v3/storefront/${puuid}`, {
    method: 'POST',
    headers,
    body: '{}',
  });

  if (res.status === 404 || res.status === 405) {
    res = await fetch(`https://pd.${shard}.a.pvp.net/store/v2/storefront/${puuid}`, {
      method: 'GET',
      headers,
    });
  }

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`無法取得每日商店 (${res.status}): ${body}`);
  }

  return res.json();
}

async function getSkinCatalogZhTw() {
  const [skinsRes, tiersRes] = await Promise.all([
    fetch('https://valorant-api.com/v1/weapons/skins?language=zh-TW'),
    fetch('https://valorant-api.com/v1/contenttiers?language=zh-TW'),
  ]);

  if (!skinsRes.ok) {
    throw new Error(`無法載入造型圖鑑 (${skinsRes.status})`);
  }

  const skinsJson = await skinsRes.json();
  const tiersJson = tiersRes.ok ? await tiersRes.json() : { data: [] };

  const tierMap = new Map();
  for (const tier of tiersJson.data || []) {
    tierMap.set(tier.uuid, {
      name: tier.devName || tier.displayName || '造型',
      color: tier.highlightColor ? `#${tier.highlightColor.slice(0, 6)}` : '#ff4655',
    });
  }

  const levelToSkin = new Map();
  for (const skin of skinsJson.data || []) {
    const tierInfo = tierMap.get(skin.contentTierUuid) || { name: '精選', color: '#ff4655' };
    const image = skin.displayIcon || skin.levels?.[0]?.displayIcon || skin.chromas?.[0]?.displayIcon || '';
    for (const level of skin.levels || []) {
      levelToSkin.set(level.uuid, {
        uuid: skin.uuid,
        displayName: skin.displayName,
        image,
        tierName: tierInfo.name,
        tierColor: tierInfo.color,
      });
    }
  }

  return levelToSkin;
}

function formatRemainingTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '即將更新';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours} 小時 ${mins} 分後更新`;
}

function buildLineFlexCarousel(items, remainingSeconds) {
  const todayStr = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).format(new Date());

  const bubbles = items.map((item, idx) => ({
    type: 'bubble',
    size: 'kilo',
    styles: {
      header: { backgroundColor: '#0b1018' },
      hero: { backgroundColor: '#131b29' },
      body: { backgroundColor: '#0b1018' },
      footer: { backgroundColor: '#0b1018' },
    },
    header: {
      type: 'box',
      layout: 'horizontal',
      contents: [
        {
          type: 'text',
          text: `每日商店 #${idx + 1}`,
          color: '#ff4655',
          size: 'xs',
          weight: 'bold',
        },
        {
          type: 'text',
          text: todayStr,
          color: '#8b9bb4',
          size: 'xs',
          align: 'end',
        },
      ],
    },
    hero: {
      type: 'image',
      url: item.image || 'https://media.valorant-api.com/weaponskins/default/displayicon.png',
      size: 'full',
      aspectRatio: '16:9',
      aspectMode: 'fit',
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        {
          type: 'text',
          text: item.displayName,
          weight: 'bold',
          size: 'md',
          color: '#f8fafc',
          wrap: true,
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            {
              type: 'text',
              text: item.tierName,
              size: 'xs',
              color: item.tierColor || '#94a3b8',
              weight: 'bold',
              flex: 1,
            },
            {
              type: 'text',
              text: item.price ? `${item.price.toLocaleString()} VP` : 'VP 未知',
              size: 'sm',
              color: '#fbbf24',
              weight: 'bold',
              align: 'end',
            },
          ],
        },
      ],
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      contents: [
        {
          type: 'text',
          text: formatRemainingTime(remainingSeconds),
          size: 'xxs',
          color: '#64748b',
          align: 'center',
        },
      ],
    },
  }));

  const summaryLines = items.map(
    (item, idx) => `${idx + 1}. ${item.displayName} (${item.price ? `${item.price} VP` : 'VP 未知'})`
  );
  const altText = `🎯 ${todayStr} VALORANT 每日商店：\n${summaryLines.join('\n')}`;

  return [
    {
      type: 'flex',
      altText: altText.slice(0, 400),
      contents: {
        type: 'carousel',
        contents: bubbles,
      },
    },
  ];
}

async function main() {
  const lineToken = getEnv('LINE_CHANNEL_ACCESS_TOKEN');
  const lineUserId = getEnv('LINE_USER_ID');
  const riotSsid = getEnv('RIOT_SSID');
  const riotShard = getEnv('RIOT_SHARD', 'ap');

  if (!isDryRun && (!lineToken || !lineUserId)) {
    throw new Error('請設定 GitHub Secrets：LINE_CHANNEL_ACCESS_TOKEN 與 LINE_USER_ID');
  }

  if (isDryRun && !riotSsid) {
    console.log('[DRY RUN] 未提供 RIOT_SSID，使用 Valorant-API 隨機 4 款造型示範推播格式...');
    const catalog = await getSkinCatalogZhTw();
    const sample = Array.from(catalog.values())
      .filter((s) => s.image)
      .slice(0, 4)
      .map((s) => ({ ...s, price: 1775 }));
    const messages = buildLineFlexCarousel(sample, 82800);
    await sendLineMessages(lineToken, lineUserId, messages);
    return;
  }

  if (!riotSsid) {
    await sendLineMessages(lineToken, lineUserId, [
      {
        type: 'text',
        text: '⚠️ 尚未設定 RIOT_SSID Secret，無法查詢今日 VALORANT 每日商店。請到 GitHub Repository Settings → Secrets 補上 RIOT_SSID。',
      },
    ]);
    throw new Error('缺少 RIOT_SSID');
  }

  let tokens;
  try {
    tokens = await getRiotTokensFromSsid(riotSsid);
  } catch (err) {
    if (err.message === 'RIOT_SSID_EXPIRED') {
      await sendLineMessages(lineToken, lineUserId, [
        {
          type: 'text',
          text: '⚠️ 你的 Riot ssid Cookie 已過期，今天無法自動抓取每日商店。\n請重新從瀏覽器複製 ssid Cookie 並更新 GitHub Secret「RIOT_SSID」。',
        },
      ]);
      throw new Error('RIOT_SSID 已過期，已發送 LINE 提醒。');
    }
    throw err;
  }

  const [clientVersion, catalog] = await Promise.all([
    getRiotClientVersion(),
    getSkinCatalogZhTw(),
  ]);

  const storefront = await getStorefront(
    riotShard,
    tokens.puuid,
    tokens.accessToken,
    tokens.entitlementsToken,
    clientVersion
  );

  const layout = storefront?.SkinsPanelLayout;
  const offerIds = layout?.SingleItemOffers || [];
  if (!offerIds.length) {
    throw new Error('Storefront 回傳中找不到 SingleItemOffers');
  }

  const priceMap = new Map();
  for (const offer of layout?.SingleItemStoreOffers || []) {
    const vp = offer?.Cost?.[VP_CURRENCY_ID];
    if (offer?.OfferID && vp !== undefined) {
      priceMap.set(offer.OfferID, vp);
    }
  }

  const dailyItems = offerIds.map((id) => {
    const skin = catalog.get(id) || {
      displayName: `未知造型 (${id.slice(0, 8)})`,
      image: '',
      tierName: '造型',
      tierColor: '#94a3b8',
    };
    return {
      ...skin,
      price: priceMap.get(id) ?? null,
    };
  });

  const messages = buildLineFlexCarousel(
    dailyItems,
    layout?.SingleItemOffersRemainingDurationInSeconds
  );

  await sendLineMessages(lineToken, lineUserId, messages);
  console.log('已成功推播今日 VALORANT 每日商店至 LINE：', dailyItems.map((i) => i.displayName));
}

main().catch((err) => {
  console.error('執行失敗：', err);
  process.exit(1);
});
