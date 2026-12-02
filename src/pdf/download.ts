import { createElement } from 'react';
import type { Design, DesignItem, Estimate, EstimateLine, PriceItem, Settings, Vendor } from '../lib/types';
import type { Totals } from '../lib/calc';

export type PdfArgs = {
  settings: Settings;
  estimate: Estimate;
  totals: Totals;
  lines: EstimateLine[];
  items: DesignItem[];
  design: Design;
  customer: { name: string; phone: string | null; email: string | null };
  address: string;
  jobTitle: string;
  priceItems: Map<string, PriceItem>;
  vendors: Map<string, Vendor>;
  canopyFt: (i: DesignItem) => number | null;
  logoUrl: string;
};

function safeName(s: string) {
  return s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60);
}

async function save(doc: React.ReactElement, filename: string) {
  const { pdf } = await import('@react-pdf/renderer');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const blob = await pdf(doc as any).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadQuotePdf(args: Omit<PdfArgs, 'logoUrl'>) {
  const { default: QuotePdf } = await import('./QuotePdf');
  const a = { ...args, logoUrl: `${window.location.origin}/logo.jpg` };
  await save(createElement(QuotePdf, { a }), `RCS-Quote-${args.estimate.quote_number}-${safeName(args.customer.name)}.pdf`);
}

export async function downloadInternalPdf(args: Omit<PdfArgs, 'logoUrl'>) {
  const { default: InternalPdf } = await import('./InternalPdf');
  const a = { ...args, logoUrl: `${window.location.origin}/logo.jpg` };
  await save(createElement(InternalPdf, { a }), `INTERNAL-${args.estimate.quote_number}-${safeName(args.customer.name)}.pdf`);
}
