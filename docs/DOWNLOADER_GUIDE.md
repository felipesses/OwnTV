# Guia de Instalação Gratuita via Downloader (Android TV / Google TV / Fire TV)

O **NexusTV** distribui os APKs assinados diretamente pelo **GitHub Releases** com URLs permanentes que sempre apontam para a versão mais recente — sem custo algum e sem precisar publicar em lojas pagas.

## Links Permanentes dos APKs

- **Android TV / Google TV / Fire TV (ARM — `arm64-v8a` + `armeabi-v7a`):**
  `https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV.apk`
- **Android Celular & Tablet (ARM — `arm64-v8a` + `armeabi-v7a`):**
  `https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV-Mobile.apk`
- **EPG Brasil Integrado (XMLTV compactado em GZIP, atualizado 2x/dia):**
  `https://github.com/felipesses/OwnTV/releases/download/epg-latest/epg-br.xml.gz`

---

## Como gerar seu código numérico grátis no Downloader (uma única vez)

1. Abra no navegador do celular ou computador o encurtador oficial gratuito do **Downloader by AFTVnews**:
   https://go.aftvnews.com
2. Cole exatamente o link permanente do APK de Android TV:
   ```text
   https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV.apk
   ```
3. Clique em **Shorten URL**. O site exibirá imediatamente um **código numérico gratuito** (de 5 a 7 dígitos).
4. **Esse código nunca expira e não precisa ser trocado**: sempre que você publicar uma nova tag (`v1.0.1`, `v1.1.0`, etc.) no GitHub Releases, o mesmo código passará a baixar automaticamente a versão nova!

---

## Como instalar na Android TV / Fire TV usando o código

1. Instale o aplicativo **Downloader (by AFTVnews)** na loja da sua TV (Google Play Store na Android TV / Google TV ou Amazon Appstore no Fire TV).
2. No **Fire TV / Google TV**, habilite *Instalar apps desconhecidos* para o **Downloader** (Configurações → Meu Fire TV / Apps → Opções do desenvolvedor → Instalar apps desconhecidos).
3. Abra o **Downloader**, digite o seu **código numérico** no campo de URL e clique em **Go**.
4. Aguarde o download do `NexusTV.apk`, confirme **Instalar** e abra o **NexusTV** (já 100% em Português Brasileiro).
5. Em **Configurações → Fontes de EPG**, a fonte **"EPG Brasil Completo (5 dias · GZIP)"** já estará pré-cadastrada — basta clicar em **Sincronizar** para baixar a grade brasileira completa.

---

## Configurando a assinatura automática no GitHub Actions

Para que futuras releases criadas por tag (`git tag v1.0.1 && git push --tags`) sejam assinadas com a mesma chave e atualizem automaticamente via OTA dentro do app, cadastre estes 4 *Repository Secrets* em **Settings → Secrets and variables → Actions** no seu repositório:

- `KEYSTORE_BASE64`: arquivo `nexustv-release.jks` convertido em Base64 (`base64 -w0 nexustv-release.jks`)
- `KEYSTORE_PASSWORD`: senha da keystore
- `KEY_ALIAS`: `nexustv`
- `KEY_PASSWORD`: senha da chave
