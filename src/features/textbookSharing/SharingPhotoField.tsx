import { Camera, ImagePlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import SharingPhotoCamera from "./SharingPhotoCamera";

const photoTypes = ["image/jpeg", "image/png", "image/webp"];
const photoSizeLimit = 15 * 1024 * 1024;

export function SharingPhoto({
  file,
  alt,
  className,
  onError,
}: {
  file: File;
  alt: string;
  className: string;
  onError?: () => void;
}) {
  const imageRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;
    const url = URL.createObjectURL(file);
    image.src = url;
    return () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return <img ref={imageRef} alt={alt} className={className} onError={onError} />;
}

export default function SharingPhotoField({
  photo,
  onChange,
}: {
  photo: File | null;
  onChange: (photo: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState("");

  function selectPhoto(file: File | undefined) {
    if (!file) return;
    if (!photoTypes.includes(file.type) || !file.size || file.size > photoSizeLimit) {
      setError("15MB以下のJPEG・PNG・WebP画像を選んでください。");
      return;
    }
    onChange(file);
    setError("");
  }

  return (
    <fieldset className="sharingPhotoField">
      <legend>教科書の写真（任意）</legend>
      <p className="sharingMuted">表紙や書き込みの状態が分かる写真を1枚添付できます。</p>
      <div className="sharingActions">
        <button type="button" className="sharingButton" onClick={() => setCameraOpen(true)}><Camera aria-hidden="true" />カメラで撮る</button>
        <button type="button" className="sharingButton" onClick={() => inputRef.current?.click()}><ImagePlus aria-hidden="true" />写真を選ぶ</button>
        <input
          ref={inputRef}
          type="file"
          accept={photoTypes.join(",")}
          aria-label="教科書の写真を選ぶ"
          hidden
          onChange={(event) => {
            selectPhoto(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
      </div>
      {cameraOpen && (
        <SharingPhotoCamera
          onCapture={(file) => { setCameraOpen(false); selectPhoto(file); }}
          onClose={() => setCameraOpen(false)}
        />
      )}
      {photo && (
        <div className="sharingPhotoPreview">
          <SharingPhoto file={photo} alt="添付する教科書の写真" className="sharingPhoto"
            onError={() => {
              onChange(null);
              setError("写真を読み込めませんでした。別の写真を選んでください。");
            }}
          />
          <button type="button" className="sharingButton" onClick={() => { onChange(null); setError(""); }}><X aria-hidden="true" />写真を取り消す</button>
        </div>
      )}
      {error && <p className="sharingFeedback" role="alert">{error}</p>}
    </fieldset>
  );
}
