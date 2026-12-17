// Roda no GitHub Actions junto com o do Discord. Busca os vídeos mais recentes da conta
// autorizada (Display API oficial do TikTok, escopo video.list) e gera o tiktok.json.
//
// Tokens: o acesso dura 24h e é renovado aqui sozinho com o refresh token.
// Os dois ficam criptografados em tiktok.token.enc (ver vault.mjs).

import fs from 'node:fs';
import { open, seal } from './vault.mjs';

const { TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_VAULT_KEY, GITHUB_REPOSITORY, GITHUB_REF_NAME } = process.env;
const TOKEN_FILE = 'tiktok.token.enc';
const COVERS = 'covers';

async function refresh(tokens) {
  const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: TIKTOK_CLIENT_KEY,
      client_secret: TIKTOK_CLIENT_SECRET,
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
    }),
  });
  const j = await res.json();
  if (!j.access_token) throw new Error(`TikTok recusou a renovação: ${JSON.stringify(j)}. Rode o tiktok-auth de novo.`);
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token || tokens.refresh_token, // o TikTok pode trocar o refresh token
    expires_at: Date.now() + j.expires_in * 1000,
    refresh_expires_at: Date.now() + (j.refresh_expires_in || 0) * 1000,
  };
}

async function listVideos(accessToken) {
  const fields = 'id,title,video_description,create_time,cover_image_url,share_url';
  const res = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${fields}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_count: 10 }),
  });
  const j = await res.json();
  if (j.error && j.error.code !== 'ok') throw new Error(`TikTok video/list: ${JSON.stringify(j.error)}`);
  return j.data?.videos || [];
}

// A capa vem com link temporário: copia para o repositório uma vez
async function saveCover(video) {
  const rel = `${COVERS}/${video.id}.jpg`;
  if (!fs.existsSync(rel) && video.cover_image_url) {
    const res = await fetch(video.cover_image_url);
    if (!res.ok) return undefined;
    fs.mkdirSync(COVERS, { recursive: true });
    fs.writeFileSync(rel, Buffer.from(await res.arrayBuffer()));
  }
  return fs.existsSync(rel) ? `https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/${GITHUB_REF_NAME || 'main'}/${rel}` : undefined;
}

async function main() {
  if (!TIKTOK_CLIENT_KEY || !TIKTOK_VAULT_KEY || !fs.existsSync(TOKEN_FILE)) {
    console.log('TikTok ainda não configurado (rode tools/tiktok-auth.js). Pulando.');
    return;
  }
  let tokens = open(fs.readFileSync(TOKEN_FILE, 'utf8'), TIKTOK_VAULT_KEY);

  // Renova só quando falta menos de 1h: assim o arquivo criptografado muda ~1x por dia
  if (Date.now() > tokens.expires_at - 60 * 60 * 1000) {
    tokens = await refresh(tokens);
    fs.writeFileSync(TOKEN_FILE, seal(tokens, TIKTOK_VAULT_KEY));
    console.log('Token do TikTok renovado.');
  }

  const videos = await listVideos(tokens.access_token);
  const items = [];
  for (const v of videos) {
    items.push({
      platform: 'tiktok',
      url: v.share_url,
      title: (v.title || v.video_description || 'Vídeo no TikTok').trim(),
      thumbnail: await saveCover(v),
      date: new Date(v.create_time * 1000).toISOString(),
    });
  }

  // Apaga capas de vídeos que saíram da lista
  const keep = new Set(videos.map((v) => `${v.id}.jpg`));
  if (fs.existsSync(COVERS)) for (const f of fs.readdirSync(COVERS)) if (!keep.has(f)) fs.rmSync(`${COVERS}/${f}`);

  fs.writeFileSync('tiktok.json', JSON.stringify(items, null, 2) + '\n');
  console.log(`${items.length} vídeos do TikTok.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
