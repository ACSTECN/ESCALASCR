import { useMemo, useRef, useState } from 'react';
import { Copy, Download, X, Check } from 'lucide-react';
import { renderTabelaCanvas, copiarCanvasParaClipboard, downloadCanvasPNG } from '@/utils';

interface PreviewEscalaModalProps {
  titulo: string;
  subtitulo?: string;
  colunas: string[];
  linhas: (string | number)[][];
  nomeArquivo: string;
  onClose: () => void;
}

// Preview da escala filtrada. Gera a imagem da tabela em canvas para que o
// operador possa copiar (Ctrl+V) ou salvar, sem precisar baixar o Excel.
export function PreviewEscalaModal({
  titulo,
  subtitulo,
  colunas,
  linhas,
  nomeArquivo,
  onClose,
}: PreviewEscalaModalProps) {
  const [copiado, setCopiado] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const imgUrl = useMemo(() => {
    if (colunas.length === 0) return '';
    const canvas = renderTabelaCanvas({ titulo, subtitulo, colunas, linhas });
    canvasRef.current = canvas;
    return canvas.toDataURL('image/png');
  }, [titulo, subtitulo, colunas, linhas]);

  const handleCopiar = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ok = await copiarCanvasParaClipboard(canvas);
    if (ok) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } else {
      alert('O navegador não permitiu copiar a imagem. Use "Baixar PNG" ou tire um print da tela.');
    }
  };

  const handleBaixar = () => {
    if (canvasRef.current) downloadCanvasPNG(canvasRef.current, nomeArquivo);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        <div className="flex items-start justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-800">Prévia da escala</h3>
            <p className="text-xs text-slate-500">
              {linhas.length} registro(s) — confira e use "Copiar imagem" para colar onde precisar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button className="btn-secondary" onClick={handleCopiar} disabled={!imgUrl}>
              {copiado ? <Check size={16} /> : <Copy size={16} />}
              {copiado ? 'Copiado!' : 'Copiar imagem'}
            </button>
            <button className="btn-secondary" onClick={handleBaixar} disabled={!imgUrl}>
              <Download size={16} /> Baixar PNG
            </button>
            <button
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded"
              onClick={onClose}
              title="Fechar"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-auto bg-slate-50">
          {linhas.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">Nenhum registro para o filtro selecionado.</p>
          ) : (
            <img src={imgUrl} alt="Prévia da escala" className="w-full rounded-md border border-slate-200 bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}
