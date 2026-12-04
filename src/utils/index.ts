import {
  startOfWeek,
  addDays,
  format,
  isSameDay,
  parseISO,
  endOfWeek,
  isWithinInterval,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import type { ThresholdsOcupacao } from '@/types';

// Formata data ISO (yyyy-MM-dd) para dd/MM/yyyy
export const formatDateBR = (dateStr: string): string => {
  if (!dateStr) return '';
  try {
    return format(parseISO(dateStr), 'dd/MM/yyyy');
  } catch {
    return dateStr;
  }
};

// Formata horario "HH:mm:ss" para "HH:mm"
export const formatTime = (time: string): string => {
  if (!time) return '';
  return time.slice(0, 5);
};

// Retorna array de 7 dias (segunda a domingo) da semana de uma data
export const getWeekDays = (date: Date): Date[] => {
  const start = startOfWeek(date, { weekStartsOn: 1 }); // segunda
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
};

export const isToday = (date: Date): boolean => isSameDay(date, new Date());

export const isWithinWeek = (date: Date, weekStart: Date): boolean => {
  const start = startOfWeek(weekStart, { weekStartsOn: 1 });
  const end = endOfWeek(weekStart, { weekStartsOn: 1 });
  return isWithinInterval(date, { start, end });
};

export const formatWeekLabel = (weekStart: Date): string => {
  const days = getWeekDays(weekStart);
  const first = days[0];
  const last = days[6];
  if (first.getMonth() === last.getMonth()) {
    return `${format(first, "dd", { locale: ptBR })} a ${format(last, "dd 'de' MMMM", { locale: ptBR })}`;
  }
  return `${format(first, "dd 'de' MMM", { locale: ptBR })} a ${format(last, "dd 'de' MMM", { locale: ptBR })}`;
};

// Cor do cartão conforme ocupação
export const getOccupancyColor = (
  ocupacao: number,
  status: string,
  thresholds: ThresholdsOcupacao = { vermelho: 70, amarelo: 100, verde: 100 }
): 'green' | 'yellow' | 'red' | 'blue' | 'gray' => {
  if (status === 'finalizada') return 'gray';
  if (status === 'em_andamento') return 'blue';
  if (status === 'cancelada') return 'gray';
  if (ocupacao >= thresholds.verde) return 'green';
  if (ocupacao >= thresholds.vermelho) return 'yellow';
  return 'red';
};

export const colorClasses: Record<
  string,
  { bar: string; bg: string; text: string; border: string; badge: string }
> = {
  green: {
    bar: 'bg-emerald-500',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    badge: 'bg-emerald-100 text-emerald-700',
  },
  yellow: {
    bar: 'bg-amber-500',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
    badge: 'bg-amber-100 text-amber-700',
  },
  red: {
    bar: 'bg-red-500',
    bg: 'bg-red-50',
    text: 'text-red-700',
    border: 'border-red-200',
    badge: 'bg-red-100 text-red-700',
  },
  blue: {
    bar: 'bg-blue-500',
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    badge: 'bg-blue-100 text-blue-700',
  },
  gray: {
    bar: 'bg-slate-400',
    bg: 'bg-slate-50',
    text: 'text-slate-600',
    border: 'border-slate-200',
    badge: 'bg-slate-100 text-slate-600',
  },
};

// Saudação dinâmica
export const getGreeting = (): string => {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
};

// Download de arquivo (CSV/Excel)
export const downloadFile = (
  content: string | Blob,
  filename: string,
  type = 'text/csv;charset=utf-8;'
) => {
  const blob = content instanceof Blob ? content : new Blob(['\uFEFF' + content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

// Converte um array de objetos (mesmo formato do CSV) em colunas + linhas
export const objetosParaTabela = (rows: Record<string, unknown>[]) => {
  if (rows.length === 0) return { colunas: [] as string[], linhas: [] as (string | number)[][] };
  const colunas = Object.keys(rows[0]);
  const linhas = rows.map((r) => colunas.map((c) => (r[c] ?? '') as string | number));
  return { colunas, linhas };
};

const truncarTexto = (ctx: CanvasRenderingContext2D, texto: string, larguraMax: number) => {
  if (ctx.measureText(texto).width <= larguraMax) return texto;
  let corte = texto;
  while (corte.length > 1 && ctx.measureText(corte + '…').width > larguraMax) {
    corte = corte.slice(0, -1);
  }
  return corte + '…';
};

export interface TabelaPreview {
  titulo: string;
  subtitulo?: string;
  colunas: string[];
  linhas: (string | number)[][];
}

// Desenha a tabela em um canvas (para preview / copiar imagem / salvar PNG)
export const renderTabelaCanvas = ({ titulo, subtitulo, colunas, linhas }: TabelaPreview): HTMLCanvasElement => {
  const dpr = 2;
  const padding = 24;
  const padCell = 10;
  const rowH = 28;
  const headerH = 34;
  const titleH = subtitulo ? 60 : 42;
  const footerH = 34;
  const fontBody = '13px "Segoe UI", Arial, sans-serif';
  const fontBold = 'bold 13px "Segoe UI", Arial, sans-serif';
  const fontTitle = 'bold 17px "Segoe UI", Arial, sans-serif';
  const fontSub = '12px "Segoe UI", Arial, sans-serif';

  const medidas = document.createElement('canvas').getContext('2d')!;
  const larguras = colunas.map((col, i) => {
    medidas.font = fontBold;
    let w = medidas.measureText(col).width;
    medidas.font = fontBody;
    for (const l of linhas) w = Math.max(w, medidas.measureText(String(l[i] ?? '')).width);
    return Math.min(Math.max(w + padCell * 2, 70), 380);
  });

  const totalW = larguras.reduce((a, b) => a + b, 0) + padding * 2;
  const totalH = padding + titleH + headerH + linhas.length * rowH + footerH + padding;

  const canvas = document.createElement('canvas');
  canvas.width = totalW * dpr;
  canvas.height = totalH * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, totalW, totalH);

  ctx.fillStyle = '#0f172a';
  ctx.font = fontTitle;
  ctx.fillText(titulo, padding, padding + 12);
  if (subtitulo) {
    ctx.fillStyle = '#64748b';
    ctx.font = fontSub;
    ctx.fillText(subtitulo, padding, padding + 34);
  }

  const tableTop = padding + titleH;
  const tableW = totalW - padding * 2;

  // Cabeçalho
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(padding, tableTop, tableW, headerH);
  ctx.font = fontBold;
  ctx.fillStyle = '#ffffff';
  let hx = padding;
  colunas.forEach((col, i) => {
    ctx.fillText(truncarTexto(ctx, col, larguras[i] - padCell * 2), hx + padCell, tableTop + headerH / 2);
    hx += larguras[i];
  });

  // Linhas
  let y = tableTop + headerH;
  ctx.font = fontBody;
  linhas.forEach((linha, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(padding, y, tableW, rowH);
    }
    ctx.fillStyle = '#334155';
    let cx = padding;
    linha.forEach((cell, i) => {
      ctx.fillText(truncarTexto(ctx, String(cell ?? ''), larguras[i] - padCell * 2), cx + padCell, y + rowH / 2);
      cx += larguras[i];
    });
    y += rowH;
  });

  // Grade
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(padding + 0.5, tableTop + 0.5, tableW - 1, headerH + linhas.length * rowH - 1);

  // Rodapé
  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(padding, y + 0.5);
  ctx.lineTo(totalW - padding, y + 0.5);
  ctx.stroke();
  ctx.fillStyle = '#64748b';
  ctx.font = fontSub;
  ctx.textAlign = 'right';
  ctx.fillText(
    `${linhas.length} registro(s) • gerado em ${new Date().toLocaleString('pt-BR')}`,
    totalW - padding,
    y + footerH / 2
  );

  return canvas;
};

export const copiarCanvasParaClipboard = async (canvas: HTMLCanvasElement): Promise<boolean> => {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/png'));
    if (!blob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
};

export const downloadCanvasPNG = (canvas: HTMLCanvasElement, filename: string) => {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 'image/png');
};

// Gerar CSV a partir de array de objetos
export const toCSV = (rows: Record<string, unknown>[]): string => {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0]);
  const separator = ';';
  const escape = (v: unknown) => {
    const s = String(v ?? '');
    if (s.includes(separator) || s.includes('"') || s.includes('\n')) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  };
  const csv = [
    `sep=${separator}`,
    headers.map((h) => escape(h)).join(separator),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(separator)),
  ];
  return csv.join('\n');
};
