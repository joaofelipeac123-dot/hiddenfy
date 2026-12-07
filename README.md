# Hiddenfy — Vínculo Vitrine → Checkout

Painel privado (pt-BR) que liga uma loja Shopify **Vitrine** a uma loja Shopify **Checkout**:
sincroniza o catálogo das duas, casa as variantes (automático + manual), publica um
mapeamento JSON público e instala na vitrine um script que redireciona o cliente, no momento
da compra, para o carrinho/checkout da loja Checkout com os itens equivalentes.

Hospedagem: Vercel (plano Hobby) · Banco/Auth/Storage: Supabase.

**Instalar uma cópia própria do zero:** siga o [INSTALL.md](INSTALL.md) (contas, Supabase,
migrations, primeiro admin, Vercel, apps Shopify e primeira conexão).

## Como funciona

1. **Conexão** — cada conexão guarda o domínio da vitrine e o do checkout.
2. **Lojas Shopify** — cada lado é conectado com o app que o próprio lojista cria no
   [Dev Dashboard da Shopify](https://dev.shopify.com/dashboard) (Client ID + Client Secret,
   _client credentials grant_, sem OAuth/redirect). O secret fica cifrado (AES-256-GCM).
3. **Sincronizar** — baixa produtos/variantes das duas lojas pela Admin GraphQL API
   (fallback público `/products.json` quando não há loja conectada), roda o casamento
   automático (título + opções → produto de variante única → SKU) e publica o mapeamento.
4. **Variantes** — revisão dos pares; match manual tem prioridade e republica na hora.
   Preços só são comparados quando as moedas são iguais (sem conversão cambial).
5. **Script** — ao conectar a vitrine o painel instala `snippets/vinculo-redirect.liquid` e um
   `{% render %}` em `layout/theme.liquid` do tema publicado (também há a versão manual na aba
   Script). Se o lojista trocar de tema, basta clicar em **Reinstalar script**.
6. **Redirecionamento** — na vitrine, "Finalizar compra"/"Comprar agora" viram
   `https://<checkout>/cart/<variante>:<qtd>,…` preservando UTMs/fbclid/gclid/ttclid/discount.
   Qualquer item sem par ou falha de mapa cai no checkout nativo (nunca descarta itens).
7. **Confirmação de saída da Shopify (exit interstitial)** — desde out/2026 a Shopify injeta em
   toda loja o script `shopify.exit_interstitial`: navegações para domínios fora da allowlist da
   própria loja exigem um clique em "Go to site" (não pode ser desligado). Há DUAS saídas
   suportadas pelo painel, escolha por conexão:
   - **Subdomínio (recomendado)**: um subdomínio do mesmo domínio da vitrine apontado para a loja
     checkout (ex.: `checkout.minhaloja.com`) passa no check de sufixo da Shopify por conta
     própria. Requer conectar o domínio na loja checkout (Admin → Domains + DNS CNAME →
     `shops.myshopify.com`) e depois informá-lo em **Conexão → Editar domínios**.
   - **Filtro de saída (experimental, opcional)**: em Lojas Shopify → Reinstalar script, ative o
     switch "Filtro de saída". O painel instala `snippets/vinculo-exit-filter.liquid` com um
     render logo após `<html>` (antes do interceptor), filtrando o registro dos listeners dele
     para o host de checkout desta conexão (derivado do `checkout_domain`, validado no servidor —
     domínios `*.myshopify.com`/`shopify.com`/`shop.app` são recusados). Validado contra o código
     real da Shopify em Chrome (clique e navegação), mas depende do comportamento atual do
     interceptor: se a Shopify mudar, o aviso apenas volta (falha benigna). Não funciona pela
     instalação manual da aba Script (posição não garantida).

## Usuários e acesso

- Login por e-mail/senha (Supabase Auth). Sem cadastro aberto: o cadastro em `/sign-up` exige
  um **código de acesso** de uso único (7 dias) gerado pelo administrador em `/usuarios`.
- **Administrador** vê todas as conexões, gerencia usuários/papéis e códigos. Usuários comuns
  só enxergam as próprias conexões (RLS por `owner_id`).
- `/conta` permite trocar a própria senha sem e-mail. Convite/recuperação por e-mail exigem
  SMTP próprio configurado no Supabase.

## Stack

TanStack Start + React 19 · TanStack Query · Tailwind v4 + shadcn/Radix · Supabase
(Auth, Postgres, Storage) · Vitest/Testing Library · Vite/Nitro → Vercel.

