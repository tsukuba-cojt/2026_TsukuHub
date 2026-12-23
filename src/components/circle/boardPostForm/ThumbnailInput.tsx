import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { ImagePlus, X } from "lucide-react";
import { THUMBNAIL_MAX_BYTES } from "./boardPostFormState";

type Props = {
  /** ローカルプレビュー用の object URL（未設定なら null） */
  previewUrl: string | null;
  onSelect: (file: File) => void;
  onRemove: () => void;
};

// サムネイル画像の選択（クリックかドラッグ＆ドロップ）。
// TODO: 掲示板の画像アップロード先（Supabase Storage のバケット）ができたらアップロード処理につなぐ。
// 現状はブラウザ内のプレビューだけで、画像はどこにも保存しない。
export default function ThumbnailInput({ previewUrl, onSelect, onRemove }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("画像ファイルを選択してください");
      return;
    }
    if (file.size > THUMBNAIL_MAX_BYTES) {
      setError(`画像は${THUMBNAIL_MAX_BYTES / 1024 / 1024}MB以下にしてください`);
      return;
    }
    setError(null);
    onSelect(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  return (
    <div>
      <div className="boardPostThumbField">
        {previewUrl ? (
          <div className="boardPostThumbPreview">
            <img src={previewUrl} alt="選択したサムネイル画像" />
            <button
              type="button"
              className="boardPostThumbRemove"
              aria-label="サムネイル画像を削除"
              onClick={() => {
                setError(null);
                onRemove();
              }}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        ) : (
          // 未設定のときは掲示板カードと同じグレーのプレースホルダー
          <div className="boardPostThumbPreview isPlaceholder" aria-hidden="true" />
        )}
        <div
          className={`boardPostThumbDrop${isDragOver ? " isDragOver" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
        >
          <button type="button" className="boardPostThumbPick" onClick={() => inputRef.current?.click()}>
            <ImagePlus aria-hidden="true" />
            {previewUrl ? "別の画像を選ぶ" : "画像を選ぶ"}
          </button>
          <p className="boardPostNote">
            またはここにドラッグ＆ドロップ（{THUMBNAIL_MAX_BYTES / 1024 / 1024}MBまで）
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="reviewFormError">{error}</p>}
    </div>
  );
}
