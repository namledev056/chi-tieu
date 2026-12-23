"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, QrCode, Share2 } from "lucide-react";
import QRCode from "qrcode";
import { formatAmountInput, formatVND, parseAmount } from "./money";
import { getPayee } from "./repo";
import { PayeeEditor, renderShareImage } from "./Split";
import { bankName, buildVietQR } from "./vietqr";
import { CloseButton, cx } from "./ui";
import { useT } from "./i18n";
import s from "./finance.module.css";

/** Floating "Receive" button on the overview: opens the payment QR sheet. */
/** Header icon on the overview. The sheet is rendered by the caller, outside the sticky header. */
export function ReceiveButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" className={s.iconBtn} aria-label={t.receive} title={t.receive} onClick={onClick}>
      <QrCode aria-hidden />
    </button>
  );
}

/** My VietQR code for receiving money, with an optional amount. Add the account here if missing. */
export function ReceiveSheet({ onClose }: { onClose: () => void }) {
  const t = useT();
  const payee = useLiveQuery(getPayee);
  const [editing, setEditing] = useState(false);
  const [amountText, setAmountText] = useState("");
  const [qr, setQr] = useState("");
  const [status, setStatus] = useState("");

  const amount = parseAmount(amountText);
  const payload = payee ? buildVietQR(payee, amount || undefined) : "";

  useEffect(() => {
    if (!payload) return;
    let alive = true;
    QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 600 }).then((url) => alive && setQr(url));
    return () => {
      alive = false;
    };
  }, [payload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const share = async (download: boolean) => {
    if (!payee || !qr) return;
    const blob = await renderShareImage({ qr, amount, payee, note: "", t, heading: t.receiveHeading });
    const file = new File([blob], t.receiveFile, { type: "image/png" });
    const who = payee.name || bankName(payee.bin, t);
    const text = amount ? `${t.receiveShareText(who)} ${formatVND(amount)}` : t.receiveShareText(who);
    if (!download && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    setStatus(t.savedQr);
  };

  return (
    <>
      <div className={s.scrim} onClick={onClose} aria-hidden />
      <div className={s.sheet} role="dialog" aria-modal="true" aria-label={t.receiveTitle}>
        <div className={s.grab} />
        <div className={s.sheetTop}>
          <span className={s.sheetTitle}>{t.receiveTitle}</span>
          <CloseButton onClick={onClose} />
        </div>

        {payee === undefined ? null : !payee || editing ? (
          <section className={s.card}>
            <h2 className={s.secTitle}>{t.yourPayee}</h2>
            <p className={cx(s.note, s.mbSm)}>{payee ? t.payeeLocal : t.receiveIntro}</p>
            <PayeeEditor payee={payee} onDone={() => setEditing(false)} />
          </section>
        ) : (
          <>
            <section className={cx(s.card, s.qrCard)}>
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qr}
                  alt={t.receiveQrAlt(bankName(payee.bin, t), payee.account)}
                  className={s.qrImg}
                  data-payload={payload}
                />
              ) : (
                <div className={cx(s.qrImg, s.sk)} />
              )}
              {amount > 0 && <b className={s.receiveAmount}>{formatVND(amount)}</b>}
              <div className={s.qrBank}>
                <b>{bankName(payee.bin, t)}</b>
                <span className={s.num}>{payee.account}</span>
                {payee.name && <span className={s.muted}>{payee.name}</span>}
              </div>
              <button type="button" className={s.link} onClick={() => setEditing(true)}>
                {t.changeAccount}
              </button>
            </section>

            <label className={s.field}>
              <span>{t.amountOptional}</span>
              <input
                className={s.input}
                inputMode="numeric"
                autoComplete="off"
                value={amountText}
                onChange={(e) => setAmountText(formatAmountInput(e.target.value))}
                placeholder="0"
              />
            </label>

            <div className={s.saveRow}>
              <button type="button" className={cx(s.btn, s.btnGhost, s.btnAuto)} onClick={() => share(true)} disabled={!qr}>
                <Download aria-hidden />
                {t.saveImage}
              </button>
              <button type="button" className={s.btn} onClick={() => share(false)} disabled={!qr}>
                <Share2 aria-hidden />
                {t.shareQr}
              </button>
            </div>
            {status && (
              <p className={cx(s.note, s.mt)} role="status">
                {status}
              </p>
            )}
          </>
        )}
      </div>
    </>
  );
}