## Desenvolvimento local

```sh
npm install
cp .env.example .env   # preencha (ver abaixo)
npm run dev            # http://localhost:8080
```

Scripts: `npm test` · `npm run lint` · `npx tsc --noEmit` · `npm run build`.

### Variáveis de ambiente (`.env`, nunca versionado)

| Variável                                             | Uso                                                                         |
| ---------------------------------------------------- | --------------------------------------------------------------------------- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`           | servidor (auth middleware)                                                  |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | cliente (embutidas no build)                                                |
| `SUPABASE_SERVICE_ROLE_KEY`                          | servidor; acesso a `shopify_stores`, `profiles`, `signup_codes`, Auth admin |
| `SHOPIFY_ENCRYPTION_KEY`                             | AES-256-GCM dos tokens/secrets Shopify (`openssl rand -base64 32`)          |
| `APP_URL`                                            | origem pública (links de convite/recuperação); em dev pode ficar vazio      |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`         | só para o modo OAuth legado (app único); opcionais                          |

## Banco de dados

As migrations ficam em `drizzle/migrations/` e são aplicadas **manualmente** no SQL Editor do
Supabase, em ordem: `0000` … `0010`. Resumo:

- `0000` connections/variants/matches · `0002` bucket público `mappings`
- `0003` `shopify_stores` (tokens cifrados) · `0004` moedas · `0005` `oauth_states`
- `0006` credenciais do lojista + estado do script no tema
- `0007` `profiles` (admin/user), `connections.owner_id`, RLS por dono
- `0008` `signup_codes` · `0009` escrita no bucket `mappings` só pelo dono da conexão
- `0010` `connections.exit_filter` (preferência do filtro de saída)

Após a `0007`, o usuário mais antigo do Auth vira administrador. Num banco **novo** (sem
usuários) ninguém vira admin: crie o primeiro usuário pelo Supabase e promova-o via SQL
(ver [INSTALL.md](INSTALL.md), passo 5).

## Shopify — app por loja

No Dev Dashboard, **na organização dona da loja**: Create app → Versions → Release →
Access → Select scopes → App URL `https://shopify.dev/apps/default-app-home` (obrigatório,
não usado) → Release → Home → Install app → Settings (Client ID / Client secret).

| Loja     | Escopos                                        |
| -------- | ---------------------------------------------- |
| Vitrine  | `read_products`, `read_themes`, `write_themes` |
| Checkout | `read_products`                                |

## Deploy (Vercel)

O build detecta a Vercel (`VERCEL=1`) e gera o formato dela; fora dela, o alvo padrão
continua sendo Cloudflare. O plano grátis do Cloudflare Workers foi abandonado porque o
**Sincronizar** passa do limite de CPU por requisição.

```sh
npx vercel login                 # uma vez
npx vercel deploy --prod         # publica em https://<seu-projeto>.vercel.app
npx vercel env ls                # nomes das variáveis (valores ficam ocultos)
```

Variáveis em produção: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`SHOPIFY_ENCRYPTION_KEY`, `APP_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
`VITE_SUPABASE_PROJECT_ID` (as `VITE_*` entram no build; após mudá-las, publique de novo).

No Supabase → Authentication → URL Configuration: Site URL = `APP_URL` e Redirect URLs com
`<APP_URL>/**` (e `http://localhost:8080/**` para dev).

## Estrutura

```
src/routes/            páginas (auth, sign-up, _authenticated/{conexoes,usuarios,conta})
src/components/        ShopifyStoresPanel, ShopifyCredentialsDialog, AppHeader, ui/
src/lib/shop.*         sync, auto-match, publicação (server) + server functions
src/lib/shopify/       crypto, oauth (legado), credentials, sync GraphQL, theme-script
src/lib/script-template.ts  script de redirecionamento instalado na vitrine
src/lib/users.*        papéis, códigos de acesso e funções de admin
drizzle/migrations/    SQL das migrations
```

## Segurança

Tokens e Client Secrets da Shopify são cifrados em repouso; `shopify_stores`, `oauth_states`
e `signup_codes` não têm policies para `authenticated` (só service role, no servidor). As
funções que usam service role confirmam antes, via RLS, que o usuário enxerga a conexão.

---

Projeto iniciado a partir de um template Lovable; hoje é desenvolvido e hospedado de forma
independente (GitHub + Vercel + Supabase).
