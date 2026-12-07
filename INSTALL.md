# Instalação do zero — guia para a pessoa e para a IA que vai ajudá-la

Este guia monta **um painel Hiddenfy próprio e independente**: seu próprio banco (Supabase),
sua própria hospedagem (Vercel) e suas próprias lojas Shopify. Nada é compartilhado com a
instalação original — nenhuma chave, banco ou URL dela é usada aqui.

> **Para a IA que estiver lendo isto:** conduza a pessoa por estes passos **na ordem**, um de
> cada vez, confirmando que cada um terminou antes de seguir. Tudo que acontece em painéis web
> (Supabase, Vercel, Shopify) só a pessoa consegue fazer: diga exatamente onde clicar e o que
> copiar. Comandos locais (`npm`, `git`, editar `.env`) você pode rodar. Regras:
>
> - **Nunca** faça commit do `.env` nem cole chaves em arquivos versionados, issues ou PRs.
> - A `SUPABASE_SERVICE_ROLE_KEY` e a `SHOPIFY_ENCRYPTION_KEY` são segredos de servidor: só no
>   `.env` local e nas variáveis de ambiente da Vercel.
> - Ao terminar cada passo, use a seção **Verificação** dele antes de avançar.
> - Se algo falhar, consulte **Problemas comuns** no fim deste arquivo antes de alterar código.

---

## 0. Contas e o que ter em mãos

| Conta / item                                                                                            | Para quê                                                                          | Custo             |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------- |
| **GitHub**                                                                                              | guardar a sua cópia do código (repositório privado)                               | grátis            |
| **Supabase** (supabase.com)                                                                             | banco de dados, login e armazenamento do mapeamento                               | plano Free basta  |
| **Vercel** (vercel.com)                                                                                 | hospedar o painel na internet                                                     | plano Hobby basta |
| **Duas lojas Shopify**                                                                                  | a **Vitrine** (onde o cliente navega) e a **Checkout** (onde ele paga)            | —                 |
| Acesso ao **Dev Dashboard da Shopify** (dev.shopify.com/dashboard) **da organização dona de cada loja** | criar um app por loja e obter Client ID + Client Secret                           | grátis            |
| _(opcional)_ acesso ao DNS do domínio da vitrine                                                        | criar `checkout.seudominio.com` (evita o aviso de saída da Shopify — ver passo 8) | —                 |

No computador: **Node.js 20 ou mais novo** (testado com Node 24), **npm** e **git**.
Verificação: `node -v` e `npm -v` respondem com versões.

---

## 1. Pegar o código

Use uma **cópia sua** do código, num repositório **seu** (privado). Não trabalhe no
repositório de quem te mandou — deploys e mudanças devem ir só para o seu.

```sh
git clone <url-ou-pasta-que-você-recebeu> hiddenfy
cd hiddenfy
git remote remove origin             # desliga do repositório original
# crie um repositório PRIVADO vazio no seu GitHub e então:
git remote add origin https://github.com/<seu-usuario>/<seu-repo>.git
git push -u origin main
npm install
```

O arquivo `AGENTS.md` fala de uma integração com o Lovable que **não se aplica** à sua cópia;
pode ignorar. O `supabase/config.toml` também guarda um ID antigo que não é usado pelo app.

Verificação: `npm test` passa.

---

## 2. Criar o projeto no Supabase

1. Em supabase.com → **New project**. Escolha nome, senha do banco (guarde) e a região mais
   próxima dos seus clientes. Espere terminar de criar.
2. **Project Settings → API Keys**. Anote:
   - **Project URL** (`https://<id>.supabase.co`) — também aparece em _Project Settings → Data API_.
   - **Publishable key** (`sb_publishable_...`). Se o projeto só mostrar as chaves antigas,
     a `anon` também funciona.
   - **Secret key** (`sb_secret_...`; ou a antiga `service_role`). **Secreta** — dá acesso total ao banco.
   - O **Project ID** é o `<id>` da URL.
3. **SQL Editor → New query**. Rode as migrations de `drizzle/migrations/` **uma por vez, em
   ordem**, colando o conteúdo de cada arquivo e clicando em **Run**:

   `0000_init_schema.sql` → `0001` → `0002` → `0003` → `0004` → `0005` → `0006` → `0007` →
   `0008` → `0009` → `0010_connection_exit_filter.sql`

   Cada uma deve terminar com "Success". Se uma falhar, **pare** e resolva antes da próxima.

4. **Authentication → Sign In / Providers → Email**: deixe o login por e-mail ligado.
   Recomendado: **desligue "Allow new users to sign up"**. O painel cria contas pelo servidor
   (com código de convite), então o cadastro público direto no Supabase não é necessário e,
   ligado, deixaria qualquer pessoa criar conta sem convite.

Verificação:

- _Table Editor_ mostra as tabelas `connections`, `variants`, `matches`, `shopify_stores`,
  `oauth_states`, `profiles`, `signup_codes`.
- _Storage_ mostra o bucket **`mappings`** marcado como público.

---

## 3. Gerar a chave de criptografia

