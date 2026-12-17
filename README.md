# midiri-pack

Arquivos que o **Midiri Launcher** baixa. Não edite à mão: tudo aqui é gerado.

| Arquivo | O que é | Quem atualiza |
|---|---|---|
| `manifest.json` | lista de mods do pack (com links e hash) | `npm run publicar` no PC do admin |
| `news.json` | notícias manuais, endereço do servidor, links das redes | aba Admin do launcher |
| `discord.json` | mensagens do canal de novidades do Discord | robô (Actions), a cada ~10 min |
| `tiktok.json` | vídeos recentes do TikTok | robô (Actions), a cada ~10 min |
| `tiktok.token.enc` | acesso ao TikTok, **criptografado** | robô (renova sozinho) |
| Release `mods` | jars que não estão no Modrinth | `npm run publicar` |

Segredos (Settings → Secrets and variables → Actions): `DISCORD_TOKEN`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_VAULT_KEY`.
