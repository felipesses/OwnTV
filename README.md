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

## 🛠️ Compilação Local

### Android TV & Android Mobile

```bash
# Testes unitários (TV + Mobile)
./gradlew :app:testStandardDebugUnitTest :app-mobile:testStandardDebugUnitTest

# Build dos APKs ARM (arm64-v8a + armeabi-v7a)
./gradlew :app:assembleStandardRelease :app-mobile:assembleStandardRelease
```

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

O **NexusTV** é estritamente um **reprodutor de mídia (*player-only*)**. Ele não inclui canais, listas de reprodução, assinaturas ou conteúdo protegido por direitos autorais. Cada usuário é responsável pelas fontes Xtream Codes ou M3U que adiciona.

- Base Android TV, Mobile e Engine Core: [ahXN00/OwnTV](https://github.com/ahXN00/OwnTV), [ahXN00/OwnTV_Mobile](https://github.com/ahXN00/OwnTV_Mobile) e [ahXN00/OwnTV_Core](https://github.com/ahXN00/OwnTV_Core).
- Scrapers de EPG Brasileiro: [marcoshimselfxd/EPG-Scrapper-BR](https://github.com/marcoshimselfxd/EPG-Scrapper-BR).

## 📄 Licença

Distribuído sob a licença **GNU General Public License v3.0 (GPLv3)** — consulte o arquivo [LICENSE](LICENSE).