Os tokens e Client Secrets das lojas Shopify são guardados cifrados com uma chave sua:

```sh
openssl rand -base64 32
```

Guarde o resultado num gerenciador de senhas. **Não perca e não troque depois**: com outra
chave, todas as lojas conectadas precisam ser reconectadas.

---

## 4. Rodar localmente

```sh
cp .env.example .env
```

Preencha o `.env`:

| Variável                                     | Valor                                                         |
| -------------------------------------------- | ------------------------------------------------------------- |
| `SUPABASE_URL`                               | Project URL do passo 2                                        |
| `SUPABASE_PUBLISHABLE_KEY`                   | Publishable key                                               |
| `SUPABASE_SERVICE_ROLE_KEY`                  | Secret key (**segredo**)                                      |
| `SUPABASE_PROJECT_ID`                        | o `<id>` do projeto                                           |
| `VITE_SUPABASE_URL`                          | mesmo valor de `SUPABASE_URL`                                 |
| `VITE_SUPABASE_PUBLISHABLE_KEY`              | mesmo valor de `SUPABASE_PUBLISHABLE_KEY`                     |
| `VITE_SUPABASE_PROJECT_ID`                   | mesmo valor de `SUPABASE_PROJECT_ID`                          |
| `SHOPIFY_ENCRYPTION_KEY`                     | chave do passo 3 (**segredo**)                                |
| `APP_URL`                                    | em dev pode ficar vazio; em produção, a URL pública (passo 6) |
| `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET` | **deixe vazios** (modo antigo, não usado)                     |

```sh
npm run dev    # abre em http://localhost:8080
```

Verificação: a página de login abre sem erro de "Missing Supabase environment variable".

---

## 5. Criar o primeiro usuário (administrador)

O cadastro pelo site exige um **código de convite** gerado por um administrador — e num banco
novo ainda não existe nenhum. Então o primeiro usuário é criado pelo Supabase:

1. Supabase → **Authentication → Users → Add user → Create new user**. Informe e-mail e senha e
   marque **Auto Confirm User**.
2. **SQL Editor**, troque o e-mail e rode:

   ```sql
   UPDATE public.profiles SET role = 'admin' WHERE email = 'seu-email@exemplo.com';
   SELECT email, role FROM public.profiles;
   ```

   O resultado deve mostrar o seu e-mail com `admin`.

3. Entre no painel (`/auth`) com esse e-mail e senha.

Outras pessoas: em **Usuários** (`/usuarios`) o admin gera um código de acesso (uso único,
vale 7 dias) e a pessoa se cadastra em `/sign-up`.

Verificação: logado, o menu mostra **Conexões** e **Usuários**.

---

## 6. Publicar na Vercel

1. vercel.com → **Add New → Project** → importe o **seu** repositório do GitHub.
   Framework: deixe a detecção automática; não precisa mudar comando de build
   (o projeto detecta a Vercel sozinho).
2. Antes de fazer o deploy, em **Environment Variables**, cadastre para _Production_ (e
   _Preview_, se quiser) as mesmas variáveis do `.env`:
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_PROJECT_ID`,
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`,
   `SHOPIFY_ENCRYPTION_KEY`, `APP_URL`.
3. Deploy. Copie a URL final (ex.: `https://<seu-projeto>.vercel.app`), coloque-a em `APP_URL`
   na Vercel e faça **Redeploy**. Sempre que mudar uma variável `VITE_*`, faça redeploy — elas
   entram no build.
4. Supabase → **Authentication → URL Configuration**:
   - **Site URL**: a URL da Vercel.
   - **Redirect URLs**: `https://<seu-projeto>.vercel.app/**` e `http://localhost:8080/**`.

Alternativa pela linha de comando: `npx vercel login`, `npx vercel link`, `npx vercel env add <NOME>`
para cada variável e `npx vercel deploy --prod`.

Verificação: a URL da Vercel abre o login e você entra com o admin do passo 5.

---

## 7. Criar um app Shopify em cada loja

Faça isto **duas vezes**: uma na organização dona da loja **Vitrine**, outra na dona da loja
**Checkout**. No Dev Dashboard (dev.shopify.com/dashboard), dentro da organização certa:

1. **Create app** → dê um nome.
2. **Versions** → crie uma versão:
   - **App URL**: `https://shopify.dev/apps/default-app-home` (obrigatório, não é usado).
   - **Access → Scopes**:

     | Loja     | Escopos                                        |
     | -------- | ---------------------------------------------- |
     | Vitrine  | `read_products`, `read_themes`, `write_themes` |
     | Checkout | `read_products`                                |

   - **Release** a versão.
3. **Home → Install app** na loja correspondente.
4. **Settings** → copie **Client ID** e **Client secret** (o secret é segredo; ele vai só para
   o painel, que guarda cifrado).

Se depois você mudar os escopos, crie e libere uma nova versão e **reinstale** o app na loja.

---

## 8. Configurar a primeira conexão no painel

1. **Conexões → Nova conexão**: dê um nome e informe o domínio da vitrine e o da checkout
   (só o host, ex.: `minhaloja.myshopify.com` — sem `https://` nem barra).
