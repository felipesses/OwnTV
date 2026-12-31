# NexusTV — Player IPTV Multi-Plataforma & Guia EPG Brasil

O **NexusTV** é um fork multi-plataforma em **Português Brasileiro (`pt-BR`)** baseado no [OwnTV](https://github.com/ahXN00/OwnTV), [OwnTV Mobile](https://github.com/ahXN00/OwnTV_Mobile) e [OwnTV Core](https://github.com/ahXN00/OwnTV_Core), com integração nativa do [EPG-Scrapper-BR](https://github.com/marcoshimselfxd/EPG-Scrapper-BR).

Funciona em **3 plataformas** com sincronização e guia brasileiro de 5 dias:

- 📺 **Android TV / Google TV / Fire TV (`:app`)** — interface nativa para controle remoto D-pad com reprodutores duplos (`libmpv` + Media3/ExoPlayer), atualizador OTA próprio e instalação gratuita pelo **Downloader**.
- 📱 **Android Celular & Tablet (`:app-mobile`)** — interface nativa para toque em Material 3 com Picture-in-Picture, Google Cast, reprodução em segundo plano e pareamento por QR Code com a TV.
- 🌐 **Web App Instalável / PWA (`web/`)** — executável no navegador (PC, Mac, iPhone, Android e Smart TVs com navegador) com player multi-engine (`hls.js` + `mpegts.js` + HTML5), proxy anti-CORS/HTTP, cache IndexedDB e sincronização de perfis, fontes, favoritos e histórico na nuvem.

---

## 📥 Instalação Rápida (Grátis)

### 1. Android TV / Google TV / Fire TV (via Downloader)

Link permanente da última versão assinada:

```text
https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV.apk
```

- Consulte o guia completo passo a passo em [docs/DOWNLOADER_GUIDE.md](docs/DOWNLOADER_GUIDE.md) para gerar gratuitamente o seu **código numérico permanente** no `https://go.aftvnews.com` e instalar em qualquer Android TV ou Fire TV pelo app **Downloader (by AFTVnews)**.

### 2. Android Celular & Tablet

Baixe e instale o APK assinado diretamente pela última Release:

```text
https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV-Mobile.apk
```

### 3. Guia EPG Brasil Integrado (Atualizado 2x/dia)

- Os apps de TV e Celular já vêm pré-configurados com o feed **EPG Brasil Completo (5 dias · GZIP)** (~2,5 MB compactado, ~88% menor que o XML bruto) gerado a partir dos scrapers do `EPG-Scrapper-BR` em `tools/epg-br/`:
  ```text
  https://github.com/felipesses/OwnTV/releases/download/epg-latest/epg-br.xml.gz
  ```
- Basta abrir **Configurações → Fontes de EPG** e clicar em **Sincronizar** (ou usar o botão **Atualizar EPG Brasil** no Web PWA).

---

### 🧩 Add-ons compatíveis com o protocolo Stremio

- **Web:** abra **Add-ons** no menu principal, ou **Mais → Fontes / Add-ons**. Cole a URL HTTPS do arquivo `manifest.json`, confirme que você confia na fonte e instale. Abra um catálogo de filmes ou séries, escolha um título/episódio e uma opção de reprodução direta.
- **Android TV:** abra **Configurações → Fontes e guia → Playlists → Add-ons**. Cole o manifesto HTTPS e selecione seu catálogo e reprodução com o controle remoto.
- As fontes adicionadas ficam no dispositivo e separadas por perfil. URLs de configuração não são sincronizadas com a nuvem pelo recurso de add-ons.
- Só são compatíveis opções diretas HTTP(S) que o player já consiga abrir. Torrents, caminhos locais e fontes que exigem integração especial de navegador, credenciais ou cabeçalhos não são suportados nesta versão. O Web também depende de CORS, HTTPS e codecs aceitos pelo navegador. Manifests que precisam de configuração devem ser previamente configurados por seu provedor.
- Nenhum add-on ou serviço de mídia acompanha o NexusTV. Adicione apenas fontes de confiança e reproduza conteúdos aos quais tenha acesso autorizado.

## 🛠️ Compilação Local

### Android TV & Android Mobile

Os builds de estabilidade usam o código-fonte do OwnTV_Core fixado em [gradle/owntv-core-revision.txt](gradle/owntv-core-revision.txt), incluindo as correções recentes de reconexão e reprodução 4K ainda não publicadas no Maven. Para reproduzir o CI localmente, use um diretório novo para o checkout do Core (o script não sobrescreve arquivos existentes):

```bash
bash tools/checkout-core.sh ../OwnTV_Core-pinned
CORE_PATH="$(cd ../OwnTV_Core-pinned && pwd)"

# Testes unitários (TV + Mobile)
./gradlew -Powntv.corePath="$CORE_PATH" :app:testStandardDebugUnitTest :app-mobile:testStandardDebugUnitTest

# Testes do motor de reprodução
./gradlew -p "$CORE_PATH" :player-core:testDebugUnitTest

# Build dos APKs ARM (arm64-v8a + armeabi-v7a)
./gradlew -Powntv.corePath="$CORE_PATH" :app:assembleStandardRelease :app-mobile:assembleStandardRelease
```

Sem `owntv.corePath`, o Gradle mantém o artefato Maven 1.0.73 declarado no catálogo; ele não contém necessariamente as correções do checkout fixado. Atualize a revisão somente após validar a compatibilidade, testes e migrações.

### Web PWA & Proxy IPTV (`web/`)

```bash
cd web
npm install
npm run build
npm test
npm start
```

### Pipeline EPG Brasil (`tools/epg-br/`)

```bash
python3 tools/epg-br/mesclador.py --from-upstream --out dist/epg-br.xml.gz --ufc-out dist/epg-ufc.xml.gz
```

---

## ⚖️ Aviso Legal e Créditos

O **NexusTV** é estritamente um **reprodutor de mídia (*player-only*)**. Ele não inclui canais, listas de reprodução, assinaturas ou conteúdo protegido por direitos autorais. Cada usuário é responsável pelas fontes Xtream Codes, M3U ou add-ons que adiciona.

- Base Android TV, Mobile e Engine Core: [ahXN00/OwnTV](https://github.com/ahXN00/OwnTV), [ahXN00/OwnTV_Mobile](https://github.com/ahXN00/OwnTV_Mobile) e [ahXN00/OwnTV_Core](https://github.com/ahXN00/OwnTV_Core).
- Scrapers de EPG Brasileiro: [marcoshimselfxd/EPG-Scrapper-BR](https://github.com/marcoshimselfxd/EPG-Scrapper-BR).

## 📄 Licença

Distribuído sob a licença **GNU General Public License v3.0 (GPLv3)** — consulte o arquivo [LICENSE](LICENSE).
