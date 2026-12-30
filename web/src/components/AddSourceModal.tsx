import React, { useState } from 'react';
import { FileUp, Globe, KeyRound, Loader2, X } from 'lucide-react';
import type { SourceKind } from '../types/iptv';

interface AddSourceModalProps {
  onClose: () => void;
  onSubmitXtream: (payload: {
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    useBrasilEpg: boolean;
  }) => Promise<void>;
  onSubmitM3uUrl: (payload: {
    name: string;
    url: string;
    epgUrl: string;
    useBrasilEpg: boolean;
  }) => Promise<void>;
  onSubmitM3uFile: (payload: {
    name: string;
    fileContent: string;
    useBrasilEpg: boolean;
  }) => Promise<void>;
}

export const AddSourceModal: React.FC<AddSourceModalProps> = ({
  onClose,
  onSubmitXtream,
  onSubmitM3uUrl,
  onSubmitM3uFile,
}) => {
  const [tab, setTab] = useState<SourceKind | 'file'>('xtream');
  const [name, setName] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [epgUrl, setEpgUrl] = useState('');
  const [useBrasilEpg, setUseBrasilEpg] = useState(true);
  const [fileText, setFileText] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (!name) setName(file.name.replace(/\.(m3u8?|txt)$/i, ''));
    const txt = await file.text();
    setFileText(txt);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (tab === 'xtream') {
        if (!serverUrl.trim() || !username.trim() || !password.trim()) {
          throw new Error('Preencha endereço do servidor, usuário e senha.');
        }
        await onSubmitXtream({
          name: name.trim() || 'Minha Lista Xtream',
          serverUrl: serverUrl.trim(),
          username: username.trim(),
          password: password.trim(),
          useBrasilEpg,
        });
      } else if (tab === 'm3u') {
        if (!serverUrl.trim()) {
          throw new Error('Informe a URL da lista M3U ou M3U8.');
        }
        await onSubmitM3uUrl({
          name: name.trim() || 'Minha Lista M3U',
          url: serverUrl.trim(),
          epgUrl: epgUrl.trim(),
          useBrasilEpg,
        });
      } else {
        if (!fileText.trim()) {
          throw new Error('Selecione um arquivo .m3u ou .m3u8 do seu dispositivo.');
        }
        await onSubmitM3uFile({
          name: name.trim() || fileName || 'Lista Local',
          fileContent: fileText,
          useBrasilEpg,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao adicionar fonte.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="stage-glass w-full max-w-xl rounded-2xl p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#FFF6EE]">Adicionar Fonte IPTV</h2>
            <p className="text-xs text-white/60">
              O NexusTV é apenas um reprodutor — informe sua própria assinatura Xtream ou lista M3U.
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-black/40 p-1">
          <button
            type="button"
            onClick={() => setTab('xtream')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
              tab === 'xtream' ? 'bg-amber-500 text-black' : 'text-white/70 hover:text-white'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Xtream Codes
          </button>
          <button
            type="button"
            onClick={() => setTab('m3u')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
              tab === 'm3u' ? 'bg-amber-500 text-black' : 'text-white/70 hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            URL M3U/M3U8
          </button>
          <button
            type="button"
            onClick={() => setTab('file')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
              tab === 'file' ? 'bg-amber-500 text-black' : 'text-white/70 hover:text-white'
            }`}
          >
            <FileUp className="h-3.5 w-3.5" />
            Arquivo M3U
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-white/75">Nome da lista</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: TV da Sala"
              className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
            />
          </div>

          {tab === 'xtream' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-white/75">Servidor (Host / URL)</label>
                <input
                  type="text"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="http://servidor.exemplo.com:8080"
                  required
                  className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-white/75">Usuário</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-white/75">Senha</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                  />
                </div>
              </div>
            </>
          )}

          {tab === 'm3u' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold text-white/75">URL da lista M3U / M3U8</label>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  placeholder="https://exemplo.com/lista.m3u8"
                  required
                  className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-white/75">
                  URL de EPG adicional (opcional)
                </label>
                <input
                  type="url"
                  value={epgUrl}
                  onChange={(e) => setEpgUrl(e.target.value)}
                  placeholder="https://exemplo.com/epg.xml.gz"
                  className="w-full rounded-xl border border-white/15 bg-[#0D1018] px-3.5 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                />
              </div>
            </>
          )}

          {tab === 'file' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-white/75">
                Arquivo local (.m3u ou .m3u8)
              </label>
              <input
                type="file"
                accept=".m3u,.m3u8,text/plain"
                onChange={handleFileChange}
                className="w-full rounded-xl border border-dashed border-white/20 bg-[#0D1018] p-4 text-xs text-white/70 file:mr-3 file:rounded-lg file:border-0 file:bg-amber-500 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-black"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
            <div>
              <div className="text-xs font-bold text-amber-200">🇧🇷 Ativar Guia EPG Brasil Integrado (5 dias)</div>
              <div className="text-[11px] text-white/65">
                Vincula automaticamente a programação brasileira aos canais da sua lista.
              </div>
            </div>
            <input
              type="checkbox"
              checked={useBrasilEpg}
              onChange={(e) => setUseBrasilEpg(e.target.checked)}
              className="h-4 w-4 accent-amber-500"
            />
          </label>

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-white/80 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-bold text-black hover:bg-amber-400 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {busy ? 'Importando canais...' : 'Salvar e Carregar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