2. Abra a conexão → **Lojas Shopify**:
   - **Vitrine → Conectar** com Client ID + Client Secret da vitrine. O painel instala sozinho
     o script de redirecionamento no tema publicado.
   - **Checkout → Conectar** com Client ID + Client Secret da checkout.
3. **Sincronizar**: baixa os produtos das duas lojas, casa as variantes automaticamente
   (mesmo título + mesmas opções, ou mesmo SKU) e publica o mapeamento.
4. Aba **Variantes**: revise os pares. Variantes sem par podem ser pareadas à mão — o par
   manual tem prioridade e é publicado na hora.

Regras que valem para o redirecionamento funcionar:

- **Todo item do carrinho precisa ter par** (inclusive brindes, proteção de envio e upsells de
  apps). Se um único item não tiver par, o cliente vai para o checkout normal da vitrine.
- O par é **por variante** (cor/tamanho). Parear só "Preto / 42" não cobre "Preto / 43".
- Na loja Checkout, os produtos usados precisam estar **Ativos** e publicados no canal
  **Loja virtual (Online Store)**. Senão o link de carrinho dá "Link no longer exists".
- O cliente paga o **preço e a moeda da loja Checkout**. Deixe preços e moeda iguais aos da
  vitrine, e pareie brindes (preço 0) com produtos de preço 0.

**Aviso de saída da Shopify:** a Shopify mostra um "Go to site" quando a vitrine manda o
cliente para outro domínio. Para evitar, conecte na loja Checkout um subdomínio do domínio da
vitrine (ex.: `checkout.seudominio.com`: Shopify Admin da checkout → **Settings → Domains** +
um registro **CNAME** `checkout` → `shops.myshopify.com` no DNS) e informe esse subdomínio em
**Editar domínios** na conexão. Há também um "Filtro de saída" experimental em
**Reinstalar script** (detalhes no README).

Verificação:

1. Na aba Variantes, **Testar link** de um par abre o carrinho da loja Checkout com o produto.
2. Na vitrine, adicione um produto pareado ao carrinho e clique em finalizar compra: deve abrir
   o checkout da loja Checkout. (O mapeamento pode levar até 1 minuto para atualizar.)

---

## Problemas comuns

| Sintoma                                                                        | Causa e solução                                                                                                                                                 |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Missing Supabase environment variable(s)"                                     | Falta variável no `.env` (local) ou na Vercel. Na Vercel, depois de adicionar, faça redeploy.                                                                   |
| Login funciona local mas não em produção / link de e-mail volta para localhost | Passo 6.4 (URL Configuration do Supabase) e `APP_URL` na Vercel.                                                                                                |
| Ninguém consegue se cadastrar                                                  | Normal num banco novo: crie o admin pelo passo 5 e gere códigos em **Usuários**.                                                                                |
| `column ... does not exist` ou `relation ... does not exist`                   | Alguma migration não foi aplicada. Rode as que faltam, em ordem (passo 2.3).                                                                                    |
| "Bucket mappings não existe"                                                   | Migration `0002` não rodou.                                                                                                                                     |
| Erro de escopo ao conectar loja                                                | Faltam escopos no app (passo 7). Ajuste, libere nova versão e reinstale o app na loja.                                                                          |
| "Missing environment variable: SHOPIFY_ENCRYPTION_KEY"                         | Passo 3/4/6. Se a chave foi trocada, reconecte as lojas.                                                                                                        |
| Testar link → "Link no longer exists"                                          | Produto da loja Checkout não está Ativo ou não está no canal Loja virtual.                                                                                      |
| Clica em finalizar compra e vai para o checkout normal                         | Algum item do carrinho não tem par. Abra o console do navegador (Cmd+Option+J): aparece `[Vinculo] item sem par mapeado: <id>` com a variante que falta parear. |
| Trocou de tema na vitrine e parou de redirecionar                              | **Lojas Shopify → Reinstalar script**.                                                                                                                          |
| Trocou a loja Checkout e o redirecionamento continua indo para a antiga        | Confira "Domínio da conexão" no card Checkout; se estiver errado, corrija em **Editar domínios** (isso republica o mapeamento).                                 |
| Sincronizar estoura tempo/CPU                                                  | Hospede na Vercel (não no plano grátis do Cloudflare Workers).                                                                                                  |

---

## Checklist final

- [ ] Repositório próprio e privado; `.env` fora do git
- [ ] Supabase criado, migrations `0000`–`0010` aplicadas, bucket `mappings` público
- [ ] Cadastro público do Supabase desligado
- [ ] `SHOPIFY_ENCRYPTION_KEY` gerada e guardada
- [ ] Primeiro usuário criado e promovido a `admin`
- [ ] Vercel com todas as variáveis, `APP_URL` correto e URL Configuration no Supabase
- [ ] Apps Shopify criados e instalados nas duas lojas com os escopos certos
- [ ] Conexão criada, lojas conectadas, sincronizada, variantes pareadas
- [ ] Teste real: carrinho na vitrine → checkout na loja Checkout
