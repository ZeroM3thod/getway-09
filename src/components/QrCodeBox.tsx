import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy } from 'lucide-react';

interface QrCodeBoxProps {
  value: string;
}

export function QrCodeBox({ value }: QrCodeBoxProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setDataUrl(null);
    if (!value) return;

    QRCode.toDataURL(value, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [value]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 p-4 bg-white border border-slate-200 rounded-lg">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt="Payment QR code"
          className="w-48 h-48 rounded-md"
        />
      ) : (
        <div className="w-48 h-48 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-center text-xs text-slate-500 text-center p-3">
          Unable to render QR image; copy payload below.
        </div>
      )}
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Copied QR payload
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Copy QR payload
          </>
        )}
      </button>
    </div>
  );
}
