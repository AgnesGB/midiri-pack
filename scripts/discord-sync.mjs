// Roda no GitHub Actions a cada ~10 min (ver .github/workflows/discord.yml).
// Lê os canais do Discord configurados e gera o discord.json que o launcher mostra.
//
// - Cada mensagem dos canais de notícias vira uma crônica (editou ou apagou no Discord? reflete aqui).
// - Todo link de TikTok/YouTube que aparecer em qualquer canal configurado vai para os Arautos.
// - Imagens são copiadas para images/ no repositório (link do Discord expira em ~24h).

import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.DISCORD_TOKEN;
const REPO = process.env.GITHUB_REPOSITORY; // "usuario/midiri-pack", o Actions preenche
const BRANCH = process.env.GITHUB_REF_NAME || 'main';

async function discord(route) {
  const res = await fetch(`https://discord.com/api/v10${route}`, {
    headers: { Authorization: `Bot ${TOKEN}`, 'User-Agent': 'DiscordBot (midiri-pack, 1.0)' },
  });
  if (!res.ok) throw new Error(`Discord ${route}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

// Converte o texto do Discord em texto simples legível
// channelNames: { id: 'nome' } para trocar <#id> por #nome
export function cleanText(msg, channelNames = {}) {
  let t = (msg.content || '').replace(/<#(\d+)>/g, (_, id) => (channelNames[id] ? `#${channelNames[id]}` : '#canal'));
  for (const u of msg.mentions || []) {
    const name = `@${u.global_name || u.username}`;
    t = t.replaceAll(`<@${u.id}>`, name).replaceAll(`<@!${u.id}>`, name);
  }
  return t
    .replace(/<a?:(\w+):\d+>/g, '')                   // emoji personalizado do servidor
    .replace(/<@&\d+>|@everyone|@here/g, '')           // cargo, pings em massa
    .replace(/<t:(\d+)(?::\w)?>/g, (_, s) =>            // <t:123:F> → data
      new Date(s * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }))
    .replace(/^\s{0,3}(#{1,3}|>{1,3}|-#)\s+/gm, '')    // títulos, citações e subtexto do markdown
    .replace(/\*\*|__|~~|\|\||`{1,3}/g, '')             // negrito, sublinhado, riscado, spoiler, código
    .replace(/(^|\s)[*_](\S[^*_\n]*?)[*_](?=\s|$)/g, '$1$2') // itálico
    .split('\n').map((l) => l.replace(/\s{2,}/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SOCIAL_RE = /https?:\/\/(?:www\.|vm\.|vt\.|m\.)?(?:tiktok\.com\/[^\s>)]+|youtube\.com\/(?:watch\?v=|shorts\/)[\w-]+|youtu\.be\/[\w-]+)/gi;

export function socialLinks(msg) {
  const urls = new Set((msg.content || '').match(SOCIAL_RE) || []);
  const isSocial = new RegExp(SOCIAL_RE.source, 'i'); // sem /g: .test() não guarda estado
  for (const e of msg.embeds || []) if (e.url && isSocial.test(e.url)) urls.add(e.url);
  return [...urls].map((url) => ({ url: url.replace(/[.,!?]+$/, ''), date: msg.timestamp }));
}

async function saveImage(msg, att, i) {
  const ext = (path.extname(att.filename) || '.png').toLowerCase();
  const rel = `images/${msg.id}-${i}${ext}`;
  if (!fs.existsSync(rel)) {
    const res = await fetch(att.url);
    if (!res.ok) return null;
    fs.mkdirSync('images', { recursive: true });
    fs.writeFileSync(rel, Buffer.from(await res.arrayBuffer()));
  }
  return `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${rel}`;
}

export async function toPost(msg, channelName, imageSaver = saveImage, channelNames = {}) {
  const text = cleanText(msg, channelNames);
  const images = [];
  const atts = (msg.attachments || []).filter((a) => (a.content_type || '').startsWith('image/'));
  for (const [i, a] of atts.entries()) {
    const url = await imageSaver(msg, a, i);
    if (url) images.push(url);
  }
  // Mensagem que é só link (ou figurinha) não vira crônica: o link já vai pros Arautos
  if (!text.replace(SOCIAL_RE, '').trim() && !images.length) return null;

  const lines = text.split('\n');
  const title = (lines.shift() || '').trim();
  return {
    id: `discord-${msg.id}`,
    title: title.length > 120 ? title.slice(0, 117) + '…' : title,
    body: lines.join('\n').trim(),
    date: msg.timestamp,
    author: msg.member?.nick || msg.author?.global_name || msg.author?.username || '',
    tag: channelName,
    images,
    source: 'discord',
  };
}

async function main() {
  if (!TOKEN) { console.log('Discord ainda não configurado (falta o segredo DISCORD_TOKEN). Pulando.'); return; }
  const cfg = JSON.parse(fs.readFileSync('discord.config.json', 'utf8'));
  const posts = [];
  const social = [];
  const usedImages = new Set();
  const channelNames = {};
  const nameOf = async (id) => {
    if (!(id in channelNames)) channelNames[id] = (await discord(`/channels/${id}`).catch(() => null))?.name || '';
  };

  for (const ch of cfg.channels) {
    const messages = await discord(`/channels/${ch.id}/messages?limit=${cfg.limit || 30}`);
    for (const msg of messages) {
      social.push(...socialLinks(msg));
      for (const [, id] of (msg.content || '').matchAll(/<#(\d+)>/g)) await nameOf(id);
      if (ch.type !== 'news') continue;
      const post = await toPost(msg, ch.tag, saveImage, channelNames);
      if (!post) continue;
      post.images.forEach((u) => usedImages.add(u.split('/').pop()));
      posts.push(post);
    }
  }

  // Remove imagens de mensagens que saíram (apagadas ou antigas demais)
  if (fs.existsSync('images')) {
    for (const f of fs.readdirSync('images')) if (!usedImages.has(f)) fs.rmSync(path.join('images', f));
  }

  const seen = new Set();
  const out = {
    posts: posts.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)),
    social: social
      .filter((s) => !seen.has(s.url) && seen.add(s.url))
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)),
  };
  fs.writeFileSync('discord.json', JSON.stringify(out, null, 2) + '\n');
  console.log(`${out.posts.length} crônicas, ${out.social.length} links de redes.`);
}

if (process.argv[1]?.endsWith('discord-sync.mjs')) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
