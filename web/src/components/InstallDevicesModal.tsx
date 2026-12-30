import React, { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Laptop, Smartphone, Tv, X } from 'lucide-react';

interface InstallDevicesModalProps {
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onClose: () => void;
}

const TV_DIRECT_URL = 'https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV.apk';
const MOBILE_DIRECT_URL = 'https://github.com/felipesses/OwnTV/releases/latest/download/NexusTV-Mobile.apk';

export const InstallDevicesModal: React.FC<InstallDevicesModalProps> = ({
  canInstallPwa,
  onInstallPwa,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const copyTvUrl = async () => {
    try {
      await navigator.clipboard.writeText(TV_DIRECT_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="stage-glass max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#FFF6EE]">
              Instalar o NexusTV nos seus dispositivos
            </h2>
            <p className="text-xs text-white/60">
              100% em Português Brasileiro, gratuito e com Guia EPG Brasil integrado.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {/* Android TV / Fire TV */}
          <div className="stage-card flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="flex items-center gap-2 text-amber-400">
                <Tv className="h-5 w-5" />
                <h3 className="font-display text-sm font-bold text-white">Android TV / Google TV / Fire TV</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-white/70">
                Interface otimizada para controle remoto D-pad com reprodutores duplos (ExoPlayer + mpv) e atualização automática.
              </p>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <a
                href="/download/tv.apk"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-black hover:bg-amber-400"
              >
                <Download className="h-4 w-4" />
                Baixar NexusTV.apk (TV)
              </a>
              <button
                onClick={copyTvUrl}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:text-white"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Link permanente copiado!' : 'Copiar link para Downloader'}
              </button>
            </div>
          </div>

          {/* Android Celular / Tablet */}
          <div className="stage-card flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="flex items-center gap-2 text-sky-400">
                <Smartphone className="h-5 w-5" />
                <h3 className="font-display text-sm font-bold text-white">Android Celular &amp; Tablet</h3>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-white/70">
                App nativo feito para toque, com Picture-in-Picture, Google Cast, modo segundo plano e pareamento por QR Code com a TV.
              </p>
            </div>
            <div className="mt-4 flex flex-col gap-2">
              <a
                href="/download/mobile.apk"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-black hover:bg-sky-400"
              >
                <Download className="h-4 w-4" />
                Baixar NexusTV-Mobile.apk
              </a>
              <a
                href={MOBILE_DIRECT_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Abrir página de Releases
              </a>
            </div>
          </div>
        </div>

        {/* Guia Downloader Grátis */}
        <div className="mt-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 p-4">
          <h3 className="font-display text-sm font-bold text-amber-200">
            Como instalar grátis pelo Downloader na Android TV / Fire TV
          </h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-white/80">
            <li>
              Acesse{' '}
              <a
                href="https://go.aftvnews.com"
                target="_blank"
                rel="noreferrer"
                className="font-bold text-amber-300 underline"
              >
                go.aftvnews.com
              </a>{' '}
              (serviço oficial e 100% gratuito) e cole o link permanente do APK de TV:{' '}
              <code className="break-all rounded bg-black/50 px-1.5 py-0.5 text-[11px] text-amber-200">
                {TV_DIRECT_URL}
              </code>
            </li>
            <li>
              O site gera na hora um <strong>código numérico permanente</strong> (5 a 7 dígitos). Como o link usa{' '}
              <code className="rounded bg-black/50 px-1">/releases/latest/download/</code>, o mesmo código sempre baixa a versão mais recente!
            </li>
            <li>
              Na TV, abra o app <strong>Downloader (by AFTVnews)</strong>, digite esse código e clique em <strong>Instalar</strong>.
            </li>
          </ol>
        </div>

        {/* Web PWA */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/5 p-4">
          <div className="flex items-start gap-3">
            <Laptop className="mt-0.5 h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-white">Instalar como App Web (PWA)</h3>
              <p className="text-xs text-white/65">
                {canInstallPwa
                  ? 'Seu navegador suporta instalação direta com ícone na área de trabalho ou tela inicial.'
                  : 'No Chrome/Edge use "Instalar aplicativo" na barra de endereço; no iPhone/Safari toque em Compartilhar → Adicionar à Tela de Início.'}
              </p>
            </div>
          </div>
          {canInstallPwa && (
            <button
              onClick={onInstallPwa}
              className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-black hover:bg-emerald-400"
            >
              Instalar PWA agora
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
