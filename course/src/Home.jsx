import React from 'react';

// Landing page: what is live right now, how to join, sign up / sign in, and what the platform can do.
const FEATURES = [
  ['⚡', '超低延遲', '瀏覽器開播 + WebRTC 播放，主播到觀眾不到 1 秒；畫面左下角的量測碼會自動算出實際延遲。'],
  ['💬', '即時聊天室', '文字、GIF 貼圖、按讚；公告、慢速模式、禁言、檢舉與管理紀錄。'],
  ['🎁', '打賞與禮物', '六種 3D 禮物、連擊 ×N、應援排行榜、點數帳本，重送也不會重複扣點。'],
  ['🗣️', '語音留言', '花點數留言，由你選的 AI 聲音在直播上唸出來，主播可隨時停止。'],
  ['📝', '即時字幕', '主播說的話即時轉成文字，顯示在畫面下方（中文／英文）。'],
  ['🎨', '濾鏡', '美顏柔膚、暖陽、冷調、黑白、復古、夢幻、馬賽克，直播中一鍵切換。'],
  ['🎵', '背景音樂', '內建三首免版權音樂或自己的音樂檔，和麥克風混音送出；唱歌模式聲音更自然。'],
  ['📱', '手機與電腦開播', '不用安裝 App：手機、電腦瀏覽器或 OBS 都能開播，兩位主播同台。'],
];

export default function Home({ state, room, connected, user, t, account, viewerCount }) {
  const slots = [
    { path: 'live', label: t('第一格'), who: room.host?.nickname, live: Boolean(state.sources?.live?.live) },
    { path: 'guest', label: t('第二格'), who: room.guest?.nickname, live: Boolean(state.sources?.guest?.live) },
  ];
  const anyLive = slots.some((slot) => slot.live);
  const isGuest = !user || user.isGuest;
  return <main className="home">
    <section className="hero">
      <div className="hero-copy">
        <div className="eyebrow">GROUP 09 · CLOUD LIVE STREAMING</div>
        <h1>{t('讓每個瞬間，')}<em>{t('即時相聚。')}</em></h1>
        <p>{t('打開瀏覽器就能看直播、聊天、送禮物；用手機或電腦就能開播。不用安裝任何 App。')}</p>
        <div className="hero-actions">
          <a className="cta primary" href="#room">▶ {t(anyLive ? '進入直播間（直播中）' : '進入直播間')}</a>
          {isGuest && <a className="cta" href="#account">👤 {t('註冊／登入')}</a>}
          <a className="cta" href="#start">🎙️ {t('我要開播')}</a>
        </div>
      </div>
      <div className="hero-live" aria-label={t('現在直播')}>
        {slots.map((slot) => <a key={slot.path} href="#room" className={`slot-card ${slot.live ? 'is-live' : ''}`}>
          <span className="slot-state">{slot.live ? '● LIVE' : '○ OFFLINE'}</span>
          <strong>{slot.label}</strong>
          <span>{slot.who || t('等待主播加入')}</span>
          <small>{slot.live ? t('點一下開始觀看') : t('開播後會自動出現')}</small>
        </a>)}
        <div className="hero-stats">
          <span><b>{connected ? viewerCount : '—'}</b>{t('人在線上')}</span>
          <span><b>{state.likes || 0}</b>{t('喜歡')}</span>
          <span><b>{state.supportTotal || 0}</b>{t('本場應援點數')}</span>
        </div>
      </div>
    </section>
    <section className="feature-grid" aria-label={t('平台功能')}>
      {FEATURES.map(([icon, name, text]) => <article key={name}><span className="feature-icon" aria-hidden="true">{icon}</span><h3>{t(name)}</h3><p>{t(text)}</p></article>)}
    </section>
    <section className="how-to" id="start" aria-label={t('怎麼開始')}>
      <article><h2>👀 {t('我要看直播')}</h2><ol><li>{t('掃描 QR Code 或打開網址，自動取得訪客身份和示範點數。')}</li><li>{t('按「進入直播間」，再按「播放聲音」。')}</li><li>{t('在右邊聊天、按讚、送禮物或語音留言。')}</li></ol></article>
      <article><h2>🎙️ {t('我要開播')}</h2><ol><li>{t('註冊帳號並登入（主播權限由管理員開通）。')}</li><li>{t('進入直播間，在「手機／瀏覽器直播」選濾鏡、背景音樂。')}</li><li>{t('按「開始瀏覽器直播」，允許相機與麥克風就上線了。')}</li></ol></article>
    </section>
    <div id="account">{account}</div>
    <footer><span>GROUP 09 / CLOUD-BASED LIVE STREAMING PLATFORM</span><span>{t('王昱程 × 曹少懷 · 電子工程總整課程 · NTUST')}</span></footer>
  </main>;
}
