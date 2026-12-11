import { useEffect, useRef, useState } from "react";
import "./ViewportPreview.css";

const devices = [
  { name: "PC", width: 1440, height: 900 },
  { name: "ノートPC", width: 1280, height: 800 },
  { name: "タブレット", width: 768, height: 1024 },
  { name: "スマホ", width: 390, height: 844 },
  { name: "小型スマホ", width: 320, height: 568 },
];

export default function ViewportPreview() {
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [deviceIndex, setDeviceIndex] = useState(0);
  const [landscape, setLandscape] = useState(false);
  const [url, setUrl] = useState("");
  const [available, setAvailable] = useState({ width: 1, height: 1 });
  const device = devices[deviceIndex];
  const width = landscape ? device.height : device.width;
  const height = landscape ? device.width : device.height;
  const scale = Math.min(1, available.width / width, available.height / height);

  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) => setAvailable({
      width: Math.max(1, entry.contentRect.width - 24),
      height: Math.max(1, entry.contentRect.height - 24),
    }));
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  return <>
    <button className="viewportPreviewTrigger" onClick={() => {
      const target = new URL(window.location.href);
      target.searchParams.set("viewport-preview", "1");
      setUrl(target.href);
      dialog.current?.showModal();
    }}>画面サイズ確認</button>
    <dialog className="viewportPreviewDialog" ref={dialog} aria-labelledby="viewportPreviewTitle">
      <header className="viewportPreviewToolbar">
        <h2 id="viewportPreviewTitle">画面サイズ確認</h2>
        <label>端末 <select value={deviceIndex} onChange={(event) => setDeviceIndex(Number(event.target.value))}>
          {devices.map((item, index) => <option key={item.name} value={index}>{item.name}（{item.width} × {item.height}）</option>)}
        </select></label>
        <button onClick={() => setLandscape(!landscape)} aria-pressed={landscape}>縦横を切り替え</button>
        <span>{width} × {height} px・表示 {Math.round(scale * 100)}%</span>
        <button onClick={() => dialog.current?.close()} aria-label="プレビューを閉じる">閉じる</button>
      </header>
      <div className="viewportPreviewStage" ref={stage}>
        {url && <div style={{ width: width * scale, height: height * scale }}>
          <iframe title={`${device.name}の画面プレビュー`} src={url} style={{ width, height, transform: `scale(${scale})` }} />
        </div>}
      </div>
    </dialog>
  </>;
}
