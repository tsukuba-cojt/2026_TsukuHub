import { Camera } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export default function SharingPhotoCamera({
  onCapture,
  onClose,
}: {
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    const video = videoRef.current;
    if (!dialog || !video) return;

    dialog.showModal();
    let active = true;
    let stream: MediaStream | undefined;

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera unavailable");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        if (active) setReady(true);
      } catch {
        stream?.getTracks().forEach((track) => track.stop());
        if (active) {
          setError(window.isSecureContext
            ? "カメラを開けませんでした。カメラの許可を確認するか、写真を選んでください。"
            : "カメラはHTTPSのページで使えます。この画面では写真を選んでください。");
        }
      }
    }
    queueMicrotask(() => { if (active) void start(); });
    return () => {
      active = false;
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      dialog.close();
    };
  }, []);

  function close() {
    dialogRef.current?.close();
    onClose();
  }

  function capture() {
    const video = videoRef.current;
    const dialog = dialogRef.current;
    if (!video?.videoWidth || !video.videoHeight || !dialog?.open || capturing) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("撮影できませんでした。写真を選んでください。");
      return;
    }

    setCapturing(true);
    context.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!dialog.open) return;
      if (blob) {
        dialog.close();
        onCapture(new File([blob], "textbook-camera.jpg", { type: "image/jpeg" }));
      } else {
        setError("撮影できませんでした。もう一度お試しください。");
        setCapturing(false);
      }
    }, "image/jpeg", 0.9);
  }

  return (
    <dialog
      ref={dialogRef}
      className="sharingPhotoCamera"
      aria-labelledby="sharing-photo-camera-heading"
      onCancel={(event) => { event.preventDefault(); close(); }}
    >
      <h3 id="sharing-photo-camera-heading">カメラで撮る</h3>
      {!ready && !error && <p role="status">カメラを起動しています。</p>}
      {error && <p className="sharingFeedback" role="alert">{error}</p>}
      <video ref={videoRef} autoPlay playsInline muted hidden={!ready} />
      <div className="sharingActions">
        <button type="button" className="sharingButton sharingPrimary" disabled={!ready || capturing} onClick={capture}><Camera aria-hidden="true" />撮影する</button>
        <button type="button" className="sharingButton" onClick={close}>閉じる</button>
      </div>
    </dialog>
  );
}
